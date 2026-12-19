import crypto from 'node:crypto';
import { pool } from '../db/index.js';
import { config } from '../config.js';

const normalizeMpesaPhone = (value) => {
  let phone=String(value||'').replace(/\D/g,'');
  if(!/^254[17]\d{8}$/.test(phone)) throw Object.assign(new Error('Enter the M-Pesa number in 254XXXXXXXXX format.'),{status:400});
  return phone;
};

export async function getBillingSettings() {
  const [settings,packages,groupExtractionPackages]=await Promise.all([
    pool.query('SELECT group_tokens,status_tokens,contact_tokens,group_extract_tokens,rate_tokens,rate_amount,updated_at FROM billing_settings WHERE id=1'),
    pool.query('SELECT id,days,price,active FROM subscription_packages WHERE active=true ORDER BY days'),
    pool.query('SELECT id,days,price,active FROM group_extraction_packages WHERE active=true ORDER BY days'),
  ]);
  return {pricing:settings.rows[0]||{group_tokens:2,status_tokens:1,contact_tokens:1,group_extract_tokens:50,rate_tokens:20,rate_amount:5},packages:packages.rows,group_extraction_packages:groupExtractionPackages.rows};
}

async function darajaAccessToken() {
  const { consumerKey,consumerSecret,environment }=config.daraja;
  if(!consumerKey||!consumerSecret) throw new Error('M-Pesa payments are not configured on the server.');
  const host=environment==='production'?'https://api.safaricom.co.ke':'https://sandbox.safaricom.co.ke';
  const response=await fetch(`${host}/oauth/v1/generate?grant_type=client_credentials`,{
    headers:{Authorization:`Basic ${Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64')}`},signal:AbortSignal.timeout(15000),
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.access_token) throw new Error(data.errorMessage||'Could not authenticate with Daraja.');
  return {token:data.access_token,host};
}

export async function initiateMpesaPurchase({userId,purchaseType,amount,tokens,days,phone}) {
  const payingPhone=normalizeMpesaPhone(phone);
  if(!config.daraja.shortCode||!config.daraja.passkey||!config.daraja.callbackUrl) throw new Error('M-Pesa Buy Goods is not fully configured. Contact the administrator.');
  const ref=`FV${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const inserted=await pool.query(`INSERT INTO mpesa_purchases(user_id,purchase_type,amount,tokens_credited,days_credited,paying_phone,account_reference,payment_status)
    VALUES($1,$2,$3,$4,$5,$6,$7,'initiating') RETURNING id`,[userId,purchaseType,amount,tokens||null,days||null,payingPhone,ref]);
  const purchaseId=inserted.rows[0].id;
  try {
    const {token,host}=await darajaAccessToken();
    const timestamp=new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,14);
    const password=Buffer.from(`${config.daraja.shortCode}${config.daraja.passkey}${timestamp}`).toString('base64');
    const payload={
      BusinessShortCode:config.daraja.shortCode,
      Password:password,
      Timestamp:timestamp,
      TransactionType:config.daraja.transactionType||'CustomerBuyGoodsOnline',
      Amount:Math.round(Number(amount)),
      PartyA:payingPhone,
      PartyB:config.daraja.tillNumber||config.daraja.shortCode,
      PhoneNumber:payingPhone,
      CallBackURL:config.daraja.callbackUrl,
      AccountReference:ref,
      TransactionDesc:purchaseType==='tokens'?`${tokens} Finvolt messaging tokens`:purchaseType==='group_tokens'?`${tokens} group extraction tokens`:purchaseType==='group_unlimited'?`${days} day group extraction pass`:`${days} day unlimited messaging`,
    };
    const response=await fetch(`${host}/mpesa/stkpush/v1/processrequest`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.ResponseCode!=='0'||!data.CheckoutRequestID) throw new Error(data.errorMessage||data.ResponseDescription||'Daraja did not accept the STK Push request.');
    await pool.query(`UPDATE mpesa_purchases SET merchant_request_id=$1,checkout_request_id=$2,payment_status='pending',result_description=$3 WHERE id=$4`,[data.MerchantRequestID,data.CheckoutRequestID,data.CustomerMessage||data.ResponseDescription||'STK Push initiated',purchaseId]);
    return {purchase_id:purchaseId,checkout_request_id:data.CheckoutRequestID,customer_message:data.CustomerMessage||'Check your phone and enter your M-Pesa PIN to pay.'};
  } catch(error) {
    await pool.query(`UPDATE mpesa_purchases SET payment_status='failed',result_description=$1 WHERE id=$2`,[String(error.message||'STK Push failed').slice(0,500),purchaseId]);
    throw Object.assign(new Error(error.message||'Unable to initiate M-Pesa payment.'),{status:error.status||502});
  }
}

function callbackMetadata(callback) {
  const items=callback?.CallbackMetadata?.Item||[];
  return Object.fromEntries(items.filter(item=>item?.Name).map(item=>[item.Name,item.Value]));
}

export async function processDarajaCallback(body) {
  const callback=body?.Body?.stkCallback;
  const checkoutId=String(callback?.CheckoutRequestID||'');
  const resultCode=String(callback?.ResultCode ?? '');
  if(!checkoutId||!resultCode) throw new Error('Invalid Daraja callback payload.');
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    const found=await db.query('SELECT * FROM mpesa_purchases WHERE checkout_request_id=$1 FOR UPDATE',[checkoutId]);
    if(!found.rowCount){await db.query('COMMIT');return {accepted:true,matched:false};}
    const purchase=found.rows[0];
    if(purchase.payment_status==='successful'||purchase.payment_status==='failed') {await db.query('COMMIT');return {accepted:true,duplicate:true};}
    if(resultCode!=='0') {
      await db.query(`UPDATE mpesa_purchases SET payment_status='failed',result_code=$1,result_description=$2,callback_payload=$3::jsonb WHERE id=$4`,[resultCode,String(callback.ResultDesc||'Payment cancelled or failed').slice(0,500),JSON.stringify(body),purchase.id]);
      await db.query('COMMIT');
      return {accepted:true,success:false};
    }
    const meta=callbackMetadata(callback);
    const receipt=String(meta.MpesaReceiptNumber||'').trim().toUpperCase();
    const paidAmount=Number(meta.Amount);
    const paidPhone=String(meta.PhoneNumber||'').replace(/\D/g,'');
    const callbackMerchant=String(callback.MerchantRequestID||'');
    const merchantMatches=Boolean(purchase.merchant_request_id)&&Boolean(callbackMerchant)&&callbackMerchant===purchase.merchant_request_id;
    if(!receipt||!Number.isFinite(paidAmount)||Math.round(paidAmount)!==Math.round(Number(purchase.amount))||paidPhone!==purchase.paying_phone||!merchantMatches) {
      await db.query(`UPDATE mpesa_purchases SET payment_status='failed',result_code='verification_failed',result_description='Callback payment details did not match the pending purchase.',callback_payload=$1::jsonb WHERE id=$2`,[JSON.stringify(body),purchase.id]);
      await db.query('COMMIT');
      console.error('Daraja callback verification mismatch:',{purchaseId:purchase.id,checkoutId,paidAmount,paidPhone,receiptPresent:Boolean(receipt)});
      return {accepted:true,success:false};
    }
    const user=await db.query('SELECT token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at FROM users WHERE id=$1 FOR UPDATE',[purchase.user_id]);
    if(!user.rowCount) throw new Error('Purchase owner no longer exists.');
    if(purchase.purchase_type==='tokens') {
      const grant=Number(purchase.tokens_credited||0);
      const updated=await db.query('UPDATE users SET token_balance=token_balance+$1,updated_at=NOW() WHERE id=$2 RETURNING token_balance',[grant,purchase.user_id]);
      await db.query(`INSERT INTO token_ledger(user_id,amount,balance_after,transaction_type,reference_id,description,paying_phone,mpesa_receipt_number,wallet_type)
        VALUES($1,$2,$3,'purchase',$4,$5,$6,$7,'messaging')`,[purchase.user_id,grant,updated.rows[0].token_balance,purchase.id,`M-Pesa receipt ${receipt}`,purchase.paying_phone,receipt]);
    } else if(purchase.purchase_type==='group_tokens') {
      const grant=Number(purchase.tokens_credited||0);
      const updated=await db.query('UPDATE users SET group_extract_token_balance=group_extract_token_balance+$1,updated_at=NOW() WHERE id=$2 RETURNING group_extract_token_balance',[grant,purchase.user_id]);
      await db.query(`INSERT INTO token_ledger(user_id,amount,balance_after,transaction_type,reference_id,description,paying_phone,mpesa_receipt_number,wallet_type)
        VALUES($1,$2,$3,'purchase',$4,$5,$6,$7,'group_extraction')`,[purchase.user_id,grant,updated.rows[0].group_extract_token_balance,purchase.id,`M-Pesa receipt ${receipt}`,purchase.paying_phone,receipt]);
    } else if(purchase.purchase_type==='group_unlimited') {
      const extended=await db.query(`UPDATE users SET group_extract_unlimited_expires_at=GREATEST(COALESCE(group_extract_unlimited_expires_at,NOW()),NOW())+make_interval(days=>$1::int),updated_at=NOW() WHERE id=$2 RETURNING group_extract_unlimited_expires_at`,[purchase.days_credited,purchase.user_id]);
      await db.query(`INSERT INTO group_extract_unlimited_ledger(user_id,days_delta,expires_at_after,transaction_type,reference_id,paying_phone,mpesa_receipt_number,description)
        VALUES($1,$2,$3,'purchase',$4,$5,$6,$7)`,[purchase.user_id,purchase.days_credited,extended.rows[0].group_extract_unlimited_expires_at,purchase.id,purchase.paying_phone,receipt,`M-Pesa receipt ${receipt}`]);
    } else {
      const extended=await db.query(`UPDATE users SET unlimited_expires_at=GREATEST(COALESCE(unlimited_expires_at,NOW()),NOW())+make_interval(days=>$1::int),updated_at=NOW() WHERE id=$2 RETURNING unlimited_expires_at`,[purchase.days_credited,purchase.user_id]);
      await db.query(`INSERT INTO unlimited_ledger(user_id,days_delta,expires_at_after,transaction_type,reference_id,description)
        VALUES($1,$2,$3,'purchase',$4,$5)`,[purchase.user_id,purchase.days_credited,extended.rows[0].unlimited_expires_at,purchase.id,`M-Pesa receipt ${receipt}`]);
      await db.query(`UPDATE unlimited_ledger SET paying_phone=$1,mpesa_receipt_number=$2 WHERE reference_id=$3 AND wallet_type='messaging'`,[purchase.paying_phone,receipt,purchase.id]);
    }
    await db.query(`UPDATE mpesa_purchases SET payment_status='successful',result_code='0',result_description=$1,mpesa_receipt_number=$2,callback_payload=$3::jsonb,confirmed_at=NOW() WHERE id=$4`,[String(callback.ResultDesc||'Payment confirmed').slice(0,500),receipt,JSON.stringify(body),purchase.id]);
    await db.query('COMMIT');
    return {accepted:true,success:true};
  } catch(error) {
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {db.release();}
}

export function formatUnlimitedRemaining(expiresAt, now=Date.now()) {
  const milliseconds=Math.max(0,new Date(expiresAt||0).getTime()-now);
  const totalSeconds=Math.floor(milliseconds/1000);
  const days=Math.floor(totalSeconds/86400);
  const hours=Math.floor(totalSeconds%86400/3600);
  const minutes=Math.floor(totalSeconds%3600/60);
  const seconds=totalSeconds%60;
  return {days,hours,minutes,seconds,active:milliseconds>0,formatted:`${days}d ${String(hours).padStart(2,'0')}h ${String(minutes).padStart(2,'0')}m ${String(seconds).padStart(2,'0')}s`};
}

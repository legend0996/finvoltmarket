import crypto from 'node:crypto';
import { pool } from '../db/index.js';
import { getBillingSettings, initiateMpesaPurchase, processDarajaCallback, formatUnlimitedRemaining } from '../services/billing-service.js';

export async function clientBillingSummary(req,res) {
  const [user,settings,purchases,redemptions,ledger,unlimitedLedger,groupLedger,groupUnlimitedLedger]=await Promise.all([
    pool.query('SELECT token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at FROM users WHERE id=$1',[req.user.id]),
    getBillingSettings(),
    pool.query(`SELECT id,purchase_type AS type,amount AS amount_paid,mpesa_receipt_number,paying_phone,tokens_credited,days_credited,payment_status AS status,created_at,confirmed_at FROM mpesa_purchases WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,[req.user.id]),
    pool.query(`SELECT r.id,'redeem' AS type,0::numeric AS amount_paid,NULL::text AS mpesa_receipt_number,NULL::text AS paying_phone,
      r.token_amount AS tokens_credited,r.days AS days_credited,r.group_token_amount,r.group_days,'successful' AS status,r.redeemed_at AS created_at,r.redeemed_at AS confirmed_at,c.code
      FROM redeem_redemptions r JOIN redeem_codes c ON c.id=r.code_id WHERE r.user_id=$1 ORDER BY r.redeemed_at DESC LIMIT 100`,[req.user.id]),
    pool.query(`SELECT id,amount,balance_after,transaction_type,description,paying_phone,mpesa_receipt_number,wallet_type,created_at FROM token_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,[req.user.id]),
    pool.query(`SELECT id,days_delta,expires_at_after,transaction_type,reference_id,description,paying_phone,mpesa_receipt_number,wallet_type,created_at FROM unlimited_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,[req.user.id]),
    pool.query(`SELECT id,amount,balance_after,transaction_type,reference_id,description,paying_phone,mpesa_receipt_number,created_at FROM group_extract_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,[req.user.id]),
    pool.query(`SELECT id,days_delta,expires_at_after,transaction_type,reference_id,description,paying_phone,mpesa_receipt_number,created_at FROM group_extract_unlimited_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,[req.user.id]),
  ]);
  const account=user.rows[0]||{token_balance:0,unlimited_expires_at:null,group_extract_token_balance:0,group_extract_unlimited_expires_at:null};
  const history=[...purchases.rows,...redemptions.rows].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  res.json({...account,unlimited_remaining:formatUnlimitedRemaining(account.unlimited_expires_at),group_extract_unlimited_remaining:formatUnlimitedRemaining(account.group_extract_unlimited_expires_at),pricing:settings.pricing,packages:settings.packages,group_extraction_packages:settings.group_extraction_packages,purchase_history:history,token_history:ledger.rows,unlimited_history:unlimitedLedger.rows,group_extract_history:groupLedger.rows,group_extract_unlimited_history:groupUnlimitedLedger.rows});
}

export async function startPurchase(req,res) {
  try {
    const kind=String(req.body.purchase_type||'');
    const phone=String(req.body.phone||'');
    if(!/^254[17]\d{8}$/.test(phone))return res.status(400).json({error:'Enter the paying M-Pesa number in 254XXXXXXXXX format.'});
    if(kind==='tokens'||kind==='group_tokens') {
      const amount=Number(req.body.amount);
      if(!Number.isFinite(amount)||amount<1||amount>150000||Math.round(amount)!==amount) return res.status(400).json({error:'Enter a whole-number amount from KES 1 to 150,000.'});
      const {pricing}=await getBillingSettings();
      const tokens=Math.floor(amount*Number(pricing.rate_tokens)/Number(pricing.rate_amount));
      if(tokens<1)return res.status(400).json({error:'This amount is below the minimum for one token at the current rate.'});
      const purchase=await initiateMpesaPurchase({userId:req.user.id,purchaseType:kind,amount,tokens,phone});
      return res.status(202).json({...purchase,amount,tokens,purchase_type:kind,message:'STK Push initiated. Tokens are credited only after Daraja confirms payment.'});
    }
    if(kind==='unlimited'||kind==='group_unlimited') {
      const packageTable=kind==='unlimited'?'subscription_packages':'group_extraction_packages';
      const packageRow=await pool.query(`SELECT days,price FROM ${packageTable} WHERE id=$1 AND active=true`,[req.body.package_id]);
      if(!packageRow.rowCount)return res.status(400).json({error:'Select an available unlimited package.'});
      const item=packageRow.rows[0];
      const purchase=await initiateMpesaPurchase({userId:req.user.id,purchaseType:kind,amount:item.price,days:item.days,phone});
      return res.status(202).json({...purchase,amount:item.price,days:item.days,purchase_type:kind,message:'STK Push initiated. Unlimited time is added only after Daraja confirms payment.'});
    }
    res.status(400).json({error:'Choose a valid purchase type.'});
  } catch(error) {res.status(error.status||502).json({error:error.message||'Unable to start M-Pesa payment.'});}
}

export async function purchaseStatus(req,res) {
  const purchase=await pool.query(`SELECT id,purchase_type,amount,tokens_credited,days_credited,paying_phone,mpesa_receipt_number,payment_status,result_description,created_at,confirmed_at
    FROM mpesa_purchases WHERE id=$1 AND user_id=$2`,[req.params.id,req.user.id]);
  if(!purchase.rowCount)return res.status(404).json({error:'Purchase not found.'});
  res.json(purchase.rows[0]);
}

export async function redeemCode(req,res) {
  const code=String(req.body.code||'').trim().toUpperCase().replace(/\s+/g,'');
  if(!/^(?=.*[A-Z])(?=.*\d)[A-Z\d]{4,6}$/.test(code))return res.status(400).json({error:'Enter a 4–6 character code containing at least one letter and one number.'});
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    const found=await db.query('SELECT * FROM redeem_codes WHERE code=$1 FOR UPDATE',[code]);
    if(!found.rowCount) {await db.query('ROLLBACK');return res.status(404).json({error:'Redeem code not found.'});}
    const reward=found.rows[0];
    if(!reward.active) {await db.query('ROLLBACK');return res.status(400).json({error:reward.depleted_at?'This redeem code has been fully used and is depleted.':'This redeem code is inactive.'});}
    if(reward.depleted_at||(reward.max_redemptions!==null&&reward.current_redemptions>=reward.max_redemptions)) {await db.query('UPDATE redeem_codes SET active=false,depleted_at=COALESCE(depleted_at,NOW()) WHERE id=$1',[reward.id]);await db.query('COMMIT');return res.status(409).json({error:'This redeem code has been fully used and is depleted.'});}
    const prior=await db.query('SELECT 1 FROM redeem_redemptions WHERE code_id=$1 AND user_id=$2',[reward.id,req.user.id]);
    if(prior.rowCount) {await db.query('ROLLBACK');return res.status(409).json({error:'You have already redeemed this code.'});}
    const user=await db.query('SELECT token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at FROM users WHERE id=$1 FOR UPDATE',[req.user.id]);
    let updatedExpiry=user.rows[0].unlimited_expires_at;
    let updatedGroupExpiry=user.rows[0].group_extract_unlimited_expires_at;
    if(reward.reward_type==='tokens'||reward.reward_type==='group_tokens') {
      const groupWallet=reward.reward_type==='group_tokens';
      const amount=Number(groupWallet?reward.group_token_amount:reward.token_amount);
      const walletColumn=groupWallet?'group_extract_token_balance':'token_balance';
      const ledgerTable=groupWallet?'group_extract_ledger':'token_ledger';
      const walletType=groupWallet?'group_extraction':'messaging';
      const row=groupWallet
        ?await db.query(`UPDATE users SET ${walletColumn}=${walletColumn}+$1,updated_at=NOW() WHERE id=$2 RETURNING ${walletColumn}`,[amount,req.user.id])
        :await db.query(`UPDATE users SET ${walletColumn}=${walletColumn}+$1,updated_at=NOW() WHERE id=$2 RETURNING ${walletColumn}`,[amount,req.user.id]);
      if(groupWallet) await db.query(`INSERT INTO ${ledgerTable}(user_id,amount,balance_after,transaction_type,reference_id,description) VALUES($1,$2,$3,'redeem_code',$4,$5)`,[req.user.id,amount,row.rows[0][walletColumn],reward.id,`Redeem code ${reward.code}`]);
      else await db.query(`INSERT INTO token_ledger(user_id,amount,balance_after,transaction_type,reference_id,description,wallet_type) VALUES($1,$2,$3,'redeem_code',$4,$5,$6)`,[req.user.id,amount,row.rows[0][walletColumn],reward.id,`Redeem code ${reward.code}`,walletType]);
    } else if(reward.reward_type==='unlimited') {
      const extended=await db.query(`UPDATE users SET unlimited_expires_at=GREATEST(COALESCE(unlimited_expires_at,NOW()),NOW())+make_interval(days=>$1::int),updated_at=NOW() WHERE id=$2 RETURNING unlimited_expires_at`,[reward.days,req.user.id]);
      updatedExpiry=extended.rows[0].unlimited_expires_at;
      await db.query(`INSERT INTO unlimited_ledger(user_id,days_delta,expires_at_after,transaction_type,reference_id,description) VALUES($1,$2,$3,'redeem_code',$4,$5)`,[req.user.id,reward.days,updatedExpiry,reward.id,`Redeem code ${reward.code}`]);
    } else {
      const extended=await db.query(`UPDATE users SET group_extract_unlimited_expires_at=GREATEST(COALESCE(group_extract_unlimited_expires_at,NOW()),NOW())+make_interval(days=>$1::int),updated_at=NOW() WHERE id=$2 RETURNING group_extract_unlimited_expires_at`,[reward.group_days,req.user.id]);
      updatedGroupExpiry=extended.rows[0].group_extract_unlimited_expires_at;
      await db.query(`INSERT INTO group_extract_unlimited_ledger(user_id,days_delta,expires_at_after,transaction_type,reference_id,description) VALUES($1,$2,$3,'redeem_code',$4,$5)`,[req.user.id,reward.group_days,updatedGroupExpiry,reward.id,`Redeem code ${reward.code}`]);
    }
    await db.query(`INSERT INTO redeem_redemptions(code_id,user_id,reward_type,token_amount,days,group_token_amount,group_days) VALUES($1,$2,$3,$4,$5,$6,$7)`,[reward.id,req.user.id,reward.reward_type,reward.token_amount,reward.days,reward.group_token_amount,reward.group_days]);
    const usage=await db.query(`UPDATE redeem_codes SET current_redemptions=current_redemptions+1,usage_count=current_redemptions+1,
      depleted_at=CASE WHEN max_redemptions IS NOT NULL AND current_redemptions+1>=max_redemptions THEN NOW() ELSE NULL END,
      active=CASE WHEN max_redemptions IS NOT NULL AND current_redemptions+1>=max_redemptions THEN FALSE ELSE active END
      WHERE id=$1 RETURNING current_redemptions,max_redemptions,depleted_at`,[reward.id]);
    const updated=await db.query('SELECT token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at FROM users WHERE id=$1',[req.user.id]);
    await db.query('COMMIT');
    const result={success:true,message:'You have successfully redeemed this',reward_type:reward.reward_type,tokens_added:reward.token_amount||0,days_added:reward.days||0,group_tokens_added:reward.group_token_amount||0,group_days_added:reward.group_days||0,token_balance:updated.rows[0].token_balance,unlimited_expires_at:updated.rows[0].unlimited_expires_at,unlimited_remaining:formatUnlimitedRemaining(updated.rows[0].unlimited_expires_at),group_extract_token_balance:updated.rows[0].group_extract_token_balance,group_extract_unlimited_expires_at:updated.rows[0].group_extract_unlimited_expires_at,group_extract_unlimited_remaining:formatUnlimitedRemaining(updated.rows[0].group_extract_unlimited_expires_at),current_redemptions:usage.rows[0].current_redemptions,max_redemptions:usage.rows[0].max_redemptions};
    res.json(result);
  } catch(error) {await db.query('ROLLBACK').catch(()=>{});res.status(500).json({error:'Could not redeem this code. Please try again.'});}
  finally {db.release();}
}

export async function darajaCallback(req,res) {
  try {
    const result=await processDarajaCallback(req.body);
    console.info('Daraja callback handled:',result);
  } catch(error) {
    console.error('Daraja callback processing failed:',error.message);
    return res.status(500).json({ResultCode:1,ResultDesc:'Callback processing failed; retry is safe.'});
  }
  // Daraja expects an acknowledgement. Pending purchases are never credited on malformed callbacks.
  res.status(200).json({ResultCode:0,ResultDesc:'Accepted'});
}

export async function adminBillingSettings(req,res) {
  try {res.json(await getBillingSettings());}
  catch(error) {res.status(500).json({error:'Could not load billing settings.'});}
}

export async function updateAdminBillingSettings(req,res) {
  const value=req.body||{};
  const costs=['group_tokens','status_tokens','contact_tokens'].map(key=>Number(value[key]));
  const rateTokens=Number(value.rate_tokens),rateAmount=Number(value.rate_amount);
  const groupExtractTokens=Number(value.group_extract_tokens??50);
  if(costs.some(n=>!Number.isInteger(n)||n<0||n>100000)||!Number.isInteger(groupExtractTokens)||groupExtractTokens<1||groupExtractTokens>100000||!Number.isInteger(rateTokens)||rateTokens<1||rateTokens>10000000||!Number.isFinite(rateAmount)||rateAmount<=0||rateAmount>1000000) return res.status(400).json({error:'Token costs must be whole non-negative values and the token rate must be positive.'});
  if(!Array.isArray(value.packages)||value.packages.length>50||!Array.isArray(value.group_extraction_packages||[]))return res.status(400).json({error:'Provide valid messaging and group-extraction packages.'});
  const seen=new Set();
  for(const item of value.packages){const days=Number(item.days),price=Number(item.price);if(!Number.isInteger(days)||days<1||days>3650||!Number.isInteger(price)||price<=0||price>10000000||seen.has(days))return res.status(400).json({error:'Each package needs a unique valid number of days and a whole-KES positive price.'});seen.add(days);}
  const seenGroupDays=new Set();
  for(const item of value.group_extraction_packages||[]){const days=Number(item.days),price=Number(item.price);if(!Number.isInteger(days)||days<1||days>3650||!Number.isInteger(price)||price<=0||price>10000000||seenGroupDays.has(days))return res.status(400).json({error:'Each group-extraction package needs unique valid days and a positive whole-KES price.'});seenGroupDays.add(days);}
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(`UPDATE billing_settings SET group_tokens=$1,status_tokens=$2,contact_tokens=$3,group_extract_tokens=$4,rate_tokens=$5,rate_amount=$6,updated_at=NOW() WHERE id=1`,[costs[0],costs[1],costs[2],groupExtractTokens,rateTokens,rateAmount]);
    const activeDays=value.packages.map(item=>Number(item.days));
    if(activeDays.length) await db.query('UPDATE subscription_packages SET active=false,updated_at=NOW() WHERE NOT(days=ANY($1::int[]))',[activeDays]);
    else await db.query('UPDATE subscription_packages SET active=false,updated_at=NOW()');
    for(const item of value.packages) await db.query(`INSERT INTO subscription_packages(days,price,active,updated_at) VALUES($1,$2,true,NOW()) ON CONFLICT(days) DO UPDATE SET price=EXCLUDED.price,active=true,updated_at=NOW()`,[Number(item.days),Number(item.price)]);
    const activeGroupDays=(value.group_extraction_packages||[]).map(item=>Number(item.days));
    if(activeGroupDays.length) await db.query('UPDATE group_extraction_packages SET active=false,updated_at=NOW() WHERE NOT(days=ANY($1::int[]))',[activeGroupDays]);
    else await db.query('UPDATE group_extraction_packages SET active=false,updated_at=NOW()');
    for(const item of value.group_extraction_packages||[]) await db.query(`INSERT INTO group_extraction_packages(days,price,active,updated_at) VALUES($1,$2,true,NOW()) ON CONFLICT(days) DO UPDATE SET price=EXCLUDED.price,active=true,updated_at=NOW()`,[Number(item.days),Number(item.price)]);
    await db.query('COMMIT');
    res.json(await getBillingSettings());
  } catch(error) {await db.query('ROLLBACK').catch(()=>{});res.status(500).json({error:'Could not save billing configuration.'});}
  finally {db.release();}
}

export async function listAdminPurchases(req,res) {
  const result=await pool.query(`SELECT p.id,p.user_id,u.username,u.email,p.purchase_type,p.amount,p.tokens_credited,p.days_credited,p.paying_phone,p.mpesa_receipt_number,p.payment_status,p.result_description,p.created_at,p.confirmed_at
    FROM mpesa_purchases p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 2000`);
  res.json(result.rows);
}

export async function adminFinancialMetrics(req,res) {
  const result=await pool.query(`SELECT
    COALESCE((SELECT SUM(amount) FROM mpesa_purchases WHERE payment_status='successful' AND confirmed_at::date=CURRENT_DATE),0)::numeric(14,2) daily_revenue,
    (SELECT COUNT(*) FROM redeem_redemptions WHERE redeemed_at>=date_trunc('day',NOW()))::int daily_redeems,
    (SELECT COUNT(*) FROM redeem_redemptions WHERE redeemed_at>=date_trunc('week',NOW()))::int weekly_redeems,
    (SELECT COUNT(*) FROM redeem_redemptions WHERE redeemed_at>=date_trunc('month',NOW()))::int monthly_redeems,
    COALESCE((SELECT SUM(amount) FROM mpesa_purchases WHERE payment_status='successful' AND confirmed_at::date=CURRENT_DATE AND purchase_type IN ('tokens','group_tokens')),0)::numeric(14,2) daily_token_revenue,
    COALESCE((SELECT SUM(amount) FROM mpesa_purchases WHERE payment_status='successful' AND confirmed_at::date=CURRENT_DATE AND purchase_type IN ('unlimited','group_unlimited')),0)::numeric(14,2) daily_subscription_revenue`);
  res.json(result.rows[0]);
}

export async function adminUserBalanceHistory(req,res) {
  const user=await pool.query('SELECT id,username,token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at FROM users WHERE id=$1',[req.params.id]);
  if(!user.rowCount)return res.status(404).json({error:'User not found.'});
  const [tokens,unlimited,groupTokens,groupUnlimited,purchases,redeems]=await Promise.all([
    pool.query(`SELECT id,amount,balance_after,transaction_type,reference_id,description,paying_phone,mpesa_receipt_number,wallet_type,created_at FROM token_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 200`,[req.params.id]),
    pool.query(`SELECT id,days_delta,expires_at_after,transaction_type,reference_id,description,paying_phone,mpesa_receipt_number,wallet_type,created_at FROM unlimited_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 200`,[req.params.id]),
    pool.query(`SELECT id,amount,balance_after,transaction_type,reference_id,description,paying_phone,mpesa_receipt_number,created_at FROM group_extract_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 200`,[req.params.id]),
    pool.query(`SELECT id,days_delta,expires_at_after,transaction_type,reference_id,description,paying_phone,mpesa_receipt_number,created_at FROM group_extract_unlimited_ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT 200`,[req.params.id]),
    pool.query(`SELECT id,purchase_type,amount,tokens_credited,days_credited,paying_phone,mpesa_receipt_number,payment_status,confirmed_at,created_at FROM mpesa_purchases WHERE user_id=$1 ORDER BY created_at DESC LIMIT 200`,[req.params.id]),
    pool.query(`SELECT r.id,c.code,r.reward_type,r.token_amount,r.days,r.group_token_amount,r.group_days,r.redeemed_at FROM redeem_redemptions r JOIN redeem_codes c ON c.id=r.code_id WHERE r.user_id=$1 ORDER BY r.redeemed_at DESC LIMIT 200`,[req.params.id]),
  ]);
  res.json({user:user.rows[0],token_history:tokens.rows,unlimited_history:unlimited.rows,group_extract_history:groupTokens.rows,group_extract_unlimited_history:groupUnlimited.rows,purchases:purchases.rows,redeems:redeems.rows});
}

export async function adjustAdminUserBalance(req,res) {
  const mode=String(req.body.mode||'');
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    const user=await db.query('SELECT token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at FROM users WHERE id=$1 FOR UPDATE',[req.params.id]);
    if(!user.rowCount){await db.query('ROLLBACK');return res.status(404).json({error:'User not found.'});}
    let updated;
    if(mode==='add_tokens') {
      const amount=Number(req.body.amount);
      if(!Number.isInteger(amount)||amount<1||amount>10000000){await db.query('ROLLBACK');return res.status(400).json({error:'Token adjustment must be a positive whole number.'});}
      updated=await db.query('UPDATE users SET token_balance=token_balance+$1,updated_at=NOW() WHERE id=$2 RETURNING token_balance,unlimited_expires_at',[amount,req.params.id]);
      await db.query(`INSERT INTO token_ledger(user_id,amount,balance_after,transaction_type,reference_id,description) VALUES($1,$2,$3,'admin_adjustment',NULL,$4)`,[req.params.id,amount,updated.rows[0].token_balance,String(req.body.description||'Admin token credit').slice(0,250)]);
    } else if(mode==='add_days') {
      const days=Number(req.body.amount);
      if(!Number.isInteger(days)||days<1||days>3650){await db.query('ROLLBACK');return res.status(400).json({error:'Unlimited extension must be 1–3650 whole days.'});}
      updated=await db.query(`UPDATE users SET unlimited_expires_at=GREATEST(COALESCE(unlimited_expires_at,NOW()),NOW())+make_interval(days=>$1::int),updated_at=NOW() WHERE id=$2 RETURNING token_balance,unlimited_expires_at`,[days,req.params.id]);
      await db.query(`INSERT INTO unlimited_ledger(user_id,days_delta,expires_at_after,transaction_type,description) VALUES($1,$2,$3,'admin_adjustment',$4)`,[req.params.id,days,updated.rows[0].unlimited_expires_at,String(req.body.description||'Admin unlimited extension').slice(0,250)]);
    } else if(mode==='add_group_tokens') {
      const amount=Number(req.body.amount);
      if(!Number.isInteger(amount)||amount<1||amount>10000000){await db.query('ROLLBACK');return res.status(400).json({error:'Group-extraction token adjustment must be a positive whole number.'});}
      updated=await db.query('UPDATE users SET group_extract_token_balance=group_extract_token_balance+$1,updated_at=NOW() WHERE id=$2 RETURNING token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at',[amount,req.params.id]);
      await db.query(`INSERT INTO group_extract_ledger(user_id,amount,balance_after,transaction_type,description) VALUES($1,$2,$3,'admin_adjustment',$4)`,[req.params.id,amount,updated.rows[0].group_extract_token_balance,String(req.body.description||'Admin group-extraction token credit').slice(0,250)]);
    } else if(mode==='add_group_days') {
      const days=Number(req.body.amount);
      if(!Number.isInteger(days)||days<1||days>3650){await db.query('ROLLBACK');return res.status(400).json({error:'Group-extraction pass extension must be 1–3650 whole days.'});}
      updated=await db.query(`UPDATE users SET group_extract_unlimited_expires_at=GREATEST(COALESCE(group_extract_unlimited_expires_at,NOW()),NOW())+make_interval(days=>$1::int),updated_at=NOW() WHERE id=$2 RETURNING token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at`,[days,req.params.id]);
      await db.query(`INSERT INTO group_extract_unlimited_ledger(user_id,days_delta,expires_at_after,transaction_type,description) VALUES($1,$2,$3,'admin_adjustment',$4)`,[req.params.id,days,updated.rows[0].group_extract_unlimited_expires_at,String(req.body.description||'Admin group-extraction pass extension').slice(0,250)]);
    } else if(['clear_tokens','clear_unlimited','clear_all'].includes(mode)) {
      updated=await db.query(`UPDATE users SET token_balance=CASE WHEN $1 THEN 0 ELSE token_balance END,
        unlimited_expires_at=CASE WHEN $2 THEN NULL ELSE unlimited_expires_at END,
        group_extract_token_balance=CASE WHEN $3 THEN 0 ELSE group_extract_token_balance END,
        group_extract_unlimited_expires_at=CASE WHEN $4 THEN NULL ELSE group_extract_unlimited_expires_at END,updated_at=NOW()
        WHERE id=$5 RETURNING token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at`,[mode==='clear_tokens'||mode==='clear_all',mode==='clear_unlimited'||mode==='clear_all',mode==='clear_all',mode==='clear_all',req.params.id]);
      if(mode==='clear_tokens'||mode==='clear_all') await db.query(`INSERT INTO token_ledger(user_id,amount,balance_after,transaction_type,description) VALUES($1,$2,0,'admin_adjustment',$3)`,[req.params.id,-Number(user.rows[0].token_balance||0),'Admin cleared token balance']);
      if(mode==='clear_unlimited'||mode==='clear_all') await db.query(`INSERT INTO unlimited_ledger(user_id,days_delta,expires_at_after,transaction_type,description) VALUES($1,0,NULL,'admin_adjustment','Admin cleared unlimited access')`,[req.params.id]);
      if(mode==='clear_all') {
        await db.query(`INSERT INTO group_extract_ledger(user_id,amount,balance_after,transaction_type,description) VALUES($1,$2,0,'admin_adjustment','Admin cleared group-extraction token balance')`,[req.params.id,-Number(user.rows[0].group_extract_token_balance||0)]);
        await db.query(`INSERT INTO group_extract_unlimited_ledger(user_id,days_delta,expires_at_after,transaction_type,description) VALUES($1,0,NULL,'admin_adjustment','Admin cleared group-extraction pass')`,[req.params.id]);
      }
    } else if(['clear_group_tokens','clear_group_unlimited'].includes(mode)) {
      updated=await db.query(`UPDATE users SET group_extract_token_balance=CASE WHEN $1 THEN 0 ELSE group_extract_token_balance END,
        group_extract_unlimited_expires_at=CASE WHEN $2 THEN NULL ELSE group_extract_unlimited_expires_at END,updated_at=NOW()
        WHERE id=$3 RETURNING token_balance,unlimited_expires_at,group_extract_token_balance,group_extract_unlimited_expires_at`,[mode==='clear_group_tokens',mode==='clear_group_unlimited',req.params.id]);
      if(mode==='clear_group_tokens') await db.query(`INSERT INTO group_extract_ledger(user_id,amount,balance_after,transaction_type,description) VALUES($1,$2,0,'admin_adjustment','Admin cleared group-extraction token balance')`,[req.params.id,-Number(user.rows[0].group_extract_token_balance||0)]);
      if(mode==='clear_group_unlimited') await db.query(`INSERT INTO group_extract_unlimited_ledger(user_id,days_delta,expires_at_after,transaction_type,description) VALUES($1,0,NULL,'admin_adjustment','Admin cleared group-extraction pass')`,[req.params.id]);
    } else {await db.query('ROLLBACK');return res.status(400).json({error:'Choose a valid balance action.'});}
    await db.query('COMMIT');
    res.json(updated.rows[0]);
  } catch(error) {await db.query('ROLLBACK').catch(()=>{});res.status(500).json({error:'Could not update user balance.'});}
  finally {db.release();}
}

export async function createRedeemCode(req,res) {
  const rewardType=String(req.body.reward_type||'');
  const tokens=Number(req.body.token_amount),days=Number(req.body.days),groupTokens=Number(req.body.group_token_amount),groupDays=Number(req.body.group_days);
  if(!['tokens','unlimited','group_tokens','group_unlimited'].includes(rewardType))return res.status(400).json({error:'Choose a valid wallet reward type.'});
  if(rewardType==='tokens'&&(!Number.isInteger(tokens)||tokens<1||tokens>10000000))return res.status(400).json({error:'Token reward must be a positive whole number.'});
  if(rewardType==='unlimited'&&(!Number.isInteger(days)||days<1||days>3650))return res.status(400).json({error:'Unlimited days must be a positive whole number.'});
  if(rewardType==='group_tokens'&&(!Number.isInteger(groupTokens)||groupTokens<1||groupTokens>10000000))return res.status(400).json({error:'Group-extraction token reward must be a positive whole number.'});
  if(rewardType==='group_unlimited'&&(!Number.isInteger(groupDays)||groupDays<1||groupDays>3650))return res.status(400).json({error:'Group-extraction days must be a positive whole number.'});
  const maxRedemptions=req.body.max_redemptions===''||req.body.max_redemptions===undefined||req.body.max_redemptions===null?null:Number(req.body.max_redemptions);
  if(maxRedemptions!==null&&(!Number.isInteger(maxRedemptions)||maxRedemptions<1||maxRedemptions>2147483647))return res.status(400).json({error:'Maximum redemptions must be a positive whole number or empty.'});
  let code,result;
  for(let attempt=0;attempt<20;attempt++) {
    const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const candidate=Array.from({length:5},()=>alphabet[crypto.randomInt(alphabet.length)]).join('');
    if(!(/[A-Z]/.test(candidate)&&/\d/.test(candidate)))continue;
    try {
      result=await pool.query(`INSERT INTO redeem_codes(code,reward_type,token_amount,days,group_token_amount,group_days,usage_limit,usage_count,max_redemptions,current_redemptions,expires_at,active,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,0,$7,0,NULL,$8,$9) RETURNING *`,[candidate,rewardType,rewardType==='tokens'?tokens:null,rewardType==='unlimited'?days:null,rewardType==='group_tokens'?groupTokens:null,rewardType==='group_unlimited'?groupDays:null,maxRedemptions,req.body.active!==false,req.user.id]);
      code=candidate;
      break;
    } catch(error) {
      if(error.code==='23505')continue;
      throw error;
    }
  }
  if(!code)return res.status(500).json({error:'Could not generate a valid redeem code. Try again.'});
  res.status(201).json(result.rows[0]);
}

export async function listRedeemCodes(req,res) {
  const result=await pool.query(`SELECT c.*,u.username AS created_by_username FROM redeem_codes c LEFT JOIN users u ON u.id=c.created_by ORDER BY c.created_at DESC LIMIT 1000`);
  res.json(result.rows);
}

export async function setRedeemCodeActive(req,res) {
  const active=req.body.active===true;
  const result=await pool.query('UPDATE redeem_codes SET active=$1 WHERE id=$2 AND depleted_at IS NULL RETURNING *',[active,req.params.id]);
  if(!result.rowCount){const found=await pool.query('SELECT depleted_at FROM redeem_codes WHERE id=$1',[req.params.id]);if(!found.rowCount)return res.status(404).json({error:'Redeem code not found.'});return res.status(409).json({error:'A depleted redeem code cannot be reactivated.'});}
  res.json(result.rows[0]);
}

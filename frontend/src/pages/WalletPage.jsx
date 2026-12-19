import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { Spinner, Toast } from '../components/UI'
import { BadgeCheck, Clock3, Coins, Gift, LoaderCircle, RefreshCw, ShieldCheck, Users, Wallet, X } from 'lucide-react'

const formatRemaining = total => {
  const seconds=Math.max(0,Number(total||0))
  const days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60),secs=seconds%60
  return `${days}d ${String(hours).padStart(2,'0')}h ${String(minutes).padStart(2,'0')}m ${String(secs).padStart(2,'0')}s`
}
const phoneDigits = value => String(value||'').replace(/\D/g,'').slice(0,12)

export default function WalletPage() {
  const [data,setData]=useState(null)
  const [amount,setAmount]=useState('5')
  const [selectedPackage,setSelectedPackage]=useState('')
  const [phone,setPhone]=useState('')
  const [redeem,setRedeem]=useState('')
  const [loading,setLoading]=useState(true)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [purchase,setPurchase]=useState(null)
  const [remainingSeconds,setRemainingSeconds]=useState(0)
  const [groupRemainingSeconds,setGroupRemainingSeconds]=useState(0)
  const [purchaseView,setPurchaseView]=useState('')
  const [confirmPurchase,setConfirmPurchase]=useState('')
  const [paymentOverlay,setPaymentOverlay]=useState(null)
  const [redeemOverlay,setRedeemOverlay]=useState(null)
  const purchaseId=purchase?.id
  const purchaseStatus=purchase?.payment_status

  const load=useCallback(async()=>{
    setLoading(true)
    setError('')
    try {
      const summary=await api('/api/billing/summary')
      setData(summary)
      const expiresAt=summary.unlimited_expires_at?new Date(summary.unlimited_expires_at).getTime():0
      setRemainingSeconds(Math.max(0,Math.floor((expiresAt-Date.now())/1000)))
      const groupExpiresAt=summary.group_extract_unlimited_expires_at?new Date(summary.group_extract_unlimited_expires_at).getTime():0
      setGroupRemainingSeconds(Math.max(0,Math.floor((groupExpiresAt-Date.now())/1000)))
      setSelectedPackage(current=>current||summary.packages?.[0]?.id||'')
    } catch(requestError){setError(requestError.message)}
    finally{setLoading(false)}
  },[])
  useEffect(()=>{load()},[load])
  useEffect(()=>{const timer=setInterval(()=>{setRemainingSeconds(value=>Math.max(0,value-1));setGroupRemainingSeconds(value=>Math.max(0,value-1))},1000);return()=>clearInterval(timer)},[])
  useEffect(()=>{
    if(!purchaseId||purchaseStatus!=='pending')return undefined
    let active=true
    const timer=setInterval(async()=>{
      try {
        const status=await api(`/api/billing/purchases/${purchaseId}`)
        if(!active)return
        setPurchase(status)
        if(status.payment_status==='successful') {setPaymentOverlay({state:'success',purchase:status});await load()}
        if(status.payment_status==='failed')setPaymentOverlay({state:'failed',purchase:status})
      } catch(requestError){if(active)setError(requestError.message)}
    },4000)
    return()=>{active=false;clearInterval(timer)}
  },[purchaseId,purchaseStatus,load])

  const openPurchaseView = type => {
    setError('')
    setNotice('')
    setPurchaseView(type)
    if(type==='unlimited') setSelectedPackage(data?.packages?.[0]?.id || '')
    if(type==='group_unlimited') setSelectedPackage(data?.group_extraction_packages?.[0]?.id || '')
  }

  const rateTokens=Number(data?.pricing?.rate_tokens||20)
  const rateAmount=Number(data?.pricing?.rate_amount||5)
  const tokenPreview=Math.floor((Number(amount)||0)*rateTokens/rateAmount)
  const pay=async(type)=>{
    setError('');setNotice('')
    const normalized=phoneDigits(phone)
    if(!/^254[17]\d{8}$/.test(normalized))return setError('Enter the paying M-Pesa number starting with 254, e.g. 254712345678.')
    if(type==='tokens'&&(!Number.isInteger(Number(amount))||Number(amount)<1||tokenPreview<1))return setError('Enter a whole-number amount that buys at least one token.')
    setConfirmPurchase(type)
  }
  const startPayment=async(type)=>{
    setConfirmPurchase('')
    setBusy(true)
    try {
      const result=await api('/api/billing/stk-push',{method:'POST',body:JSON.stringify({purchase_type:type,phone,amount:['tokens','group_tokens'].includes(type)?Number(amount):undefined,package_id:['unlimited','group_unlimited'].includes(type)?selectedPackage:undefined})})
      setPurchase({id:result.purchase_id,purchase_type:type,payment_status:'pending',amount:result.amount,tokens_credited:result.tokens,days_credited:result.days,result_description:result.message})
      setPaymentOverlay({state:'pending',purchase:{...result,purchase_type:type}})
      await load()
    }catch(requestError){setError(requestError.message)}finally{setBusy(false)}
  }
  const redeemCode=async(event)=>{
    event.preventDefault();setError('');setNotice('');setBusy(true)
    try{const result=await api('/api/billing/redeem',{method:'POST',body:JSON.stringify({code:redeem})});setRedeem('');setRedeemOverlay(result);await load()}
    catch(requestError){setError(requestError.message)}finally{setBusy(false)}
  }
  const history=data?.purchase_history||[]
  if(loading&&!data)return <Spinner label="Loading wallet..." />
  if(!data)return <>
    <div className="page-heading"><div><span className="eyebrow">Tokens & access</span><h1>Wallet</h1></div></div>
    <div className="card page-error"><span>{error||'Wallet information is unavailable.'}</span><button className="btn btn-secondary btn-small" onClick={load}>Try again</button></div>
  </>
  return <>
    <div className="page-heading"><div><span className="eyebrow">Tokens & access</span><h1>Wallet</h1><p>Buy messaging tokens, extend unlimited access, or redeem a code.</p></div><button className="btn btn-secondary" onClick={load}><RefreshCw size={16}/>Refresh</button></div>
    <div className="wallet-summary-grid"><button type="button" className="card wallet-balance-card wallet-balance-button" onClick={()=>openPurchaseView('tokens')} aria-expanded={purchaseView==='tokens'}><div className="wallet-icon"><Coins size={22}/></div><span>Messaging tokens · click to top up</span><strong>{data?.token_balance??0}</strong><small>Used only for Status, Groups and Contacts campaigns.</small></button><button type="button" className={`card wallet-balance-card wallet-balance-button ${remainingSeconds>0?'unlimited-active':''}`} onClick={()=>openPurchaseView('unlimited')} aria-expanded={purchaseView==='unlimited'}><div className="wallet-icon"><Clock3 size={22}/></div><span>Unlimited messaging · click to extend</span><strong className="wallet-countdown">{remainingSeconds>0?formatRemaining(remainingSeconds):'Not active'}</strong><small>{data?.unlimited_expires_at&&remainingSeconds>0?`Expires ${new Date(data.unlimited_expires_at).toLocaleString()}`:'Messaging-only pass. Additional time stacks.'}</small></button><button type="button" className="card wallet-balance-card wallet-balance-button" onClick={()=>openPurchaseView('group_tokens')} aria-expanded={purchaseView==='group_tokens'}><div className="wallet-icon"><Users size={22}/></div><span>Group-extraction tokens · click to top up</span><strong>{data?.group_extract_token_balance??0}</strong><small>Used only to extract contacts from WhatsApp groups.</small></button><button type="button" className={`card wallet-balance-card wallet-balance-button ${data?.group_extract_unlimited_remaining?.active?'unlimited-active':''}`} onClick={()=>openPurchaseView('group_unlimited')} aria-expanded={purchaseView==='group_unlimited'}><div className="wallet-icon"><Clock3 size={22}/></div><span>Unlimited group extraction · click to extend</span><strong className="wallet-countdown">{data?.group_extract_unlimited_remaining?.active&&groupRemainingSeconds>0?formatRemaining(groupRemainingSeconds):'Not active'}</strong><small>Extraction-only pass; never covers messaging campaigns.</small></button></div>
    {purchase?.payment_status==='pending'&&!paymentOverlay&&<div className="card payment-pending"><ShieldCheck size={19}/><div><strong>Waiting for M-Pesa confirmation</strong><span>Complete the PIN prompt; the wallet balance is not credited until confirmation.</span></div><button className="btn btn-secondary btn-small" onClick={()=>setPaymentOverlay({state:'pending',purchase})}>Show status</button></div>}
    {purchaseView&&<div className="wallet-purchase-reveal"><div className="purchase-reveal-heading"><div><span className="eyebrow">Purchase</span><h2>{purchaseView==='tokens'?'Buy messaging tokens':purchaseView==='group_tokens'?'Buy group-extraction tokens':purchaseView==='unlimited'?'Extend unlimited messaging':'Extend group-extraction pass'}</h2></div><button className="icon-button" onClick={()=>setPurchaseView('')} aria-label="Close purchase view"><X size={18}/></button></div><div className="wallet-purchase-grid">
      {['tokens','group_tokens'].includes(purchaseView)&&<section className="card wallet-purchase-card"><div className="billing-section-heading"><div className="wallet-icon"><Coins size={20}/></div><div><h2>{purchaseView==='tokens'?'Buy messaging tokens':'Buy group-extraction tokens'}</h2><p>Rate: {rateTokens} tokens per KES {rateAmount.toLocaleString()}</p></div></div><label className="wallet-field">Amount to pay (KES)<input type="number" min="1" step="1" value={amount} onChange={event=>setAmount(event.target.value)} placeholder="Amount in KES" /></label><div className="token-preview"><span>You will receive</span><strong>{tokenPreview.toLocaleString()} tokens</strong></div><label className="wallet-field">Paying M-Pesa number<input type="tel" value={phone} onChange={event=>setPhone(phoneDigits(event.target.value))} placeholder="254712345678" inputMode="numeric" autoComplete="tel" /></label><button className="btn btn-primary btn-wide" disabled={busy||tokenPreview<1} onClick={()=>pay(purchaseView)}>{busy?'Starting payment…':'Buy with M-Pesa'}</button></section>}
      {['unlimited','group_unlimited'].includes(purchaseView)&&<section className="card wallet-purchase-card"><div className="billing-section-heading"><div className="wallet-icon"><Clock3 size={20}/></div><div><h2>{purchaseView==='unlimited'?'Unlimited messaging plans':'Unlimited group-extraction passes'}</h2><p>Time stacks from the later of now or the existing expiry.</p></div></div><label className="wallet-field">Select a plan<select value={selectedPackage} onChange={event=>setSelectedPackage(event.target.value)}>{(purchaseView==='unlimited'?(data?.packages||[]):(data?.group_extraction_packages||[])).map(plan=><option key={plan.id} value={plan.id}>{plan.days} day{plan.days===1?'':'s'} · KES {Number(plan.price).toLocaleString()}</option>)}</select></label><label className="wallet-field">Paying M-Pesa number<input type="tel" value={phone} onChange={event=>setPhone(phoneDigits(event.target.value))} placeholder="254712345678" inputMode="numeric" autoComplete="tel" /></label><button className="btn btn-primary btn-wide" disabled={busy||!selectedPackage} onClick={()=>pay(purchaseView)}>{busy?'Starting payment…':'Buy pass with M-Pesa'}</button></section>}
    </div></div>}
    <form className="card redeem-panel" onSubmit={redeemCode}><div className="billing-section-heading"><div className="wallet-icon"><Gift size={20}/></div><div><h2>Redeem a code</h2><p>Tokens add to your balance; unlimited days extend your current access.</p></div></div><div className="redeem-input-row"><input value={redeem} maxLength={6} onChange={event=>setRedeem(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6))} placeholder="4–6 character code" autoComplete="off"/><button className="btn btn-secondary" disabled={busy||redeem.length<4}>{busy?'Redeeming…':'Redeem code'}</button></div></form>
    <section className="card wallet-history"><div className="billing-section-heading"><div className="wallet-icon"><Wallet size={20}/></div><div><h2>Purchase history</h2><p>Payment confirmations and redeemed rewards.</p></div></div><div className="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Details</th><th>Amount paid</th><th>M-Pesa receipt</th><th>Paying phone</th><th>Status</th></tr></thead><tbody>{history.map(row=><tr key={`${row.type}-${row.id}`}><td>{new Date(row.created_at).toLocaleString()}</td><td>{({tokens:'Messaging tokens',unlimited:'Unlimited messaging',group_tokens:'Extraction tokens',group_unlimited:'Extraction pass',redeem:'Redeem code'})[row.type]||row.type}</td><td>{row.type==='tokens'||row.type==='group_tokens'?`${row.tokens_credited||0} tokens`:row.type==='unlimited'||row.type==='group_unlimited'?`${row.days_credited||0} days`:`${row.tokens_credited||row.group_token_amount?`${row.tokens_credited||row.group_token_amount} tokens`:`${row.days_credited||row.days||row.group_days} days`} · ${row.code}`}</td><td>{row.type==='redeem'?'—':`KES ${Number(row.amount_paid||0).toLocaleString()}`}</td><td>{row.mpesa_receipt_number||'—'}</td><td>{row.paying_phone||'—'}</td><td><span className={`payment-status ${row.status}`}>{row.status}</span></td></tr>)}</tbody></table>{!history.length&&<div className="wallet-empty">Purchases and redeemed codes will appear here.</div>}</div></section>
    <section className="card wallet-history"><div className="billing-section-heading"><div className="wallet-icon"><Coins size={20}/></div><div><h2>Token activity</h2><p>Credits and per-target campaign deductions.</p></div></div><div className="table-wrap"><table><thead><tr><th>Date</th><th>Activity</th><th>Change</th><th>Balance after</th><th>Details</th></tr></thead><tbody>{(data?.token_history||[]).map(row=><tr key={row.id}><td>{new Date(row.created_at).toLocaleString()}</td><td>{row.transaction_type.replaceAll('_',' ')}</td><td className={row.amount<0?'token-negative':'token-positive'}>{row.amount>0?'+':''}{row.amount}</td><td>{row.balance_after}</td><td>{row.description||'—'}</td></tr>)}</tbody></table>{!data?.token_history?.length&&<div className="wallet-empty">Token activity will appear here.</div>}</div></section>
    <section className="card wallet-history"><div className="billing-section-heading"><div className="wallet-icon"><Clock3 size={20}/></div><div><h2>Unlimited access activity</h2><p>Every paid, redeemed, or admin-granted extension is listed with its source.</p></div></div><div className="table-wrap"><table><thead><tr><th>Date</th><th>Source</th><th>Days added</th><th>Access expires</th><th>Details</th></tr></thead><tbody>{(data?.unlimited_history||[]).map(row=><tr key={row.id}><td>{new Date(row.created_at).toLocaleString()}</td><td>{row.transaction_type.replaceAll('_',' ')}</td><td className={row.days_delta>0?'token-positive':'token-negative'}>{row.days_delta>0?'+':''}{row.days_delta}</td><td>{row.expires_at_after?new Date(row.expires_at_after).toLocaleString():'Cleared'}</td><td>{row.description||'—'}</td></tr>)}</tbody></table>{!data?.unlimited_history?.length&&<div className="wallet-empty">Unlimited plan changes will appear here.</div>}</div></section>
    {confirmPurchase&&<div className="wallet-overlay" role="dialog" aria-modal="true"><div className="wallet-overlay-card wallet-overlay-enter"><button className="wallet-overlay-close" onClick={()=>setConfirmPurchase('')} aria-label="Cancel payment"><X size={18}/></button><div className="wallet-overlay-icon"><ShieldCheck size={25}/></div><span className="eyebrow">Confirm M-Pesa prompt</span><h2>Ready to pay?</h2><p>We will send an STK PIN prompt to <strong>{phone}</strong>. No tokens or days are credited until M-Pesa confirms the payment.</p><div className="wallet-overlay-actions"><button className="btn btn-secondary" onClick={()=>setConfirmPurchase('')}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={()=>startPayment(confirmPurchase)}>Send PIN prompt</button></div></div></div>}
    {paymentOverlay&&<div className="wallet-overlay" role="dialog" aria-modal="true"><div className="wallet-overlay-card wallet-overlay-enter"><button className="wallet-overlay-close" onClick={()=>setPaymentOverlay(null)} aria-label="Close payment status"><X size={18}/></button>{paymentOverlay.state==='pending'?<><div className="wallet-overlay-icon pending"><LoaderCircle size={27} className="wallet-spin"/></div><span className="eyebrow">M-Pesa payment</span><h2>Prompt sent — waiting for PIN</h2><p>Approve the payment request on your phone by entering your M-Pesa PIN. Keep this page open; your balance changes only after confirmation.</p><div className="payment-status-line"><i/>Waiting for Daraja confirmation</div><button className="btn btn-secondary btn-wide" onClick={()=>load()}>Check balance</button></>:paymentOverlay.state==='success'?<><div className="wallet-overlay-icon success"><BadgeCheck size={28}/></div><span className="eyebrow">Payment confirmed</span><h2>Purchase successful</h2><p className="wallet-success-amount">{['tokens','group_tokens'].includes(paymentOverlay.purchase?.purchase_type)?`+${paymentOverlay.purchase.tokens_credited||paymentOverlay.purchase.tokens||0} ${paymentOverlay.purchase.purchase_type==='tokens'?'messaging':'group-extraction'} tokens`:`Extended ${paymentOverlay.purchase.purchase_type==='group_unlimited'?'group-extraction pass':'messaging access'} by +${paymentOverlay.purchase.days_credited||paymentOverlay.purchase.days||0} ${(paymentOverlay.purchase.days_credited||paymentOverlay.purchase.days)===1?'day':'days'}`}</p><p>Your updated balance is ready. Receipt: <strong>{paymentOverlay.purchase?.mpesa_receipt_number||'confirmed'}</strong></p><button className="btn btn-primary btn-wide" onClick={()=>{setPaymentOverlay(null);setPurchase(null);setPurchaseView('')}}>Continue</button></>:<><div className="wallet-overlay-icon failed"><X size={25}/></div><span className="eyebrow">Payment not completed</span><h2>M-Pesa payment failed</h2><p>{paymentOverlay.purchase?.result_description||'No payment was confirmed. Nothing was added to your balance.'}</p><button className="btn btn-secondary btn-wide" onClick={()=>setPaymentOverlay(null)}>Close</button></>}</div></div>}
    {redeemOverlay&&<div className="wallet-overlay" role="dialog" aria-modal="true"><div className="wallet-overlay-card wallet-overlay-enter"><div className="wallet-overlay-icon success"><Gift size={26}/></div><span className="eyebrow">Redeem complete</span><h2>You have successfully redeemed this</h2><p className="wallet-success-amount">{['tokens','group_tokens'].includes(redeemOverlay.reward_type)?`+${redeemOverlay.tokens_added||redeemOverlay.group_tokens_added} tokens`:`Extended by +${redeemOverlay.days_added||redeemOverlay.group_days_added} ${((redeemOverlay.days_added||redeemOverlay.group_days_added)===1)?'day':'days'}`}</p><div className="redeem-balance-result"><span>Messaging token balance</span><strong>{redeemOverlay.token_balance}</strong><span>Group-extraction token balance</span><strong>{redeemOverlay.group_extract_token_balance}</strong>{redeemOverlay.unlimited_expires_at&&<><span>Unlimited messaging until</span><strong>{new Date(redeemOverlay.unlimited_expires_at).toLocaleString()}</strong></>}{redeemOverlay.group_extract_unlimited_expires_at&&<><span>Unlimited group extraction until</span><strong>{new Date(redeemOverlay.group_extract_unlimited_expires_at).toLocaleString()}</strong></>}</div><button className="btn btn-primary btn-wide" onClick={()=>setRedeemOverlay(null)}>Done</button></div></div>}
    <Toast message={error} onClose={()=>setError('')}/><Toast message={notice} tone="success" onClose={()=>setNotice('')}/>
  </>
}

import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { Modal, Spinner, Toast } from '../components/UI'
import { CheckCircle2, Copy, Link2, QrCode, RefreshCw, Smartphone, WifiOff } from 'lucide-react'

const cleanPhone = (value) => String(value || '').replace(/\D/g, '')
const displayCode = (value) => value?.length === 8 ? `${value.slice(0, 4)}-${value.slice(4)}` : value || ''

export default function WhatsAppLinkPage() {
  const [status, setStatus] = useState({ connection_status: 'disconnected' })
  const [phone, setPhone] = useState('')
  const [pairingCode, setPairingCode] = useState('')
  const [qr, setQr] = useState('')
  const [mode, setMode] = useState('pairing')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const [qrSeconds, setQrSeconds] = useState(0)
  const [pairingSeconds, setPairingSeconds] = useState(0)

  const refresh = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true)
    try {
      const current = await api('/api/client/whatsapp/status')
      setStatus(currentStatus=>{
        if(current.qr_text!==currentStatus.qr_text) setQr(current.qrDataUrl||'')
        else if(!current.qr_text) setQr('')
        return current
      })
      if (current.pairing_code) setPairingCode(current.pairing_code)
      else setPairingCode('')
      if (current.qrDataUrl) setQr(current.qrDataUrl)
      else if (!current.qr_text) setQr('')
    } catch (requestError) {
      if (!quiet) setError(requestError.message)
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let mounted = true
    Promise.all([api('/api/client/profile'), api('/api/client/whatsapp/status')])
      .then(([profile, current]) => {
        if (!mounted) return
        setPhone(profile.whatsapp_phone || '')
        setStatus(current)
        setPairingCode(current.pairing_code || '')
        if (current.qr_text) setQr(current.qrDataUrl || '')
      })
      .catch(requestError => { if (mounted) setError(requestError.message) })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (!['pairing_pending', 'qr_pending'].includes(status.connection_status)) return undefined
    const timer = setInterval(() => refresh({ quiet: true }), status.connection_status === 'pairing_pending' ? 3500 : 10000)
    return () => clearInterval(timer)
  }, [status.connection_status, refresh])

  useEffect(() => {
    const timer = setInterval(() => {
      if (status.connection_status === 'qr_pending' && status.qr_generated_at) {
        const remaining = Math.max(0, Math.ceil((new Date(status.qr_generated_at).getTime() + 60_000 - Date.now()) / 1000))
        setQrSeconds(remaining)
        if (remaining === 0) { setQr(''); setStatus(current => ({ ...current, connection_status: 'qr_expired', qr_text: null })) }
      } else {
        setQrSeconds(0)
      }
      if (status.connection_status === 'pairing_pending' && status.pairing_code_expires_at) {
        setPairingSeconds(Math.max(0, Math.ceil((new Date(status.pairing_code_expires_at).getTime() - Date.now()) / 1000)))
      } else {
        setPairingSeconds(0)
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [status.connection_status, status.qr_generated_at, status.pairing_code_expires_at])

  const generatePairingCode = async () => {
    const normalized = cleanPhone(phone)
    if (!/^\d{7,15}$/.test(normalized)) {
      setError('Enter your international WhatsApp number without + or spaces, for example 254712345678.')
      return
    }
    setBusy(true); setError(''); setNotice(''); setPairingCode('')
    try {
      const result = await api('/api/client/whatsapp/pairing-code', {
        method: 'POST',
        body: JSON.stringify({ whatsapp_phone: normalized }),
      })
      setPairingCode(result.pairing_code)
      setStatus(current => ({ ...current, connection_status: result.connection_status, pairing_code: result.pairing_code, pairing_code_expires_at: result.expires_at }))
      setNotice('Enter this code on your phone before it expires.')
    } catch (requestError) {
      setError(requestError.message)
      await refresh({ quiet: true })
    } finally {
      setBusy(false)
    }
  }

  const generateQr = async () => {
    setBusy(true); setError(''); setNotice(''); setMode('qr')
    try {
      const result = await api('/api/client/whatsapp/connect', { method: 'POST' })
      setStatus(result)
      if (result.qr_text && result.qrDataUrl) setQr(result.qrDataUrl)
      else setNotice('Preparing a fresh QR code. It will appear here shortly.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setBusy(true); setError('')
    try {
      await api('/api/client/whatsapp/disconnect', { method: 'POST' })
      setConfirmDisconnect(false); setPairingCode(''); setQr('')
      await refresh({ quiet: true })
      setNotice('Device disconnected. You can link again with a new pairing code.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  const tryAgain = async () => {
    setError('')
    setNotice('')
    setPairingCode('')
    setQr('')
    if (mode === 'qr') await generateQr()
    else await generatePairingCode()
  }

  const connected = status.connection_status === 'connected'
  const codeExpired = status.connection_status === 'pairing_expired'
  const qrExpired = status.connection_status === 'qr_expired'
  const connectionFailed = status.connection_status === 'connection_failed'
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(pairingCode); setNotice('Pairing code copied.') }
    catch { setNotice('Select and copy the code manually.') }
  }

  return <>
    <div className="page-heading">
      <div><span className="eyebrow">Device setup</span><h1>Link WhatsApp</h1></div>
      <div className="link-heading-actions">{connected&&<button className="btn btn-danger btn-small" onClick={()=>setConfirmDisconnect(true)}>Disconnect</button>}</div>
    </div>
    {loading ? <Spinner label="Checking WhatsApp status..." /> : <div className="phone-link-layout">
      <section className="card phone-link-card">
        <div className="phone-link-intro"><div className="phone-link-icon"><Smartphone size={22}/></div><div><h2>Link with your phone number</h2><p>Pairing code is the recommended option. Keep WhatsApp open on your phone while linking.</p></div></div>
        <div className="link-tabs"><button className={mode==='pairing'?'active':''} onClick={()=>setMode('pairing')}><Smartphone size={16}/>Phone number</button><button className={mode==='qr'?'active':''} onClick={()=>{setMode('qr');if(!qr)generateQr()}}><QrCode size={16}/>QR code alternative</button></div>
        {connected ? <div className="connected-state"><CheckCircle2 size={54}/><h3>WhatsApp is connected</h3><p>Your linked device is ready for scheduled posts.</p></div> : mode==='pairing' ? <div className="pairing-panel">
          <label className="phone-number-field">WhatsApp phone number<span>International format, digits only (example: 254712345678)</span><input value={phone} onChange={event=>setPhone(event.target.value.replace(/[^0-9]/g,''))} inputMode="numeric" autoComplete="tel" placeholder="254712345678"/></label>
          {pairingCode ? <div className="pairing-code-panel"><span className="eyebrow">Enter this code on your phone</span><div className="large-pairing-code">{displayCode(pairingCode)}<button type="button" className="icon-button" onClick={copyCode} aria-label="Copy pairing code"><Copy size={18}/></button></div><p>{codeExpired?'This code expired. Request a new one.':pairingSeconds>0?`Code expires in ${pairingSeconds} seconds. If it expires, request a new code.`:'Code expires shortly. If it expires, request a new code.'}</p></div> : <div className="pairing-empty"><Link2 size={24}/><span>Generate a one-time 8-character pairing code.</span></div>}
          <button className="btn btn-primary btn-wide pairing-action" onClick={generatePairingCode} disabled={busy}>{busy?'Requesting code...':pairingCode||codeExpired?'New Code':'Generate Pairing Code'}</button>
          <div className="phone-steps"><strong>On your phone</strong><ol><li>Open WhatsApp and tap <b>⋮</b> (Android) or <b>Settings</b> (iPhone).</li><li>Choose <b>Linked devices</b>, then <b>Link a device</b>.</li><li>Tap <b>Link with phone number instead</b>.</li><li>Enter the code shown above.</li></ol></div>
          {status.connection_status==='pairing_pending'&&<div className="waiting-status"><span className="pulse-dot"/>Waiting for code entry...<button type="button" onClick={()=>refresh({quiet:true})}><RefreshCw size={14}/>Check status</button></div>}
        </div> : <div className="qr-panel"><p>Scan with WhatsApp → Linked devices → Link a device. Pairing code is recommended if scanning fails.</p>{qr?<><img className="qr-code" src={qr} alt="WhatsApp linking QR code"/><div className="qr-countdown">{qrSeconds>0?`QR expires in ${qrSeconds} seconds`:'Waiting for a fresh QR code...'}</div></>:<div className="qr-placeholder"><QrCode size={34}/><span>{qrExpired?'QR code expired':'Preparing QR code...'}</span></div>}<button className="btn btn-secondary btn-wide" onClick={generateQr} disabled={busy}><RefreshCw size={16}/>Refresh QR</button><button className="text-button" onClick={()=>setMode('pairing')}>Use phone number instead</button></div>}
      </section>
      <aside className="card link-help-card"><div className="help-icon"><WifiOff size={20}/></div><h3>Having trouble connecting?</h3><ul><li>Use an up-to-date WhatsApp app on your phone.</li><li>Make sure the server and phone both have stable internet.</li><li>Request a fresh code if the previous one expired.</li><li>Only link to a WhatsApp account you control.</li></ul></aside>
    </div>}
    <Toast message={error} onClose={()=>setError('')}/><Toast message={notice} tone="success" onClose={()=>setNotice('')}/>
    <Modal open={confirmDisconnect} title="Disconnect WhatsApp?" message="Scheduled campaign deliveries will fail until you link a device again." confirmLabel="Disconnect" onConfirm={disconnect} onClose={()=>setConfirmDisconnect(false)} loading={busy}/>
    {(connectionFailed || qrExpired || codeExpired) && <div className="link-error-state"><strong>{status.last_connection_error || (qrExpired ? 'The QR code expired.' : codeExpired ? 'The pairing code expired.' : 'WhatsApp linking failed.')}</strong><button type="button" className="btn btn-secondary btn-small" onClick={tryAgain} disabled={busy}>Try Again</button></div>}
  </>
}

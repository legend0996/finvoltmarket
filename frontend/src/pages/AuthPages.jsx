import { useState } from 'react'
import { Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../AuthContext'
import { Toast } from '../components/UI'
import { api } from '../api'

const passwordChecks = (value) => ({
  upper: (value.match(/[A-Z]/g) || []).length >= 2,
  lower: /[a-z]/.test(value),
  digits: (() => { const n=(value.match(/[0-9]/g)||[]).length; return n>=2 && n<=5 })(),
  special: /[!@#$%^&*(),.?":{}|<>_-]/.test(value),
})

export function LoginPage() {
  const { login } = useAuth(); const navigate=useNavigate()
  const [form,setForm]=useState({identity:'',password:''}); const [show,setShow]=useState(false); const [error,setError]=useState(''); const [loading,setLoading]=useState(false)
  const submit=async(e)=>{e.preventDefault();setLoading(true);setError('');try{const payload=form.identity.includes('@')?{email:form.identity,password:form.password}:{username:form.identity,password:form.password};const user=await login(payload);navigate(user.role==='admin'?'/admin':'/app',{replace:true})}catch(e){setError(e.fields?Object.values(e.fields).join(' '):e.message)}finally{setLoading(false)}}
  return <AuthShell title="Welcome back" subtitle="Sign in to manage your WhatsApp campaigns"><form className="auth-form" onSubmit={submit}><label>Email or username<div className="input-icon"><UserRound size={18}/><input value={form.identity} onChange={e=>setForm({...form,identity:e.target.value})} placeholder="you@example.com" required/></div></label><label>Password<div className="input-icon"><LockKeyhole size={18}/><input type={show?'text':'password'} value={form.password} onChange={e=>setForm({...form,password:e.target.value})} placeholder="Enter password" required/><button type="button" onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label><button className="btn btn-primary btn-wide" disabled={loading}>{loading?'Signing in...':'Sign in'}</button></form><p className="auth-switch">New to Finvolt? <Link to="/register">Create an account</Link></p><p className="auth-switch"><Link to="/forgot-password">Forgot password?</Link></p><Toast message={error} onClose={()=>setError('')}/></AuthShell>
}

export function RegisterPage() {
  const { register }=useAuth(); const navigate=useNavigate()
  const [form,setForm]=useState({username:'',email:'',whatsapp_phone:'',password:'',confirm_password:''}); const [show,setShow]=useState({password:false,confirm:false}); const [error,setError]=useState(''); const [loading,setLoading]=useState(false)
  const checks=passwordChecks(form.password); const digits=(form.password.match(/[0-9]/g)||[]).length
  const submit=async(e)=>{e.preventDefault();setError('');if(form.password!==form.confirm_password)return setError('Passwords do not match');if(!Object.values(checks).every(Boolean))return setError('Password does not meet all strength requirements');setLoading(true);try{const user=await register(form);navigate(user.role==='admin'?'/admin':'/app',{replace:true})}catch(e){const message=e.fields?Object.entries(e.fields).map(([k,v])=>`${k}: ${v}`).join(' • '):e.message;setError(message)}finally{setLoading(false)}}
  return <AuthShell title="Create your account" subtitle="Set up your Finvolt workspace"><form className="auth-form" onSubmit={submit}>
    <div className="form-grid"><label>Username<input value={form.username} onChange={e=>setForm({...form,username:e.target.value.trimStart()})} placeholder="FinvoltUser" required/></label><label>Email<input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} placeholder="you@example.com" required/></label></div>
    <label>WhatsApp phone<span className="field-help">International format only, without + or spaces. Example: 254712345678</span><input value={form.whatsapp_phone} onChange={e=>setForm({...form,whatsapp_phone:e.target.value.replace(/[^0-9]/g,'')})} inputMode="numeric" placeholder="254712345678" required/></label>
    <label>Password<div className="input-icon"><LockKeyhole size={18}/><input type={show.password?'text':'password'} value={form.password} onChange={e=>setForm({...form,password:e.target.value})} required/><button type="button" onClick={()=>setShow({...show,password:!show.password})}>{show.password?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>
    <label>Confirm password<div className="input-icon"><LockKeyhole size={18}/><input type={show.confirm?'text':'password'} value={form.confirm_password} onChange={e=>setForm({...form,confirm_password:e.target.value})} required/><button type="button" onClick={()=>setShow({...show,confirm:!show.confirm})}>{show.confirm?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>
    {form.password&&<div className="password-checks"><span className={checks.upper?'ok':''}>{checks.upper?'✓':'○'} 2 uppercase letters</span><span className={checks.lower?'ok':''}>{checks.lower?'✓':'○'} 1 lowercase letter</span><span className={checks.digits?'ok':''}>{checks.digits?'✓':'○'} 2–5 digits ({digits})</span><span className={checks.special?'ok':''}>{checks.special?'✓':'○'} 1 special character</span></div>}
    <button className="btn btn-primary btn-wide" disabled={loading}>{loading?'Creating account...':'Create account'}</button>
  </form><p className="auth-switch">Already have an account? <Link to="/login">Sign in</Link></p><Toast message={error} onClose={()=>setError('')}/></AuthShell>
}

export function ForgotPasswordPage(){const [step,setStep]=useState(1);const [email,setEmail]=useState('');const [code,setCode]=useState('');const [password,setPassword]=useState('');const [confirm,setConfirm]=useState('');const [error,setError]=useState('');const [message,setMessage]=useState('');const [loading,setLoading]=useState(false)
 const request=async(e)=>{e.preventDefault();setLoading(true);setError('');try{const r=await api('/api/auth/forgot-password',{method:'POST',body:JSON.stringify({email})});setMessage(r.message||'Reset code sent');setStep(2)}catch(e){setError(e.message)}finally{setLoading(false)}}
 const reset=async(e)=>{e.preventDefault();setError('');if(password!==confirm)return setError('Passwords do not match');setLoading(true);try{const r=await api('/api/auth/reset-password',{method:'POST',body:JSON.stringify({email,code:code.toUpperCase(),new_password:password,confirm_password:confirm})});setMessage(r.message||'Password reset successfully');setStep(3)}catch(e){setError(e.message)}finally{setLoading(false)}}
 return <AuthShell title="Reset password" subtitle="Use the 6-letter code sent to your email">{step===1&&<form className="auth-form" onSubmit={request}><label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><button className="btn btn-primary btn-wide" disabled={loading}>{loading?'Sending...':'Send reset code'}</button></form>}{step===2&&<form className="auth-form" onSubmit={reset}><label>Reset code<input value={code} maxLength="6" onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g,''))} placeholder="KXMPTQ" required/></label><label>New password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required/></label><label>Confirm password<input type="password" value={confirm} onChange={e=>setConfirm(e.target.value)} required/></label><button className="btn btn-primary btn-wide" disabled={loading}>{loading?'Resetting...':'Reset password'}</button></form>}{step===3&&<><p className="success-message">Password reset successfully.</p><Link className="btn btn-primary btn-wide" to="/login">Return to login</Link></>}<p className="auth-switch"><Link to="/login">Back to login</Link></p><Toast message={error} onClose={()=>setError('')}/></AuthShell>
}

function AuthShell({title,subtitle,children}) {return <div className="auth-layout"><section className="auth-brand"><div className="brand brand-large"><div className="brand-mark">F</div><div><strong>Finvolt</strong><span>Marketplace</span></div></div><div className="auth-hero"><h1>Schedule once.<br/><em>Reach everywhere.</em></h1><p>Manage WhatsApp campaigns, delivery groups, and status posts from one workspace.</p></div></section><section className="auth-card-wrap"><div className="auth-card"><h2>{title}</h2><p>{subtitle}</p>{children}</div></section></div>}

import { useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Eye,
  EyeOff,
  MessageCircle,
  UsersRound,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../AuthContext'
import { Toast } from '../components/UI'
import { api } from '../api'

const passwordChecks = (value) => ({
  upper: (value.match(/[A-Z]/g) || []).length >= 2,
  lower: /[a-z]/.test(value),
  digits: (() => {
    const count = (value.match(/[0-9]/g) || []).length
    return count >= 2 && count <= 5
  })(),
  special: /[!@#$%^&*(),.?":{}|<>_-]/.test(value),
})

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ identity: '', password: '' })
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      const payload = form.identity.includes('@')
        ? { email: form.identity, password: form.password }
        : { username: form.identity, password: form.password }
      const user = await login(payload)
      navigate(user.role === 'admin' ? '/admin' : '/app', { replace: true })
    } catch (requestError) {
      setError(requestError.fields ? Object.values(requestError.fields).join(' ') : requestError.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to manage your campaigns, audience, and delivery schedule."
    >
      <form className="auth-form" onSubmit={submit}>
        <label className="auth-field">
          <span className="auth-label">Email or username</span>
          <input
            className="auth-input"
            value={form.identity}
            onChange={(event) => setForm({ ...form, identity: event.target.value })}
            placeholder="you@example.com"
            autoComplete="username"
            required
          />
        </label>
        <label className="auth-field">
          <span className="auth-label-row">
            <span className="auth-label">Password</span>
            <Link className="auth-forgot" to="/forgot-password">Forgot password?</Link>
          </span>
          <span className="auth-password-row">
            <input
              className="auth-input"
              type={show ? 'text' : 'password'}
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
            <button
              className="auth-password-toggle"
              type="button"
              onClick={() => setShow(!show)}
              aria-label={show ? 'Hide password' : 'Show password'}
            >
              {show ? <EyeOff size={17} /> : <Eye size={17} />}
              <span>{show ? 'Hide' : 'Show'}</span>
            </button>
          </span>
        </label>
        <button className="btn btn-primary btn-wide auth-submit" disabled={loading}>
          <span>{loading ? 'Signing in...' : 'Sign in'}</span>
          {!loading && <ArrowRight size={18} />}
        </button>
      </form>
      <p className="auth-register">
        New to Finvolt? <Link to="/register">Create an account</Link>
      </p>
      <Toast message={error} onClose={() => setError('')} />
    </AuthShell>
  )
}

export function RegisterPage() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({
    username: '',
    email: '',
    whatsapp_phone: '',
    password: '',
    confirm_password: '',
  })
  const [show, setShow] = useState({ password: false, confirm: false })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const checks = passwordChecks(form.password)
  const digits = (form.password.match(/[0-9]/g) || []).length

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (form.password !== form.confirm_password) return setError('Passwords do not match')
    if (!Object.values(checks).every(Boolean)) return setError('Password does not meet all strength requirements')
    setLoading(true)
    try {
      const user = await register(form)
      navigate(user.role === 'admin' ? '/admin' : '/app', { replace: true })
    } catch (requestError) {
      const message = requestError.fields
        ? Object.entries(requestError.fields).map(([key, value]) => `${key}: ${value}`).join(' • ')
        : requestError.message
      setError(message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Set up a workspace for scheduled WhatsApp posts and reusable campaign assets."
    >
      <form className="auth-form" onSubmit={submit}>
        <div className="form-grid">
          <label className="auth-field">
            <span className="auth-label">Username</span>
            <input
              className="auth-input"
              value={form.username}
              onChange={(event) => setForm({ ...form, username: event.target.value.trimStart() })}
              placeholder="FinvoltUser"
              autoComplete="username"
              required
            />
          </label>
          <label className="auth-field">
            <span className="auth-label">Email</span>
            <input
              className="auth-input"
              type="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </label>
        </div>
        <label className="auth-field">
          <span className="auth-label">WhatsApp phone</span>
          <span className="field-help">International format only, without + or spaces. Example: 254712345678</span>
          <input
            className="auth-input"
            value={form.whatsapp_phone}
            onChange={(event) => setForm({
              ...form,
              whatsapp_phone: event.target.value.replace(/[^0-9]/g, ''),
            })}
            inputMode="numeric"
            autoComplete="tel"
            placeholder="254712345678"
            required
          />
        </label>
        <label className="auth-field">
          <span className="auth-label">Password</span>
          <span className="auth-password-row">
            <input
              className="auth-input"
              type={show.password ? 'text' : 'password'}
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              autoComplete="new-password"
              required
            />
            <button
              className="auth-password-toggle"
              type="button"
              onClick={() => setShow({ ...show, password: !show.password })}
              aria-label={show.password ? 'Hide password' : 'Show password'}
            >
              {show.password ? <EyeOff size={17} /> : <Eye size={17} />}
              <span>{show.password ? 'Hide' : 'Show'}</span>
            </button>
          </span>
        </label>
        <label className="auth-field">
          <span className="auth-label">Confirm password</span>
          <span className="auth-password-row">
            <input
              className="auth-input"
              type={show.confirm ? 'text' : 'password'}
              value={form.confirm_password}
              onChange={(event) => setForm({ ...form, confirm_password: event.target.value })}
              autoComplete="new-password"
              required
            />
            <button
              className="auth-password-toggle"
              type="button"
              onClick={() => setShow({ ...show, confirm: !show.confirm })}
              aria-label={show.confirm ? 'Hide confirmation' : 'Show confirmation'}
            >
              {show.confirm ? <EyeOff size={17} /> : <Eye size={17} />}
              <span>{show.confirm ? 'Hide' : 'Show'}</span>
            </button>
          </span>
        </label>
        {form.password && (
          <div className="password-checks">
            <span className={checks.upper ? 'ok' : ''}>{checks.upper ? '✓' : '○'} 2 uppercase letters</span>
            <span className={checks.lower ? 'ok' : ''}>{checks.lower ? '✓' : '○'} 1 lowercase letter</span>
            <span className={checks.digits ? 'ok' : ''}>{checks.digits ? '✓' : '○'} 2–5 digits ({digits})</span>
            <span className={checks.special ? 'ok' : ''}>{checks.special ? '✓' : '○'} 1 special character</span>
          </div>
        )}
        <button className="btn btn-primary btn-wide auth-submit" disabled={loading}>
          {loading ? 'Creating account...' : 'Create account'}
        </button>
      </form>
      <p className="auth-register">
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
      <Toast message={error} onClose={() => setError('')} />
    </AuthShell>
  )
}

export function ForgotPasswordPage() {
  const [step, setStep] = useState(1)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  const request = async (event) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      const result = await api('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      })
      setMessage(result.message || 'Reset code sent')
      setStep(2)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }

  const reset = async (event) => {
    event.preventDefault()
    setError('')
    if (password !== confirm) return setError('Passwords do not match')
    setLoading(true)
    try {
      const result = await api('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email,
          code: code.toUpperCase(),
          new_password: password,
          confirm_password: confirm,
        }),
      })
      setMessage(result.message || 'Password reset successfully')
      setStep(3)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title="Reset password"
      subtitle="Use the six-letter code sent to your email to choose a new password."
    >
      {step === 1 && (
        <form className="auth-form" onSubmit={request}>
          <label className="auth-field">
            <span className="auth-label">Email</span>
            <input
              className="auth-input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </label>
          <button className="btn btn-primary btn-wide auth-submit" disabled={loading}>
            {loading ? 'Sending...' : 'Send reset code'}
          </button>
        </form>
      )}
      {step === 2 && (
        <form className="auth-form" onSubmit={reset}>
          <label className="auth-field">
            <span className="auth-label">Reset code</span>
            <input
              className="auth-input"
              value={code}
              maxLength={6}
              onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
              placeholder="KXMPTQ"
              required
            />
          </label>
          <label className="auth-field">
            <span className="auth-label">New password</span>
            <input
              className="auth-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              required
            />
          </label>
          <label className="auth-field">
            <span className="auth-label">Confirm password</span>
            <input
              className="auth-input"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              required
            />
          </label>
          <button className="btn btn-primary btn-wide auth-submit" disabled={loading}>
            {loading ? 'Resetting...' : 'Reset password'}
          </button>
        </form>
      )}
      {step === 3 && (
        <>
          <p className="success-message">{message || 'Password reset successfully.'}</p>
          <Link className="btn btn-primary btn-wide auth-submit auth-complete" to="/login">Return to login</Link>
        </>
      )}
      <p className="auth-register">
        <Link to="/login">Back to login</Link>
      </p>
      <Toast message={error} onClose={() => setError('')} />
    </AuthShell>
  )
}

function AuthShell({ title, subtitle, children }) {
  return (
    <div className="auth-layout">
      <section className="auth-panel">
        <div className="auth-panel-content">
          <div className="finvolt-brand">
            <span className="finvolt-mark" aria-hidden="true"><i /><i /></span>
            <span className="finvolt-wordmark">
              <strong>Finvolt</strong>
              <small>Marketplace</small>
            </span>
          </div>
          <div className="auth-hero">
            <h1>Your WhatsApp campaigns,<br />in one place.</h1>
            <p>Plan posts, reach the right people, and follow every delivery from one clear workspace.</p>
          </div>
          <AuthIllustration />
        </div>
      </section>
      <section className="auth-card-wrap">
        <div className="auth-card">
          <span className="auth-card-kicker">FINVOLT ACCOUNT</span>
          <h2>{title}</h2>
          <p className="auth-card-subtitle">{subtitle}</p>
          {children}
        </div>
      </section>
    </div>
  )
}

function AuthIllustration() {
  return (
    <div className="auth-illustration" aria-hidden="true">
      <div className="illus-window">
        <div className="illus-window-bar">
          <span /><span /><span />
        </div>
        <div className="illus-window-body">
          <div className="illus-rail">
            <i className="active"><BarChart3 size={15} /></i>
            <i><CalendarDays size={15} /></i>
            <i><UsersRound size={15} /></i>
            <i><MessageCircle size={15} /></i>
          </div>
          <div className="illus-canvas">
            <div className="illus-stat">
              <span>Campaign planning</span>
              <strong>Ready to review</strong>
              <small>Content · audience · timing</small>
            </div>
            <div className="illus-bars">
              <i style={{ height: '38%' }} />
              <i style={{ height: '62%' }} />
              <i style={{ height: '48%' }} />
              <i style={{ height: '82%' }} />
              <i style={{ height: '56%' }} />
              <i style={{ height: '70%' }} />
            </div>
            <div className="illus-activity">
              <span className="illus-activity-icon"><CheckCircle2 size={15} /></span>
              <span>
                <strong>Delivery tracking</strong>
                <small>Follow campaign progress</small>
              </span>
            </div>
          </div>
        </div>
      </div>
      <div className="illus-phone">
        <div className="illus-phone-notch" />
        <div className="illus-phone-bubble">
          <strong>Message preview</strong>
          <span>Your post appears here.</span>
        </div>
        <div className="illus-phone-time">WhatsApp preview</div>
      </div>
    </div>
  )
}

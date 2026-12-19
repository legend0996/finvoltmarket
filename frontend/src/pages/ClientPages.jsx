import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../AuthContext'
import { EmptyState, Spinner, StatusBadge, Toast } from '../components/UI'
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Image,
  Link2,
  Megaphone,
  Send,
  UsersRound,
  WifiOff,
} from 'lucide-react'

export function ClientOverview() {
  const { user } = useAuth()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setLoading(true)
    setError('')
    Promise.all([api('/api/client/whatsapp/status'), api('/api/client/campaigns')])
      .then(([wa, campaigns]) => setData({
        wa,
        campaigns: Array.isArray(campaigns) ? campaigns : [],
      }))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  if (loading) return <Spinner label="Loading overview..." />

  if (error && !data) {
    return (
      <div className="card error-card">
        <div className="error-icon"><AlertCircle size={22} /></div>
        <h2>Could not load your overview</h2>
        <p>{error}</p>
        <button className="btn btn-primary" type="button" onClick={load}>Try again</button>
      </div>
    )
  }

  const connected = data?.wa?.connection_status === 'connected'
  const campaigns = data?.campaigns || []
  const sent = campaigns.reduce((total, campaign) => total + (campaign.sent_count || 0), 0)
  const failed = campaigns.reduce((total, campaign) => total + (campaign.failed_count || 0), 0)
  const scheduled = campaigns.filter((campaign) => Number(campaign.remaining_count) > 0).length
  const firstName = String(user?.username || '').split(/[\s_]+/)[0]

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">Workspace overview</span>
          <h1>{firstName ? `Welcome back, ${firstName}.` : 'Welcome back.'}</h1>
          <p>A live view of your WhatsApp connection and campaign delivery.</p>
        </div>
        <div className="overview-actions">
          <Link className="btn btn-secondary" to="/app/campaigns">View history</Link>
          <Link className="btn btn-primary" to="/app/composer">
            <Megaphone size={18} />
            New post
          </Link>
        </div>
      </div>

      <div className={`connection-banner ${connected ? 'connected' : 'disconnected'}`}>
        <span className="connection-icon">
          {connected ? <CheckCircle2 size={22} /> : <WifiOff size={22} />}
        </span>
        <div>
          <strong>{connected ? 'WhatsApp is connected' : 'Connect WhatsApp to start sending'}</strong>
          <p>{connected
            ? 'Your number is linked and ready for scheduled delivery.'
            : 'Link a device before creating or scheduling campaign posts.'}
          </p>
        </div>
        <Link className={`btn ${connected ? 'btn-secondary' : 'btn-primary'}`} to="/app/link">
          <Link2 size={18} />
          {connected ? 'Manage connection' : 'Connect WhatsApp'}
        </Link>
      </div>

      <div className="metric-grid">
        <Metric title="WhatsApp" value={connected ? 'Connected' : 'Disconnected'} icon={connected ? <CheckCircle2 /> : <WifiOff />} tone={connected ? 'green' : 'red'} />
        <Metric title="Total campaigns" value={campaigns.length} icon={<Megaphone />} />
        <Metric title="Messages sent" value={sent} icon={<Send />} tone="green" />
        <Metric title="Awaiting delivery" value={scheduled} icon={<CalendarClock />} />
        <Metric title="Failed" value={failed} icon={<AlertCircle />} tone="red" />
      </div>

      <div className="quick-grid">
        <div className="card">
          <div className="card-heading-row">
            <div>
              <h3>Recent campaigns</h3>
              <p>Your latest scheduled and sent posts.</p>
            </div>
            <Link className="text-link" to="/app/campaigns">View all</Link>
          </div>
          {campaigns.length
            ? campaigns.slice(0, 4).map((campaign) => (
              <div className="campaign-row" key={campaign.id}>
                <span className="campaign-row-icon"><Send size={16} /></span>
                <span className="campaign-row-main">
                  <strong>{campaign.post_type === 'image_caption' ? 'Image + caption' : campaign.post_type === 'image' ? 'Image post' : 'Text post'}</strong>
                  <small>{campaign.scheduled_start ? new Date(campaign.scheduled_start).toLocaleString() : 'Schedule not set'}</small>
                </span>
                <span className="campaign-row-count">{campaign.sent_count || 0} sent · {campaign.failed_count || 0} failed</span>
                <StatusBadge value={campaign.status} />
              </div>
            ))
            : <EmptyState title="No campaigns yet" text="Create your first scheduled post to see it here." />}
        </div>
        <div className="card">
          <div className="card-heading-row">
            <div>
              <h3>Quick links</h3>
              <p>Jump straight into the tools you use most.</p>
            </div>
          </div>
          <div className="quick-links">
            <Link className="quick-link" to="/app/composer"><span><Megaphone size={18} /></span><strong>Create a post</strong><small>Text, image, or caption</small></Link>
            <Link className="quick-link" to="/app/audience"><span><UsersRound size={18} /></span><strong>Manage audience</strong><small>Groups and synced contacts</small></Link>
            <Link className="quick-link" to="/app/photos"><span><Image size={18} /></span><strong>Photo library</strong><small>Reusable campaign images</small></Link>
          </div>
        </div>
      </div>
      {error && <Toast message={error} onClose={() => setError('')} />}
    </>
  )
}

function Metric({ title, value, icon, tone }) {
  return (
    <div className="metric-card">
      <div className={`metric-icon ${tone || ''}`}>{icon}</div>
      <div>
        <span>{title}</span>
        <strong>{value}</strong>
      </div>
    </div>
  )
}

export function ProfilePage() {
  const [profile, setProfile] = useState(null)
  const [form, setForm] = useState({})
  const [passwords, setPasswords] = useState({
    current_password: '',
    new_password: '',
    confirm_password: '',
  })
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  const loadProfile = useCallback(() => api('/api/client/profile')
    .then((result) => {
      setProfile(result)
      setForm({
        username: result.username,
        email: result.email,
        whatsapp_phone: result.whatsapp_phone,
      })
    })
    .catch((requestError) => {
      setError(requestError.message)
    }), [])

  useEffect(() => { loadProfile() }, [loadProfile])

  const save = async (event) => {
    event.preventDefault()
    setError('')
    setSaved('')
    try {
      const result = await api('/api/client/profile', {
        method: 'PATCH',
        body: JSON.stringify(form),
      })
      setProfile(result)
      setSaved('Profile updated')
    } catch (requestError) {
      setError(requestError.fields
        ? Object.values(requestError.fields).join(' ')
        : requestError.message)
    }
  }

  const changePassword = async (event) => {
    event.preventDefault()
    setError('')
    setSaved('')
    if (passwords.new_password !== passwords.confirm_password) {
      return setError('Passwords do not match')
    }
    try {
      await api('/api/client/profile/change-password', {
        method: 'POST',
        body: JSON.stringify(passwords),
      })
      setSaved('Password changed successfully')
      setPasswords({ current_password: '', new_password: '', confirm_password: '' })
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  if (!profile && !error) return <Spinner />
  if (!profile) return <>
    <div className="page-heading"><div><span className="eyebrow">Account</span><h1>Profile & settings</h1></div></div>
    <div className="card page-error"><span>{error}</span><button className="btn btn-secondary btn-small" onClick={() => { setError(''); loadProfile() }}>Try again</button></div>
  </>

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">Account</span>
          <h1>Profile & settings</h1>
          <p>Keep your account details current and manage your sign-in password.</p>
        </div>
      </div>
      <div className="settings-grid">
        <div className="card profile-card">
          <h3>Account details</h3>
          <p>These details identify your workspace and WhatsApp link.</p>
          <form onSubmit={save} className="profile-form">
            <label>
              Username
              <input
                value={form.username || ''}
                onChange={(event) => setForm({ ...form, username: event.target.value.toUpperCase() })}
              />
            </label>
            <label>
              Email
              <input
                type="email"
                value={form.email || ''}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
              />
            </label>
            <label>
              WhatsApp phone
              <input
                value={form.whatsapp_phone || ''}
                onChange={(event) => setForm({
                  ...form,
                  whatsapp_phone: event.target.value.replace(/[^0-9]/g, ''),
                })}
              />
            </label>
            <button className="btn btn-primary">Save changes</button>
          </form>
        </div>
        <div className="card profile-card">
          <h3>Change password</h3>
          <p>Use a strong password you do not share with other services.</p>
          <form onSubmit={changePassword} className="profile-form">
            <label>
              Current password
              <input
                type="password"
                value={passwords.current_password}
                onChange={(event) => setPasswords({ ...passwords, current_password: event.target.value })}
                required
              />
            </label>
            <label>
              New password
              <input
                type="password"
                value={passwords.new_password}
                onChange={(event) => setPasswords({ ...passwords, new_password: event.target.value })}
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                type="password"
                value={passwords.confirm_password}
                onChange={(event) => setPasswords({ ...passwords, confirm_password: event.target.value })}
                required
              />
            </label>
            <button className="btn btn-primary">Change password</button>
          </form>
        </div>
      </div>
      <Toast message={error} tone="error" onClose={() => setError('')} />
      <Toast message={saved} tone="success" onClose={() => setSaved('')} />
    </>
  )
}

export function SettingsPage() {
  const navigate = useNavigate()
  const [settings, setSettings] = useState({
    default_matching_word: '',
    default_contact_list_id: '',
    default_send_interval_seconds: 120,
    default_target_mode: 'status',
    exclude_never_receive: true,
    default_pacing_mode: 'staggered',
    default_batch_size: 100,
    default_batch_delay_seconds: 0,
  })
  const [lists, setLists] = useState([])
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(() => Promise.all([
        api('/api/client/settings'),
        api('/api/client/contact-lists'),
      ])
    .then(([savedSettings, contactLists]) => {
      setSettings(savedSettings)
      setLists(contactLists)
      setLoaded(true)
    })
    .catch((requestError) => {
      setLoaded(false)
      setError(requestError.message)
    })
    .finally(() => {
      setLoading(false)
    }), [])

  useEffect(() => { load() }, [load])

  const save = async (event) => {
    if (event) event.preventDefault()
    setError('')
    setSaved('')
    if ((settings.default_pacing_mode || 'staggered') === 'staggered'
      && Number(settings.default_send_interval_seconds) <= 30) {
      return setError('Send interval must be greater than 30 seconds')
    }
    try {
      await api('/api/client/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      })
      setSaved('Settings saved')
      return true
    } catch (requestError) {
      setError(requestError.message)
      return false
    }
  }

  const sendNow = async () => {
    const ok = await save()
    if (ok) navigate('/app/composer', { state: { sendNow: true, sendSettings: { ...settings } } })
  }

  if (loading && !loaded) return <Spinner />
  if (!loaded) return <>
    <div className="page-heading"><div><span className="eyebrow">Preferences</span><h1>Campaign settings</h1></div></div>
    <div className="card page-error"><span>{error||'Campaign settings are unavailable.'}</span><button className="btn btn-secondary btn-small" onClick={() => { setLoading(true); setError(''); load() }}>Try again</button></div>
  </>

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">Preferences</span>
          <h1>Campaign settings</h1>
          <p>Defaults applied to every new post you compose.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={sendNow}>Send now</button>
      </div>
      <form className="card settings-card" onSubmit={save}>
        <div className="settings-section">
          <div className="section-label">Audience defaults</div>
          <label>
            Default matching word
            <input
              value={settings.default_matching_word || ''}
              onChange={(event) => setSettings({ ...settings, default_matching_word: event.target.value })}
              placeholder="client"
            />
          </label>
          <label>
            Default contact list
            <select
              value={settings.default_contact_list_id || ''}
              onChange={(event) => setSettings({
                ...settings,
                default_contact_list_id: event.target.value || null,
              })}
            >
              <option value="">None</option>
              {lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
            </select>
          </label>
        </div>
        <div className="settings-section">
          <div className="section-label">Sending defaults</div>
          <label>
            Default pacing mode
            <select
              value={settings.default_pacing_mode || 'staggered'}
              onChange={(event) => setSettings({ ...settings, default_pacing_mode: event.target.value })}
            >
              <option value="staggered">Staggered</option>
              <option value="burst">All at once (burst)</option>
              <option value="batches">Batches</option>
            </select>
          </label>
          {settings.default_pacing_mode === 'staggered' && (
            <label>
              Default send interval (seconds)
              <input
                type="number"
                min="31"
                value={settings.default_send_interval_seconds || 120}
                onChange={(event) => setSettings({
                  ...settings,
                  default_send_interval_seconds: Number(event.target.value),
                })}
              />
              <span className="field-help">Must be greater than 30 seconds</span>
            </label>
          )}
          {settings.default_pacing_mode === 'batches' && (
            <>
              <label>
                Default batch size
                <select
                  value={settings.default_batch_size || 100}
                  onChange={(event) => setSettings({
                    ...settings,
                    default_batch_size: Number(event.target.value),
                  })}
                >
                  <option value="100">100</option>
                  <option value="200">200</option>
                  <option value="300">300</option>
                  <option value="custom">Custom</option>
                </select>
              </label>
              {![100, 200, 300].includes(Number(settings.default_batch_size)) && (
                <label>
                  Custom batch size
                  <input
                    type="number"
                    min="1"
                    value={settings.default_batch_size || ''}
                    onChange={(event) => setSettings({
                      ...settings,
                      default_batch_size: Number(event.target.value),
                    })}
                  />
                </label>
              )}
              <label>
                Delay between batches (seconds; 0 = immediate)
                <input
                  type="number"
                  min="0"
                  value={settings.default_batch_delay_seconds || 0}
                  onChange={(event) => setSettings({
                    ...settings,
                    default_batch_delay_seconds: Number(event.target.value),
                  })}
                />
              </label>
            </>
          )}
          <label>
            Default target mode
            <select
              value={settings.default_target_mode || 'status'}
              onChange={(event) => setSettings({ ...settings, default_target_mode: event.target.value })}
            >
              <option value="status">WhatsApp Status</option>
              <option value="all_groups">All eligible groups</option>
              <option value="selected_groups">Selected groups</option>
              <option value="contacts">Synced contacts</option>
            </select>
          </label>
        </div>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={settings.exclude_never_receive !== false}
            onChange={(event) => setSettings({ ...settings, exclude_never_receive: event.target.checked })}
          />
          Exclude never-receive groups
        </label>
        <div className="settings-actions">
          <button type="submit" className="btn btn-primary">Save settings</button>
          <button type="button" className="btn btn-secondary" onClick={sendNow}>Create & send now</button>
        </div>
      </form>
      <Toast message={error} onClose={() => setError('')} />
      <Toast message={saved} tone="success" onClose={() => setSaved('')} />
    </>
  )
}

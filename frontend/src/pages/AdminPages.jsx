import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { EmptyState, Modal, Spinner, StatusBadge, Toast } from '../components/UI'
import { Link2, Megaphone, RefreshCw, Search, Send, Users } from 'lucide-react'

export function AdminOverview() {
  const [stats, setStats] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const fetchStats = useCallback(async () => {
    try {
      setStats(await api('/api/admin/stats'))
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    await fetchStats()
  }, [fetchStats])

  useEffect(() => { fetchStats() }, [fetchStats])

  return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Platform console</span>
        <h1>Administration overview</h1>
        <p>Revenue includes confirmed paid M-Pesa only. Redeemed rewards are reported separately.</p>
      </div>
      <button className="btn btn-secondary" onClick={refresh} disabled={loading}>
        <RefreshCw size={16} />Refresh
      </button>
    </div>
    {error && stats && <div className="card page-error">
      <span>{error}</span>
      <button className="btn btn-secondary btn-small" onClick={refresh}>Try again</button>
    </div>}
    {loading && !stats
      ? <Spinner label="Loading platform metrics..." />
      : stats
        ? <div className="metric-grid">
        <Metric title="Registered users" value={stats?.total_users || 0} icon={<Users />} />
        <Metric title="Linked sessions" value={stats?.active_sessions || 0} icon={<Link2 />} tone="green" />
        <Metric title="Campaigns" value={stats?.total_campaigns || 0} icon={<Megaphone />} />
        <Metric title="Sent / failed" value={`${stats?.sent_messages || 0} / ${stats?.failed_messages || 0}`} icon={<Send />} tone="red" />
        <Metric title="Today's paid revenue" value={`KES ${Number(stats?.daily_revenue || 0).toLocaleString()}`} icon={<Send />} tone="green" />
        <Metric title="Daily redeems" value={stats?.daily_redeems || 0} icon={<Users />} />
        <Metric title="Weekly redeems" value={stats?.weekly_redeems || 0} icon={<Users />} />
        <Metric title="Monthly redeems" value={stats?.monthly_redeems || 0} icon={<Users />} />
        </div>
        : <div className="card error-card">
          <h2>Platform metrics unavailable</h2>
          <p>{error || 'No metrics were returned by the admin service.'}</p>
          <button className="btn btn-secondary" onClick={refresh}>Try again</button>
        </div>}
  </>
}

function Metric({ title, value, icon, tone }) {
  return <div className="metric-card">
    <div className={`metric-icon ${tone || ''}`}>{icon}</div>
    <div><span>{title}</span><strong>{value}</strong></div>
  </div>
}

export function AdminUsers() {
  const [users, setUsers] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState(null)
  const [busyAction, setBusyAction] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setUsers(await api('/api/admin/users'))
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const updateStatus = async (user, status) => {
    setBusyAction(`status:${user.id}`)
    try {
      await api(`/api/admin/users/${user.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setModal(null)
      setNotice(`${user.username} is now ${status}.`)
      await load()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusyAction('')
    }
  }

  const disconnect = async (user) => {
    setBusyAction(`disconnect:${user.id}`)
    try {
      await api(`/api/admin/users/${user.id}/disconnect-whatsapp`, { method: 'POST' })
      setNotice(`${user.username}'s WhatsApp session was disconnected.`)
      await load()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusyAction('')
    }
  }

  const filtered = users.filter((user) => [
    user.username,
    user.email,
    user.whatsapp_phone,
    user.role,
    user.status,
    user.whatsapp_status,
  ].join(' ').toLowerCase().includes(query.toLowerCase()))

  return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Accounts</span>
        <h1>User management</h1>
        <p>Review access, WhatsApp linkage and account standing across the platform.</p>
      </div>
      <button className="btn btn-secondary" onClick={load} disabled={loading}>
        <RefreshCw size={16} />Refresh
      </button>
    </div>
    <div className="toolbar">
      <div className="search-input-wrap">
        <Search size={16} />
        <input className="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search users..." />
      </div>
      <span className="result-count">{filtered.length} {filtered.length === 1 ? 'user' : 'users'}</span>
    </div>
    {error && <div className="card page-error">
      <span>{error}</span>
      <button className="btn btn-secondary btn-small" onClick={load}>Try again</button>
    </div>}
    {loading
      ? <Spinner label="Loading users..." />
      : <div className="table-wrap">
        <table>
          <thead>
            <tr><th>User</th><th>WhatsApp</th><th>Role</th><th>Account</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {filtered.map((user) => <tr key={user.id}>
              <td><strong>{user.username}</strong><small>{user.email}<br />{user.whatsapp_phone}</small></td>
              <td><StatusBadge value={user.whatsapp_status} /></td>
              <td>{user.role}</td>
              <td><StatusBadge value={user.status} /></td>
              <td>
                <div className="table-actions">
                  <button
                    className="btn btn-small btn-secondary"
                    disabled={!!busyAction}
                    onClick={() => disconnect(user)}
                  >
                    {busyAction === `disconnect:${user.id}` ? 'Working...' : 'Disconnect'}
                  </button>
                  <button
                    className={`btn btn-small ${user.status === 'active' ? 'btn-danger' : 'btn-primary'}`}
                    disabled={!!busyAction}
                    onClick={() => setModal(user)}
                  >
                    {user.status === 'active' ? 'Suspend' : 'Enable'}
                  </button>
                  <button
                    className="btn btn-small btn-danger"
                    disabled={!!busyAction}
                    onClick={() => updateStatus(user, 'banned')}
                  >
                    Ban
                  </button>
                </div>
              </td>
            </tr>)}
          </tbody>
        </table>
        {!filtered.length && !error && <EmptyState
          title={query ? 'No users found' : 'No users yet'}
          text={query ? 'Try a different search.' : 'Registered users will appear here.'}
          action={query ? <button className="btn btn-secondary" onClick={() => setQuery('')}>Clear search</button> : null}
        />}
      </div>}
    <Modal
      open={!!modal}
      title={`${modal?.status === 'active' ? 'Suspend' : 'Enable'} ${modal?.username}?`}
      message="This action changes platform account access immediately."
      confirmLabel={modal?.status === 'active' ? 'Suspend' : 'Enable'}
      onConfirm={() => updateStatus(modal, modal?.status === 'active' ? 'suspended' : 'active')}
      onClose={() => setModal(null)}
      loading={!!busyAction}
    />
    <Toast message={error} onClose={() => setError('')} />
    <Toast message={notice} tone="success" onClose={() => setNotice('')} />
  </>
}

import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { EmptyState, Modal, Spinner, StatusBadge, Toast } from '../components/UI'
import { RefreshCw, Search, Trash2 } from 'lucide-react'

function formatDate(value) {
  if (!value) return 'Not scheduled'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not scheduled' : date.toLocaleString()
}

export default function AdminCampaignsPage() {
  const [campaigns, setCampaigns] = useState([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setCampaigns(await api('/api/admin/campaigns'))
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const remove = async () => {
    setDeleting(true)
    try {
      await api(`/api/admin/campaigns/${pendingDelete.id}`, { method: 'DELETE' })
      setCampaigns((rows) => rows.filter((row) => row.id !== pendingDelete.id))
      setPendingDelete(null)
      setNotice('Campaign deleted.')
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setDeleting(false)
    }
  }

  const filtered = campaigns.filter((campaign) => [
    campaign.username,
    campaign.email,
    campaign.target_type,
    campaign.target_mode,
    campaign.status,
    campaign.post_type,
  ].join(' ').toLowerCase().includes(query.toLowerCase()))

  return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Delivery monitor</span>
        <h1>All campaigns</h1>
        <p>Campaign status and audience delivery totals across client accounts.</p>
      </div>
      <button className="btn btn-secondary" onClick={load} disabled={loading}>
        <RefreshCw size={16} />Refresh
      </button>
    </div>
    <div className="toolbar">
      <div className="search-input-wrap">
        <Search size={16} />
        <input
          className="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search campaigns or users..."
        />
      </div>
      <span className="result-count">{filtered.length} {filtered.length === 1 ? 'campaign' : 'campaigns'}</span>
    </div>
    {error && <div className="card page-error">
      <span>{error}</span>
      <button className="btn btn-secondary btn-small" onClick={load}>Try again</button>
    </div>}
    {loading
      ? <Spinner label="Loading campaigns..." />
      : <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>User</th><th>Format</th><th>Audience</th><th>Scheduled</th>
              <th>Delivery</th><th>Status</th><th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((campaign) => <tr key={campaign.id}>
              <td><strong>{campaign.username}</strong><small>{campaign.email}</small></td>
              <td>{campaign.post_type || '—'}</td>
              <td>{campaign.target_mode === 'combined' ? 'Combined audiences' : campaign.target_mode || campaign.target_type}</td>
              <td>{formatDate(campaign.scheduled_start)}</td>
              <td>
                {campaign.sent_count || 0} sent · {campaign.failed_count || 0} failed · {campaign.insufficient_balance_count || 0} stopped · {campaign.remaining_count || 0} pending
              </td>
              <td><StatusBadge value={campaign.status} /></td>
              <td>
                <button
                  className="icon-button danger"
                  aria-label={`Delete campaign for ${campaign.username}`}
                  onClick={() => setPendingDelete(campaign)}
                >
                  <Trash2 size={16} />
                </button>
              </td>
            </tr>)}
          </tbody>
        </table>
        {!filtered.length && <EmptyState
          title={query ? 'No matching campaigns' : 'No campaigns yet'}
          text={query ? 'Try a different search term.' : 'Campaigns will appear here when clients create them.'}
          action={query ? <button className="btn btn-secondary" onClick={() => setQuery('')}>Clear search</button> : null}
        />}
      </div>}
    <Modal
      open={!!pendingDelete}
      title="Delete campaign?"
      message="This removes the campaign and its queued targets."
      confirmLabel="Delete campaign"
      onConfirm={remove}
      onClose={() => setPendingDelete(null)}
      loading={deleting}
    />
    <Toast message={error} onClose={() => setError('')} />
    <Toast message={notice} tone="success" onClose={() => setNotice('')} />
  </>
}

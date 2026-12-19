import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { EmptyState, Modal, Spinner, StatusBadge, Toast } from '../components/UI'
import { Clock3, Plus, RefreshCw, Search, Send, Trash2 } from 'lucide-react'

function duration(seconds) {
  const value = Math.max(0, Number(seconds || 0))
  if (value < 60) return `${value}s`
  const minutes = Math.floor(value / 60)
  const remainder = value % 60
  return remainder ? `${minutes}m ${remainder}s` : `${minutes}m`
}

function formatDate(value) {
  if (!value) return 'Not scheduled'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not scheduled' : date.toLocaleString()
}

function campaignTitle(campaign) {
  if (campaign.post_type === 'text') return campaign.caption?.slice(0, 70) || 'Text post'
  if (campaign.post_type === 'image_caption') return campaign.caption?.slice(0, 70) || 'Image post'
  return 'Image post'
}

export default function CampaignsPage() {
  const navigate = useNavigate()
  const [campaigns, setCampaigns] = useState([])
  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pendingDelete, setPendingDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [query, setQuery] = useState('')

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      setCampaigns(await api('/api/client/campaigns'))
      setError('')
    } catch (requestError) {
      if (!quiet) setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(true)
    const timer = setInterval(() => load(true), 5000)
    return () => clearInterval(timer)
  }, [load])

  const open = async (campaign) => {
    try {
      setDetail(await api(`/api/client/campaigns/${campaign.id}`))
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const remove = async () => {
    setDeleting(true)
    try {
      await api(`/api/client/campaigns/${pendingDelete.id}`, { method: 'DELETE' })
      setPendingDelete(null)
      setDetail(null)
      await load(true)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setDeleting(false)
    }
  }

  const filtered = campaigns.filter((campaign) => (
    [campaign.post_type, campaign.target_type, campaign.target_mode, campaign.status, campaign.caption]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase())
  ))

  return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Delivery history</span>
        <h1>Campaigns</h1>
        <p>Live delivery counts refresh automatically. Open a campaign to inspect each recipient.</p>
      </div>
      <div className="page-actions">
        <button className="btn btn-secondary" onClick={() => load()}>
          <RefreshCw size={16} />Refresh
        </button>
        <button className="btn btn-primary" onClick={() => navigate('/app/composer')}>
          <Plus size={16} />New campaign
        </button>
      </div>
    </div>
    <div className="toolbar">
      <div className="search-input-wrap">
        <Search size={16} />
        <input
          className="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search campaigns..."
        />
      </div>
      <span className="result-count">{filtered.length} {filtered.length === 1 ? 'campaign' : 'campaigns'}</span>
    </div>
    {error && !loading && <div className="card page-error">
      <span>{error}</span>
      <button className="btn btn-secondary btn-small" onClick={() => load()}>Try again</button>
    </div>}
    {loading
      ? <Spinner label="Loading campaigns..." />
      : <div className="campaign-list">
        {filtered.map((campaign) => (
          <button className="campaign-row campaign-row-live" key={campaign.id} onClick={() => open(campaign)}>
            <div className="campaign-thumb">
              {campaign.image_url ? <img src={campaign.image_url} alt="" /> : <Send size={22} />}
            </div>
            <div className="campaign-info">
              <strong>{campaignTitle(campaign)}</strong>
              <span>
                {campaign.target_mode === 'combined' ? 'Combined audience' : campaign.target_type?.replaceAll('_', ' ')}
                {' · '}{formatDate(campaign.scheduled_start)}
              </span>
              <div className="campaign-progress-meta">
                <span>{campaign.successful_count || 0} successful</span>
                <span>{campaign.failed_count || 0} failed</span>
                <span>{campaign.remaining_count || 0} remaining</span>
                {Number(campaign.remaining_count) > 0 && <span><Clock3 size={12} /> {duration(campaign.remaining_seconds)} left</span>}
              </div>
              <div className="campaign-progress">
                <i style={{ width: `${campaign.target_count ? Math.min(100, ((Number(campaign.successful_count || 0) + Number(campaign.failed_count || 0)) / Number(campaign.target_count)) * 100) : 0}%` }} />
              </div>
            </div>
            <StatusBadge value={campaign.status} />
          </button>
        ))}
        {!filtered.length && <EmptyState
          title={query ? 'No matching campaigns' : 'No campaigns yet'}
          text={query ? 'Try a different search term.' : 'Create a post to schedule or start sending immediately.'}
          action={query
            ? <button className="btn btn-secondary" onClick={() => setQuery('')}>Clear search</button>
            : <button className="btn btn-primary" onClick={() => navigate('/app/composer')}>Create campaign</button>}
        />}
      </div>}
    {detail && <div className="modal-backdrop" onMouseDown={() => setDetail(null)}>
      <div className="detail-modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="detail-head">
          <div>
            <span className="eyebrow">Campaign details</span>
            <h3>{detail.post_type || detail.target_mode || detail.target_type}</h3>
          </div>
          <button className="icon-button" onClick={() => setDetail(null)} aria-label="Close details">×</button>
        </div>
        <p className="detail-caption">{detail.caption || 'No text caption'}</p>
        <div className="detail-metric-grid">
          <Metric label="Successful" value={detail.successful_count} />
          <Metric label="Failed" value={detail.failed_count} />
          <Metric label="Stopped · insufficient balance" value={detail.insufficient_balance_count} />
          <Metric label="Remaining" value={detail.remaining_count} />
        </div>
        {Number(detail.insufficient_balance_count) > 0 && <div className="wallet-warning">
          <strong>Campaign stopped: insufficient messaging balance</strong>
          <span>Earlier sends are preserved. Buy more Messaging Tokens or an unlimited messaging subscription to continue.</span>
          <button className="btn btn-primary btn-small" onClick={() => navigate('/app/wallet')}>Buy more to continue</button>
        </div>}
        <div className="target-list">
          {detail.targets?.map((target) => (
            <div className="target-row" key={target.id}>
              <div>
                <strong><span className="target-position">{target.position || '—'}</span>{target.target_name || target.target_id}</strong>
                <span>{formatDate(target.scheduled_at)}</span>
              </div>
              <div>
                <StatusBadge value={target.status} />
                {target.failure_reason && <small>{target.failure_reason}</small>}
              </div>
            </div>
          ))}
        </div>
        <div className="detail-actions">
          <button className="btn btn-danger" onClick={() => setPendingDelete(detail)}><Trash2 size={16} />Delete campaign</button>
          <button className="btn btn-secondary" onClick={() => navigate('/app/composer', { state: { campaign: detail } })}>Edit campaign</button>
        </div>
      </div>
    </div>}
    <Modal
      open={!!pendingDelete}
      title="Delete campaign?"
      message="This removes pending targets and deletes the campaign image only when it is not saved in your Photo Library."
      confirmLabel="Delete"
      onConfirm={remove}
      onClose={() => setPendingDelete(null)}
      loading={deleting}
    />
    <Toast message={error} onClose={() => setError('')} />
  </>
}

function Metric({ label, value }) {
  return <div className="detail-metric"><span>{label}</span><strong>{value ?? 0}</strong></div>
}

import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { EmptyState, Modal, Spinner, StatusBadge, Toast } from '../components/UI'
import { Megaphone, RefreshCw } from 'lucide-react'

export default function AdminCampaignsPage(){
  const [campaigns,setCampaigns]=useState([])
  const [query,setQuery]=useState('')
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(true)
  const [pendingDelete,setPendingDelete]=useState(null)
  const load=useCallback(async()=>{setLoading(true);try{setCampaigns(await api('/api/admin/campaigns'))}catch(e){setError(e.message)}finally{setLoading(false)}},[])
  useEffect(()=>{load()},[load])
  const remove=async()=>{try{await api(`/api/admin/campaigns/${pendingDelete.id}`,{method:'DELETE'});setCampaigns(rows=>rows.filter(row=>row.id!==pendingDelete.id));setPendingDelete(null)}catch(e){setError(e.message)}}
  const filtered=campaigns.filter(c=>[c.username,c.email,c.target_type,c.target_mode,c.status,c.post_type].join(' ').toLowerCase().includes(query.toLowerCase()))
  return <>
    <div className="page-heading"><div><span className="eyebrow">Delivery monitor</span><h1>All campaigns</h1><p>Campaign status and audience delivery totals.</p></div><button className="btn btn-secondary" onClick={load}><RefreshCw size={16}/>Refresh</button></div>
    <div className="toolbar"><input className="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search campaigns or users..."/></div>
    {loading?<Spinner/>:<div className="table-wrap"><table><thead><tr><th>User</th><th>Format</th><th>Audience</th><th>Scheduled</th><th>Delivery</th><th>Status</th><th></th></tr></thead><tbody>{filtered.map(c=><tr key={c.id}><td><strong>{c.username}</strong><small>{c.email}</small></td><td>{c.post_type||'—'}</td><td>{c.target_mode==='combined'?'Combined audiences':c.target_mode||c.target_type}</td><td>{new Date(c.scheduled_start).toLocaleString()}</td><td>{c.sent_count||0} sent · {c.failed_count||0} failed · {c.insufficient_balance_count||0} stopped · {c.remaining_count||0} pending</td><td><StatusBadge value={c.status}/></td><td><button className="icon-button danger" aria-label="Delete campaign" onClick={()=>setPendingDelete(c)}><Megaphone size={16}/></button></td></tr>)}</tbody></table>{!filtered.length&&<EmptyState title="No campaigns found" text="Campaigns will appear here when clients create them."/>}</div>}
    <Modal open={!!pendingDelete} title="Delete campaign?" message="This removes the campaign and its queued targets." confirmLabel="Delete campaign" onConfirm={remove} onClose={()=>setPendingDelete(null)}/><Toast message={error} onClose={()=>setError('')}/>
  </>
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { EmptyState, Spinner, Toast } from '../components/UI'
import { Check, ListPlus, RefreshCw, Search, ShieldAlert, Users } from 'lucide-react'

export default function TargetingPage() {
  const [groups, setGroups] = useState([])
  const [contacts, setContacts] = useState([])
  const [lists, setLists] = useState([])
  const [word, setWord] = useState('')
  const [appliedWord, setAppliedWord] = useState('')
  const [listName, setListName] = useState('')
  const [selectedMembers, setSelectedMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [savingList, setSavingList] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [extracting, setExtracting] = useState('')
  const [deduplicate, setDeduplicate] = useState(true)
  const [prefixMode, setPrefixMode] = useState('group')
  const [customPrefix, setCustomPrefix] = useState('')

  const enabledGroups = useMemo(
    () => groups.filter((group) => group.enabled !== false && !group.never_receive && group.postable),
    [groups]
  )

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [groupRows, contactRows, listRows] = await Promise.all([
        api('/api/client/whatsapp/groups'),
        api('/api/client/contacts'),
        api('/api/client/contact-lists'),
      ])
      setGroups(groupRows)
      setContacts(contactRows)
      setLists(listRows)
      setLoaded(true)
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const refreshGroups = async () => {
    setBusy(true)
    try {
      setGroups(await api('/api/client/whatsapp/groups/refresh', { method: 'POST' }))
      setNotice('Groups refreshed.')
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  const toggleGroup = async (group) => {
    try {
      const updated = await api(
        `/api/client/whatsapp/groups/${encodeURIComponent(group.jid)}/never-receive`,
        { method: 'PATCH', body: JSON.stringify({ enabled: !(group.enabled !== false && !group.never_receive) }) }
      )
      setGroups((current) => current.map((item) => item.jid === group.jid ? updated : item))
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const searchContacts = async () => {
    try {
      const query = word.trim()
      setContacts(await api(`/api/client/contacts${query ? `?word=${encodeURIComponent(query)}` : ''}`))
      setAppliedWord(query)
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const allVisibleContactsSelected = contacts.length > 0 && contacts.every((contact) => selectedMembers.includes(contact.id))
  const toggleAllVisibleContacts = () => setSelectedMembers((current) => allVisibleContactsSelected
    ? current.filter((id) => !contacts.some((contact) => contact.id === id))
    : [...new Set([...current, ...contacts.map((contact) => contact.id)])])

  const createList = async () => {
    if (!listName.trim()) return setError('Enter a contact-list name.')
    try {
      const list = await api('/api/client/contact-lists', {
        method: 'POST',
        body: JSON.stringify({ name: listName.trim() }),
      })
      setLists((current) => [list, ...current])
      setListName('')
      setNotice('Contact list created.')
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const saveMembers = async (listId) => {
    setSavingList(listId)
    try {
      await api(`/api/client/contact-lists/${listId}/members`, {
        method: 'PUT',
        body: JSON.stringify({ contact_ids: selectedMembers }),
      })
      setNotice('Selected contacts saved to the list.')
      setError('')
      await load()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSavingList('')
    }
  }

  const extractGroup = async (group) => {
    setExtracting(group.jid)
    setError('')
    setNotice('')
    try {
      const result = await api(`/api/client/whatsapp/groups/${encodeURIComponent(group.jid)}/extract-contacts`, {
        method: 'POST',
        body: JSON.stringify({ deduplicate, prefix_mode: prefixMode, prefix: customPrefix, chunk_size: 500 }),
      })
      for (const chunk of result.chunks || []) {
        const blob = new Blob([chunk.content], { type: 'text/vcard;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = chunk.filename
        link.click()
        URL.revokeObjectURL(url)
      }
      setNotice(result.contacts_count
        ? `Saved ${result.contacts_count} contacts from ${result.group_name} (${result.named_count || 0} named, ${result.phone_fallback_count || 0} phone-only) as ${result.chunks?.length || 0} VCF file(s). ${result.charged_tokens ? `${result.charged_tokens} Group-Extraction Tokens used.` : 'Unlimited extraction pass used.'}`
        : `No exportable phone numbers were found in ${result.group_name}. No tokens were charged.`)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setExtracting('')
    }
  }

  if (loading) return <Spinner label="Loading groups and contacts..." />
  if (!loaded) return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Audience</span>
        <h1>Groups & contacts</h1>
      </div>
    </div>
    <div className="card page-error">
      <span>{error || 'Audience data is unavailable.'}</span>
      <button className="btn btn-secondary btn-small" onClick={load}>Try again</button>
    </div>
  </>

  return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Audience</span>
        <h1>Groups & contacts</h1>
        <p>Choose which groups can receive campaigns and organize synced contacts.</p>
      </div>
      <button className="btn btn-secondary" onClick={refreshGroups} disabled={busy}>
        <RefreshCw size={16} />{busy ? 'Refreshing…' : 'Refresh groups'}
      </button>
    </div>
    {error && <div className="card page-error">
      <span>{error}</span>
      <button className="btn btn-secondary btn-small" onClick={load}>Try again</button>
    </div>}
    <div className="targeting-page-grid">
      <section className="card targeting-card">
        <div className="targeting-card-head">
          <div>
            <span className="eyebrow">WhatsApp</span>
            <h2>Groups</h2>
            <p>{enabledGroups.length} enabled and eligible · extraction uses a separate wallet</p>
          </div>
          <Users size={20} />
        </div>
        <div className="group-extraction-options">
          <label>
            <input type="checkbox" checked={deduplicate} onChange={(event) => setDeduplicate(event.target.checked)} />
            Deduplicate phone numbers
          </label>
          <label>
            Contact name prefix
            <select value={prefixMode} onChange={(event) => setPrefixMode(event.target.value)}>
              <option value="group">Group name</option>
              <option value="custom">Custom text</option>
              <option value="none">None</option>
            </select>
          </label>
          {prefixMode === 'custom' && <input
            value={customPrefix}
            maxLength={80}
            onChange={(event) => setCustomPrefix(event.target.value)}
            placeholder="Prefix before each name"
          />}
        </div>
        <div className="targeting-group-list">
          {groups.map((group) => {
            const enabled = group.enabled !== false && !group.never_receive
            const restricted = !group.postable || group.is_admin_only_restricted
            return <article className={`targeting-group-row ${restricted ? 'restricted' : ''}`} key={group.jid}>
              <div className="targeting-group-info">
                <strong>{group.name}</strong>
                <span>
                  {restricted
                    ? <><ShieldAlert size={13} /> Admin-only · linking account cannot post</>
                    : <>{group.participant_count || 0} members · eligible</>}
                </span>
              </div>
              <div className="table-actions">
                <button
                  type="button"
                  className={`targeting-switch ${enabled && !restricted ? 'on' : ''}`}
                  role="switch"
                  aria-checked={enabled && !restricted}
                  disabled={restricted}
                  onClick={() => toggleGroup(group)}
                >
                  <i />
                  <span>{restricted ? 'Restricted' : enabled ? 'Enabled' : 'Disabled'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  disabled={extracting === group.jid || restricted || !enabled}
                  onClick={() => extractGroup(group)}
                >
                  {extracting === group.jid ? 'Saving…' : 'Save VCF'}
                </button>
              </div>
            </article>
          })}
          {!groups.length && <EmptyState title="No groups available" text="Connect WhatsApp and refresh your groups." />}
        </div>
      </section>
      <section className="card targeting-card">
        <div className="targeting-card-head">
          <div>
            <span className="eyebrow">Address book</span>
            <h2>Synced contacts</h2>
            <p>{contacts.length} contacts loaded · {selectedMembers.length} selected</p>
          </div>
          <Users size={20} />
        </div>
        <div className="contact-search-row">
          <div className="search-input-wrap">
            <Search size={16} />
            <input
              value={word}
              onChange={(event) => setWord(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && searchContacts()}
              placeholder="Search name or keyword"
            />
          </div>
          <button className="btn btn-secondary" onClick={searchContacts}>Search</button>
        </div>
        {word.trim() && appliedWord === word.trim() && contacts.length > 0 && <div className="contacts-select-all">
          <label>
            <input type="checkbox" checked={allVisibleContactsSelected} onChange={toggleAllVisibleContacts} />
            <span>{allVisibleContactsSelected ? 'Deselect all matches' : `Select all ${contacts.length} matches`}</span>
          </label>
          <small>Selection stays in this page; it does not write contact records.</small>
        </div>}
        <div className="targeting-contact-list">
          {contacts.map((contact) => <label className="targeting-contact-row" key={contact.id}>
            <input
              type="checkbox"
              checked={selectedMembers.includes(contact.id)}
              onChange={(event) => setSelectedMembers((current) => event.target.checked
                ? [...current, contact.id]
                : current.filter((id) => id !== contact.id))}
            />
            <span className="contact-avatar">{(contact.name || contact.phone || '?').slice(0, 1).toUpperCase()}</span>
            <span className="contact-details">
              <strong>{contact.name || contact.phone || contact.jid}</strong>
              <small>{contact.phone || contact.jid} · {contact.reachable ? 'Reachable' : 'Status unknown'}</small>
            </span>
            <Check className="contact-selected-icon" size={16} />
          </label>)}
          {!contacts.length && <EmptyState title="No contacts found" text="Sync contacts from WhatsApp or adjust your search." />}
        </div>
      </section>
    </div>
    <section className="card targeting-lists">
      <div className="targeting-card-head">
        <div>
          <span className="eyebrow">Organization</span>
          <h2>Contact lists</h2>
          <p>Save selected contacts into reusable campaign audiences.</p>
        </div>
        <ListPlus size={20} />
      </div>
      <div className="contact-search-row">
        <div className="search-input-wrap">
          <ListPlus size={16} />
          <input value={listName} onChange={(event) => setListName(event.target.value)} placeholder="New list name" />
        </div>
        <button className="btn btn-primary" onClick={createList}>Create list</button>
      </div>
      {lists.map((list) => <div className="targeting-list-row" key={list.id}>
        <div>
          <strong>{list.name}</strong>
          <span>{list.member_count || 0} contacts</span>
        </div>
        <button
          className="btn btn-secondary btn-small"
          onClick={() => saveMembers(list.id)}
          disabled={!selectedMembers.length || !!savingList}
        >
          {savingList === list.id ? 'Saving…' : `Save selected (${selectedMembers.length})`}
        </button>
      </div>)}
      {!lists.length && <p className="field-help">No lists yet. Select contacts above and create a list.</p>}
    </section>
    <Toast message={error} onClose={() => setError('')} />
    <Toast message={notice} tone="success" onClose={() => setNotice('')} />
  </>
}

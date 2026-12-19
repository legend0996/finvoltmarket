import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Spinner, Toast } from '../components/UI'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Image as ImageIcon,
  ImagePlus,
  Send,
  Users,
  X,
} from 'lucide-react'

const toLocalInput = (date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}
const formatBytes = (value) => `${(Number(value || 0) / 1048576).toFixed(1)} MB`

const steps = [
  ['Content', 'Choose text, image, or both'],
  ['Audience', 'Pick where it should go'],
  ['Schedule', 'Set timing and pace'],
  ['Review', 'Check and send'],
]

export default function CampaignComposer() {
  const location = useLocation()
  const navigate = useNavigate()
  const editCampaign = location.state?.campaign || null
  const sendSettings = location.state?.sendSettings || null
  const [format, setFormat] = useState('text')
  const [caption, setCaption] = useState('')
  const [captionMode, setCaptionMode] = useState('static')
  const [captions, setCaptions] = useState([])
  const [selectedCaptionIds, setSelectedCaptionIds] = useState([])
  const [photos, setPhotos] = useState([])
  const [quota, setQuota] = useState({ used_bytes: 0, limit_bytes: 10 * 1024 * 1024 })
  const [selectedPhotoId, setSelectedPhotoId] = useState('')
  const [preview, setPreview] = useState('')
  const [photoBusy, setPhotoBusy] = useState(false)
  const [groups, setGroups] = useState([])
  const [lists, setLists] = useState([])
  const [audience, setAudience] = useState({ status: false, groups: false, contacts: false })
  const [selectedGroupIds, setSelectedGroupIds] = useState([])
  const [restrictToSelectedGroups, setRestrictToSelectedGroups] = useState(false)
  const [matchingWord, setMatchingWord] = useState('')
  const [matchedContacts, setMatchedContacts] = useState([])
  const [selectedContactIds, setSelectedContactIds] = useState([])
  const [contactSelectionActive, setContactSelectionActive] = useState(false)
  const [contactListId, setContactListId] = useState('')
  const [intervalSeconds, setIntervalSeconds] = useState(120)
  const [pacingMode, setPacingMode] = useState('staggered')
  const [batchSize, setBatchSize] = useState(100)
  const [batchDelay, setBatchDelay] = useState(0)
  const [scheduledAt, setScheduledAt] = useState(() => toLocalInput(new Date(Date.now() + 60 * 60 * 1000)))
  const [repeatDaily, setRepeatDaily] = useState(false)
  const [repeatCount, setRepeatCount] = useState(1)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState('')
  const [success, setSuccess] = useState('')
  const [pendingSubmitMode, setPendingSubmitMode] = useState('')
  const [step, setStep] = useState(1)
  const [showErrors, setShowErrors] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const submittingRef = useRef(false)
  const [minScheduleValue] = useState(() => toLocalInput(new Date(Date.now() + 60_000)))

  useEffect(() => {
    Promise.all([
      api('/api/client/photos'),
      api('/api/client/captions'),
      api('/api/client/whatsapp/groups'),
      api('/api/client/contact-lists'),
      api('/api/client/settings'),
    ]).then(([photoData, captionData, groupData, listData, savedSettings]) => {
      setPhotos(photoData.photos || [])
      setQuota({ used_bytes: photoData.used_bytes || 0, limit_bytes: photoData.limit_bytes || 10 * 1024 * 1024 })
      setCaptions(captionData || [])
      setGroups(groupData || [])
      setLists(listData || [])
      setIntervalSeconds(Number(savedSettings?.default_send_interval_seconds || 120))
      setPacingMode(savedSettings?.default_pacing_mode || 'staggered')
      setBatchSize(Number(savedSettings?.default_batch_size || 100))
      setBatchDelay(Number(savedSettings?.default_batch_delay_seconds || 0))
      setMatchingWord(savedSettings?.default_matching_word || '')
      setContactListId(savedSettings?.default_contact_list_id || '')
      const defaults = sendSettings || savedSettings || {}
      const defaultMode = defaults.default_target_mode || 'status'
      if (!editCampaign) {
        setAudience({
          status: defaultMode === 'status',
          groups: ['all_groups', 'selected_groups'].includes(defaultMode),
          contacts: defaultMode === 'contacts',
        })
        setRestrictToSelectedGroups(defaultMode === 'selected_groups')
      }
      if (sendSettings?.default_send_interval_seconds) setIntervalSeconds(Number(sendSettings.default_send_interval_seconds))
      if (editCampaign) {
        setFormat(editCampaign.post_type === 'text' ? 'text' : editCampaign.post_type === 'image' ? 'image' : 'image_caption')
        setCaption(editCampaign.caption || '')
        setPreview(editCampaign.image_url || '')
        setSelectedPhotoId(editCampaign.photo_id || '')
        setCaptionMode(editCampaign.caption_mode || 'static')
        setSelectedCaptionIds(editCampaign.caption_ids || [])
        const opts = editCampaign.audience_options || {}
        setAudience({
          status: opts.status ?? editCampaign.target_type === 'status',
          groups: opts.groups ?? ['all_groups', 'selected_groups'].includes(editCampaign.target_type),
          contacts: opts.contacts ?? ['contacts', 'single_contact'].includes(editCampaign.target_type),
        })
        setSelectedGroupIds(opts.group_ids || [])
        setRestrictToSelectedGroups(Boolean(opts.group_ids?.length))
        setMatchingWord(opts.matching_word || savedSettings?.default_matching_word || '')
        setContactListId(opts.contact_list_id || '')
        setIntervalSeconds(Number(editCampaign.send_interval_seconds || savedSettings?.default_send_interval_seconds || 120))
        setPacingMode(editCampaign.pacing_mode || savedSettings?.default_pacing_mode || 'staggered')
        setBatchSize(Number(editCampaign.batch_size || savedSettings?.default_batch_size || 100))
        setBatchDelay(Number(editCampaign.batch_delay_seconds ?? savedSettings?.default_batch_delay_seconds ?? 0))
        setScheduledAt(toLocalInput(new Date(editCampaign.scheduled_start)))
        setRepeatDaily(editCampaign.recurrence_type === 'daily')
        setRepeatCount(editCampaign.recurrence_count || 1)
      }
    }).catch((error) => setToast(error.message)).finally(() => setLoading(false))
  }, [editCampaign, sendSettings])

  useEffect(() => {
    if (!audience.contacts || !matchingWord.trim()) {
      setMatchedContacts([])
      return undefined
    }
    let active = true
    const timer = setTimeout(() => {
      const listFilter = contactListId ? `&list_id=${encodeURIComponent(contactListId)}` : ''
      api(`/api/client/contacts?word=${encodeURIComponent(matchingWord.trim())}${listFilter}`)
        .then((rows) => { if (active) setMatchedContacts(rows) })
        .catch((error) => { if (active) setToast(error.message) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [audience.contacts, matchingWord, contactListId])

  const eligibleGroups = useMemo(
    () => groups.filter((group) => group.postable && group.enabled !== false && !group.never_receive),
    [groups],
  )
  const unavailableGroupCount = groups.length - eligibleGroups.length
  const contactsWarning = audience.contacts && !matchingWord.trim() && !contactListId
  const selectedPhoto = photos.find((photo) => photo.id === selectedPhotoId)
  const selectedGroups = eligibleGroups.filter((group) => selectedGroupIds.includes(group.jid))
  const estimatedCount = (audience.status ? 1 : 0)
    + (audience.groups ? (restrictToSelectedGroups ? selectedGroups.length : eligibleGroups.length) : 0)
    + (audience.contacts ? (contactSelectionActive ? selectedContactIds.length : matchingWord.trim() ? matchedContacts.length : contactListId ? Number(lists.find((list) => list.id === contactListId)?.member_count || 0) : 'all') : 0)

  const audienceLabel = [
    audience.status && 'Status',
    audience.groups && (restrictToSelectedGroups ? `${selectedGroups.length} groups` : 'Eligible groups'),
    audience.contacts && 'Contacts',
  ].filter(Boolean).join(' + ') || 'No audience selected'

  const captionPreview = format === 'image'
    ? ''
    : format === 'image_caption' && captionMode === 'random_library'
      ? (selectedCaptionIds.length
        ? captions.find((item) => item.id === selectedCaptionIds[0])?.caption || 'A saved caption will be chosen for each target.'
        : 'Select captions from your library to preview them.')
      : caption.trim()

  const updateAudience = (key) => setAudience((current) => ({ ...current, [key]: !current[key] }))
  const toggleGroup = (jid) => setSelectedGroupIds((current) => current.includes(jid) ? current.filter((id) => id !== jid) : [...current, jid])
  const toggleMatchedContact = (id) => {
    setContactSelectionActive(true)
    setSelectedContactIds((current) => current.includes(id) ? current.filter((contactId) => contactId !== id) : [...current, id])
  }
  const allMatchedSelected = matchedContacts.length > 0 && matchedContacts.every((contact) => selectedContactIds.includes(contact.id))
  const toggleAllMatchedContacts = () => {
    setContactSelectionActive(true)
    setSelectedContactIds((current) => allMatchedSelected
      ? current.filter((id) => !matchedContacts.some((contact) => contact.id === id))
      : [...new Set([...current, ...matchedContacts.map((contact) => contact.id)])])
  }

  const errorsFor = (mode) => {
    const errors = {}
    if (format === 'text' && !caption.trim()) errors.caption = 'Enter the post text.'
    if (format !== 'text' && !selectedPhotoId) errors.photo = 'Choose a saved image or upload one from your device.'
    if (format === 'image_caption' && captionMode === 'static' && !caption.trim()) errors.caption = 'Enter a caption or choose captions from your library.'
    if (format === 'image_caption' && captionMode === 'random_library' && !selectedCaptionIds.length) errors.captions = 'Select at least one caption from your Captions Library.'
    if (!audience.status && !audience.groups && !audience.contacts) errors.audience = 'Choose at least one audience.'
    if (audience.groups && !eligibleGroups.length) errors.groups = 'There are no enabled, postable groups. Enable groups in Audience or turn off group targeting.'
    if (audience.groups && restrictToSelectedGroups && !selectedGroups.length) errors.groups = 'Select at least one enabled group.'
    if (audience.contacts && contactSelectionActive && !selectedContactIds.length) errors.contacts = 'Select at least one matched contact, or clear contact selections to target every match.'
    if (pacingMode === 'staggered' && intervalSeconds <= 30) errors.interval = 'The sending interval must be greater than 30 seconds.'
    if (pacingMode === 'batches' && (!Number.isInteger(batchSize) || batchSize < 1)) errors.batchSize = 'Enter a positive batch size.'
    if (!Number.isInteger(batchDelay) || batchDelay < 0) errors.batchDelay = 'Batch delay must be zero or a positive whole number of seconds.'
    if (repeatDaily && (!Number.isInteger(repeatCount) || repeatCount < 1 || repeatCount > 365)) errors.repeatCount = 'Choose between 1 and 365 repeat days.'
    if (mode === 'schedule' && (!scheduledAt || scheduledAt <= minScheduleValue)) errors.scheduledAt = 'Schedule date and time must be strictly in the future. Choose Send now for immediate delivery.'
    return errors
  }

  const currentErrors = errorsFor('schedule')
  const nowErrors = errorsFor('now')
  const fieldError = (key, errors = currentErrors) => showErrors && errors[key]
    ? <span className="field-error"><AlertCircle size={14} />{errors[key]}</span>
    : null

  const uploadPhoto = async (file) => {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setToast('Choose a JPEG, PNG, or WebP image.')
    const remaining = Number(quota.limit_bytes) - Number(quota.used_bytes)
    if (file.size > remaining) return setToast(`This file exceeds your remaining ${formatBytes(remaining)} photo-library storage.`)
    const body = new FormData()
    body.append('image', file)
    setPhotoBusy(true)
    setToast('')
    try {
      const result = await api('/api/client/photos', { method: 'POST', body })
      setPhotos((current) => [result.photo, ...current])
      setQuota((current) => ({ ...current, used_bytes: result.used_bytes }))
      setSelectedPhotoId(result.photo.id)
      setPreview(result.photo.image_url || '')
      if (format === 'text') setFormat('image_caption')
    } catch (error) {
      setToast(error.message)
    } finally {
      setPhotoBusy(false)
    }
  }

  const stepErrorKeys = {
    1: ['caption', 'photo', 'captions'],
    2: ['audience', 'groups', 'contacts'],
    3: ['scheduledAt', 'repeatCount', 'interval', 'batchSize', 'batchDelay'],
    4: [],
  }

  const goNext = () => {
    setShowErrors(true)
    const errors = currentErrors
    if (stepErrorKeys[step].some((key) => errors[key])) {
      setToast(Object.values(errors).find(Boolean) || 'Check the highlighted fields.')
      return
    }
    setToast('')
    setStep((current) => Math.min(4, current + 1))
  }

  const submit = async (mode, allowAllContacts = false) => {
    if (submittingRef.current) return
    setShowErrors(true)
    const errors = errorsFor(mode)
    const validation = Object.values(errors)[0]
    if (validation) {
      setToast(validation)
      return
    }
    if (audience.contacts && !matchingWord.trim() && !contactListId && !allowAllContacts) {
      setPendingSubmitMode(mode)
      return
    }
    submittingRef.current = true
    setSubmitting(true)
    setToast('')
    setSuccess('')
    try {
      const localSchedule = new Date(scheduledAt)
      const body = new FormData()
      const targetType = audience.groups ? 'all_groups' : audience.contacts ? 'contacts' : 'status'
      body.append('target_type', targetType)
      body.append('audience_options', JSON.stringify({
        status: audience.status,
        groups: audience.groups,
        contacts: audience.contacts,
        group_ids: audience.groups && restrictToSelectedGroups ? selectedGroupIds : [],
        contact_list_id: audience.contacts ? contactListId || null : null,
        matching_word: audience.contacts ? matchingWord.trim() : '',
        contact_ids: audience.contacts ? selectedContactIds : [],
        contact_selection_active: audience.contacts && contactSelectionActive,
      }))
      body.append('start_date', `${localSchedule.getFullYear()}-${String(localSchedule.getMonth() + 1).padStart(2, '0')}-${String(localSchedule.getDate()).padStart(2, '0')}`)
      body.append('scheduled_start', `${String(localSchedule.getHours()).padStart(2, '0')}:${String(localSchedule.getMinutes()).padStart(2, '0')}`)
      body.append('send_now', mode === 'now' ? 'true' : 'false')
      body.append('send_interval_seconds', String(intervalSeconds))
      body.append('pacing_mode', pacingMode)
      body.append('batch_size', String(batchSize))
      body.append('batch_delay_seconds', String(batchDelay))
      body.append('recurrence_type', mode === 'schedule' && repeatDaily ? 'daily' : 'one_time')
      body.append('recurrence_count', String(repeatDaily ? repeatCount : 1))
      body.append('run_times', JSON.stringify([`${String(localSchedule.getHours()).padStart(2, '0')}:${String(localSchedule.getMinutes()).padStart(2, '0')}`]))
      if (selectedPhotoId && format !== 'text') body.append('photo_id', selectedPhotoId)
      if (editCampaign && format === 'text') body.append('clear_photo', 'true')
      body.append('caption', format === 'image' || captionMode === 'random_library' ? '' : caption.trim())
      body.append('caption_mode', format === 'image_caption' ? captionMode : 'static')
      body.append('caption_ids', JSON.stringify(format === 'image_caption' && captionMode === 'random_library' ? selectedCaptionIds : []))
      const url = editCampaign ? `/api/client/campaigns/${editCampaign.id}` : '/api/client/campaigns'
      await api(url, { method: editCampaign ? 'PATCH' : 'POST', body })
      setSuccess(mode === 'now' ? 'Send now started. Target 1 is queued immediately; following targets respect your interval.' : 'Campaign saved and scheduled.')
      if (!editCampaign) {
        setCaption('')
        setSelectedPhotoId('')
        setPreview('')
        setAudience({ status: false, groups: false, contacts: false })
        setSelectedContactIds([])
        setContactSelectionActive(false)
        setShowErrors(false)
        setStep(1)
      }
    } catch (error) {
      setToast(error.message)
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const scheduleText = pacingMode === 'staggered'
    ? `Targets are spaced ${intervalSeconds} seconds apart.`
    : pacingMode === 'burst'
      ? 'All due targets are dispatched immediately. Sending a large burst can trigger WhatsApp limits.'
      : `Targets are dispatched in batches of ${batchSize}; ${batchDelay ? `${batchDelay}s between batches.` : 'no delay between batches.'}`

  if (loading) return <Spinner label="Preparing campaign composer..." />

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">Campaign studio</span>
          <h1>{editCampaign ? 'Edit campaign' : 'Create a post'}</h1>
          <p>Build your message, choose the audience, set the pace, then review before sending.</p>
        </div>
      </div>

      <div className="composer-stepper" aria-label="Campaign steps">
        {steps.map(([label, description], index) => {
          const number = index + 1
          return (
            <button
              key={label}
              type="button"
              className={`step-item ${step === number ? 'active' : ''} ${step > number ? 'done' : ''}`}
              onClick={() => setStep(number)}
            >
              <span className="step-number">{step > number ? <Check size={15} /> : number}</span>
              <span><strong>{label}</strong><small>{description}</small></span>
            </button>
          )
        })}
      </div>

      <form className="campaign-composer" onSubmit={(event) => { event.preventDefault(); submit('schedule') }}>
        <div className="composer-main">
          {step === 1 && (
            <section className="card composer-section">
              <div className="composer-section-title"><span>01</span><div><h2>Post content</h2><p>Text, image, or both. Images are stored in your Photo Library.</p></div></div>
              <div className="format-grid">
                {[
                  ['text', 'Text only', 'Send a text message'],
                  ['image', 'Image only', 'Send an image without a caption'],
                  ['image_caption', 'Image + caption', 'Send an image with copy'],
                ].map(([value, title, description]) => (
                  <button key={value} type="button" className={`format-card ${format === value ? 'active' : ''}`} onClick={() => setFormat(value)}>
                    <strong>{title}</strong><span>{description}</span>
                  </button>
                ))}
              </div>
              {format === 'text' && (
                <label className="composer-field">
                  Post text
                  <textarea rows="6" value={caption} onChange={(event) => setCaption(event.target.value)} placeholder="Write your post..." />
                  {fieldError('caption')}
                </label>
              )}
              {format !== 'text' && (
                <div className="media-picker">
                  <div className="media-picker-head">
                    <div><h3>Choose an image</h3><p>{formatBytes(quota.used_bytes)} of {formatBytes(quota.limit_bytes)} used in your 10 MB library</p></div>
                    <label className={`btn btn-secondary ${photoBusy ? 'disabled' : ''}`}>
                      <ImagePlus size={17} />
                      {photoBusy ? 'Uploading…' : 'Upload from device'}
                      <input hidden type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy} onChange={(event) => { uploadPhoto(event.target.files?.[0]); event.target.value = '' }} />
                    </label>
                  </div>
                  {fieldError('photo')}
                  {preview && (
                    <div className="selected-image-preview">
                      <img src={preview} alt="Selected campaign image" />
                      <div><strong>{selectedPhoto?.file_name || 'Selected image'}</strong><span>Ready to attach to this campaign</span></div>
                      <button type="button" className="icon-button" onClick={() => { setSelectedPhotoId(''); setPreview('') }} aria-label="Remove image"><X size={16} /></button>
                    </div>
                  )}
                  {photos.length
                    ? <div className="saved-image-grid">{photos.map((photo) => (
                      <button type="button" key={photo.id} className={`saved-image-option ${selectedPhotoId === photo.id ? 'selected' : ''}`} onClick={() => { setSelectedPhotoId(photo.id); setPreview(photo.image_url || '') }}>
                        <img src={photo.image_url || ''} alt={photo.file_name} />
                        <span>{photo.file_name}</span>
                        {selectedPhotoId === photo.id && <i><Check size={14} /></i>}
                      </button>
                    ))}</div>
                    : <div className="media-empty"><ImageIcon size={28} /><span>No saved images yet. Upload one from your device.</span></div>}
                </div>
              )}
              {format === 'image_caption' && (
                <div className="caption-options">
                  <label className="composer-field">
                    Caption
                    <textarea rows="4" value={caption} onChange={(event) => setCaption(event.target.value)} placeholder="Add a caption..." disabled={captionMode === 'random_library'} />
                    {fieldError('caption')}
                  </label>
                  <label className="inline-toggle">
                    <input type="checkbox" checked={captionMode === 'random_library'} onChange={(event) => setCaptionMode(event.target.checked ? 'random_library' : 'static')} />
                    <span><strong>Choose a random saved caption per target</strong><small>Uses only captions selected below.</small></span>
                  </label>
                  {captionMode === 'random_library' && (
                    <div className="caption-choice-list">
                      {fieldError('captions')}
                      {captions.length
                        ? captions.map((item) => (
                          <label key={item.id}>
                            <input type="checkbox" checked={selectedCaptionIds.includes(item.id)} onChange={(event) => setSelectedCaptionIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />
                            {item.caption}
                          </label>
                        ))
                        : <p>No saved captions. Add some in Captions Library.</p>}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {step === 2 && (
            <section className="card composer-section">
              <div className="composer-section-title"><span>02</span><div><h2>Audience</h2><p>Choose where this post should be delivered. Switches are independent.</p></div></div>
              <div className="audience-toggle-grid">
                <AudienceToggle checked={audience.status} onChange={() => updateAudience('status')} title="WhatsApp Status" detail="Publish once to your status" />
                <AudienceToggle checked={audience.groups} onChange={() => updateAudience('groups')} title="Eligible groups" detail={`${eligibleGroups.length} enabled and postable groups`} />
                <AudienceToggle checked={audience.contacts} onChange={() => updateAudience('contacts')} title="Synced contacts" detail="Send to matching or listed contacts" />
              </div>
              {fieldError('audience')}
              {audience.groups && (
                <div className="audience-extra">
                  {unavailableGroupCount > 0 && (
                    <div className="audience-note"><AlertCircle size={16} /><span>{unavailableGroupCount} group{unavailableGroupCount === 1 ? '' : 's'} are unavailable because they are admin-only, disabled, or marked never-receive.</span></div>
                  )}
                  <label className="inline-toggle">
                    <input type="checkbox" checked={restrictToSelectedGroups} onChange={(event) => setRestrictToSelectedGroups(event.target.checked)} />
                    <span><strong>Choose specific groups</strong><small>Otherwise, use all enabled eligible groups.</small></span>
                  </label>
                  {fieldError('groups')}
                  {restrictToSelectedGroups && (
                    <div className="composer-group-list">
                      {groups.map((group) => {
                        const unavailable = !group.postable || group.enabled === false || group.never_receive
                        const reason = !group.postable ? 'Admin-only restricted' : unavailable ? 'Disabled in audience settings' : `${group.participant_count || 0} members · Eligible`
                        return (
                          <label key={group.jid} className={unavailable ? 'disabled-group' : ''}>
                            <input type="checkbox" disabled={unavailable} checked={selectedGroupIds.includes(group.jid)} onChange={() => toggleGroup(group.jid)} />
                            <span><strong>{group.name}</strong><small>{reason}</small></span>
                          </label>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
              {audience.contacts && (
                <div className="audience-extra contact-filters">
                  <label className="composer-field">
                    Matching word
                    <span className="field-help">Filters synced contact names. Leave blank to use all synced contacts unless a list is selected.</span>
                    <input value={matchingWord} onChange={(event) => { setMatchingWord(event.target.value); setMatchedContacts([]); setSelectedContactIds([]); setContactSelectionActive(false) }} placeholder="For example: customers" />
                  </label>
                  <label className="composer-field">
                    Saved contact list
                    <select value={contactListId} onChange={(event) => { setContactListId(event.target.value); setSelectedContactIds([]); setContactSelectionActive(false) }}>
                      <option value="">No list selected</option>
                      {lists.map((list) => <option key={list.id} value={list.id}>{list.name} ({list.member_count || 0})</option>)}
                    </select>
                  </label>
                  {fieldError('contacts')}
                  {matchingWord.trim() && (
                    <div className="matched-contact-picker">
                      <div className="matched-contact-picker-head">
                        <div><strong>Matching contacts</strong><span>{matchedContacts.length} found{contactSelectionActive ? ` · ${selectedContactIds.length} selected` : ''}</span></div>
                        <button type="button" className="btn btn-secondary btn-small" disabled={!matchedContacts.length} onClick={toggleAllMatchedContacts}>{allMatchedSelected ? 'Deselect all' : 'Select all matches'}</button>
                      </div>
                      <div className="matched-contact-list">
                        {matchedContacts.map((contact) => (
                          <label key={contact.id}>
                            <input type="checkbox" checked={selectedContactIds.includes(contact.id)} onChange={() => toggleMatchedContact(contact.id)} />
                            <span><strong>{contact.name || contact.phone || contact.jid}</strong><small>{contact.phone || contact.jid}</small></span>
                          </label>
                        ))}
                        {!matchedContacts.length && <span className="matched-contact-empty">No synced contacts match that word.</span>}
                      </div>
                      <small className="field-help">Selecting any contacts switches delivery to only the checked matches. Leave all unchecked to send to every matching contact.</small>
                    </div>
                  )}
                  {contactsWarning && (
                    <div className="audience-warning"><Users size={18} /><span><strong>All synced contacts will be targeted.</strong> Add a matching word or select a contact list to narrow the audience.</span></div>
                  )}
                </div>
              )}
              <div className="audience-count-note">
                <div>Estimated delivery targets: <strong>{typeof estimatedCount === 'number' ? estimatedCount : estimatedCount === 'all' ? 'all synced contacts' : estimatedCount}</strong></div>
                <span>Each selected WhatsApp group receives one post; its members are not counted as separate targets.</span>
              </div>
            </section>
          )}

          {step === 3 && (
            <section className="card composer-section">
              <div className="composer-section-title"><span>03</span><div><h2>Delivery</h2><p>Send immediately or schedule for later, then choose a safe pace.</p></div></div>
              <label className="composer-field">
                Schedule date & time
                <input type="datetime-local" value={scheduledAt} min={minScheduleValue} onChange={(event) => setScheduledAt(event.target.value)} />
                <span className="field-help">Must be strictly in the future. Send now ignores this field.</span>
                {fieldError('scheduledAt')}
              </label>
              <label className="inline-toggle">
                <input type="checkbox" checked={repeatDaily} onChange={(event) => setRepeatDaily(event.target.checked)} />
                <span><strong>Repeat daily</strong><small>Keep this delivery schedule for multiple days.</small></span>
              </label>
              {repeatDaily && (
                <label className="composer-field">
                  Number of days
                  <input type="number" min="1" max="365" value={repeatCount} onChange={(event) => setRepeatCount(Number(event.target.value))} />
                  {fieldError('repeatCount')}
                </label>
              )}
              <label className="composer-field">
                Pacing mode
                <select value={pacingMode} onChange={(event) => setPacingMode(event.target.value)}>
                  <option value="staggered">Staggered</option>
                  <option value="burst">All at once (burst)</option>
                  <option value="batches">Batches</option>
                </select>
                <span className="field-help">
                  {pacingMode === 'staggered' ? 'Targets go out one after another with a gap between them.'
                    : pacingMode === 'batches' ? 'Targets are split into groups with a pause between groups.'
                      : 'Every due target is dispatched at the same time.'}
                </span>
              </label>
              {pacingMode === 'staggered' && (
                <label className="composer-field">
                  Seconds between targets
                  <input type="number" min="31" value={intervalSeconds} onChange={(event) => setIntervalSeconds(Number(event.target.value))} />
                  <span className="field-help">Must be more than 30 seconds.</span>
                  {fieldError('interval')}
                </label>
              )}
              {pacingMode === 'burst' && (
                <div className="wallet-warning"><strong>Ban-risk warning</strong><span>Sending many messages at once may trigger WhatsApp limits or account restrictions. Use at your own risk.</span></div>
              )}
              {pacingMode === 'batches' && (
                <>
                  <label className="composer-field">
                    Batch size
                    <select value={[100, 200, 300].includes(Number(batchSize)) ? batchSize : 'custom'} onChange={(event) => setBatchSize(event.target.value === 'custom' ? 0 : Number(event.target.value))}>
                      <option value="100">100 targets</option><option value="200">200 targets</option><option value="300">300 targets</option><option value="custom">Custom</option>
                    </select>
                    {fieldError('batchSize')}
                  </label>
                  {![100, 200, 300].includes(Number(batchSize)) && (
                    <label className="composer-field">
                      Custom batch size
                      <input type="number" min="1" value={batchSize || ''} onChange={(event) => setBatchSize(Number(event.target.value))} />
                      {fieldError('batchSize')}
                    </label>
                  )}
                  <label className="composer-field">
                    Delay between batches (seconds)
                    <input type="number" min="0" value={batchDelay} onChange={(event) => setBatchDelay(Number(event.target.value))} />
                    <span className="field-help">0 dispatches each batch immediately.</span>
                    {fieldError('batchDelay')}
                  </label>
                </>
              )}
              <div className="schedule-estimate"><CalendarClock size={17} /><span>{scheduleText}</span></div>
            </section>
          )}

          {step === 4 && (
            <section className="card composer-section review-section">
              <div className="composer-section-title"><span>04</span><div><h2>Review</h2><p>Confirm the details below before you send or schedule.</p></div></div>
              <div className="review-grid">
                <div className="review-card"><span>Content</span><strong>{format === 'text' ? 'Text post' : format === 'image' ? 'Image post' : 'Image + caption'}</strong><p>{captionPreview || 'No text added'}</p><button type="button" className="text-button" onClick={() => setStep(1)}>Edit content</button></div>
                <div className="review-card"><span>Audience</span><strong>{audienceLabel}</strong><p>Estimated delivery targets: {typeof estimatedCount === 'number' ? estimatedCount : estimatedCount === 'all' ? 'all synced contacts' : estimatedCount}</p><button type="button" className="text-button" onClick={() => setStep(2)}>Edit audience</button></div>
                <div className="review-card"><span>Schedule</span><strong>{new Date(scheduledAt).toLocaleString()}</strong><p>{repeatDaily ? `Repeats daily for ${repeatCount} day${repeatCount === 1 ? '' : 's'} when scheduled; Send now is one-time.` : 'One-time delivery.'}</p><button type="button" className="text-button" onClick={() => setStep(3)}>Edit schedule</button></div>
                <div className="review-card"><span>Pacing</span><strong>{pacingMode === 'staggered' ? 'Staggered' : pacingMode === 'batches' ? 'Batches' : 'All at once'}</strong><p>{scheduleText}</p><button type="button" className="text-button" onClick={() => setStep(3)}>Edit pacing</button></div>
              </div>
              {(Object.keys(currentErrors).length > 0 || Object.keys(nowErrors).length > 0) && (
                <div className="review-errors">
                  <strong><AlertCircle size={16} /> Check before sending</strong>
                  <ul>{[...new Set([...Object.values(currentErrors), ...Object.values(nowErrors)])].map((message) => <li key={message}>{message}</li>)}</ul>
                </div>
              )}
              <div className="composer-actions review-actions">
                <button type="button" className="btn btn-secondary" disabled={submitting} onClick={() => submit('schedule')}><CalendarClock size={17} />{submitting ? 'Saving…' : 'Save & schedule'}</button>
                <button type="button" className="btn btn-primary" disabled={submitting} onClick={() => submit('now')}><Send size={17} />{submitting ? 'Starting…' : 'Send now'}</button>
              </div>
              {editCampaign && <button type="button" className="text-button" onClick={() => navigate('/app/campaigns')}>Cancel editing</button>}
            </section>
          )}

          {step < 4 && (
            <div className="composer-nav">
              <button type="button" className="btn btn-ghost" disabled={step === 1} onClick={() => setStep((current) => Math.max(1, current - 1))}><ArrowLeft size={17} />Back</button>
              <button type="button" className="btn btn-primary" onClick={goNext}><span>Continue to {steps[step]?.[0] || 'next step'}</span><ArrowRight size={17} /></button>
            </div>
          )}
        </div>

        <aside className={`composer-preview ${previewOpen ? 'preview-open' : ''}`}>
          <button type="button" className="preview-toggle" onClick={() => setPreviewOpen(!previewOpen)} aria-expanded={previewOpen}>
            <span>Live preview</span><ChevronDown size={18} />
          </button>
          <div className="card preview-card">
            <div className="preview-heading"><span className="eyebrow">Live preview</span><strong>WhatsApp message</strong></div>
            <div className="phone-preview">
              <div className="phone-header"><span>WhatsApp</span><span>Preview</span></div>
              <div className="phone-body">
                <div className="chat-bubble">
                  {preview && <img src={preview} alt="Campaign preview" />}
                  {(captionPreview || !preview) && <p>{captionPreview || 'Your message will appear here as you write.'}</p>}
                </div>
                <span className="chat-meta">Not sent · {audienceLabel}</span>
              </div>
            </div>
            <div className="preview-summary">
              <div><span>Content</span><strong>{format === 'text' ? 'Text' : format === 'image' ? 'Image' : 'Image + caption'}</strong></div>
              <div><span>Audience</span><strong>{audienceLabel}</strong></div>
              <div><span>Timing</span><strong>{modeLabel(scheduledAt)}</strong></div>
            </div>
          </div>
          <div className="card preview-help">
            <CheckCircle2 size={18} />
            <div><strong>What happens next</strong><p>You can review every detail before sending. Scheduled campaigns stay editable until their first target is delivered.</p></div>
          </div>
        </aside>
      </form>

      {pendingSubmitMode && (
        <div className="wallet-overlay" role="dialog" aria-modal="true">
          <div className="wallet-overlay-card wallet-overlay-enter">
            <button className="wallet-overlay-close" onClick={() => setPendingSubmitMode('')} aria-label="Cancel all-contact warning"><X size={18} /></button>
            <div className="wallet-overlay-icon pending"><Users size={24} /></div>
            <span className="eyebrow">Confirm audience</span>
            <h2>Send to all synced contacts?</h2>
            <p>No matching word or saved list is selected. This campaign will include every contact currently synced to your WhatsApp account, along with any other enabled audiences.</p>
            <div className="wallet-overlay-actions">
              <button className="btn btn-secondary" onClick={() => setPendingSubmitMode('')}>Review audience</button>
              <button className="btn btn-primary" onClick={() => { const mode = pendingSubmitMode; setPendingSubmitMode(''); submit(mode, true) }}>Continue with all contacts</button>
            </div>
          </div>
        </div>
      )}
      <Toast message={toast} onClose={() => setToast('')} />
      <Toast message={success} tone="success" onClose={() => setSuccess('')} />
    </>
  )
}

function modeLabel(value) {
  if (!value) return 'Not set'
  const date = new Date(value)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  return sameDay ? `Today, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : date.toLocaleString()
}

function AudienceToggle({ checked, onChange, title, detail }) {
  return (
    <button type="button" className={`audience-toggle ${checked ? 'active' : ''}`} role="switch" aria-checked={checked} onClick={onChange}>
      <span className="audience-check">{checked && <Check size={16} />}</span>
      <span><strong>{title}</strong><small>{detail}</small></span>
    </button>
  )
}

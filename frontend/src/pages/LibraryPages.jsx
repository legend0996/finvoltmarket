import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { EmptyState, Modal, Spinner, Toast } from '../components/UI'
import { ImagePlus, Pencil, Trash2 } from 'lucide-react'

export function PhotoLibraryPage() {
  const fileRef = useRef(null)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [pendingDelete, setPendingDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await api('/api/client/photos'))
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const upload = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const body = new FormData()
    body.append('image', file)
    setUploading(true)
    setError('')
    setSuccess('')
    try {
      const result = await api('/api/client/photos', { method: 'POST', body })
      setData((current) => ({
        ...current,
        photos: [result.photo, ...current.photos],
        used_bytes: result.used_bytes,
      }))
      setSuccess('Photo saved to your library')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setUploading(false)
    }
  }

  const remove = async () => {
    setDeleting(true)
    try {
      await api(`/api/client/photos/${pendingDelete.id}`, { method: 'DELETE' })
      setData((current) => ({
        ...current,
        photos: current.photos.filter((photo) => photo.id !== pendingDelete.id),
        used_bytes: Math.max(0, current.used_bytes - Number(pendingDelete.file_size_bytes)),
      }))
      setPendingDelete(null)
      setSuccess('Photo removed from your library')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setDeleting(false)
    }
  }

  const used = Number(data?.used_bytes || 0)
  const limit = Number(data?.limit_bytes || 10 * 1024 * 1024)
  const percent = Math.min(100, used / limit * 100)

  if (loading && !data) return <Spinner label="Loading photos..." />
  if (!data) return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Reusable media</span>
        <h1>Photo library</h1>
      </div>
    </div>
    <div className="card page-error">
      <span>{error || 'The photo library is unavailable.'}</span>
      <button className="btn btn-secondary btn-small" onClick={load}>Try again</button>
    </div>
  </>

  return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Reusable media</span>
        <h1>Photo library</h1>
        <p>Keep campaign images organized and ready to reuse. Storage is limited to 10 MB.</p>
      </div>
      <label className={`btn btn-primary ${uploading ? 'disabled' : ''}`}>
        <ImagePlus size={17} />{uploading ? 'Uploading...' : 'Add photo'}
        <input
          ref={fileRef}
          hidden
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={upload}
          disabled={uploading}
        />
      </label>
    </div>
    {error && <div className="card page-error">
      <span>{error}</span>
      <button className="btn btn-secondary btn-small" onClick={load}>Try again</button>
    </div>}
    <section className="card storage-card">
      <div className="storage-summary">
        <div><strong>{(used / 1048576).toFixed(1)} MB</strong><span> of 10.0 MB used</span></div>
        <span>{data.photos?.length || 0} {data.photos?.length === 1 ? 'photo' : 'photos'}</span>
      </div>
      <div className="storage-track"><div style={{ width: `${percent}%` }} /></div>
      <p>Saved photos can be reused across multiple campaigns and schedules. Delete a photo to free storage.</p>
    </section>
    {loading
      ? <Spinner label="Loading photos..." />
      : data.photos?.length
        ? <div className="photo-grid">
          {data.photos.map((photo) => <article className="photo-card" key={photo.id}>
            <img src={photo.image_url || ''} alt={photo.file_name} />
            <div className="photo-meta">
              <strong title={photo.file_name}>{photo.file_name}</strong>
              <span>{(Number(photo.file_size_bytes) / 1048576).toFixed(2)} MB</span>
            </div>
            <button
              className="icon-button danger"
              aria-label={`Delete ${photo.file_name}`}
              onClick={() => setPendingDelete(photo)}
            >
              <Trash2 size={16} />
            </button>
          </article>)}
        </div>
        : <EmptyState
          title="No saved photos"
          text="Upload a photo here, then select it when composing campaigns."
          action={<button className="btn btn-primary" onClick={() => fileRef.current?.click()}>Add your first photo</button>}
        />}
    <Modal
      open={!!pendingDelete}
      title="Delete saved photo?"
      message="This removes the photo from Cloudflare R2 and frees its storage quota. Campaigns with pending deliveries using it cannot be deleted yet."
      confirmLabel="Delete photo"
      onConfirm={remove}
      onClose={() => setPendingDelete(null)}
      loading={deleting}
    />
    <Toast message={error} onClose={() => setError('')} />
    <Toast message={success} tone="success" onClose={() => setSuccess('')} />
  </>
}

export function CaptionsLibraryPage() {
  const textRef = useRef(null)
  const [captions, setCaptions] = useState(null)
  const [loading, setLoading] = useState(true)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [pendingDelete, setPendingDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setCaptions(await api('/api/client/captions'))
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  if (loading && !captions) return <Spinner label="Loading captions..." />
  if (!captions) return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Reusable copy</span>
        <h1>Captions library</h1>
      </div>
    </div>
    <div className="card page-error">
      <span>{error || 'The captions library is unavailable.'}</span>
      <button className="btn btn-secondary btn-small" onClick={load}>Try again</button>
    </div>
  </>

  const save = async (event) => {
    event.preventDefault()
    setError('')
    setSuccess('')
    if (!text.trim()) return setError('Caption text is required')
    try {
      const saved = await api(
        editing ? `/api/client/captions/${editing}` : '/api/client/captions',
        { method: editing ? 'PATCH' : 'POST', body: JSON.stringify({ caption: text }) }
      )
      setCaptions((rows) => editing
        ? rows.map((row) => row.id === saved.id ? saved : row)
        : [saved, ...rows])
      setText('')
      setEditing(null)
      setSuccess(editing ? 'Caption updated' : 'Caption added')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const remove = async () => {
    setDeleting(true)
    try {
      await api(`/api/client/captions/${pendingDelete.id}`, { method: 'DELETE' })
      setCaptions((rows) => rows.filter((row) => row.id !== pendingDelete.id))
      setPendingDelete(null)
      setSuccess('Caption removed')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setDeleting(false)
    }
  }

  return <>
    <div className="page-heading">
      <div>
        <span className="eyebrow">Reusable copy</span>
        <h1>Captions library</h1>
        <p>Save polished copy here and reuse it across image campaigns.</p>
      </div>
    </div>
    {error && <div className="card page-error">
      <span>{error}</span>
      <button className="btn btn-secondary btn-small" onClick={load}>Try again</button>
    </div>}
    <form className="card caption-editor" onSubmit={save}>
      <label>
        {editing ? 'Edit caption' : 'Add a caption'}
        <textarea
          ref={textRef}
          rows="5"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Write a reusable caption..."
        />
      </label>
      <div className="editor-actions">
        <button className="btn btn-primary">{editing ? 'Save changes' : 'Add caption'}</button>
        {editing && <button
          type="button"
          className="btn btn-secondary"
          onClick={() => { setEditing(null); setText('') }}
        >
          Cancel
        </button>}
      </div>
    </form>
    {loading
      ? <Spinner label="Loading captions..." />
      : captions.length
        ? <div className="caption-list">
          {captions.map((caption) => <article className="caption-card" key={caption.id}>
            <p>{caption.caption}</p>
            <div className="caption-card-actions">
              <button
                className="btn btn-secondary btn-small"
                onClick={() => { setEditing(caption.id); setText(caption.caption); textRef.current?.focus() }}
              >
                <Pencil size={14} />Edit
              </button>
              <button
                className="icon-button danger"
                aria-label="Delete caption"
                onClick={() => setPendingDelete(caption)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </article>)}
        </div>
        : <EmptyState
          title="Your caption library is empty"
          text="Add captions here to use random caption rotation in image campaigns."
          action={<button className="btn btn-primary" onClick={() => textRef.current?.focus()}>Add a caption</button>}
        />}
    <Modal
      open={!!pendingDelete}
      title="Delete caption?"
      message="Campaigns configured to use random captions will continue with the remaining saved captions."
      confirmLabel="Delete caption"
      onConfirm={remove}
      onClose={() => setPendingDelete(null)}
      loading={deleting}
    />
    <Toast message={error} onClose={() => setError('')} />
    <Toast message={success} tone="success" onClose={() => setSuccess('')} />
  </>
}

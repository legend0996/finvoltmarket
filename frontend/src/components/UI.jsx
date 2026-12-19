import { useEffect, useRef } from 'react'
import { AlertCircle, CircleCheck, Inbox, LoaderCircle, X } from 'lucide-react'

export function Spinner({ label = 'Loading...' }) {
  return (
    <div className="spinner-row" role="status">
      <LoaderCircle className="spin" size={20} />
      <span>{label}</span>
    </div>
  )
}

export function Toast({ message, tone = 'error', onClose }) {
  if (!message) return null
  return (
    <div className={`toast toast-${tone}`} role="alert">
      {tone === 'error' ? <AlertCircle size={18} /> : <CircleCheck size={18} />}
      <span>{message}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss message">
        <X size={16} />
      </button>
    </div>
  )
}

export function Modal({ open, title, message, confirmLabel = 'Confirm', tone = 'danger', onConfirm, onClose, loading }) {
  const dialogRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    dialogRef.current?.focus()
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        ref={dialogRef}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="modal-close" type="button" onClick={onClose} aria-label="Close dialog">
          <X size={18} />
        </button>
        <h3 id="modal-title">{title}</h3>
        <p>{message}</p>
        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" onClick={onClose}>Cancel</button>
          <button
            className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            type="button"
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export function EmptyState({ title, text, action }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Inbox size={20} /></div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  )
}

export function StatusBadge({ value }) {
  const normalized = String(value || 'unknown').toLowerCase()
  return <span className={`status-badge status-${normalized}`}>{normalized.replaceAll('_', ' ')}</span>
}

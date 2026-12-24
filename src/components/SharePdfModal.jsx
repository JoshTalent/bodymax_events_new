import { useState } from 'react'
import { api } from '../utils/api.js'
import { useToast } from '../context/ToastContext.jsx'
import { Button } from './Button.jsx'
import { Input, Textarea } from './Field.jsx'
import { Spinner } from './Loading.jsx'
import { Modal } from './Modal.jsx'

// Emails an event PDF to one or more addresses. `build` returns { doc, fileName }.
export function SharePdfModal({ open, onClose, eventId, kind, title, placeholder, build }) {
  const { toast } = useToast()
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const send = async () => {
    setBusy(true)
    setError('')
    try {
      const { doc, fileName } = await build()
      const d = await api('/share-results', {
        method: 'POST',
        body: { kind, email, eventId, fileName, pdfBase64: doc.output('datauristring').split(',')[1] || '', message },
      })
      toast(`PDF sent to ${d.to}`)
      setEmail('')
      setMessage('')
      onClose()
    } catch (err) {
      setError(String(err?.message || err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={send} disabled={busy || !email.trim()}>{busy ? <Spinner className="h-4 w-4 border-white" /> : 'Send email'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <Input id="share-email" label="Send to" type="text" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="club@example.com, federation@example.com" />
          <p className="mt-1.5 text-xs text-slate-500">Separate several addresses with commas. They will not see each other.</p>
        </div>
        <Textarea id="share-message" label="Short message (optional)" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={placeholder} />
        {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      </div>
    </Modal>
  )
}

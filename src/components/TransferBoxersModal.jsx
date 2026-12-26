import { useEffect, useMemo, useState } from 'react'
import { api } from '../utils/api.js'
import { useToast } from '../context/ToastContext.jsx'
import { BoxerAvatar } from './BoxerAvatar.jsx'
import { Button } from './Button.jsx'
import { Select } from './Field.jsx'
import { Icon } from './Icons.jsx'
import { Spinner } from './Loading.jsx'
import { Modal } from './Modal.jsx'

const boxers = (n) => `${n} boxer${n === 1 ? '' : 's'}`

// Moves one or more boxers of `group` to another club. `groups` are the clubs
// on the event page and `directory` every club profile.
export function TransferBoxersModal({ eventId, group, groups, directory, onClose, onDone }) {
  const { toast } = useToast()
  const [picked, setPicked] = useState(() => new Set())
  const [target, setTarget] = useState('')
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setPicked(new Set())
    setTarget('')
    setQuery('')
    // Only when another club is opened: a background refresh must not clear
    // what is ticked.
  }, [group?.key])

  const list = useMemo(
    () => [...(group?.boxers || [])].sort((a, b) => (a.boxerId?.fullName || '').localeCompare(b.boxerId?.fullName || '')),
    [group]
  )

  // Clubs in this event first; the rest join the event when chosen. A club
  // typed on the registration form has no profile, only its name.
  const [inEvent, others] = useMemo(() => {
    const here = new Set(groups.map((g) => g.key))
    const byName = (a, b) => a.name.localeCompare(b.name)
    const profiles = directory.map((c) => ({ key: String(c._id), name: c.name, body: { toClubId: c._id } }))
    const typed = groups
      .filter((g) => g.key.startsWith('name:') && g.name !== 'Unattached')
      .map((g) => ({ key: g.key, name: g.name, body: { toName: g.name } }))
    const all = [...profiles, ...typed].filter((c) => c.key !== group?.key)
    return [all.filter((c) => here.has(c.key)).sort(byName), all.filter((c) => !here.has(c.key)).sort(byName)]
  }, [groups, directory, group])

  if (!group) return null

  const q = query.trim().toLowerCase()
  const visible = q ? list.filter((r) => (r.boxerId?.fullName || '').toLowerCase().includes(q)) : list
  const chosen = list.filter((r) => picked.has(r._id))
  const allPicked = visible.length > 0 && visible.every((r) => picked.has(r._id))
  const club = [...inEvent, ...others].find((c) => c.key === target)

  const toggle = (ids, on) =>
    setPicked((prev) => {
      const next = new Set(prev)
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)))
      return next
    })

  const save = async () => {
    setSaving(true)
    try {
      const d = await api('/event-clubs', {
        method: 'PATCH',
        body: { eventId, transfer: { registrationIds: chosen.map((r) => r._id), ...club.body } },
      })
      toast(`${boxers(d.moved)} transferred to ${d.name}`)
      onDone(d)
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Transfer boxers"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={!chosen.length || !club || saving}>
            {saving ? <Spinner className="h-4 w-4 border-white" /> : chosen.length ? `Transfer ${boxers(chosen.length)}` : 'Transfer'}
          </Button>
        </>
      }
    >
      <p className="text-xs font-semibold text-slate-500">From</p>
      <p className="break-words text-base font-black text-slate-900">{group.name}</p>

      <div className="mt-4">
        <Select id="transfer-to" label="To" value={target} onChange={(e) => setTarget(e.target.value)} className="h-11">
          <option value="">Choose the new club</option>
          {inEvent.length > 0 && (
            <optgroup label="Clubs in this event">
              {inEvent.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </optgroup>
          )}
          {others.length > 0 && (
            <optgroup label="Other clubs">
              {others.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </optgroup>
          )}
        </Select>
        {others.some((c) => c.key === target) && (
          <p className="mt-1.5 text-xs text-slate-600">This club will also be added to the event.</p>
        )}
      </div>

      <div className="mt-5 flex items-center justify-between gap-3">
        <p className="text-xs font-bold text-slate-600" role="status">{chosen.length} of {boxers(list.length)} chosen</p>
        <button
          type="button"
          onClick={() => toggle(visible.map((r) => r._id), !allPicked)}
          disabled={!visible.length}
          className="min-h-10 text-xs font-bold text-brand-700 hover:underline disabled:opacity-50"
        >
          {allPicked ? 'Clear all' : 'Choose all'}
        </button>
      </div>
      {list.length > 8 && (
        <label className="mb-2 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 focus-within:border-brand-400 focus-within:bg-white">
          <Icon name="search" className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search boxer"
            aria-label="Search boxer"
            className="h-11 min-w-0 flex-1 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
          />
        </label>
      )}
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
        {visible.map((r) => (
          <li key={r._id}>
            <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 transition hover:bg-slate-50 has-[:checked]:bg-brand-50">
              <input
                type="checkbox"
                checked={picked.has(r._id)}
                onChange={(e) => toggle([r._id], e.target.checked)}
                className="h-5 w-5 shrink-0 accent-brand-600"
              />
              <BoxerAvatar name={r.boxerId?.fullName} photo={r.boxerId?.photoUrl} className="h-9 w-9" />
              <span className="min-w-0">
                <span className="block break-words text-sm font-bold text-slate-900">{r.boxerId?.fullName || 'Boxer'}</span>
                <span className="block break-words text-xs text-slate-500">{r.category?.weight || r.boxerId?.weightCategory || 'No class set'}</span>
              </span>
            </label>
          </li>
        ))}
        {!visible.length && <li className="px-3 py-6 text-center text-sm text-slate-500">No boxer matches this name.</li>}
      </ul>
      <p className="mt-3 text-xs text-slate-600">The new club will show on this event&apos;s draw, fight card, weigh-in and results.</p>
    </Modal>
  )
}

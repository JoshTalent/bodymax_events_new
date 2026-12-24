import { useState } from 'react'
import { idOf } from '../../utils/drawCard.js'
import { ELIGIBLE_STATUS } from '../../utils/drawEngine.js'
import { StatusBadge } from '../Badge.jsx'
import { BoxerAvatar } from '../BoxerAvatar.jsx'
import { Button } from '../Button.jsx'
import { Input, Select } from '../Field.jsx'
import { Icon } from '../Icons.jsx'
import { Spinner } from '../Loading.jsx'
import { Modal } from '../Modal.jsx'
import { EMPTY_MANUAL_BOXER, ManualBoxerFields } from './BoxerForm.jsx'

export function ConfirmModal({ title, message, action, onConfirm, onClose }) {
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="danger" autoFocus onClick={() => { onClose(); onConfirm() }}>{action}</Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-slate-600">{message}</p>
    </Modal>
  )
}

export function EditBoxerModal({ reg, event, onClose, onSave }) {
  const boxer = reg.boxerId || {}
  const [form, setForm] = useState({
    fullName: boxer.fullName || '',
    clubName: reg.clubName || boxer.clubName || '',
    gender: boxer.gender || reg.category?.gender || '',
    weight: reg.category?.weight || boxer.weightCategory || '',
    age: reg.category?.age || boxer.ageCategory || '',
    numberOfBouts: reg.numberOfBouts ?? 1,
    photoUrl: boxer.photoUrl || '',
  })
  const [error, setError] = useState('')
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  // Keep a class that is no longer in the event's list selectable.
  const options = (list = [], value) => (value && !list.includes(value) ? [value, ...list] : list)

  const submit = (e) => {
    e.preventDefault()
    const photoUrl = form.photoUrl.trim()
    if (!form.fullName.trim()) return setError("Enter the boxer's full name")
    if (photoUrl && !/^https?:\/\//i.test(photoUrl)) return setError('The photo link must start with http:// or https://')
    onSave(reg, { ...form, fullName: form.fullName.trim(), clubName: form.clubName.trim(), photoUrl })
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit boxer"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="edit-boxer">Save</Button>
        </>
      }
    >
      <form id="edit-boxer" onSubmit={submit} className="space-y-4">
        <div className="flex items-end gap-3">
          <BoxerAvatar name={form.fullName} photo={form.photoUrl.trim()} className="h-16 w-16" />
          <div className="min-w-0 flex-1">
            <Input id="eb-photo" label="Photo link (optional)" type="url" value={form.photoUrl} onChange={set('photoUrl')} placeholder="https://" className="h-11" />
          </div>
        </div>
        <Input id="eb-name" label="Full name" value={form.fullName} onChange={set('fullName')} className="h-11" />
        <Input id="eb-club" label="Club" value={form.clubName} onChange={set('clubName')} placeholder="Empty for an individual boxer" className="h-11" />
        <div className="grid grid-cols-2 gap-3">
          <Select id="eb-weight" label="Weight class" value={form.weight} onChange={set('weight')} className="h-11">
            <option value="">None</option>
            {options(event.weightCategories, form.weight).map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Select id="eb-age" label="Age group" value={form.age} onChange={set('age')} className="h-11">
            <option value="">None</option>
            {options(event.ageCategories, form.age).map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Select id="eb-gender" label="Gender" value={form.gender} onChange={set('gender')} className="h-11">
            <option value="">Not set</option>
            <option value="M">Male</option>
            <option value="F">Female</option>
          </Select>
          <Input id="eb-bouts" label="Bouts played" type="number" min="0" inputMode="numeric" value={form.numberOfBouts} onChange={set('numberOfBouts')} className="h-11" />
        </div>
        <p className="text-xs text-slate-500">Changing the weight class does not move the boxer to another bout.</p>
        {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      </form>
    </Modal>
  )
}

// Fill an empty corner: one tap on a boxer places them.
export function FillCornerModal({ bout, side, entries, event, isPro, onClose, onPick, onCreate }) {
  const opponent = bout.boxerAId || bout.boxerBId
  const weight = bout.category?.weight || opponent?.category?.weight || ''
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ ...EMPTY_MANUAL_BOXER, weight, age: opponent?.category?.age || '' })

  const q = query.trim().toLowerCase()
  const rank = (r) => (r.category?.weight === weight ? 0 : 2) + (ELIGIBLE_STATUS.includes(r.status) ? 0 : 1)
  const list = entries
    .filter((r) => !q || `${r.boxerId?.fullName} ${r.clubName || r.boxerId?.clubName}`.toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b) || (a.boxerId?.fullName || '').localeCompare(b.boxerId?.fullName || ''))

  const create = async () => {
    setBusy(true)
    try {
      await onCreate(form)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Bout ${bout.boutNumber}, ${side === 'A' ? 'red' : 'blue'} corner`}>
      <div className="space-y-4">
        {opponent && <p className="text-sm text-slate-600">Boxing against <span className="font-bold text-slate-900">{opponent.boxerId?.fullName}</span>{weight && `, ${weight}`}</p>}
        {!isPro && (
          <Button variant="secondary" className="w-full" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
            <Icon name={adding ? 'chevronDown' : 'usersPlus'} className="h-4 w-4" />
            {adding ? 'Choose a registered boxer' : 'Add a new boxer'}
          </Button>
        )}
        {adding ? (
          <>
            <ManualBoxerFields form={form} setForm={setForm} event={event} />
            <Button className="w-full" onClick={create} disabled={busy}>
              {busy ? <Spinner className="h-4 w-4 border-white" /> : 'Add and place in bout'}
            </Button>
          </>
        ) : (
          <>
            {entries.length > 6 && <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search boxer or club" aria-label="Search boxer or club" className="h-11" />}
            {list.length === 0 && <p className="py-4 text-center text-sm text-slate-500">{q ? 'No boxer matches.' : 'Every registered boxer already has a bout.'}</p>}
            <ul className="divide-y divide-slate-100">
              {list.map((r) => (
                <li key={idOf(r)}>
                  <button type="button" onClick={() => onPick(r)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-slate-50 active:bg-slate-100">
                    <BoxerAvatar name={r.boxerId?.fullName} photo={r.boxerId?.photoUrl} className="h-10 w-10" />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-bold text-slate-900">{r.boxerId?.fullName || 'Boxer'}</span>
                      <span className="block truncate text-xs text-slate-500">{r.clubName || r.boxerId?.clubName || 'Individual'}</span>
                      <span className="block text-xs font-semibold text-amber-700">{r.category?.weight || 'No weight class'}</span>
                    </span>
                    {!ELIGIBLE_STATUS.includes(r.status) && <StatusBadge status={r.status} />}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Modal>
  )
}

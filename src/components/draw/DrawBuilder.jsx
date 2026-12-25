import { useMemo, useRef, useState } from 'react'
import { cn } from '../../utils/cn.js'
import { idOf } from '../../utils/drawCard.js'
import { generatePairings, loadRules } from '../../utils/drawEngine.js'
import { Button } from '../Button.jsx'
import { Input } from '../Field.jsx'
import { Icon } from '../Icons.jsx'
import { Spinner } from '../Loading.jsx'
import { Modal } from '../Modal.jsx'
import { EMPTY_MANUAL_BOXER, ManualBoxerFields } from './BoxerForm.jsx'

const nameOf = (r) => r?.boxerId?.fullName || 'Boxer'
const clubOf = (r) => r?.clubName || r?.boxerId?.clubName || 'Individual'
const weightOf = (r) => r?.category?.weight || ''

// Pair boxers by hand. `bouts` is the current draw in this scope, `pool` the
// eligible boxers who can be placed. A bout whose boxers stay the same keeps
// its result when saved.
export function DrawBuilder({ event, isPro, scopeLabel, scope, bouts, pool, entries, startWith = '', onAddBoxer, onClose, onSave }) {
  const nextKey = useRef(0)
  const row = (patch = {}) => ({ key: nextKey.current++, boutId: '', a: '', b: '', rounds: 3, minutes: 3, time: '', ...patch })
  const [rows, setRows] = useState(() => {
    const current = bouts.map((b) =>
      row({ boutId: idOf(b), a: idOf(b.boxerAId), b: idOf(b.boxerBId), rounds: b.numberOfRounds ?? '', minutes: b.minutesPerRound ?? '', time: b.scheduledTime || '' })
    )
    return startWith || !current.length ? [...current, row({ a: startWith })] : current
  })
  const headline = bouts.find((b) => b.titleFight)
  const [title, setTitle] = useState({ on: !!headline, name: headline?.titleName || '', body: headline?.sanctioningBody || '' })
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ ...EMPTY_MANUAL_BOXER, weight: scope.weight, age: scope.age })
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')

  const byId = useMemo(() => new Map(entries.map((r) => [idOf(r), r])), [entries])
  const used = new Set(rows.flatMap((r) => [r.a, r.b]).filter(Boolean))
  const free = pool.filter((r) => !used.has(idOf(r)))

  const update = (key, patch) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  const autoPair = () => {
    const { pairs, unpaired } = generatePairings(free, loadRules(event._id))
    setRows((all) => [
      ...all.filter((r) => r.a || r.b),
      ...pairs.map((p) => row({ a: String(p.a.id), b: String(p.b.id) })),
      ...unpaired.map((p) => row({ a: String(p.id) })),
    ])
    setNote(`${pairs.length} bout${pairs.length === 1 ? '' : 's'} added${unpaired.length ? `, ${unpaired.length} boxer${unpaired.length === 1 ? '' : 's'} left with a bye` : ''}.`)
  }

  const addBoxer = async () => {
    setBusy('boxer')
    try {
      if (await onAddBoxer(form)) {
        setForm({ ...EMPTY_MANUAL_BOXER, weight: scope.weight, age: scope.age })
        setAdding(false)
      }
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    setBusy('save')
    try {
      await onSave(rows.filter((r) => r.a || r.b), title)
    } finally {
      setBusy('')
    }
  }

  const corner = (r, side) => {
    const red = side === 'a'
    const current = r[side] && byId.get(r[side])
    const options = current ? [current, ...free] : free
    return (
      <label className="relative block min-w-0 pl-3">
        <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1 rounded-full', red ? 'bg-red-600' : 'bg-blue-600')} />
        <span className="sr-only">{red ? 'Red corner' : 'Blue corner'}</span>
        <select
          value={r[side]}
          onChange={(e) => update(r.key, { [side]: e.target.value })}
          className={cn(
            'h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10',
            r[side] ? 'font-bold text-slate-900' : 'text-slate-500'
          )}
        >
          <option value="">{red ? 'Red corner, empty' : 'Blue corner, empty'}</option>
          {options.map((o) => (
            <option key={idOf(o)} value={idOf(o)}>
              {[nameOf(o), clubOf(o), weightOf(o)].filter(Boolean).join(', ')}
            </option>
          ))}
        </select>
      </label>
    )
  }

  const small = 'h-9 w-16 rounded-lg border border-slate-200 bg-white px-2 text-center text-sm font-bold tabular-nums text-slate-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10'

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${bouts.length ? 'Edit pairings' : 'Create draw'}, ${scopeLabel}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={!!busy || used.size === 0}>
            {busy === 'save' ? <Spinner className="h-4 w-4 border-white" /> : 'Save draw'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 basis-40 text-sm text-slate-600">
            {free.length ? `${free.length} boxer${free.length === 1 ? '' : 's'} still without a bout. They stay off the card if you save now.` : 'Every eligible boxer here has a bout.'}
          </p>
          <Button size="sm" variant="secondary" onClick={autoPair} disabled={free.length < 2}>
            <Icon name="sparkles" className="h-3.5 w-3.5" />Pair the rest
          </Button>
          {!isPro && (
            <Button size="sm" variant="secondary" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
              <Icon name="usersPlus" className="h-3.5 w-3.5" />New boxer
            </Button>
          )}
        </div>
        {note && <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{note}</p>}

        {adding && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <ManualBoxerFields form={form} setForm={setForm} event={event} />
            <Button size="sm" className="mt-3" onClick={addBoxer} disabled={!!busy}>
              {busy === 'boxer' ? <Spinner className="h-4 w-4 border-white" /> : 'Add boxer'}
            </Button>
          </div>
        )}

        {isPro && (
          <div className="rounded-xl border border-slate-200 p-3">
            <label className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <input type="checkbox" checked={title.on} onChange={(e) => setTitle((t) => ({ ...t, on: e.target.checked }))} className="h-4 w-4 rounded" />
              The main event is a title fight
            </label>
            {title.on && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input id="title-name" label="Title" value={title.name} onChange={(e) => setTitle((t) => ({ ...t, name: e.target.value }))} placeholder="Undisputed Championship" />
                <Input id="title-body" label="Sanctioning body" value={title.body} onChange={(e) => setTitle((t) => ({ ...t, body: e.target.value }))} placeholder="e.g. WBC" />
              </div>
            )}
            <p className="mt-2 text-xs text-slate-500">Bout 1 is the main event and bout 2 the co-main.</p>
          </div>
        )}

        <ol className="space-y-3">
          {rows.map((r, i) => {
            const [wa, wb] = [weightOf(byId.get(r.a)), weightOf(byId.get(r.b))]
            return (
              <li key={r.key} className="rounded-xl border border-slate-200 p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {corner(r, 'a')}
                  {corner(r, 'b')}
                </div>
                {r.a && r.b && wa !== wb && <p className="mt-2 text-xs font-semibold text-amber-800">Different weight classes: {wa || 'none'} and {wb || 'none'}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-semibold text-slate-600">
                  <span className="flex h-8 min-w-8 items-center justify-center rounded-lg bg-slate-950 px-1.5 font-black tabular-nums text-white">{i + 1}</span>
                  <label className="flex items-center gap-1.5">Rounds<input type="number" min="1" inputMode="numeric" value={r.rounds} onChange={(e) => update(r.key, { rounds: e.target.value })} className={small} /></label>
                  <label className="flex items-center gap-1.5">Min<input type="number" min="1" inputMode="numeric" value={r.minutes} onChange={(e) => update(r.key, { minutes: e.target.value })} className={small} /></label>
                  {isPro && <label className="flex items-center gap-1.5">Time<input type="time" value={r.time} onChange={(e) => update(r.key, { time: e.target.value })} className={cn(small, 'w-28')} /></label>}
                  <button type="button" aria-label={`Remove bout ${i + 1}`} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))} className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-rose-50 hover:text-rose-700">
                    <Icon name="close" className="h-4 w-4" />
                  </button>
                </div>
              </li>
            )
          })}
        </ol>
        <Button variant="secondary" className="w-full" onClick={() => setRows((all) => [...all, row()])}>
          <Icon name="plus" className="h-4 w-4" />Add bout
        </Button>
      </div>
    </Modal>
  )
}

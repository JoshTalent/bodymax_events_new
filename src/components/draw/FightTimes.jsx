import { useEffect, useState } from 'react'
import { DEFAULT_BOUT_INTERVAL } from '../../utils/boutSchedule.js'
import { cn } from '../../utils/cn.js'
import { Button } from '../Button.jsx'

const panel = 'rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]'

// Amateur cards: set the first bout's time once; every later bout follows at a
// fixed gap, so nobody has to type a time per bout.
export function FightTimes({ schedule, onSave }) {
  const saved = { start: schedule?.startTime || '', gap: String(Number(schedule?.intervalMinutes) || DEFAULT_BOUT_INTERVAL) }
  const [form, setForm] = useState(saved)
  useEffect(() => setForm({ start: saved.start, gap: saved.gap }), [saved.start, saved.gap])

  const gap = Number(form.gap)
  const valid = Number.isInteger(gap) && gap >= 1 && gap <= 180
  const dirty = form.start !== saved.start || form.gap !== saved.gap
  const field = 'h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold tabular-nums text-slate-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10'

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (valid && dirty) onSave({ startTime: form.start, intervalMinutes: gap })
      }}
      className={cn(panel, 'flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3')}
    >
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
        First bout at
        <input type="time" value={form.start} onChange={(e) => setForm((f) => ({ ...f, start: e.target.value }))} className={field} />
      </label>
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
        then every
        <input type="number" min="1" max="180" inputMode="numeric" value={form.gap} onChange={(e) => setForm((f) => ({ ...f, gap: e.target.value }))} className={cn(field, 'w-16 px-2 text-center', !valid && 'border-rose-400')} />
        min
      </label>
      {dirty ? (
        <Button type="submit" size="sm" className="h-10" disabled={!valid}>Save times</Button>
      ) : saved.start ? (
        <button type="button" onClick={() => onSave({ startTime: '', intervalMinutes: gap })} className="h-10 text-xs font-bold text-slate-500 transition hover:text-rose-700">Clear times</button>
      ) : (
        <p className="text-xs text-slate-500">Every bout then gets its own time.</p>
      )}
    </form>
  )
}

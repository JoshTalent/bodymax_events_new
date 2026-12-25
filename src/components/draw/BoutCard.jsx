import { memo, useEffect, useState } from 'react'
import { cn } from '../../utils/cn.js'
import { hasResult, idOf } from '../../utils/drawCard.js'
import { BoxerAvatar } from '../BoxerAvatar.jsx'
import { Icon } from '../Icons.jsx'

const STATUS = {
  in_progress: { label: 'Live now', cls: 'bg-rose-600 text-white' },
  postponed: { label: 'Postponed', cls: 'bg-orange-100 text-orange-800' },
  cancelled: { label: 'Cancelled', cls: 'bg-slate-200 text-slate-600' },
}
const BILLING = { main_event: 'Main event', co_main: 'Co-main', undercard: 'Undercard', prelim: 'Prelim' }

const iconButton =
  'inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 active:scale-95 disabled:pointer-events-none disabled:opacity-25 sm:h-9 sm:w-9'

function boxerOf(reg) {
  const boxer = reg?.boxerId || {}
  const record = boxer.boxingRecord
  return {
    name: boxer.fullName || 'Boxer',
    club: reg?.clubName || boxer.clubName || 'Individual',
    photo: boxer.photoUrl || '',
    age: reg?.category?.age || '',
    record: record && (record.wins || record.losses || record.draws) ? `${record.wins || 0}-${record.losses || 0}-${record.draws || 0}` : '',
  }
}

const methodOf = (bout) => bout.result?.proMethod || bout.result?.method || 'Decision'

// How one corner came out: 'win', 'loss', or null while undecided, on a bye, or
// when nobody won.
function outcome(bout, reg) {
  const winner = idOf(bout.winnerId)
  if (!reg || !winner || !bout.boxerAId || !bout.boxerBId || !['completed', 'walkover'].includes(bout.status) || /draw|no contest/i.test(methodOf(bout))) return null
  return winner === idOf(reg) ? 'win' : 'loss'
}

function Tag({ result, reg, row }) {
  if (reg.status === 'not_eligible') return <span className="shrink-0 rounded-md bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700">Not eligible</span>
  if (result === 'win') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-black uppercase text-white">
        {!row && <Icon name="trophy" className="h-3 w-3" />}Won
      </span>
    )
  }
  if (result === 'loss') return <span className="shrink-0 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-black uppercase text-slate-500">Lost</span>
  return null
}

function Corner({ bout, side, row, on }) {
  const reg = side === 'A' ? bout.boxerAId : bout.boxerBId
  const red = side === 'A'
  const strip = <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', red ? 'bg-red-600' : 'bg-blue-600')} />
  const label = red ? 'red' : 'blue'

  if (!reg) {
    return (
      <button type="button" onClick={() => on.fill(bout, side)} className={cn('group relative flex w-full items-center gap-3 pl-5 pr-4 text-left transition hover:bg-slate-50', row ? 'min-h-[52px] py-2' : 'min-h-[68px] py-3')}>
        {strip}
        <span className={cn('flex shrink-0 items-center justify-center rounded-xl border-2 border-dashed', row ? 'h-8 w-8' : 'h-11 w-11', red ? 'border-red-300 text-red-600' : 'border-blue-300 text-blue-600')}>
          <Icon name="plus" className="h-4 w-4" />
        </span>
        <span>
          <span className="block text-sm font-bold text-slate-700">Add {label} corner</span>
          {!row && <span className="block text-xs text-slate-500">Bye, no opponent yet</span>}
        </span>
      </button>
    )
  }

  const c = boxerOf(reg)
  const result = outcome(bout, reg)
  const lost = result === 'loss'
  return (
    <button
      type="button"
      onClick={() => on.editBoxer(reg, bout, side)}
      aria-label={`${c.name}, ${label} corner. Edit boxer`}
      className={cn(
        'relative flex w-full min-w-0 items-center gap-3 pl-5 pr-4 text-left transition',
        row ? 'min-h-[52px] py-2' : 'py-3',
        result === 'win' ? 'bg-emerald-50 hover:bg-emerald-100/70' : 'hover:bg-slate-50'
      )}
    >
      {strip}
      {!row && <BoxerAvatar name={c.name} photo={c.photo} tone={label} dim={lost} />}
      <span className="min-w-0 flex-1">
        <span className={cn('block break-words leading-tight', row ? 'text-[13px]' : 'text-[15px]', lost ? 'font-semibold text-slate-500' : 'font-black text-slate-900')}>{c.name}</span>
        <span className="mt-0.5 block truncate text-xs text-slate-500">{c.club}</span>
        {!row && (c.age || c.record) && <span className="mt-0.5 block text-[11px] tabular-nums text-slate-500">{[c.age, c.record].filter(Boolean).join(' · ')}</span>}
      </span>
      <Tag result={result} reg={reg} row={row} />
    </button>
  )
}

function weightOf(bout) {
  const label = bout.category?.weight || bout.boxerAId?.category?.weight || bout.boxerBId?.category?.weight || ''
  const [name, ...range] = label.split(/\s*·\s*/)
  return { name: name || 'No weight class', range: range.join(' · ') }
}

function MoveButtons({ bout, index, total, on }) {
  return (
    <>
      <button type="button" className={iconButton} disabled={index === 0} onClick={() => on.move(bout, index - 1)} aria-label={`Move bout ${bout.boutNumber} up`}>
        <Icon name="chevronDown" className="h-4 w-4 rotate-180" />
      </button>
      <button type="button" className={iconButton} disabled={index === total - 1} onClick={() => on.move(bout, index + 1)} aria-label={`Move bout ${bout.boutNumber} down`}>
        <Icon name="chevronDown" className="h-4 w-4" />
      </button>
    </>
  )
}

// Rounds, position and the less common actions, opened per bout so the card
// itself stays easy to read.
function BoutTools({ bout, index, total, canMove, isPro, on }) {
  const [form, setForm] = useState({ rounds: bout.numberOfRounds ?? '', minutes: bout.minutesPerRound ?? '', time: bout.scheduledTime || '' })
  useEffect(() => {
    setForm({ rounds: bout.numberOfRounds ?? '', minutes: bout.minutesPerRound ?? '', time: bout.scheduledTime || '' })
  }, [bout.numberOfRounds, bout.minutesPerRound, bout.scheduledTime])

  const save = (field, key) => () => {
    const raw = form[field]
    const value = field === 'time' ? raw : raw === '' ? null : Math.round(Number(raw))
    const current = field === 'time' ? bout[key] || '' : bout[key] ?? null
    if (value === current) return
    if (typeof value === 'number' && !(value > 0)) {
      setForm((f) => ({ ...f, [field]: current ?? '' }))
      return
    }
    on.saveFormat(bout, { [key]: value })
  }
  const input = (field, key, label, props) => (
    <label className="min-w-0 flex-1 basis-24 text-xs font-semibold text-slate-600">
      {label}
      <input
        {...props}
        value={form[field]}
        onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
        onBlur={save(field, key)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold tabular-nums text-slate-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
      />
    </label>
  )
  const action = 'inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold transition active:scale-[0.98]'

  return (
    <div className="space-y-3 border-t border-slate-100 bg-slate-50 p-4">
      <div className="flex flex-wrap gap-3">
        {input('rounds', 'numberOfRounds', 'Rounds', { type: 'number', min: 1, inputMode: 'numeric' })}
        {input('minutes', 'minutesPerRound', 'Minutes a round', { type: 'number', min: 1, inputMode: 'numeric' })}
        {isPro && input('time', 'scheduledTime', 'Bout time', { type: 'time' })}
        {canMove && total > 1 && (
          <label className="min-w-0 flex-1 basis-24 text-xs font-semibold text-slate-600">
            Place on the card
            <select
              value={index}
              onChange={(e) => on.move(bout, Number(e.target.value))}
              className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
            >
              {Array.from({ length: total }, (_, i) => <option key={i} value={i}>{i + 1} of {total}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {bout.boxerAId && bout.boxerBId && (
          <>
            <button type="button" className={cn(action, 'text-slate-700 hover:bg-slate-100')} onClick={() => on.swap(bout)}>Swap corners</button>
            <button type="button" className={cn(action, 'text-red-700 hover:bg-red-50')} onClick={() => on.removeBoxer(bout, 'A')}>Remove red corner</button>
            <button type="button" className={cn(action, 'text-blue-700 hover:bg-blue-50')} onClick={() => on.removeBoxer(bout, 'B')}>Remove blue corner</button>
          </>
        )}
        <button type="button" className={cn(action, 'text-rose-700 hover:border-rose-200 hover:bg-rose-50')} onClick={() => on.deleteBout(bout)}>Delete bout</button>
      </div>
    </div>
  )
}

export const BoutCard = memo(function BoutCard({ bout, index, total, time, open, canMove, isPro, layout, on }) {
  const weight = weightOf(bout)
  const when = isPro ? bout.scheduledTime : time
  const status = STATUS[bout.status]
  const format = [bout.numberOfRounds && `${bout.numberOfRounds} rds`, bout.minutesPerRound && `${bout.minutesPerRound} min`].filter(Boolean).join(' × ')
  const ended = hasResult(bout) && bout.status === 'completed'
  const toggle = (
    <button type="button" className={cn(iconButton, open && 'bg-slate-900 text-white hover:bg-slate-800 hover:text-white')} aria-expanded={open} onClick={() => on.toggle(bout)} aria-label={`Options for bout ${bout.boutNumber}`}>
      <Icon name={open ? 'close' : 'more'} className="h-4 w-4" />
    </button>
  )
  const tools = open && <BoutTools bout={bout} index={index} total={total} canMove={canMove} isPro={isPro} on={on} />

  if (layout === 'compact') {
    return (
      <div className="bg-white">
        <div className="flex items-stretch">
          <div className="flex w-11 shrink-0 items-center justify-center text-sm font-black tabular-nums text-slate-900 sm:w-14">{bout.boutNumber}</div>
          <div className="grid grid-cols-1 min-w-0 flex-1 divide-y divide-slate-100 border-l border-slate-100 md:grid-cols-2 md:divide-x md:divide-y-0">
            <Corner bout={bout} side="A" row on={on} />
            <Corner bout={bout} side="B" row on={on} />
          </div>
          <div className="flex w-[104px] shrink-0 flex-col items-center justify-center gap-0.5 border-l border-slate-100 px-1.5 py-2 text-center md:w-64 md:flex-row md:justify-between md:gap-2 md:px-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold leading-tight text-slate-800">{weight.name}</p>
              {weight.range && <p className="text-[11px] font-bold tabular-nums text-amber-700">{weight.range}</p>}
            </div>
            {status ? <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-bold', status.cls)}>{status.label}</span> : when && <span className="text-sm font-black tabular-nums text-slate-900">{when}</span>}
            <div className="hidden md:flex">
              {canMove && <MoveButtons bout={bout} index={index} total={total} on={on} />}
              {toggle}
            </div>
            <div className="md:hidden">{toggle}</div>
          </div>
        </div>
        {tools}
      </div>
    )
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <header className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/70 py-1.5 pl-4 pr-1.5">
        <span className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg bg-slate-950 px-1.5 text-xs font-black tabular-nums text-white">{bout.boutNumber}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-bold text-slate-800">{weight.name}</p>
          <p className="text-[11px] leading-snug text-slate-500">
            {weight.range && <span className="mr-2 font-bold tabular-nums text-amber-700">{weight.range}</span>}
            {[BILLING[bout.boutType], bout.titleFight && (bout.titleName || 'Title fight'), format].filter(Boolean).join(' · ')}
          </p>
        </div>
        {status ? (
          <span className={cn('shrink-0 rounded-md px-2 py-1 text-[10px] font-bold', status.cls)}>{status.label}</span>
        ) : when ? (
          <span className="shrink-0 text-sm font-black tabular-nums text-slate-900">{when}</span>
        ) : null}
        <div className="flex shrink-0">
          {canMove && <MoveButtons bout={bout} index={index} total={total} on={on} />}
          {toggle}
        </div>
      </header>
      <div className="grid grid-cols-1 divide-y divide-slate-100 md:grid-cols-2 md:divide-x md:divide-y-0">
        <Corner bout={bout} side="A" on={on} />
        <Corner bout={bout} side="B" on={on} />
      </div>
      {ended && (
        <p className="border-t border-slate-100 px-4 py-2 text-xs font-black text-emerald-700">
          {methodOf(bout)}
          {bout.result?.round && <span className="ml-3 font-medium text-slate-600">Round {bout.result.round}</span>}
        </p>
      )}
      {tools}
    </article>
  )
})

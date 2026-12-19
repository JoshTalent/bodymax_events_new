import { Fragment, useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { api } from '../../utils/api.js'
import { useEventWorkspace, prefetchWorkspace } from '../../utils/queryCache.js'
import { ConsoleSkeleton, LoadError, SyncIndicator, HeroBackdrop, KpiTile, OverflowMenu } from '../../components/Console.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { Button } from '../../components/Button.jsx'
import { Card } from '../../components/Card.jsx'
import { Empty, Spinner } from '../../components/Loading.jsx'
import { Input, Select } from '../../components/Field.jsx'
import { Modal } from '../../components/Modal.jsx'
import { Icon } from '../../components/Icons.jsx'
import { RadialProgress, BarList } from '../../components/Charts.jsx'
import { cn } from '../../utils/cn.js'
import { buildFightCardPdf } from '../../utils/fightCardPdf.js'
import { computeBoutTimes, DEFAULT_BOUT_INTERVAL } from '../../utils/boutSchedule.js'
import {
  ELIGIBLE_STATUS,
  loadRules,
  saveRules,
  generatePairings,
} from '../../utils/drawEngine.js'

const selectClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10'

const fmtDate = (iso) => {
  if (!iso) return 'Date TBA'
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

// Bout times are stored as a simple 24-hour HH:mm string (the shape the
// boxer/official portal already expects). Returns null for invalid input.
const normalizeTime = (value) => {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  const match = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

const initials = (name = '') =>
  name.split(' ').filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?'

const isRealBout = (b) => !!(b.boxerAId?.boxerId?.fullName) || !!(b.boxerBId?.boxerId?.fullName)

// Same fields, order and wording as the public registration form
// (/register/:token), so a boxer added here carries the same data.
const EMPTY_MANUAL_BOXER = { fullName: '', clubName: '', weight: '', age: '', gender: '', numberOfBouts: 1 }

const parseBouts = (value) => {
  const raw = String(value ?? '').trim()
  if (raw === '') return 1
  const n = Number(raw)
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 1
}

function validateManualBoxer(form, event) {
  if (!form.fullName.trim()) return "Enter the boxer's full name"
  if (event?.weightCategories?.length && !form.weight) return 'Select a weight category'
  if (event?.ageCategories?.length && !form.age) return 'Select an age category'
  if (!form.gender) return 'Select a gender'
  if (String(form.numberOfBouts ?? '').trim() === '' || Number(form.numberOfBouts) < 0) return 'Enter the number of bouts played (0 or more)'
  return ''
}

function ManualBoxerFields({ form, setForm, event }) {
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const weights = event?.weightCategories || []
  const ages = event?.ageCategories || []
  return (
    <div className="space-y-3">
      <Input label="Full Name" value={form.fullName} onChange={set('fullName')} required placeholder="Boxer's full name" />
      <Input label="Club / Team (optional)" value={form.clubName} onChange={set('clubName')} placeholder="Leave empty for an individual boxer" />
      <div className="grid gap-3 sm:grid-cols-2">
        {weights.length ? (
          <Select label="Weight Category" value={form.weight} onChange={set('weight')} required>
            <option value="">Select weight…</option>
            {weights.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        ) : (
          <Input label="Weight Category" value={form.weight} onChange={set('weight')} placeholder="e.g. 60kg" />
        )}
        {ages.length ? (
          <Select label="Age Category" value={form.age} onChange={set('age')} required>
            <option value="">Select age…</option>
            {ages.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        ) : (
          <Input label="Age Category" value={form.age} onChange={set('age')} placeholder="e.g. Elite" />
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Gender" value={form.gender} onChange={set('gender')} required>
          <option value="">Select gender…</option>
          <option value="M">Male</option>
          <option value="F">Female</option>
        </Select>
        <Input label="Number of Bouts Played" type="number" min="0" step="1" required value={form.numberOfBouts} onChange={set('numberOfBouts')} />
      </div>
    </div>
  )
}

function StatusPill({ status }) {
  const map = {
    scheduled: { label: 'Scheduled', cls: 'bg-blue-50 text-blue-700 ring-blue-200' },
    ready: { label: 'Ready', cls: 'bg-blue-50 text-blue-700 ring-blue-200' },
    in_progress: { label: 'Live', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
    walkover: { label: 'Walkover', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
    completed: { label: 'Completed', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
    postponed: { label: 'Postponed', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
    cancelled: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
  }
  const meta = map[status] || { label: (status || 'unknown').replace('_', ' '), cls: 'bg-slate-100 text-slate-600 ring-slate-200' }
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ring-inset', meta.cls)}>
      <span className="h-1 w-1 rounded-full bg-current" />
      {meta.label}
    </span>
  )
}

function Corner({ reg, bout, side, onAddBoxer, onEditBoxer, onRemoveBoxer, disabled }) {
  const name = reg?.boxerId?.fullName
  const club = reg?.boxerId?.clubName || reg?.clubId?.name
  // winnerId comes back populated, so compare by its _id.
  const isWinner = !!bout.winnerId && String(bout.winnerId?._id || bout.winnerId) === String(reg?._id)
  const notEligible = reg?.status === 'not_eligible'
  const record = reg?.boxerId?.boxingRecord
  const photo = reg?.boxerId?.photoUrl
  const isRed = side === 'A'
  const cornerLabel = isRed ? 'Red' : 'Blue'

  if (!reg) {
    return (
      <button
        type="button"
        onClick={() => onAddBoxer(bout, side)}
        disabled={disabled}
        className={cn(
          'group flex min-h-[92px] w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-3 py-3 text-center transition disabled:opacity-40',
          isRed ? 'border-rose-200 bg-rose-50/30 hover:border-rose-300 hover:bg-rose-50' : 'border-sky-200 bg-sky-50/30 hover:border-sky-300 hover:bg-sky-50'
        )}
      >
        <span className={cn('flex h-7 w-7 items-center justify-center rounded-full bg-white shadow-sm ring-1 transition group-hover:scale-110', isRed ? 'text-rose-600 ring-rose-200' : 'text-sky-600 ring-sky-200')}>
          <Icon name="plus" className="h-3.5 w-3.5" />
        </span>
        <span className={cn('text-xs font-bold', isRed ? 'text-rose-700' : 'text-sky-700')}>Add {cornerLabel.toLowerCase()} corner</span>
        <span className="text-[10px] font-medium text-slate-400">Bye slot · open</span>
      </button>
    )
  }

  return (
    <div
      className={cn(
        'relative flex min-h-[92px] items-center gap-3 overflow-hidden rounded-2xl border py-3 pl-4 pr-2 transition',
        !isRed && 'sm:flex-row-reverse sm:pl-2 sm:pr-4 sm:text-right',
        notEligible
          ? 'border-rose-200 bg-rose-50/70'
          : isWinner
            ? 'border-emerald-300 bg-emerald-50/70 ring-1 ring-emerald-200'
            : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-[0_10px_30px_-20px_rgba(15,23,42,0.5)]'
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-0 w-1.5',
          isRed ? 'left-0 bg-gradient-to-b from-rose-500 to-rose-600' : 'left-0 bg-gradient-to-b from-sky-500 to-blue-600 sm:left-auto sm:right-0'
        )}
      />
      {photo ? (
        <img
          src={photo}
          alt={name || 'Boxer'}
          className={cn(
            'h-11 w-11 shrink-0 rounded-xl object-cover shadow-sm ring-2',
            notEligible ? 'ring-rose-300' : isWinner ? 'ring-emerald-300' : 'ring-white'
          )}
        />
      ) : (
        <span
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[11px] font-black text-white shadow-sm',
            notEligible
              ? 'bg-gradient-to-br from-rose-500 to-rose-700'
              : isWinner
                ? 'bg-gradient-to-br from-emerald-500 to-teal-700'
                : 'bg-gradient-to-br from-slate-700 to-slate-950'
          )}
        >
          {initials(name)}
        </span>
      )}

      <span className="min-w-0 flex-1">
        <span className={cn('mb-0.5 block text-[9px] font-black uppercase tracking-[0.18em]', isRed ? 'text-rose-500' : 'text-sky-600')}>{cornerLabel} corner</span>
        <span className={cn('flex items-center gap-1.5', !isRed && 'sm:flex-row-reverse')}>
          <span
            className={cn(
              'truncate text-sm font-bold',
              notEligible ? 'text-rose-700 line-through decoration-rose-400' : isWinner ? 'text-emerald-900' : 'text-slate-900'
            )}
          >
            {name || 'Boxer'}
          </span>
          {isWinner && !notEligible && (
            <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-white">Win</span>
          )}
          {notEligible && (
            <span className="shrink-0 rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-white">Ineligible</span>
          )}
        </span>
        <span className={cn('mt-0.5 block truncate text-[11px]', notEligible ? 'text-rose-500' : 'text-slate-500')}>
          {club || 'Unattached'}
        </span>
        <span className={cn('mt-1.5 flex flex-wrap items-center gap-1', !isRed && 'sm:justify-end')}>
          {reg.category?.weight && (
            <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-bold', notEligible ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600')}>
              {reg.category.weight}
            </span>
          )}
          {reg.category?.age && (
            <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-semibold', notEligible ? 'bg-rose-100 text-rose-600' : 'bg-slate-50 text-slate-500 ring-1 ring-inset ring-slate-200')}>
              {reg.category.age}
            </span>
          )}
          {record && (
            <span className="rounded-md bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-inset ring-slate-200">
              {record.wins || 0}-{record.losses || 0}-{record.draws || 0}
            </span>
          )}
        </span>
      </span>

      <span className="flex shrink-0 flex-col gap-0.5">
        <button
          type="button"
          title="Edit boxer photo & details"
          onClick={() => onEditBoxer(reg, bout)}
          disabled={disabled}
          className="rounded-lg p-1.5 text-slate-300 transition hover:bg-brand-50 hover:text-brand-600 disabled:opacity-30"
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125" />
          </svg>
        </button>
        <button
          type="button"
          title="Remove boxer from this bout"
          onClick={() => onRemoveBoxer(bout, side)}
          disabled={disabled}
          className="rounded-lg p-1.5 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
        >
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      </span>
    </div>
  )
}

function BoutTiming({ bout, disabled, onSave, isPro }) {
  const [rounds, setRounds] = useState(bout.numberOfRounds ?? '')
  const [minutes, setMinutes] = useState(bout.minutesPerRound ?? '')
  const [scheduledTime, setScheduledTime] = useState(normalizeTime(bout.scheduledTime) ?? '')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setRounds(bout.numberOfRounds ?? '')
    setMinutes(bout.minutesPerRound ?? '')
    setScheduledTime(normalizeTime(bout.scheduledTime) ?? '')
    setSaved(false)
  }, [bout._id, bout.numberOfRounds, bout.minutesPerRound, bout.scheduledTime])

  const reset = () => {
    setRounds(bout.numberOfRounds ?? '')
    setMinutes(bout.minutesPerRound ?? '')
    setScheduledTime(normalizeTime(bout.scheduledTime) ?? '')
  }

  const commit = async () => {
    const nextRounds = rounds === '' ? null : Number(rounds)
    const nextMinutes = minutes === '' ? null : Number(minutes)
    const invalid = [nextRounds, nextMinutes].some(
      (n) => n !== null && (!Number.isFinite(n) || n <= 0)
    )
    if (invalid) {
      reset()
      return
    }
    const patch = {}
    if (nextRounds !== (bout.numberOfRounds ?? null)) patch.numberOfRounds = nextRounds
    if (nextMinutes !== (bout.minutesPerRound ?? null)) patch.minutesPerRound = nextMinutes
    if (isPro) {
      const nextTime = normalizeTime(scheduledTime)
      if (nextTime === null) {
        reset()
        return
      }
      if (nextTime !== (normalizeTime(bout.scheduledTime) ?? '')) patch.scheduledTime = nextTime
    }
    if (Object.keys(patch).length === 0) return

    setSaving(true)
    setSaved(false)
    try {
      await onSave(bout._id, patch)
      setSaved(true)
    } catch {
      // Revert the inputs to the last saved values.
      reset()
    } finally {
      setSaving(false)
    }
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter') e.currentTarget.blur()
  }

  const fieldClass =
    'w-14 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs font-bold text-slate-900 shadow-sm transition focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10 disabled:bg-slate-100'

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-2 ring-1 ring-inset ring-slate-200/70">
      <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Bout format</span>
      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
        Rounds
        <input
          type="number"
          min="1"
          inputMode="numeric"
          value={rounds}
          disabled={disabled || saving}
          onChange={(e) => {
            setRounds(e.target.value)
            setSaved(false)
          }}
          onBlur={commit}
          onKeyDown={onKeyDown}
          placeholder="3"
          className={fieldClass}
          aria-label={`Number of rounds for bout ${bout.boutNumber}`}
        />
      </label>
      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
        Min / round
        <input
          type="number"
          min="1"
          inputMode="numeric"
          value={minutes}
          disabled={disabled || saving}
          onChange={(e) => {
            setMinutes(e.target.value)
            setSaved(false)
          }}
          onBlur={commit}
          onKeyDown={onKeyDown}
          placeholder="3"
          className={fieldClass}
          aria-label={`Minutes per round for bout ${bout.boutNumber}`}
        />
      </label>
      {isPro && (
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
          Scheduled time
          <input
            type="time"
            value={scheduledTime}
            disabled={disabled || saving}
            onChange={(e) => {
              setScheduledTime(e.target.value)
              setSaved(false)
            }}
            onBlur={commit}
            onKeyDown={onKeyDown}
            className={cn(fieldClass, 'w-24')}
            aria-label={`Scheduled time for bout ${bout.boutNumber}`}
          />
        </label>
      )}
      {saving && <Spinner className="h-3.5 w-3.5" />}
      {!saving && saved && (
        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600">
          <Icon name="checkCircle" className="h-3.5 w-3.5" />
          Saved
        </span>
      )}
      <span className="ml-auto hidden text-[10px] font-medium text-slate-400 sm:inline">
        {isPro ? 'Saved automatically — bout time is visible to boxers & officials' : 'Saved automatically — shows on the public draw'}
      </span>
    </div>
  )
}

// Amateur cards: set the first bout's time once; every later bout follows
// at a fixed gap, so nobody has to type a time per bout.
function FightTimes({ schedule, onSave, disabled }) {
  const savedStart = schedule?.startTime || ''
  const savedInterval = Number(schedule?.intervalMinutes) || DEFAULT_BOUT_INTERVAL
  const [start, setStart] = useState(savedStart)
  const [gap, setGap] = useState(String(savedInterval))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setStart(savedStart)
    setGap(String(savedInterval))
  }, [savedStart, savedInterval])

  const intervalNum = Number(gap)
  const valid = Number.isInteger(intervalNum) && intervalNum >= 1 && intervalNum <= 180
  const dirty = start !== savedStart || intervalNum !== savedInterval

  const save = async (e) => {
    e?.preventDefault()
    if (!valid || !dirty) return
    setSaving(true)
    try {
      await onSave({ startTime: start, intervalMinutes: intervalNum })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 bg-amber-50/40 px-5 py-3">
      <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.14em] text-slate-600">
        <Icon name="clock" className="h-3.5 w-3.5 text-amber-600" />
        Fight times
      </span>
      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
        First bout
        <input
          type="time"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          disabled={disabled || saving}
          className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-900 tabular-nums focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
          aria-label="Time of the first bout"
        />
      </label>
      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
        then every
        <input
          type="number"
          min={1}
          max={180}
          inputMode="numeric"
          value={gap}
          onChange={(e) => setGap(e.target.value)}
          disabled={disabled || saving}
          className={cn('h-8 w-16 rounded-lg border bg-white px-2 text-xs font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2', valid ? 'border-slate-200 focus:border-brand-400 focus:ring-brand-100' : 'border-rose-300 focus:ring-rose-100')}
          aria-label="Minutes between bouts"
        />
        min
      </label>
      <Button type="submit" size="sm" className="h-8" disabled={disabled || saving || !dirty || !valid}>
        {saving ? <Spinner className="h-3.5 w-3.5 border-white" /> : 'Save times'}
      </Button>
      {savedStart && !dirty && (
        <button type="button" onClick={() => onSave({ startTime: '', intervalMinutes: savedInterval })} disabled={disabled || saving} className="text-[11px] font-bold text-slate-400 hover:text-rose-600">
          Clear
        </button>
      )}
      <span className="w-full text-[10px] text-slate-500 sm:w-auto">
        {savedStart ? 'Times follow the card order and update when bouts move. Byes get no time.' : 'Set the first bout and each bout gets its time automatically.'}
      </span>
    </form>
  )
}

function BoutCard({ bout, index, total, onEditBoxer, onRemoveBoxer, onSwap, onMove, onDeleteBout, onAddBoxer, onSaveTiming, disabled, isPro, canReorder = true, slotTime = '' }) {
  const a = bout.boxerAId
  const b = bout.boxerBId
  const isBye = !a || !b
  const isDone = bout.status === 'completed' || bout.status === 'walkover'
  const resultLabel = bout.result?.method || (bout.status === 'walkover' ? 'Walkover' : 'Decision')

  return (
    <li className="group relative bg-white transition hover:bg-slate-50/40">
      <span
        className={cn(
          'absolute inset-y-0 left-0 w-1',
          bout.status === 'completed'
            ? 'bg-emerald-400'
            : bout.status === 'in_progress'
              ? 'bg-amber-400'
              : isBye
                ? 'bg-brand-400'
                : 'bg-slate-200'
        )}
      />

      <div className="px-4 py-4 pl-5 sm:px-5 sm:py-5 sm:pl-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-950 text-sm font-black text-white shadow-sm">
              {bout.boutNumber}
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Bout #{bout.boutNumber}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                  {bout.category?.weight || 'All weights'}
                </span>
                {bout.category?.age && (
                  <span className="rounded-md bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-inset ring-slate-200">
                    {bout.category.age}
                  </span>
                )}
                {bout.category?.gender && (
                  <span className="rounded-md bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-inset ring-slate-200">
                    {bout.category.gender === 'M' ? 'Male' : bout.category.gender === 'F' ? 'Female' : bout.category.gender}
                  </span>
                )}
                {isBye && !isDone && (
                  <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-inset ring-amber-200">Bye</span>
                )}
                {bout.boutType && (
                  <span className={cn('rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide', bout.boutType === 'main_event' ? 'bg-rose-100 text-rose-800 ring-1 ring-inset ring-rose-300' : bout.boutType === 'co_main' ? 'bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200' : 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200')}>
                    {bout.boutType === 'main_event' ? 'Main Event' : bout.boutType === 'co_main' ? 'Co-Main' : 'Undercard'}
                  </span>
                )}
                {bout.titleFight && (
                  <span className={cn('rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ring-1 ring-inset', bout.boutType === 'main_event' ? 'bg-amber-900 text-amber-100 ring-amber-600' : 'bg-amber-50 text-amber-700 ring-amber-200')}>
                    Title Fight · {bout.titleName || 'Championship'}
                  </span>
                )}
                {!isPro && slotTime && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-black text-amber-800 ring-1 ring-inset ring-amber-200 tabular-nums">
                    <Icon name="clock" className="h-3 w-3" />
                    {slotTime}
                  </span>
                )}
                {isPro && bout.scheduledTime && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 ring-1 ring-inset ring-blue-200">
                    <Icon name="clock" className="h-3 w-3" />
                    {bout.scheduledTime}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {canReorder && <div className="mr-1 flex items-center gap-1" title="Reorder bout">
              <button
                type="button"
                onClick={() => onMove(index, -1)}
                disabled={disabled || index === 0}
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-100 disabled:opacity-30"
              >
                <Icon name="chevronDown" className="h-3.5 w-3.5 rotate-180" />
              </button>
              <button
                type="button"
                onClick={() => onMove(index, 1)}
                disabled={disabled || index === total - 1}
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-100 disabled:opacity-30"
              >
                <Icon name="chevronDown" className="h-3.5 w-3.5" />
              </button>
            </div>}
            {a && b && (
              <button
                type="button"
                onClick={() => onSwap(bout)}
                disabled={disabled}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-30"
              >
                <Icon name="activity" className="h-3.5 w-3.5" />
                Swap
              </button>
            )}
            <button
              type="button"
              title="Delete this bout"
              onClick={() => onDeleteBout(bout)}
              disabled={disabled}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
            >
              <Icon name="close" className="h-3.5 w-3.5" />
            </button>
            <StatusPill status={bout.status} />
          </div>
        </div>

        <BoutTiming bout={bout} disabled={disabled} onSave={onSaveTiming} isPro={isPro} />

        <div className="mt-4 grid items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
          <Corner reg={a} bout={bout} side="A" onAddBoxer={onAddBoxer} onEditBoxer={onEditBoxer} onRemoveBoxer={onRemoveBoxer} disabled={disabled} />
          <div className="flex items-center justify-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-slate-800 to-slate-950 text-[10px] font-black uppercase tracking-wide text-white shadow-md ring-4 ring-white">
              vs
            </span>
          </div>
          <Corner reg={b} bout={bout} side="B" onAddBoxer={onAddBoxer} onEditBoxer={onEditBoxer} onRemoveBoxer={onRemoveBoxer} disabled={disabled} />
        </div>

        {isDone && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50/70 px-3 py-2 text-[11px] font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-100">
            <Icon name="checkCircle" className="h-3.5 w-3.5 text-emerald-600" />
            Result: {resultLabel}
            {bout.result?.round ? ` · Round ${bout.result.round}` : ''}
            {bout.result?.notes ? ` — ${bout.result.notes}` : ''}
          </div>
        )}
      </div>
    </li>
  )
}

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-bold ring-1 ring-inset transition',
        active
          ? 'bg-slate-900 text-white ring-slate-900 shadow-sm'
          : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50 hover:text-slate-900'
      )}
    >
      {children}
    </button>
  )
}

function MiniStat({ label, value, tone = 'slate' }) {
  const tones = {
    slate: 'bg-slate-50 text-slate-900 ring-slate-200',
    blue: 'bg-blue-50 text-blue-700 ring-blue-200',
    amber: 'bg-amber-50 text-amber-700 ring-amber-200',
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  }
  return (
    <div className={cn('rounded-xl px-3 py-2.5 ring-1 ring-inset', tones[tone])}>
      <p className="text-lg font-black leading-none">{value}</p>
      <p className="mt-1 text-[10px] font-bold uppercase tracking-wide opacity-70">{label}</p>
    </div>
  )
}

function MetricRow({ label, value, tone = 'slate' }) {
  const tones = {
    slate: 'text-slate-900',
    amber: 'text-amber-600',
    emerald: 'text-emerald-600',
    blue: 'text-blue-600',
  }
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 last:border-0">
      <span className="text-[11px] font-semibold text-slate-500">{label}</span>
      <span className={cn('text-sm font-black', tones[tone])}>{value}</span>
    </div>
  )
}

function SelectedPlayer({ r }) {
  if (!r) return null
  return (
    <div className="mt-1.5 flex items-center gap-2 rounded-xl bg-slate-50 px-2 py-1.5 ring-1 ring-inset ring-slate-200/70">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-slate-700 to-slate-950 text-[9px] font-bold text-white">
        {initials(r.boxerId?.fullName)}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs font-bold text-slate-900">{r.boxerId?.fullName || 'Boxer'}</span>
        <span className="block truncate text-[10px] text-slate-500">
          {r.clubName || r.clubId?.name || 'Guest'}
          {r.category?.weight ? ` · ${r.category.weight}` : ''}
          {r.category?.age ? ` · ${r.category.age}` : ''}
        </span>
      </span>
    </div>
  )
}

function Toggle({ checked, onChange, label, description }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={cn(
        'flex w-full items-start gap-3 rounded-xl border p-3 text-left transition',
        checked ? 'border-brand-200 bg-brand-50/40' : 'border-slate-200 bg-white hover:border-slate-300'
      )}
    >
      <span className={cn('mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition', checked ? 'bg-brand-600' : 'bg-slate-300')}>
        <span className={cn('h-4 w-4 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-bold text-slate-900">{label}</span>
        {description && <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">{description}</span>}
      </span>
    </button>
  )
}

function BandEditor({ bands, onChange, unit, disabled }) {
  const update = (i, key, value) =>
    onChange(bands.map((b, x) => (x === i ? { ...b, [key]: value === '' ? '' : Number(value) } : b)))

  return (
    <div className="space-y-2">
      {bands.length === 0 && (
        <p className="text-xs text-slate-500">No ranges yet — add one, or switch this rule off.</p>
      )}
      {bands.map((band, i) => (
        <div key={i} className="flex items-center gap-2">
          <input
            type="number"
            min="0"
            value={band.min}
            disabled={disabled}
            onChange={(e) => update(i, 'min', e.target.value)}
            className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-sm text-slate-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10 disabled:bg-slate-100"
            aria-label="Range start"
          />
          <span className="text-xs font-bold text-slate-400">to</span>
          <input
            type="number"
            min="0"
            value={band.max}
            disabled={disabled}
            onChange={(e) => update(i, 'max', e.target.value)}
            className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-sm text-slate-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10 disabled:bg-slate-100"
            aria-label="Range end"
          />
          <span className="text-xs font-semibold text-slate-500">{unit}</span>
          <button
            type="button"
            onClick={() => onChange(bands.filter((_, x) => x !== i))}
            disabled={disabled}
            className="ml-auto rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
            title="Remove this range"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...bands, { min: '', max: '' }])}
        disabled={disabled}
        className="text-[11px] font-bold text-brand-600 transition hover:text-brand-700 disabled:opacity-40"
      >
        + Add range
      </button>
    </div>
  )
}

function AutoDrawRulesModal({ open, onClose, rules, setRules, preview, scopeLabel, categoryGroups = 1, onGenerate, busy }) {
  const setBands = (key) => (bands) => setRules((r) => ({ ...r, [key]: bands }))
  const { summary, unpaired } = preview

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Smart Auto Draw${scopeLabel ? ` — ${scopeLabel}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={onGenerate} disabled={busy || summary.boxers === 0}>
            {busy ? <Spinner className="h-4 w-4 border-white" /> : 'Generate Auto Draw'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-2xl border border-brand-100 bg-gradient-to-br from-brand-50/70 to-white px-4 py-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
            <Icon name="sparkles" className="h-4 w-4" />
          </span>
          <p className="text-xs leading-relaxed text-slate-600">
            Set your matching rules and the system builds the draw for you. Boxers only meet someone they share a range with
            in every rule you switch on.
          </p>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-emerald-100 bg-emerald-50/70 px-4 py-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
            <Icon name="shield" className="h-4 w-4" />
          </span>
          <p className="text-xs leading-relaxed text-emerald-900">
            <span className="font-bold">Same-gender only.</span> Male and female boxers are never matched against each
            other, whatever the event or category. Boxers without a recorded gender are left as byes until their profile
            is updated.
          </p>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-sky-100 bg-sky-50/70 px-4 py-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm">
            <Icon name="scale" className="h-4 w-4" />
          </span>
          <p className="text-xs leading-relaxed text-sky-900">
            <span className="font-bold">Same weight category only.</span> Boxers only meet an opponent registered in the
            same event weight category — cross-category bouts are never created.
            {categoryGroups > 1 && (
              <> This rebuild creates {categoryGroups} separate category draws.</>
            )}{' '}
            Boxers without a category can only meet other uncategorised boxers.
          </p>
        </div>

        <Toggle
          checked={rules.avoidSameClub}
          onChange={(v) => setRules((r) => ({ ...r, avoidSameClub: v }))}
          label="Never pair boxers from the same club"
          description="Two boxers registered under the same club or team cannot face each other."
        />

        <div className="rounded-xl border border-slate-200 p-3">
          <Toggle
            checked={rules.useExperience}
            onChange={(v) => setRules((r) => ({ ...r, useExperience: v }))}
            label="Match by bouts played"
            description="Group experience into ranges — boxers only fight others inside a shared range."
          />
          {rules.useExperience && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <BandEditor bands={rules.experienceBands} onChange={setBands('experienceBands')} unit="bouts" />
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 p-3">
          <Toggle
            checked={rules.useAge}
            onChange={(v) => setRules((r) => ({ ...r, useAge: v }))}
            label="Match by age"
            description="Group ages into ranges. Overlapping ranges are fine — a 26 year old can then meet either side."
          />
          {rules.useAge && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <BandEditor bands={rules.ageBands} onChange={setBands('ageBands')} unit="years" />
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 p-3">
          <Toggle
            checked={rules.useWeight}
            onChange={(v) => setRules((r) => ({ ...r, useWeight: v }))}
            label="Match by weight"
            description="Group weights into ranges so boxers only fight others in a shared weight range."
          />
          {rules.useWeight && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <BandEditor bands={rules.weightBands} onChange={setBands('weightBands')} unit="kg" />
              <p className="mt-2 text-[11px] text-slate-400">
                Uses the weigh-in weight when available, otherwise the weight the boxer registered with.
              </p>
            </div>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-bold text-slate-600">When no valid opponent exists</label>
          <select
            value={rules.strict ? 'strict' : 'balanced'}
            onChange={(e) => setRules((r) => ({ ...r, strict: e.target.value === 'strict' }))}
            className={selectClass}
          >
            <option value="balanced">Relax rules only when needed to avoid a bye</option>
            <option value="strict">Never break the rules — leave a bye</option>
          </select>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-sm text-slate-700">
            <span className="font-black">{summary.bouts} bout{summary.bouts === 1 ? '' : 's'}</span> from{' '}
            {summary.boxers} eligible boxer{summary.boxers === 1 ? '' : 's'}
            {summary.byes > 0 && (
              <>
                {' '}· <span className="font-bold text-amber-700">{summary.byes} bye{summary.byes === 1 ? '' : 's'}</span>
              </>
            )}
          </p>
          {summary.boxers === 0 && (
            <p className="mt-1 text-xs text-amber-700">
              No eligible boxers in this category. Switch off the weight or age filter, or add boxers manually.
            </p>
          )}
          {unpaired.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-slate-500">
              {unpaired.map((p) => (
                <li key={p.id}>
                  <span className="font-semibold text-slate-700">{p.name}</span> — {p.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}

export default function Draws() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { toast } = useToast()

  // One cached request loads the event, every entry and the whole card.
  // Weight/age filters run in the browser, so switching scope is instant.
  const {
    data: workspace,
    error: loadError,
    refreshing,
    updatedAt,
    refresh,
    mutate,
  } = useEventWorkspace(id, 'draws')
  const event = workspace?.event || null
  const registrations = workspace?.registrations || null
  const allBouts = workspace?.bouts || null
  const setAllBouts = (updater) =>
    mutate((prev) => (prev ? { ...prev, bouts: typeof updater === 'function' ? updater(prev.bouts || []) : updater } : prev))

  const [weight, setWeight] = useState('')
  const [age, setAge] = useState('')
  const [cardQuery, setCardQuery] = useState('')
  const [layout, setLayoutState] = useState(() => {
    try {
      return localStorage.getItem('bmx:draw-layout') || 'cards'
    } catch {
      return 'cards'
    }
  })
  const setLayout = (v) => {
    setLayoutState(v)
    try {
      localStorage.setItem('bmx:draw-layout', v)
    } catch {
      // ignore
    }
  }
  const bouts = useMemo(
    () =>
      allBouts
        ? allBouts.filter((b) => (!weight || b.category?.weight === weight) && (!age || b.category?.age === age))
        : null,
    [allBouts, weight, age]
  )

  const [manualOpen, setManualOpen] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [manualPairs, setManualPairs] = useState([])
  const [building, setBuilding] = useState(false)
  const [addBoxerOpen, setAddBoxerOpen] = useState(false)
  const [addingBoxer, setAddingBoxer] = useState(false)
  const [addForm, setAddForm] = useState(EMPTY_MANUAL_BOXER)

  const [editBoxer, setEditBoxer] = useState(null)
  const [editForm, setEditForm] = useState({ fullName: '', clubName: '', gender: '', weight: '', age: '', numberOfBouts: 1, numberOfRounds: 3, minutesPerRound: 3, photoUrl: '' })
  const [savingEdit, setSavingEdit] = useState(false)
  const [acting, setActing] = useState(false)
  const [exporting, setExporting] = useState(false)

  const [assignTarget, setAssignTarget] = useState(null)
  const [assignId, setAssignId] = useState('')
  const [savingAssign, setSavingAssign] = useState(false)
  const [assignForm, setAssignForm] = useState(EMPTY_MANUAL_BOXER)
  const [showAddAssign, setShowAddAssign] = useState(false)
  const [addingAssign, setAddingAssign] = useState(false)

  const [rulesOpen, setRulesOpen] = useState(false)
  const [rules, setRules] = useState(() => loadRules(id))
  const [autoBusy, setAutoBusy] = useState(false)
  const [proTitleFight, setProTitleFight] = useState(false)
  const [proTitleName, setProTitleName] = useState('')
  const [proSanctioningBody, setProSanctioningBody] = useState('')

  const isPro = event?.eventType === 'professional'

  useEffect(() => {
    setRules(loadRules(id))
  }, [id])

  // Every mutation reloads the single workspace request in the background;
  // the current card stays on screen until the fresh copy lands.
  const loadEvent = () => refresh().catch(() => {})
  const loadDraw = () => refresh().catch(() => {})

  // Warm the event console so going back is instant.
  useEffect(() => {
    const t = setTimeout(() => prefetchWorkspace(id, 'detail'), 800)
    return () => clearTimeout(t)
  }, [id])

  const selectWeight = (w) => setWeight(w)
  const selectAge = (a) => setAge(a)

  const shareDraw = async () => {
    if (!event?.registrationToken) {
      toast('No public link available for this event', 'error')
      return
    }
    const url = `${window.location.origin}/draws/${event.registrationToken}`
    try {
      await navigator.clipboard.writeText(url)
      toast('Public draw link copied')
    } catch {
      toast(url, 'info')
    }
  }

  // Download the event's full fight card as a PDF that mirrors the public draw
  // cards (only the bout cards — no hero, stats or side panels).
  const exportFightCard = async () => {
    setExporting(true)
    try {
      // Export from a fresh copy so the PDF never shows stale pairings.
      const d = await refresh()
      const card = (d?.bouts || [])
        .filter(isRealBout)
        .sort((a, b) => (a.sortOrder - b.sortOrder) || (a.boutNumber - b.boutNumber))
      if (card.length === 0) {
        toast('No bouts to export yet', 'error')
        return
      }
      const { doc, fileName } = await buildFightCardPdf({ event, bouts: card })
      doc.save(fileName)
      toast('Fight card PDF downloaded')
    } catch (err) {
      toast(err.message || 'Could not export the fight card', 'error')
    } finally {
      setExporting(false)
    }
  }

  const eligible = useMemo(
    () =>
      (registrations || []).filter(
        (r) =>
          ELIGIBLE_STATUS.includes(r.status) &&
          (!weight || r.category?.weight === weight) &&
          (!age || r.category?.age === age)
      ),
    [registrations, weight, age]
  )

  // Auto draw always runs per weight category. When the promoter is viewing
  // "All weights" on an event that has categories, each category becomes its
  // own draw so saved bouts land in the right category bucket. Boxers without
  // a category form a separate legacy group (only another uncategorized boxer
  // can meet them).
  const autoGroups = useMemo(() => {
    const categories = event?.weightCategories || []
    if (weight || categories.length === 0) return [{ weight: weight || '', boxers: eligible }]

    const known = new Set(categories)
    const groups = categories.map((w) => ({
      weight: w,
      boxers: eligible.filter((r) => (r.category?.weight || '') === w),
    }))
    const uncategorized = eligible.filter((r) => !known.has(r.category?.weight || ''))
    if (uncategorized.length > 0) groups.push({ weight: '', boxers: uncategorized })
    return groups.filter((g) => g.boxers.length > 0)
  }, [event, eligible, weight])

  const autoPreview = useMemo(() => {
    const groups = autoGroups.map((g) => ({ ...g, result: generatePairings(g.boxers, rules) }))
    return {
      groups,
      summary: groups.reduce(
        (acc, g) => ({
          boxers: acc.boxers + g.result.summary.boxers,
          bouts: acc.bouts + g.result.summary.bouts,
          byes: acc.byes + g.result.summary.byes,
        }),
        { boxers: 0, bouts: 0, byes: 0 }
      ),
      unpaired: groups.flatMap((g) => g.result.unpaired),
    }
  }, [autoGroups, rules])

  if (!event || !registrations) {
    if (loadError) {
      return <LoadError error={loadError} onRetry={loadDraw} onBack={() => navigate(`/app/events/${id}`)} />
    }
    return <ConsoleSkeleton variant="draws" />
  }

  const ageCats = event.ageCategories || []
  const showAgeFilter = ageCats.length > 0
  const allById = new Map(registrations.map((r) => [String(r._id), r]))

  const hasDraw = (bouts || []).filter(isRealBout).length > 0

  // Boxers already placed in this category's draw are hidden to avoid duplicates
  const drawnIds = new Set(
    (bouts || [])
      .flatMap((b) => [b.boxerAId?._id, b.boxerBId?._id])
      .filter(Boolean)
      .map(String)
  )

  // For filling an empty "Bye" slot manually — all registered boxers not already placed
  const assignable = registrations.filter((r) => !drawnIds.has(String(r._id)))

  const openManual = () => {
    const r1 = hasDraw
      ? ordered
          .slice()
          .map((b) => ({ a: b.boxerAId?._id || '', b: b.boxerBId?._id || '', rounds: b.numberOfRounds ?? 3, minutes: b.minutesPerRound ?? 3, scheduledTime: normalizeTime(b.scheduledTime) ?? '' }))
      : []
    setManualPairs(r1.length ? r1 : [{ a: '', b: '', rounds: 3, minutes: 3, scheduledTime: '' }])
    setEditMode(hasDraw)
    setAddForm({ ...EMPTY_MANUAL_BOXER, weight: weight || '', age: age || '' })
    setAddBoxerOpen(false)
    setManualOpen(true)
  }

  const usedIds = () => manualPairs.flatMap((p) => [p.a, p.b]).filter(Boolean)
  const assignedCount = usedIds().length
  const eligibleIdSet = new Set(eligible.map((r) => String(r._id)))
  const inDrawEligible = [...new Set(usedIds().map(String))].filter((rid) => eligibleIdSet.has(rid)).length
  const remainingCount = Math.max(eligible.length - inDrawEligible, 0)

  // In edit mode the current selection must stay visible in its own dropdown,
  // so only boxers used by *other* slots are filtered out.
  const available = (keepId) => {
    const list = eligible.slice()
    if (keepId && !list.some((r) => String(r._id) === String(keepId))) {
      const current = allById.get(String(keepId))
      if (current) list.unshift(current)
    }
    return list.filter((r) => {
      if (usedIds().includes(r._id) && r._id !== keepId) return false
      if (!editMode && drawnIds.has(String(r._id))) return false
      return true
    })
  }

  const setPair = (i, key) => (e) => {
    const next = [...manualPairs]
    next[i] = { ...next[i], [key]: e.target.value }
    setManualPairs(next)
  }

  const addPair = () => setManualPairs([...manualPairs, { a: '', b: '', rounds: 3, minutes: 3, scheduledTime: '' }])

  const removePair = (i) => setManualPairs(manualPairs.filter((_, x) => x !== i))

  const autoPair = () => {
    const pool = available()
    if (pool.length < 2) return
    const { pairs, unpaired } = generatePairings(pool, rules)
    const rows = [...manualPairs]
    pairs.forEach((p) => rows.push({ a: p.a.id, b: p.b.id, rounds: manualPairs[0]?.rounds || 3, minutes: manualPairs[0]?.minutes || 3, scheduledTime: '' }))
    unpaired.forEach((p) => rows.push({ a: p.id, b: '', rounds: manualPairs[0]?.rounds || 3, minutes: manualPairs[0]?.minutes || 3, scheduledTime: '' }))
    setManualPairs(rows)
    if (unpaired.length > 0) {
      toast(`${pairs.length} pairing(s) made, ${unpaired.length} boxer(s) left without a valid opponent`, 'info')
    }
  }

  const runSmartAuto = async () => {
    const groups = autoPreview.groups.filter((g) => g.result.summary.boxers > 0)
    const { summary } = autoPreview
    if (groups.length === 0 || summary.boxers === 0) {
      toast('No eligible boxers to draw in this category', 'error')
      return
    }
    const perCategory = groups.length > 1
    const scope = perCategory
      ? `${groups.length} weight categories`
      : [weight || 'all weights', age || 'all ages'].join(' · ')
    if (hasDraw && !window.confirm(`This rebuilds the current draw for ${scope}. Continue?`)) return

    const defaultRounds = manualPairs[0]?.rounds || 3
    const defaultMinutes = manualPairs[0]?.minutes || 3

    setAutoBusy(true)
    try {
      for (const group of groups) {
        const bouts = [
          ...group.result.pairs.map((p) => ({
            boxerAId: p.a.id,
            boxerBId: p.b.id,
            numberOfRounds: defaultRounds,
            minutesPerRound: defaultMinutes,
          })),
          ...group.result.unpaired.map((p) => ({
            boxerAId: p.id,
            boxerBId: null,
            numberOfRounds: defaultRounds,
            minutesPerRound: defaultMinutes,
          })),
        ]
        if (bouts.length === 0) continue
        await api(`/draws/manual?eventId=${id}`, {
          method: 'POST',
          body: { weight: group.weight || '', age: age || '', gender: '', bouts },
        })
      }
      saveRules(id, rules)
      setRulesOpen(false)
      await loadDraw()
      toast(
        summary.byes > 0
          ? `Auto draw created${perCategory ? ` across ${groups.length} weight categories` : ''} — ${summary.bouts} bouts, ${summary.byes} bye${summary.byes === 1 ? '' : 's'}`
          : `Auto draw created${perCategory ? ` across ${groups.length} weight categories` : ''} — ${summary.bouts} bouts, no byes`
      )
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setAutoBusy(false)
    }
  }

  const addUnaffiliated = async () => {
    const invalid = validateManualBoxer(addForm, event)
    if (invalid) {
      toast(invalid, 'error')
      return
    }
    setAddingBoxer(true)
    try {
      await api(`/draws/boxer?eventId=${id}`, {
        method: 'POST',
        body: {
          fullName: addForm.fullName.trim(),
          clubName: addForm.clubName.trim(),
          gender: addForm.gender || '',
          weight: addForm.weight || weight || '',
          age: addForm.age || age || '',
          numberOfBouts: parseBouts(addForm.numberOfBouts),
        },
      })
      toast('Boxer added — now assign them to a bout')
      await loadEvent()
      setAddForm(EMPTY_MANUAL_BOXER)
      setAddBoxerOpen(false)
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setAddingBoxer(false)
    }
  }

  const buildManual = async () => {
    const pairs = manualPairs
      .map((p, idx) => ({
        boxerAId: p.a || null,
        boxerBId: p.b || null,
        numberOfRounds: p.rounds === '' || p.rounds === undefined || p.rounds === null ? null : Number(p.rounds),
        minutesPerRound: p.minutes === '' || p.minutes === undefined || p.minutes === null ? null : Number(p.minutes),
        scheduledTime: isPro ? (normalizeTime(p.scheduledTime) ?? '') : '',
        boutType: isPro ? (idx === 0 ? 'main_event' : idx === 1 ? 'co_main' : 'undercard') : (p.boutType || ''),
        billingOrder: isPro ? idx + 1 : Number(p.billingOrder) || 0,
        titleFight: isPro ? Boolean(proTitleFight && idx === 0) : Boolean(p.titleFight),
        titleName: isPro ? (proTitleFight && idx === 0 ? (proTitleName || 'Undisputed Championship') : '') : (p.titleName || ''),
        sanctioningBody: isPro ? (proTitleFight && idx === 0 ? (proSanctioningBody || '') : '') : (p.sanctioningBody || ''),
        division: isPro ? (p.division || p.category?.weight || '') : (p.division || ''),
        contractWeightKg: isPro ? (p.contractWeightKg ?? null) : (p.contractWeightKg ?? null),
        commissionApproved: isPro ? Boolean(p.commissionApproved) : Boolean(p.commissionApproved),
      }))
      .filter((p) => p.boxerAId || p.boxerBId)
    if (pairs.length === 0) {
      toast('Add at least one pairing', 'error')
      return
    }
    const missing = eligible.length - usedIds().length
    if (missing > 0) {
      if (!window.confirm(`${missing} eligible boxer(s) are not assigned. They won't be in the draw. Build anyway?`)) return
    }
    setBuilding(true)
    try {
      await api(`/draws/manual?eventId=${id}`, {
        method: 'POST',
        body: { weight: weight || '', age: age || '', gender: '', bouts: pairs },
      })
      toast(editMode ? 'Draw updated — the bout list has been rebuilt' : 'Draw created — bouts are now live')
      setManualOpen(false)
      await loadDraw()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setBuilding(false)
    }
  }

  const ordered = (bouts || []).slice().sort((a, b) => (a.sortOrder - b.sortOrder) || (a.boutNumber - b.boutNumber))

  const readyCount = ordered.filter((b) => b.boxerAId && b.boxerBId).length
  const byeCount = ordered.length - readyCount
  const completedCount = ordered.filter((b) => b.status === 'completed' || b.status === 'walkover').length
  const readiness = ordered.length ? Math.round((readyCount / ordered.length) * 100) : 0
  const unplaced = eligible.filter((r) => !drawnIds.has(String(r._id)))

  const categoryMix = Object.entries(
    ordered.reduce((acc, b) => {
      const key = b.category?.weight || 'Unassigned'
      acc[key] = (acc[key] || 0) + 1
      return acc
    }, {})
  )
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)

  const reloadDraw = () => refresh().catch(() => {})

  const persistOrder = async (next) => {
    setActing(true)
    try {
      const d = await api(`/bouts?eventId=${id}`, { method: 'POST', body: { order: next.map((b) => b._id) } })
      toast(d.message || 'Draw reordered')
      // The server returns the renumbered card, so no extra reload is needed.
      if (Array.isArray(d.bouts)) setAllBouts(d.bouts.filter((b) => b.boxerAId || b.boxerBId))
      else await reloadDraw()
    } catch (err) {
      toast(err.message, 'error')
      await reloadDraw()
    } finally {
      setActing(false)
    }
  }

  // Persist just the bout format so managers can tweak rounds/minutes without
  // rebuilding the whole draw (which would wipe recorded results).
  const saveTiming = async (boutId, patch) => {
    try {
      await api(`/bouts?id=${boutId}`, { method: 'PATCH', body: patch })
      setAllBouts((prev) => prev.map((b) => (String(b._id) === String(boutId) ? { ...b, ...patch } : b)))
    } catch (err) {
      toast(err.message, 'error')
      throw err
    }
  }

  const move = (i, dir) => {
    const j = i + dir
    if (j < 0 || j >= ordered.length) return
    const next = ordered.slice()
    ;[next[i], next[j]] = [next[j], next[i]]
    // Optimistic: swap the two bouts' positions immediately.
    const a = ordered[i]
    const b = ordered[j]
    setAllBouts((prev) =>
      prev.map((x) => {
        if (x._id === a._id) return { ...x, sortOrder: b.sortOrder, boutNumber: b.boutNumber }
        if (x._id === b._id) return { ...x, sortOrder: a.sortOrder, boutNumber: a.boutNumber }
        return x
      })
    )
    persistOrder(next)
  }

  const swap = async (bout) => {
    setActing(true)
    try {
      await api(`/bout/boxer?boutId=${bout._id}`, { method: 'POST', body: { action: 'swap' } })
      toast('Sides swapped')
      await reloadDraw()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setActing(false)
    }
  }

  const removeBoxer = async (bout, side) => {
    const name = side === 'A' ? bout.boxerAId?.boxerId?.fullName : bout.boxerBId?.boxerId?.fullName
    if (!window.confirm(`Remove ${name || 'this boxer'} from Bout #${bout.boutNumber}? The bout becomes a walkover for the remaining boxer.`)) return
    setActing(true)
    try {
      await api(`/bout/boxer?boutId=${bout._id}`, { method: 'POST', body: { action: 'remove', side } })
      toast('Boxer removed — walkover awarded')
      await reloadDraw()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setActing(false)
    }
  }

  const deleteDraw = async () => {
    const n = ordered.length
    const scope = weight ? ` for ${weight}${age ? ` · ${age}` : ''}` : ''
    if (!window.confirm(`Delete ${n} bout${n === 1 ? '' : 's'} from this draw${scope}? Completed results will also be removed.`)) return
    setActing(true)
    try {
      const d = await api(`/draws/delete?eventId=${id}`, {
        method: 'POST',
        body: { boutIds: ordered.map((b) => b._id) },
      })
      toast(d.message || 'Draw deleted')
      await reloadDraw()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setActing(false)
    }
  }

  const deleteBout = async (bout) => {
    const name = bout.boxerAId?.boxerId?.fullName || bout.boxerBId?.boxerId?.fullName || 'this bout'
    if (!window.confirm(`Delete Bout #${bout.boutNumber} (${name}) from the draw? Completed results will also be removed.`)) return
    setActing(true)
    try {
      const d = await api(`/draws/delete?eventId=${id}`, {
        method: 'POST',
        body: { boutIds: [bout._id] },
      })
      toast(d.message || 'Bout deleted')
      await reloadDraw()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setActing(false)
    }
  }

  const openAssign = (bout, side) => {
    setAssignId('')
    setAssignForm({ ...EMPTY_MANUAL_BOXER, weight: weight || '', age: age || '' })
    setShowAddAssign(false)
    setAssignTarget({ bout, side })
  }

  const saveAssign = async () => {
    if (!assignId) return
    setSavingAssign(true)
    try {
      await api(`/bout/boxer?boutId=${assignTarget.bout._id}`, {
        method: 'POST',
        body: { action: 'assign', side: assignTarget.side, registrationId: assignId },
      })
      toast('Boxer added to bout')
      setAssignTarget(null)
      setAssignId('')
      await reloadDraw()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setSavingAssign(false)
    }
  }

  const addAndAssign = async () => {
    const invalid = validateManualBoxer(assignForm, event)
    if (invalid) {
      toast(invalid, 'error')
      return
    }
    setAddingAssign(true)
    try {
      const d = await api(`/draws/boxer?eventId=${id}`, {
        method: 'POST',
        body: {
          fullName: assignForm.fullName.trim(),
          clubName: assignForm.clubName.trim(),
          gender: assignForm.gender || '',
          weight: assignForm.weight || weight || '',
          age: assignForm.age || age || '',
          numberOfBouts: parseBouts(assignForm.numberOfBouts),
        },
      })
      await api(`/bout/boxer?boutId=${assignTarget.bout._id}`, {
        method: 'POST',
        body: { action: 'assign', side: assignTarget.side, registrationId: d.registration._id },
      })
      toast('Boxer added and placed in the bout')
      setAssignTarget(null)
      await reloadDraw()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setAddingAssign(false)
    }
  }

  const openEditBoxer = (reg) => {
    setEditBoxer(reg)
    setEditForm({
      fullName: reg?.boxerId?.fullName || '',
      clubName: reg?.clubName || reg?.boxerId?.clubName || '',
      gender: reg?.boxerId?.gender || reg?.category?.gender || '',
      weight: reg?.category?.weight || reg?.boxerId?.weightCategory || '',
      age: reg?.category?.age || reg?.boxerId?.ageCategory || '',
      numberOfBouts: reg?.numberOfBouts ?? 1,
      numberOfRounds: reg?.numberOfRounds || 3,
      minutesPerRound: reg?.minutesPerRound || 3,
      photoUrl: reg?.boxerId?.photoUrl || '',
    })
  }

  const saveEditBoxer = async () => {
    if (!editForm.fullName.trim()) {
      toast('Boxer name is required', 'error')
      return
    }
    setSavingEdit(true)
    try {
      await api(`/draws/boxer-update?registrationId=${editBoxer._id}`, {
        method: 'POST',
        body: {
          fullName: editForm.fullName,
          clubName: editForm.clubName,
          gender: editForm.gender || '',
          weight: editForm.weight || '',
          age: editForm.age || '',
          numberOfBouts: editForm.numberOfBouts,
          numberOfRounds: editForm.numberOfRounds,
          minutesPerRound: editForm.minutesPerRound,
          photoUrl: editForm.photoUrl || '',
        },
      })
      toast('Boxer details updated')
      setEditBoxer(null)
      await reloadDraw()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setSavingEdit(false)
    }
  }

  const scopeLabel = [weight || 'All weights', age || 'All ages'].join(' · ')

  // Boxers placed in more than one bout (left over from an older draw).
  const duplicateNames = (() => {
    const seen = new Map()
    for (const b of allBouts || []) {
      for (const reg of [b.boxerAId, b.boxerBId]) {
        if (!reg?._id) continue
        const key = String(reg._id)
        const entry = seen.get(key) || { name: reg.boxerId?.fullName || 'Unknown boxer', count: 0 }
        entry.count += 1
        seen.set(key, entry)
      }
    }
    return [...seen.values()].filter((e) => e.count > 1).map((e) => e.name)
  })()

  const removeDuplicates = async () => {
    const n = duplicateNames.length
    if (!window.confirm(`${n} boxer${n === 1 ? ' is' : 's are'} in more than one bout. Keep each boxer in their newest bout and remove the older copies?`)) return
    setActing(true)
    try {
      const d = await api(`/draws/delete?eventId=${id}`, { method: 'POST', body: { duplicates: true } })
      toast(d.message || 'Duplicates removed')
      await reloadDraw()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setActing(false)
    }
  }

  // Amateur fight times come from the full card, not the filtered scope.
  const boutTimes = isPro ? new Map() : computeBoutTimes(allBouts || [], event?.drawSchedule)

  const saveFightTimes = async (drawSchedule) => {
    try {
      const d = await api(`/events/update?id=${id}`, { method: 'PATCH', body: { drawSchedule } })
      mutate((prev) => (prev ? { ...prev, event: { ...prev.event, drawSchedule: d.event?.drawSchedule || drawSchedule } } : prev))
      toast(drawSchedule.startTime ? `Fight times set — first bout at ${drawSchedule.startTime}` : 'Fight times cleared')
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  // Counts per scope chip, from the full card (not the filtered one).
  const boutsPerWeight = (allBouts || []).reduce((acc, b) => {
    const k = b.category?.weight || ''
    acc[k] = (acc[k] || 0) + 1
    return acc
  }, {})
  const eligiblePerWeight = registrations.reduce((acc, r) => {
    if (!ELIGIBLE_STATUS.includes(r.status)) return acc
    const k = r.category?.weight || ''
    acc[k] = (acc[k] || 0) + 1
    return acc
  }, {})

  const q = cardQuery.trim().toLowerCase()
  const matchesQuery = (b) => {
    if (!q) return true
    const hay = [b.boxerAId, b.boxerBId]
      .filter(Boolean)
      .map((r) => `${r.boxerId?.fullName || ''} ${r.boxerId?.clubName || r.clubName || ''}`)
      .join(' ')
      .toLowerCase()
    return hay.includes(q) || String(b.boutNumber) === q
  }
  const visible = ordered.filter(matchesQuery)
  const completedPct = ordered.length ? Math.round((completedCount / ordered.length) * 100) : 0

  return (
    <div className="space-y-5 animate-fade">
      {refreshing && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden">
          <div className="h-full w-1/3 animate-[shimmer_1s_infinite] bg-gradient-to-r from-transparent via-brand-500 to-transparent" />
        </div>
      )}

      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-[#070d1c] px-5 py-6 text-white shadow-[0_30px_80px_-45px_rgba(2,6,23,0.9)] ring-1 ring-white/5 sm:px-7 sm:py-7">
        <HeroBackdrop />
        <div className="pointer-events-none absolute right-6 top-6 hidden select-none text-[120px] font-black leading-none tracking-tighter text-white/[0.03] lg:block">VS</div>
        <div className="relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-slate-400" aria-label="Breadcrumb">
              <button onClick={() => navigate('/app/events')} className="rounded-md px-1.5 py-0.5 transition hover:bg-white/10 hover:text-white">
                Events
              </button>
              <Icon name="chevronRight" className="h-3 w-3 shrink-0 text-slate-600" />
              <button
                onClick={() => navigate(`/app/events/${id}`)}
                onMouseEnter={() => prefetchWorkspace(id, 'detail')}
                className="max-w-[40vw] truncate rounded-md px-1.5 py-0.5 transition hover:bg-white/10 hover:text-white"
              >
                {event.name}
              </button>
              <Icon name="chevronRight" className="h-3 w-3 shrink-0 text-slate-600" />
              <span className="text-slate-200">Draw room</span>
            </nav>
            <SyncIndicator refreshing={refreshing} updatedAt={updatedAt} onRefresh={loadDraw} />
          </div>

          <div className="mt-5 flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-slate-300 ring-1 ring-inset ring-white/10">
                  <span className="h-2 w-2 rounded-full bg-rose-500" />
                  <span className="h-2 w-2 -ml-1 rounded-full bg-sky-500" />
                  {isPro ? 'Fight card builder' : 'Bout pairings'}
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-200 ring-1 ring-inset ring-white/15">
                  {scopeLabel}
                </span>
              </div>
              <h1 className="mt-3 text-[28px] font-black leading-[1.05] tracking-tight sm:text-[40px]">Draw room</h1>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-300 sm:text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="calendar" className="h-4 w-4 text-slate-500" />
                  {fmtDate(event.eventDate)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="flag" className="h-4 w-4 text-slate-500" />
                  {event.venue || 'Venue TBA'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isPro && (
                <Button
                  size="sm"
                  className="h-9 border-0 bg-gradient-to-r from-violet-500 to-brand-600 text-white shadow-lg shadow-brand-900/40 hover:from-violet-400 hover:to-brand-500"
                  onClick={() => setRulesOpen(true)}
                >
                  <Icon name="sparkles" className="mr-1.5 h-3.5 w-3.5" />
                  Smart auto draw
                </Button>
              )}
              <Button variant="secondary" size="sm" className="h-9 border-white text-slate-900 shadow-lg shadow-black/20" onClick={openManual}>
                <Icon name={hasDraw ? 'settings' : 'plus'} className="mr-1.5 h-3.5 w-3.5" />
                {hasDraw ? 'Edit pairings' : 'Create draw'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="h-9 border-white/15 bg-white/10 text-white hover:bg-white/15"
                onClick={exportFightCard}
                disabled={!hasDraw || exporting}
              >
                {exporting ? <Spinner className="mr-1.5 h-3.5 w-3.5" /> : <Icon name="download" className="mr-1.5 h-3.5 w-3.5" />}
                {exporting ? 'Exporting…' : 'PDF'}
              </Button>
              <OverflowMenu
                items={[
                  { label: 'Copy public draw link', hint: 'Anyone with it can view the card', icon: 'external', onClick: shareDraw, disabled: !event?.registrationToken },
                  { label: 'Record results', icon: 'activity', onClick: () => navigate(`/app/events/${id}/results`) },
                  { label: 'Back to event console', icon: 'grid', onClick: () => navigate(`/app/events/${id}`) },
                  hasDraw && { divider: true, key: 'd1' },
                  hasDraw && { label: `Delete ${weight || age ? 'this scope' : 'whole draw'}`, hint: `${ordered.length} bout${ordered.length === 1 ? '' : 's'} · results included`, icon: 'close', danger: true, onClick: deleteDraw, disabled: acting },
                ]}
              />
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <KpiTile label="Eligible boxers" icon="boxers" value={eligible.length} sub={`${unplaced.length} not on the card`} />
            <KpiTile label="Bouts on card" icon="trophy" value={ordered.length} sub={`${readyCount} with both corners`} />
            <KpiTile label="Corner coverage" icon="checkCircle" value={`${readiness}%`} sub={byeCount ? `${byeCount} bye slot${byeCount === 1 ? '' : 's'} open` : 'No open byes'} pct={readiness} tone="blue" />
            <KpiTile label="Completed" icon="activity" value={completedCount} sub={`${ordered.length - completedCount} still to fight`} pct={completedPct} tone="emerald" />
          </div>
        </div>
      </section>

      {duplicateNames.length > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center">
          <Icon name="alert" className="h-5 w-5 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1 text-sm text-amber-900">
            <p className="font-bold">
              {duplicateNames.length} boxer{duplicateNames.length === 1 ? ' is' : 's are'} in more than one bout
            </p>
            <p className="mt-0.5 text-amber-800">
              {duplicateNames.slice(0, 6).join(', ')}
              {duplicateNames.length > 6 ? ` and ${duplicateNames.length - 6} more` : ''}. They will appear twice on the fight card.
            </p>
          </div>
          <Button size="sm" className="h-9 shrink-0" onClick={removeDuplicates} disabled={acting}>
            {acting ? <Spinner className="mr-1.5 h-3.5 w-3.5" /> : null}
            Remove duplicates
          </Button>
        </div>
      )}

      {/* Scope bar */}
      <div className="sticky top-14 z-20 -mx-1 px-1 md:top-[76px]">
        <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-white/90 p-2 shadow-[0_8px_30px_-18px_rgba(15,23,42,0.35)] backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Chip active={!weight} onClick={() => selectWeight('')}>
                All weights <span className="ml-1 opacity-60 tabular-nums">{(allBouts || []).length}</span>
              </Chip>
              {(event.weightCategories || []).map((w) => (
                <Chip key={w} active={weight === w} onClick={() => selectWeight(w)}>
                  {w}
                  <span className="ml-1 opacity-60 tabular-nums">
                    {boutsPerWeight[w] || 0}
                    {eligiblePerWeight[w] ? `/${eligiblePerWeight[w]}` : ''}
                  </span>
                </Chip>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-xl bg-slate-100 p-0.5" role="group" aria-label="Card layout">
              {[
                { id: 'cards', label: 'Cards', icon: 'grid' },
                { id: 'compact', label: 'Compact', icon: 'menu' },
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setLayout(v.id)}
                  aria-pressed={layout === v.id}
                  className={cn('inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition', layout === v.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
                >
                  <Icon name={v.icon} className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{v.label}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {showAgeFilter && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip active={!age} onClick={() => selectAge('')}>All ages</Chip>
                {ageCats.map((a) => (
                  <Chip key={a} active={age === a} onClick={() => selectAge(a)}>{a}</Chip>
                ))}
              </div>
            )}
            <div className="flex min-w-[180px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5 focus-within:border-brand-300 focus-within:bg-white focus-within:ring-4 focus-within:ring-brand-500/10">
              <Icon name="search" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                value={cardQuery}
                onChange={(e) => setCardQuery(e.target.value)}
                placeholder="Find a boxer, club or bout #…"
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs font-medium text-slate-700 placeholder:text-slate-400 focus:outline-none"
              />
              {cardQuery && (
                <button type="button" onClick={() => setCardQuery('')} className="text-slate-400 hover:text-slate-700" aria-label="Clear search">
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {eligible.length} eligible in scope
            </span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        {/* Main fight card */}
        <div className="space-y-4 xl:col-span-2">
          {!hasDraw ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
              <div className="relative overflow-hidden px-6 py-12 text-center">
                <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(37,99,235,0.08),transparent_65%)]" />
                <div className="relative mx-auto flex w-fit items-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-rose-700 text-white shadow-lg shadow-rose-900/20">
                    <Icon name="boxers" className="h-6 w-6" />
                  </span>
                  <span className="z-10 -mx-2 flex h-8 w-8 items-center justify-center rounded-full bg-slate-950 text-[10px] font-black text-white ring-4 ring-white">VS</span>
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-blue-700 text-white shadow-lg shadow-sky-900/20">
                    <Icon name="boxers" className="h-6 w-6" />
                  </span>
                </div>
                <h3 className="relative mt-5 text-lg font-black tracking-tight text-slate-900">No bouts in {weight || age ? 'this scope' : 'the draw'} yet</h3>
                <p className="relative mx-auto mt-1 max-w-md text-sm leading-relaxed text-slate-500">
                  {isPro
                    ? 'Professional fight nights are booked fighter-by-fighter. Add the boxers you want on the card and build the pairings yourself.'
                    : 'Build the card by hand, or let Smart Auto Draw match boxers by gender, age, weight, experience and club.'}
                </p>
                <div className="relative mt-6 flex flex-wrap justify-center gap-2">
                  {!isPro && (
                    <Button onClick={() => setRulesOpen(true)} disabled={eligible.length < 2}>
                      <Icon name="sparkles" className="mr-1.5 h-4 w-4" />
                      Smart auto draw
                    </Button>
                  )}
                  <Button variant={isPro ? 'primary' : 'secondary'} onClick={openManual}>
                    <Icon name="plus" className="mr-1.5 h-4 w-4" />
                    Pair manually
                  </Button>
                </div>
              </div>
              {eligible.length > 0 && (
                <div className="border-t border-slate-100 bg-slate-50/50 px-5 py-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                    Eligible boxers in scope · {eligible.length}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {eligible.map((r) => (
                      <span key={r._id} className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-3 shadow-sm">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-slate-700 to-slate-950 text-[9px] font-bold text-white">
                          {initials(r.boxerId?.fullName)}
                        </span>
                        <span className="text-xs font-bold text-slate-700">{r.boxerId?.fullName || 'Boxer'}</span>
                        {r.category?.weight && <span className="text-[10px] font-semibold text-slate-400">{r.category.weight}</span>}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-black text-slate-900">
                    <Icon name="trophy" className="h-4 w-4 text-amber-500" />
                    Fight card
                  </h2>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {q ? `${visible.length} of ${ordered.length} bouts match “${cardQuery}”` : `${ordered.length} bout${ordered.length === 1 ? '' : 's'} · ${scopeLabel}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {acting && <Spinner className="h-4 w-4" />}
                  <span className="hidden items-center gap-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 sm:inline-flex">
                    <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-rose-500" />Red</span>
                    <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-sky-500" />Blue</span>
                  </span>
                </div>
              </div>

              {!isPro && <FightTimes schedule={event?.drawSchedule} onSave={saveFightTimes} disabled={acting} />}

              {visible.length === 0 ? (
                <Empty title="No matching bouts" message="Try a different name, club or bout number." />
              ) : layout === 'compact' ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        <th className="w-12 py-2.5 pl-4 pr-1">#</th>
                        <th className="px-3 py-2.5"><span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-rose-500" />Red corner</span></th>
                        <th className="px-3 py-2.5"><span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-sky-500" />Blue corner</span></th>
                        <th className="px-3 py-2.5">Category · format</th>
                        <th className="px-2 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {visible.map((b) => {
                        const i = ordered.indexOf(b)
                        const cell = (reg, side) =>
                          reg ? (
                            <button type="button" onClick={() => openEditBoxer(reg, b)} className="group block max-w-[170px] text-left">
                              <span className={cn('block truncate font-bold group-hover:underline', String(b.winnerId?._id || b.winnerId || '') === String(reg._id) ? 'text-emerald-700' : 'text-slate-900')}>
                                {reg.boxerId?.fullName || 'Boxer'}
                              </span>
                              <span className="block truncate text-[10px] text-slate-400">{reg.boxerId?.clubName || reg.clubName || 'Unattached'}</span>
                            </button>
                          ) : (
                            <button type="button" onClick={() => openAssign(b, side)} disabled={acting} className="inline-flex items-center gap-1 rounded-md border border-dashed border-brand-300 px-2 py-1 text-[10px] font-bold text-brand-600 hover:bg-brand-50">
                              <Icon name="plus" className="h-3 w-3" />
                              Fill bye
                            </button>
                          )
                        return (
                          <tr key={b._id} className="group transition hover:bg-slate-50/70">
                            <td className="py-2.5 pl-4 pr-1">
                              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-[11px] font-black text-white">{b.boutNumber}</span>
                            </td>
                            <td className="border-l-2 border-rose-400/70 px-3 py-2.5">{cell(b.boxerAId, 'A')}</td>
                            <td className="border-l-2 border-sky-400/70 px-3 py-2.5">{cell(b.boxerBId, 'B')}</td>
                            <td className="px-3 py-2.5">
                              <span className="block max-w-[150px] truncate font-bold text-slate-700">{(b.category?.weight || 'Open').split(' · ')[0]}</span>
                              <span className="block text-[10px] text-slate-400 tabular-nums">
                                {[isPro ? b.scheduledTime : boutTimes.get(String(b._id)), b.category?.age, b.numberOfRounds ? `${b.numberOfRounds}×${b.minutesPerRound || '?'} min` : null].filter(Boolean).join(' · ') || '—'}
                              </span>
                            </td>
                            <td className="px-2 py-2.5"><StatusPill status={b.status} /></td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center justify-end gap-1 opacity-70 transition group-hover:opacity-100">
                                {!q && (
                                  <>
                                    <button type="button" onClick={() => move(i, -1)} disabled={acting || i === 0} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="Move up">
                                      <Icon name="chevronDown" className="h-3.5 w-3.5 rotate-180" />
                                    </button>
                                    <button type="button" onClick={() => move(i, 1)} disabled={acting || i === ordered.length - 1} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="Move down">
                                      <Icon name="chevronDown" className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                                {b.boxerAId && b.boxerBId && (
                                  <button type="button" onClick={() => swap(b)} disabled={acting} className="rounded-md px-1.5 py-1 text-[10px] font-bold text-slate-500 hover:bg-slate-100 disabled:opacity-30">
                                    Swap
                                  </button>
                                )}
                                <button type="button" onClick={() => deleteBout(b)} disabled={acting} className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30" aria-label="Delete bout">
                                  <Icon name="close" className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ol className="divide-y divide-slate-100">
                  {visible.map((b, vi) => {
                    const i = ordered.indexOf(b)
                    const prevCat = vi > 0 ? visible[vi - 1].category?.weight || '' : null
                    const cat = b.category?.weight || ''
                    const showHeader = !weight && !q && cat !== prevCat
                    return (
                      <Fragment key={b._id}>
                        {showHeader && (
                          <li className="flex items-center gap-2 bg-slate-50/80 px-5 py-1.5">
                            <Icon name="scale" className="h-3 w-3 text-slate-400" />
                            <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">{cat || 'Open / uncategorised'}</span>
                            <span className="h-px flex-1 bg-slate-200" />
                            <span className="text-[10px] font-bold text-slate-400 tabular-nums">{boutsPerWeight[cat] || 0} bouts</span>
                          </li>
                        )}
                        <BoutCard
                          bout={b}
                          index={i}
                          total={ordered.length}
                          onEditBoxer={openEditBoxer}
                          onRemoveBoxer={removeBoxer}
                          onSwap={swap}
                          onMove={move}
                          onDeleteBout={deleteBout}
                          onAddBoxer={openAssign}
                          onSaveTiming={saveTiming}
                          disabled={acting}
                          canReorder={!q}
                          isPro={isPro}
                          slotTime={boutTimes.get(String(b._id)) || ''}
                        />
                      </Fragment>
                    )
                  })}
                </ol>
              )}
            </div>
          )}
        </div>

        {/* Side intelligence */}
        <div className="space-y-4">
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 p-5 text-white shadow-lg shadow-slate-900/10">
            <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-brand-500/30 blur-3xl" />
            <p className="relative text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Draw readiness · {scopeLabel}</p>
            <div className="relative mt-3 flex items-center gap-5">
              <RadialProgress value={readiness} label="ready" size={108} stroke={10} color="#38bdf8" dark />
              <div className="min-w-0 flex-1 space-y-2">
                {[
                  { label: 'Both corners', value: `${readyCount}/${ordered.length}`, tone: 'text-sky-300' },
                  { label: 'Open byes', value: byeCount, tone: byeCount ? 'text-amber-300' : 'text-emerald-300' },
                  { label: 'Completed', value: completedCount, tone: 'text-emerald-300' },
                  { label: 'Unplaced', value: unplaced.length, tone: unplaced.length ? 'text-amber-300' : 'text-emerald-300' },
                ].map((m) => (
                  <div key={m.label} className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-400">{m.label}</span>
                    <span className={cn('font-black tabular-nums', m.tone)}>{m.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Unplaced boxers</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">Eligible in scope, not on the card</p>
              </div>
              <span className={cn('rounded-full px-2.5 py-1 text-[10px] font-black tabular-nums', unplaced.length ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>{unplaced.length}</span>
            </div>
            <div className="px-3 py-3">
              {unplaced.length === 0 ? (
                <div className="flex flex-col items-center gap-2 px-2 py-5 text-center">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                    <Icon name="check" className="h-4 w-4" />
                  </span>
                  <p className="text-[11px] font-medium text-slate-500">Every eligible boxer is on the card.</p>
                </div>
              ) : (
                <>
                  <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
                    {unplaced.map((r) => (
                      <li key={r._id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition hover:bg-slate-50">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-slate-700 to-slate-950 text-[9px] font-bold text-white">
                          {initials(r.boxerId?.fullName)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11px] font-bold text-slate-800">{r.boxerId?.fullName || 'Boxer'}</span>
                          <span className="block truncate text-[10px] text-slate-400">
                            {r.category?.weight || 'No weight'} · {r.clubName || r.boxerId?.clubName || 'Unattached'}
                          </span>
                        </span>
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                      </li>
                    ))}
                  </ul>
                  <Button size="sm" variant="secondary" className="mt-2 w-full" onClick={openManual}>
                    Pair these boxers
                    <Icon name="arrowRight" className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <h3 className="text-sm font-bold text-slate-900">Category mix</h3>
              <p className="mt-0.5 text-[11px] text-slate-500">Bouts per weight class in scope</p>
            </div>
            <div className="px-5 py-4">
              {categoryMix.length ? <BarList data={categoryMix} color="#4f46e5" /> : <p className="py-4 text-center text-[11px] text-slate-400">No bouts yet.</p>}
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title={`${editMode ? 'Update' : 'Create'} Draw${weight ? ` — ${weight}` : ''}${age ? ` · ${age}` : ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setManualOpen(false)}>Cancel</Button>
            <Button onClick={buildManual} disabled={building || assignedCount === 0}>
              {building ? <Spinner className="h-4 w-4 border-white" /> : editMode ? 'Save Changes' : 'Create Draw'}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          {editMode ? (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
              <Icon name="checkCircle" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <p>Editing the current draw — tweak the pairings below and save to rebuild the bout list.</p>
            </div>
          ) : drawnIds.size > 0 ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <p>
                {drawnIds.size} boxer{drawnIds.size === 1 ? '' : 's'} already placed in this draw are hidden from the lists to avoid duplicates.
              </p>
            </div>
          ) : null}

          <div className="grid grid-cols-3 gap-2">
            <MiniStat label="Eligible" value={eligible.length} />
            <MiniStat label="In draw" value={inDrawEligible} tone={inDrawEligible ? 'blue' : 'slate'} />
            <MiniStat label="Unassigned" value={remainingCount} tone={remainingCount > 0 ? 'amber' : 'emerald'} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-inset ring-slate-200/70">
            <p className="text-[11px] font-medium text-slate-500">
              {editMode
                ? 'Each pairing saves as one scheduled bout. Empty slots become walkover byes.'
                : 'Pair boxers into bouts. Empty slots become walkover byes.'}
            </p>
            {isPro && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <input type="checkbox" checked={proTitleFight} onChange={(e) => setProTitleFight(e.target.checked)} className="h-3.5 w-3.5 rounded" />
                  Title fight
                </label>
                {proTitleFight && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[10px] font-bold text-slate-600">Title name</label>
                      <Input value={proTitleName} onChange={(e) => setProTitleName(e.target.value)} placeholder="e.g. Undisputed Championship" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold text-slate-600">Sanctioning body / commission</label>
                      <Input value={proSanctioningBody} onChange={(e) => setProSanctioningBody(e.target.value)} placeholder="e.g. WBC / commission" />
                    </div>
                  </div>
                )}
                <p className="mt-2 text-[10px] text-slate-500">Billing order: first pairing = main event, second = co-main, remaining = undercard.</p>
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="secondary" onClick={addPair}>
                <Icon name="plus" className="mr-1 h-3 w-3" />
                Bout
              </Button>
              <Button size="sm" variant="secondary" onClick={autoPair} disabled={remainingCount === 0}>
                <Icon name="sparkles" className="mr-1 h-3 w-3" />
                Auto-pair
              </Button>
              {!isPro && (
                <Button size="sm" variant="secondary" onClick={() => setAddBoxerOpen((v) => !v)}>
                  <Icon name="usersPlus" className="mr-1 h-3 w-3" />
                  Boxer
                </Button>
              )}
            </div>
          </div>

          {!isPro && addBoxerOpen && (
            <div className="rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50/60 to-white p-4">
              <p className="text-sm font-bold text-slate-900">Add a boxer manually</p>
              <p className="mb-3 text-[11px] text-slate-500">Same details as the public registration form. The boxer is registered in this event and ready to pair below.</p>
              <ManualBoxerFields form={addForm} setForm={setAddForm} event={event} />
              <div className="mt-3 flex gap-2">
                <Button size="sm" onClick={addUnaffiliated} disabled={addingBoxer}>
                  {addingBoxer ? <Spinner className="h-4 w-4 border-white" /> : 'Add & Register'}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setAddBoxerOpen(false)}>Cancel</Button>
              </div>
            </div>
          )}

          {manualPairs.length === 0 ? (
            <Empty title="No bouts yet" message="Add a bout to start pairing boxers." />
          ) : (
            <div className="space-y-2.5">
              {manualPairs.map((p, i) => (
                <div key={i} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      <span className="flex h-5 w-5 items-center justify-center rounded-md bg-slate-900 text-[10px] font-black text-white">{i + 1}</span>
                      Bout {i + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removePair(i)}
                      className="rounded-md px-2 py-1 text-[11px] font-bold text-rose-500 transition hover:bg-rose-50"
                    >
                      Remove
                    </button>
                  </div>
                  <div className="grid items-start gap-3 sm:grid-cols-[1fr_auto_1fr]">
                    <div className="min-w-0">
                      <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">Boxer A</label>
                      <select value={p.a} onChange={setPair(i, 'a')} className={selectClass}>
                        <option value="">— Bye / empty —</option>
                        {available(p.a).map((r) => (
                          <option key={r._id} value={r._id}>
                            {r.boxerId?.fullName || 'Boxer'} — {r.clubName || r.clubId?.name || 'Guest'}
                            {r.category?.weight ? ` (${r.category.weight})` : ''}
                          </option>
                        ))}
                      </select>
                      <SelectedPlayer r={p.a ? allById.get(p.a) : null} />
                    </div>
                    <span className="hidden self-center pt-5 text-[10px] font-black tracking-widest text-slate-300 sm:block">VS</span>
                    <div className="min-w-0">
                      <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">Boxer B</label>
                      <select value={p.b} onChange={setPair(i, 'b')} className={selectClass}>
                        <option value="">— Bye / empty —</option>
                        {available(p.b).map((r) => (
                          <option key={r._id} value={r._id}>
                            {r.boxerId?.fullName || 'Boxer'} — {r.clubName || r.clubId?.name || 'Guest'}
                            {r.category?.weight ? ` (${r.category.weight})` : ''}
                          </option>
                        ))}
                      </select>
                      <SelectedPlayer r={p.b ? allById.get(p.b) : null} />
                    </div>
                  </div>
                  <div className={cn('mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3', isPro ? 'sm:max-w-[420px] sm:grid-cols-3' : 'sm:max-w-[280px]')}>
                    <Input
                      label="Rounds"
                      type="number"
                      min="1"
                      inputMode="numeric"
                      value={p.rounds ?? ''}
                      placeholder="3"
                      onChange={(e) => setManualPairs((prev) => prev.map((x, xi) => (xi === i ? { ...x, rounds: e.target.value } : x)))}
                    />
                    <Input
                      label="Min / round"
                      type="number"
                      min="1"
                      inputMode="numeric"
                      value={p.minutes ?? ''}
                      placeholder="3"
                      onChange={(e) => setManualPairs((prev) => prev.map((x, xi) => (xi === i ? { ...x, minutes: e.target.value } : x)))}
                    />
                    {isPro && (
                      <Input
                        label="Scheduled time"
                        type="time"
                        value={p.scheduledTime ?? ''}
                        onChange={setPair(i, 'scheduledTime')}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={!!editBoxer}
        onClose={() => setEditBoxer(null)}
        title={`Edit Boxer — ${editBoxer?.boxerId?.fullName || ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditBoxer(null)}>Cancel</Button>
            <Button onClick={saveEditBoxer} disabled={savingEdit}>
              {savingEdit ? <Spinner className="h-4 w-4 border-white" /> : 'Save Changes'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="flex items-start gap-4">
              {editForm.photoUrl ? (
                <img
                  src={editForm.photoUrl}
                  alt={editForm.fullName || 'Boxer'}
                  className="h-20 w-20 shrink-0 rounded-2xl object-cover shadow-sm ring-2 ring-white"
                />
              ) : (
                <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-700 to-slate-950 text-lg font-black text-white shadow-sm">
                  {initials(editForm.fullName)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <Input
                  label="Photo link"
                  type="url"
                  value={editForm.photoUrl}
                  onChange={(e) => setEditForm({ ...editForm, photoUrl: e.target.value })}
                  placeholder="https://example.com/boxer-photo.jpg"
                />
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] leading-relaxed text-slate-400">
                    Paste a public image link (JPG, PNG or WebP).
                  </p>
                  {editForm.photoUrl && (
                    <button
                      type="button"
                      onClick={() => setEditForm((f) => ({ ...f, photoUrl: '' }))}
                      className="rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 transition hover:bg-rose-50"
                    >
                      Remove photo
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
          <Input label="Full Name" value={editForm.fullName} onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })} required />
          <Input label="Club / Team" value={editForm.clubName} onChange={(e) => setEditForm({ ...editForm, clubName: e.target.value })} placeholder="e.g. Midlands Boxing Club" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-600">Weight Category</label>
              <select value={editForm.weight} onChange={(e) => setEditForm({ ...editForm, weight: e.target.value })} className={selectClass}>
                <option value="">—</option>
                {event.weightCategories?.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-600">Age Category</label>
              <select value={editForm.age} onChange={(e) => setEditForm({ ...editForm, age: e.target.value })} className={selectClass}>
                <option value="">—</option>
                {ageCats.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-600">Gender</label>
              <select value={editForm.gender} onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })} className={selectClass}>
                <option value="">—</option>
                <option value="M">Male</option>
                <option value="F">Female</option>
              </select>
            </div>
            <Input label="Number of Bouts" type="number" min="0" step="1" value={editForm.numberOfBouts} onChange={(e) => setEditForm({ ...editForm, numberOfBouts: e.target.value })} />
          </div>
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
            Changes update the boxer's profile and this event's registration. Use Update Draw to re-pair boxers after changing weights.
          </p>
        </div>
      </Modal>

      <Modal
        open={!!assignTarget}
        onClose={() => setAssignTarget(null)}
        title={`Add Boxer — Bout #${assignTarget?.bout.boutNumber} (${assignTarget?.side === 'A' ? 'Boxer A' : 'Boxer B'})`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssignTarget(null)}>Cancel</Button>
            <Button onClick={saveAssign} disabled={savingAssign || !assignId}>
              {savingAssign ? <Spinner className="h-4 w-4 border-white" /> : 'Add Boxer'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {assignable.length === 0 ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <p>Every registered boxer is already placed in this draw. Add a brand new boxer below to fill the slot.</p>
            </div>
          ) : (
            <div>
              <p className="mb-3 text-xs leading-relaxed text-slate-500">
                Fill the empty slot with a boxer. Boxers already placed in this draw are hidden. The bout becomes scheduled once both sides are filled.
              </p>
              <label className="mb-1.5 block text-xs font-bold text-slate-600">Select Boxer</label>
              <select value={assignId} onChange={(e) => setAssignId(e.target.value)} className={selectClass}>
                <option value="">— Select a boxer —</option>
                {assignable.map((r) => (
                  <option key={r._id} value={r._id}>
                    {r.boxerId?.fullName || 'Boxer'} — {r.clubName || r.clubId?.name || 'Guest'}
                    {r.category?.weight ? ` (${r.category.weight}` : ' (—'}
                    {r.category?.age ? ` · ${r.category.age}` : ''}
                    {`) · ${r.status.replace('_', ' ')}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-slate-50/60">
            {!isPro && (
              <button
                type="button"
                onClick={() => setShowAddAssign((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-bold text-brand-700 transition hover:bg-brand-50/50"
              >
                <span className="flex items-center gap-2">
                  <Icon name="plus" className="h-3.5 w-3.5" />
                  Add a new boxer manually
                </span>
                <span className="text-lg leading-none text-slate-400">{showAddAssign ? '−' : '+'}</span>
              </button>
            )}

            {!isPro && showAddAssign && (
              <div className="space-y-3 px-3 pb-3">
                <p className="text-[11px] text-slate-500">
                  Creates a registration in this event, then places the boxer in the empty slot. Leave the club empty for an individual boxer.
                </p>
                <ManualBoxerFields form={assignForm} setForm={setAssignForm} event={event} />
                <Button size="sm" onClick={addAndAssign} disabled={addingAssign}>
                  {addingAssign ? <Spinner className="h-4 w-4 border-white" /> : 'Add Boxer & Assign to Bout'}
                </Button>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {!isPro && (
        <AutoDrawRulesModal
          open={rulesOpen}
          onClose={() => setRulesOpen(false)}
          rules={rules}
          setRules={setRules}
          preview={autoPreview}
          scopeLabel={scopeLabel}
          categoryGroups={autoGroups.length}
          onGenerate={runSmartAuto}
          busy={autoBusy}
        />
      )}
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../utils/api.js'
import { enqueue, useSaving } from '../../utils/actionQueue.js'
import { fetchWorkspace, prefetchWorkspace, useEventWorkspace, workspaceKey } from '../../utils/queryCache.js'
import { cn } from '../../utils/cn.js'
import { checkWeight, weightClassLabel, weightClassesOfEvent, weightLimitsOf } from '../../utils/weightClasses.js'
import { WEIGH_STATES, weighInRows, weighInTotals } from '../../utils/weighIn.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { StatusBadge } from '../../components/Badge.jsx'
import { Button } from '../../components/Button.jsx'
import { Select } from '../../components/Field.jsx'
import { Icon } from '../../components/Icons.jsx'
import { Empty, Spinner } from '../../components/Loading.jsx'
import { Modal } from '../../components/Modal.jsx'
import { SharePdfModal } from '../../components/SharePdfModal.jsx'
import { RadialProgress } from '../../components/Charts.jsx'
import { ConsoleSkeleton, HeroBackdrop, LoadError, SyncIndicator } from '../../components/Console.jsx'

const TONES = {
  pending: { pill: 'bg-slate-100 text-slate-500 ring-slate-200', dot: 'bg-slate-300', avatar: 'bg-slate-200 text-slate-600', marker: 'bg-slate-400' },
  within: { pill: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500', avatar: 'bg-emerald-600 text-white', marker: 'bg-emerald-600' },
  outside: { pill: 'bg-rose-50 text-rose-700 ring-rose-200', dot: 'bg-rose-500', avatar: 'bg-rose-600 text-white', marker: 'bg-rose-600' },
  recorded: { pill: 'bg-blue-50 text-blue-700 ring-blue-200', dot: 'bg-blue-500', avatar: 'bg-blue-600 text-white', marker: 'bg-blue-600' },
}

const initials = (name = '') =>
  name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'

function ResultPill({ state, gap }) {
  const tone = TONES[state]
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset', tone.pill)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', tone.dot)} />
      {gap || WEIGH_STATES[state].label}
    </span>
  )
}

// Where the recorded weight falls against the class limits.
function LimitGauge({ limits, kg, state }) {
  if (!limits || limits.min === null || limits.max === null || kg === null) return null
  const span = limits.max - limits.min || 1
  const from = limits.min - span * 0.6
  const at = (v) => Math.max(2, Math.min(98, ((v - from) / (span * 2.2)) * 100))
  return (
    <div className="relative h-1.5 w-full rounded-full bg-slate-100" aria-hidden="true">
      <span className="absolute inset-y-0 rounded-full bg-emerald-200" style={{ left: `${at(limits.min)}%`, right: `${100 - at(limits.max)}%` }} />
      <span className={cn('absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow', TONES[state].marker)} style={{ left: `${at(kg)}%` }} />
    </div>
  )
}

function ClassCell({ row }) {
  if (!row.classLabel) return <span className="text-xs font-semibold text-amber-700">No class set</span>
  return (
    <span className="block min-w-0">
      <span className="block truncate text-xs font-bold text-slate-800">{row.className}</span>
      {row.classRange && <span className="block text-[11px] font-semibold text-slate-500 tabular-nums">{row.classRange}</span>}
    </span>
  )
}

function RowActions({ row, canManage, onRecord, onEligible, onIneligible, className }) {
  const status = row.reg.status
  const weighed = row.state !== 'pending'
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      <Button size="sm" variant={weighed ? 'secondary' : 'primary'} onClick={() => onRecord(row.reg)}>
        <Icon name="scale" className="h-3.5 w-3.5" />
        {weighed ? 'Edit' : 'Record weight'}
      </Button>
      {canManage && weighed && !['eligible', 'completed'].includes(status) && (
        <Button size="sm" variant="secondary" className="!text-emerald-700" onClick={() => onEligible(row.reg)}>Eligible</Button>
      )}
      {canManage && weighed && status !== 'not_eligible' && (
        <Button size="sm" variant="ghost" className="!text-rose-600 hover:!bg-rose-50" onClick={() => onIneligible(row.reg)}>Not eligible</Button>
      )}
    </div>
  )
}

const NO_ENTRIES = []

export default function WeighIn() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { toast } = useToast()
  const canManage = user?.role === 'promoter'

  // The same copy the event page uses, so both always agree.
  const { data, error, refreshing, updatedAt, refresh, mutate } = useEventWorkspace(id, 'detail')
  const key = workspaceKey(id, 'detail')
  const saving = useSaving(key)
  const event = data?.event
  const regs = data?.registrations || NO_ENTRIES
  const reload = () => refresh().catch(() => {})

  const [recording, setRecording] = useState(null)

  // "Weigh-in" beside a boxer on the event page opens their form here. The
  // request is then forgotten, so a reload or Back does not open it again.
  const location = useLocation()
  const askedFor = location.state?.boxer
  useEffect(() => {
    if (!askedFor || !data) return
    setRecording(data.registrations.find((r) => r._id === askedFor) || null)
    navigate(location.pathname, { replace: true, state: null })
  }, [askedFor, data, navigate, location.pathname])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [weightClass, setWeightClass] = useState('all')
  const [exporting, setExporting] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [ruleOut, setRuleOut] = useState(null)

  const rows = useMemo(() => (event ? weighInRows(event, regs) : []), [event, regs])
  const totals = useMemo(() => weighInTotals(rows), [rows])
  const classOptions = useMemo(
    () => [...new Map([...rows].sort((a, b) => a.classOrder - b.classOrder).filter((r) => r.classLabel).map((r) => [r.classLabel, r])).keys()],
    [rows]
  )

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (filter === 'all' || (filter === 'weighed' ? r.state !== 'pending' : r.state === filter)) &&
        (weightClass === 'all' || r.classLabel === weightClass) &&
        (!q || `${r.name} ${r.club} ${r.classLabel}`.toLowerCase().includes(q))
    )
  }, [rows, query, filter, weightClass])

  // Warm the draw room, the usual next stop.
  useEffect(() => {
    if (!canManage) return
    const t = setTimeout(() => prefetchWorkspace(id, 'draws'), 800)
    return () => clearTimeout(t)
  }, [id, canManage])

  if (!event) {
    return error ? <LoadError error={error} onRetry={reload} onBack={() => navigate(`/app/events/${id}`)} /> : <ConsoleSkeleton />
  }

  const patchEntry = (regId, patch) =>
    mutate((ws) => (ws ? { ...ws, registrations: ws.registrations.map((r) => (r._id === regId ? { ...r, ...patch } : r)) } : ws))

  // Shown at once and saved in the background; put back if saving fails.
  const setEligibility = (reg, eligible) => {
    patchEntry(reg._id, { status: eligible ? 'eligible' : 'not_eligible' })
    enqueue(key, fetchWorkspace(id, 'detail'), {
      reload: true,
      run: () => api(`/registrations/manage?id=${reg._id}`, { method: 'POST', body: { action: eligible ? 'mark_eligible' : 'mark_ineligible' } }),
    }).catch((err) => toast(`Not saved: ${err.message}`, 'error'))
  }

  const buildPdf = async () => (await import('../../utils/weighInPdf.js')).buildWeighInPdf({ event, regs })

  const exportPdf = async () => {
    setExporting(true)
    try {
      const { doc, fileName } = await buildPdf()
      doc.save(fileName)
    } catch (err) {
      toast(`Could not create the PDF: ${err.message}`, 'error')
    } finally {
      setExporting(false)
    }
  }

  const filters = [
    { id: 'all', label: 'All', count: totals.total },
    { id: 'pending', label: 'To weigh', count: totals.pending },
    { id: 'weighed', label: 'Weighed', count: totals.weighed },
    { id: 'outside', label: 'Outside limit', count: totals.outside },
  ]

  const rowProps = { canManage, onRecord: setRecording, onEligible: (r) => setEligibility(r, true), onIneligible: setRuleOut }

  const meta = [
    event.weighInDate && `Weigh-in ${new Date(event.weighInDate).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`,
    event.venue,
  ].filter(Boolean).join(' · ')

  return (
    <div className="space-y-4">
      {/* Summary */}
      <section className="relative overflow-hidden rounded-2xl bg-slate-950 text-white shadow-lg">
        <HeroBackdrop />
        <div className="relative p-5 sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <Link to={`/app/events/${id}`} className="inline-flex min-h-10 items-center gap-1.5 text-xs font-bold text-slate-300 lg:min-h-0 transition hover:text-white">
              <Icon name="chevronRight" className="h-3.5 w-3.5 rotate-180" />
              Back to event
            </Link>
            {saving ? (
              <span role="status" className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-xs font-bold text-sky-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />Saving
              </span>
            ) : (
              <SyncIndicator refreshing={refreshing} updatedAt={updatedAt} onRefresh={reload} />
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-5">
            <div className="flex min-w-0 items-center gap-4 sm:gap-5">
              <RadialProgress value={totals.pct} size={84} stroke={8} color="#34d399" dark className="shrink-0" />
              <div className="min-w-0">
                <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Weigh-in</h1>
                <p className="mt-1 break-words text-sm font-bold text-slate-200">{event.name}</p>
                <p className="mt-0.5 text-xs text-slate-400">{meta}</p>
              </div>
            </div>
            {canManage && (
              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                <Button variant="secondary" onClick={exportPdf} disabled={exporting || !rows.length}>
                  {exporting ? <Spinner className="h-4 w-4" /> : <Icon name="download" className="h-4 w-4" />}
                  Export PDF
                </Button>
                <Button onClick={() => setShareOpen(true)} disabled={!rows.length}>
                  <Icon name="mail" className="h-4 w-4" />
                  Share
                </Button>
              </div>
            )}
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/10 sm:grid-cols-4">
            {[
              { label: 'Weighed', value: `${totals.weighed} / ${totals.total}`, tone: 'text-white' },
              { label: 'Within limit', value: totals.within, tone: 'text-emerald-300' },
              { label: 'Outside limit', value: totals.outside, tone: totals.outside ? 'text-rose-300' : 'text-white' },
              { label: 'Still to weigh', value: totals.pending, tone: totals.pending ? 'text-amber-300' : 'text-white' },
            ].map((s) => (
              <div key={s.label} className="bg-slate-950/70 px-4 py-3">
                <dt className="text-xs font-semibold text-slate-400">{s.label}</dt>
                <dd className={cn('mt-0.5 text-2xl font-black tabular-nums', s.tone)}>{s.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white">
          <Empty title="No boxers to weigh in" message="Assign boxers to this event first." />
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="space-y-3 border-b border-slate-100 p-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 focus-within:border-brand-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-brand-500/10">
                <Icon name="search" className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search boxer or club"
                  aria-label="Search boxer or club"
                  className="h-10 min-w-0 flex-1 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
                />
              </label>
              <Select value={weightClass} onChange={(e) => setWeightClass(e.target.value)} aria-label="Weight class" className="h-10 sm:w-60">
                <option value="all">All weight classes</option>
                {classOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                  className={cn(
                    'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition',
                    filter === f.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  )}
                >
                  {f.label}
                  <span className={cn('tabular-nums', filter === f.id ? 'text-slate-300' : 'text-slate-400')}>{f.count}</span>
                </button>
              ))}
            </div>
          </div>

          {visible.length === 0 ? (
            <Empty title="No boxers match" message="Try another name, class or filter." />
          ) : (
            <>
              {/* Phones: one card per boxer */}
              <ul className="divide-y divide-slate-100 lg:hidden">
                {visible.map((row) => (
                  <li key={row.id} className="p-4">
                    <div className="flex items-start gap-3">
                      <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-black', TONES[row.state].avatar)}>{initials(row.name)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-bold text-slate-900">{row.name}</p>
                        <p className="break-words text-xs text-slate-500">{row.club}</p>
                      </div>
                      <StatusBadge status={row.reg.status} />
                    </div>
                    <div className="mt-3 rounded-xl bg-slate-50 p-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="min-w-0">
                          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Entered in</p>
                          <ClassCell row={row} />
                        </div>
                        <div>
                          <p className="mb-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">Recorded weight</p>
                          <p className={cn('text-xl font-black leading-tight tabular-nums', row.kg === null ? 'text-slate-300' : 'text-slate-900')}>
                            {row.kg === null ? '—' : <>{row.kg} <span className="text-xs font-bold text-slate-500">kg</span></>}
                          </p>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center gap-3">
                        <ResultPill state={row.state} gap={row.gap} />
                        <div className="min-w-0 flex-1"><LimitGauge {...row} /></div>
                      </div>
                    </div>
                    <RowActions row={row} {...rowProps} className="mt-3" />
                  </li>
                ))}
              </ul>

              {/* Larger screens */}
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[10px] uppercase tracking-[0.12em] text-slate-500">
                      <th className="px-4 py-3 font-bold">Boxer</th>
                      <th className="px-3 py-3 font-bold">Entered in</th>
                      <th className="px-3 py-3 font-bold">Weight</th>
                      <th className="px-3 py-3 font-bold">Result</th>
                      <th className="px-3 py-3 font-bold">Status</th>
                      <th className="px-4 py-3 text-right font-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visible.map((row) => (
                      <tr key={row.id} className="transition hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[10px] font-black', TONES[row.state].avatar)}>{initials(row.name)}</span>
                            <span className="min-w-0">
                              <span className="block whitespace-nowrap font-bold text-slate-900">{row.name}</span>
                              <span className="block max-w-44 truncate text-xs text-slate-500">{row.club}</span>
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3"><ClassCell row={row} /></td>
                        <td className="px-3 py-3">
                          {row.kg === null ? <span className="text-slate-300">—</span> : (
                            <div className="w-24">
                              <p className="text-base font-black text-slate-900 tabular-nums">{row.kg} <span className="text-xs font-bold text-slate-500">kg</span></p>
                              <div className="mt-1"><LimitGauge {...row} /></div>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3"><ResultPill state={row.state} gap={row.gap} /></td>
                        <td className="px-3 py-3"><StatusBadge status={row.reg.status} /></td>
                        <td className="px-4 py-3"><RowActions row={row} {...rowProps} className="!flex-nowrap !gap-1 justify-end whitespace-nowrap" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      <Modal
        open={!!ruleOut}
        onClose={() => setRuleOut(null)}
        title="Mark as not eligible?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRuleOut(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => { setEligibility(ruleOut, false); setRuleOut(null) }}>Not eligible</Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          <strong className="text-slate-900">{ruleOut?.boxerId?.fullName}</strong> will not be able to box. If they are already in a bout that has not finished, their opponent wins it by walkover.
        </p>
      </Modal>

      <WeighInModal
        event={event}
        reg={recording}
        onClose={() => setRecording(null)}
        onSaved={(saved) => {
          setRecording(null)
          // Show the new weight at once, then confirm with the server.
          patchEntry(saved._id, { category: saved.category, status: saved.status, weighIn: saved.weighIn })
          reload()
        }}
      />

      <SharePdfModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        eventId={id}
        kind="weighin"
        title="Share weigh-in PDF"
        placeholder="e.g. Please find the official weigh-in for this event."
        build={buildPdf}
      />
    </div>
  )
}

function WeighInModal({ event, reg, onClose, onSaved }) {
  const { toast } = useToast()
  const row = useMemo(() => (reg ? weighInRows(event, [reg])[0] : null), [event, reg])
  const classes = useMemo(() => weightClassesOfEvent(event), [event])
  const labels = useMemo(() => classes.map(weightClassLabel), [classes])
  const [weightClass, setWeightClass] = useState('')
  const [weight, setWeight] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!row) return
    setWeightClass(row.classLabel)
    setWeight(row.kg === null ? '' : String(row.kg))
    setError('')
    // Only when another boxer is opened: a background refresh must not wipe
    // what is being typed.
  }, [row?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!row) return null

  const kg = weight.trim() === '' ? null : Number(weight.replace(',', '.'))
  const valid = kg !== null && Number.isFinite(kg) && kg >= 15 && kg <= 300
  const classFor = (label) => classes.find((c) => weightClassLabel(c) === label) || label
  const check = valid && weightClass ? checkWeight(classFor(weightClass), kg) : null
  const fits = check && !check.ok ? labels.find((l) => checkWeight(classFor(l), kg)?.ok) : null
  const limits = weightClass ? weightLimitsOf(classFor(weightClass)) : null
  const moved = weightClass !== row.classLabel

  const save = async (e) => {
    e?.preventDefault()
    if (!valid) {
      setError('Enter the weight in kg, e.g. 50.4')
      return
    }
    setBusy(true)
    setError('')
    try {
      const d = await api(`/weighins/record?registrationId=${reg._id}`, {
        method: 'POST',
        // Leave the class alone when it was not picked from the event's list.
        body: { officialWeightKg: kg, ...(labels.includes(weightClass) ? { weightCategory: weightClass } : {}) },
      })
      toast(`${row.name}: ${kg} kg recorded`)
      if (moved && d.alreadyDrawn) toast(`${row.name} is already in a bout for the old class. Update the draw.`, 'error')
      onSaved(d.registration)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={row.kg === null ? 'Record weigh-in' : 'Edit weigh-in'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="weigh-in-form" disabled={busy || !valid}>{busy ? <Spinner className="h-4 w-4 border-white" /> : 'Save weight'}</Button>
        </>
      }
    >
      <form id="weigh-in-form" onSubmit={save} className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-xs font-black text-white">{initials(row.name)}</span>
          <div className="min-w-0">
            <p className="break-words text-base font-black text-slate-900">{row.name}</p>
            <p className="break-words text-xs text-slate-500">{row.club}</p>
          </div>
        </div>

        <div>
          <Select id="weigh-class" label="Weight class the boxer was entered in" value={weightClass} onChange={(e) => setWeightClass(e.target.value)} className="h-11">
            {!labels.includes(weightClass) && <option value={weightClass}>{weightClass || 'Select a weight class'}</option>}
            {labels.map((l) => <option key={l} value={l}>{l}</option>)}
          </Select>
          {moved && row.classLabel && <p className="mt-1.5 text-xs font-medium text-amber-700">This moves the entry from {row.classLabel}.</p>}
        </div>

        <div>
          <label htmlFor="weigh-kg" className="mb-1.5 block text-xs font-bold text-slate-600">Recorded weight</label>
          <div className="flex items-center rounded-xl border border-slate-200 bg-white px-4 shadow-sm focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-500/10">
            <input
              id="weigh-kg"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              placeholder="0.0"
              className="h-14 min-w-0 flex-1 bg-transparent text-3xl font-black tabular-nums text-slate-900 placeholder:text-slate-300 focus:outline-none"
            />
            <span className="text-sm font-bold text-slate-500">kg</span>
          </div>
          {Number(reg.boxerId?.registeredWeightKg) > 0 && <p className="mt-1.5 text-xs text-slate-500">Declared at registration: {reg.boxerId.registeredWeightKg} kg</p>}
        </div>

        {check && (
          <div role="status" className={cn('rounded-xl px-4 py-3 ring-1 ring-inset', check.ok ? 'bg-emerald-50 ring-emerald-200' : 'bg-rose-50 ring-rose-200')}>
            <p className={cn('text-sm font-bold', check.ok ? 'text-emerald-800' : 'text-rose-800')}>
              {check.ok ? 'Within the limit' : `${check.diffKg} kg ${check.side} the limit`}
            </p>
            <div className="my-3"><LimitGauge limits={limits} kg={kg} state={check.ok ? 'within' : 'outside'} /></div>
            {!check.ok && (
              <p className="text-xs text-rose-700">
                {fits ? `This weight fits ${fits}. ` : ''}You can still save it. The boxer will show as outside the limit until you decide.
              </p>
            )}
          </div>
        )}
        {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      </form>
    </Modal>
  )
}

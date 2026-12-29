import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../../utils/api.js'
import { enqueue, settled } from '../../utils/actionQueue.js'
import { cn } from '../../utils/cn.js'
import { computeBoutTimes } from '../../utils/boutSchedule.js'
import { patchBout } from '../../utils/drawCard.js'
import { fetchWorkspace, useEventWorkspace, workspaceKey } from '../../utils/queryCache.js'
import { MAX_JUDGES, countJudges, isScoredMethod, pointsProblem } from '../../utils/points.js'
import { clubStandings, resultRows, resultTotals } from '../../utils/results.js'
import { useToast } from '../../context/ToastContext.jsx'
import { BoxerAvatar } from '../../components/BoxerAvatar.jsx'
import { Button } from '../../components/Button.jsx'
import { RadialProgress } from '../../components/Charts.jsx'
import { HeroBackdrop } from '../../components/Console.jsx'
import { Input, Select, Textarea } from '../../components/Field.jsx'
import { Icon } from '../../components/Icons.jsx'
import { Empty, Loading, Spinner } from '../../components/Loading.jsx'
import { Modal } from '../../components/Modal.jsx'
import { SharePdfModal } from '../../components/SharePdfModal.jsx'

const AMATEUR_METHODS = ['Decision', 'KO', 'TKO', 'RSC', 'Disqualification', 'Walkover', 'Other']
const PRO_METHODS = [
  'Unanimous Decision',
  'Split Decision',
  'Majority Decision',
  'KO',
  'TKO',
  'RTD',
  'Disqualification',
  'No Contest',
  'Walkover',
  'Technical Decision',
  'Technical Draw',
]

const WAITING = {
  in_progress: { label: 'Live now', cls: 'bg-rose-600 text-white' },
  postponed: { label: 'Postponed', cls: 'bg-orange-100 text-orange-800' },
  cancelled: { label: 'Cancelled', cls: 'bg-slate-200 text-slate-600' },
}

const Avatar = ({ boxer, dim }) => <BoxerAvatar name={boxer.name} photo={boxer.photo} tone={boxer.corner} dim={dim} />

// One boxer. `result` is 'win', 'loss' or null while the bout is undecided.
function Corner({ boxer, result }) {
  if (!boxer) {
    return (
      <div className="flex min-h-[68px] items-center px-4 text-sm font-semibold italic text-slate-400">No opponent (bye)</div>
    )
  }
  const lost = result === 'loss'
  return (
    <div className={cn('relative flex min-w-0 items-center gap-3 py-3 pl-5 pr-4', result === 'win' && 'bg-emerald-50')}>
      <span className={cn('absolute inset-y-0 left-0 w-1', boxer.corner === 'red' ? 'bg-red-600' : 'bg-blue-600')} />
      <Avatar boxer={boxer} dim={lost} />
      <div className="min-w-0 flex-1">
        <p className={cn('break-words text-[15px] leading-tight', lost ? 'font-semibold text-slate-500' : 'font-black text-slate-900')}>{boxer.name}</p>
        {boxer.club && <p className="mt-0.5 break-words text-xs text-slate-500">{boxer.club}</p>}
        <span className="sr-only">{boxer.corner} corner</span>
      </div>
      {result === 'win' && (
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-black uppercase tracking-wide text-white">
          <Icon name="trophy" className="h-3.5 w-3.5" />
          Won
        </span>
      )}
      {lost && (
        <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-black uppercase tracking-wide text-slate-500">Lost</span>
      )}
    </div>
  )
}

// Each judge's points, winner's first.
function Points({ row }) {
  return (
    <div className="basis-full py-1">
      <p className="mb-1.5 font-bold text-slate-800">
        {row.verdict}
        {row.state === 'won' && <span className="ml-2 font-medium text-slate-500">{row.winner.name}'s points first</span>}
      </p>
      <dl className="flex flex-wrap gap-2">
        {row.scores.map((s, i) => (
          <div key={i} className="min-w-[76px] rounded-lg bg-slate-100 px-2.5 py-1.5">
            <dt className="break-words text-[11px] text-slate-500">{s.judge}</dt>
            <dd className="text-sm font-black tabular-nums text-slate-900">{s.score}</dd>
            {s.level && <dd className="text-[11px] text-slate-500">Judge's choice</dd>}
          </div>
        ))}
      </dl>
    </div>
  )
}

function BoutCard({ row, time, onRecord, onRemove }) {
  const won = row.state === 'won'
  const decided = won || row.state === 'nowinner'
  const waiting = WAITING[row.status]
  // A bye needs no result, unless the boxer must move up a knockout bracket.
  const canRecord = row.state === 'pending' || (row.bout.parentBoutId && !['completed', 'walkover'].includes(row.status))
  const outcome = (c) => (won ? (c === row.winner ? 'win' : 'loss') : null)
  const bout = row.bout
  const format = [bout.numberOfRounds && `${bout.numberOfRounds} rounds`, bout.minutesPerRound && `${bout.minutesPerRound} min`].filter(Boolean).join(' × ')

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <header className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
        <span className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg bg-slate-950 px-1.5 text-xs font-black tabular-nums text-white">{row.number}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-bold text-slate-800">
            {row.className || 'No weight class'}
            {row.classRange && <span className="ml-1.5 font-bold text-amber-700">{row.classRange}</span>}
          </p>
          <p className="break-words text-[11px] text-slate-500">{row.roundName && <span className="mr-2 font-bold text-slate-800">{row.roundName}</span>}{[row.age, format].filter(Boolean).join(' · ')}</p>
        </div>
        {row.title && <span className="max-w-[40%] truncate rounded-md bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-800">{row.title}</span>}
        {!decided && waiting && <span className={cn('shrink-0 rounded-md px-2 py-1 text-[10px] font-bold', waiting.cls)}>{waiting.label}</span>}
        {!decided && !waiting && time && (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold tabular-nums text-slate-600">
            <Icon name="clock" className="h-3.5 w-3.5 text-slate-400" />{time}
          </span>
        )}
      </header>

      <div className="grid grid-cols-1 divide-y divide-slate-100 md:grid-cols-2 md:divide-x md:divide-y-0">
        <Corner boxer={row.red} result={outcome(row.red)} />
        <Corner boxer={row.blue} result={outcome(row.blue)} />
      </div>

      {decided ? (
        <footer className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 px-4 py-2.5 text-xs text-slate-600">
          <span className={cn('font-black', won ? 'text-emerald-700' : 'text-amber-700')}>
            {row.method}
            {!won && !/draw|contest/i.test(row.method) && ' (no winner recorded)'}
          </span>
          {row.round && <span>Round {row.round}</span>}
          {row.knockdowns && <span>Knockdowns {row.knockdowns}</span>}
          {row.titleChanged && <span className="font-bold text-amber-700">New champion</span>}
          {row.scores.length > 0 && <Points row={row} />}
          {row.notes && <span className="basis-full break-words text-slate-500">{row.notes}</span>}
          <div className="grid basis-full grid-cols-2 gap-2 pt-1 sm:ml-auto sm:flex sm:basis-auto sm:pt-0">
            <Button size="sm" variant="secondary" className="py-2.5 sm:py-1.5" onClick={() => onRecord(row)} aria-label={`Edit result of bout ${row.number}`}>
              Edit result
            </Button>
            <Button size="sm" variant="secondary" className="py-2.5 !text-rose-700 sm:py-1.5" onClick={() => onRemove(row)} aria-label={`Remove result of bout ${row.number}`}>
              Remove result
            </Button>
          </div>
        </footer>
      ) : canRecord ? (
        <footer className="flex justify-end border-t border-slate-100 px-4 py-2.5">
          <Button size="sm" variant={row.state === 'bye' ? 'secondary' : 'primary'} className="w-full py-2.5 sm:w-auto sm:py-1.5" onClick={() => onRecord(row)}>
            <Icon name="trophy" className="h-3.5 w-3.5" />
            {row.state === 'bye' ? 'Move up without a bout' : 'Record result'}
          </Button>
        </footer>
      ) : null}
    </article>
  )
}

function ClubTable({ clubs }) {
  if (!clubs.length) return null
  const most = clubs[0].wins || 1
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-end justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-black text-slate-900">Club standings</h2>
        <span className="text-[11px] font-semibold text-slate-500">Won – lost</span>
      </div>
      <ol className="divide-y divide-slate-100">
        {clubs.map((c, i) => (
          <li key={c.name} className="flex items-center gap-3 px-4 py-2.5">
            <span className="w-4 text-xs font-black tabular-nums text-slate-400">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-slate-800">{c.name}</p>
              <div className="mt-1.5 h-1 rounded-full bg-slate-100">
                <div className="h-1 rounded-full bg-emerald-500" style={{ width: `${(c.wins / most) * 100}%` }} />
              </div>
            </div>
            <span className="text-xs font-black tabular-nums text-slate-900">{c.wins} – {c.losses}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

export default function Results() {
  const { id } = useParams()
  const { toast } = useToast()
  const { data, error, refresh, mutate } = useEventWorkspace(id, 'draws')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [weight, setWeight] = useState('all')
  const [recording, setRecording] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [cleaning, setCleaning] = useState(false)

  const event = data?.event
  const bouts = data?.bouts
  const isPro = event?.eventType === 'professional'

  const { rows, waiting, hiddenCopies } = useMemo(() => resultRows(bouts, isPro), [bouts, isPro])
  const panel = useMemo(() => lastPanel(rows), [rows])
  const totals = useMemo(() => resultTotals(rows, waiting), [rows, waiting])
  const clubs = useMemo(() => clubStandings(rows), [rows])
  const times = useMemo(() => (isPro ? new Map() : computeBoutTimes(bouts, event?.drawSchedule)), [bouts, event, isPro])
  const weights = useMemo(() => [...new Set(rows.map((r) => r.weight).filter(Boolean))], [rows])

  if (!event) {
    return error ? <Empty title="Could not load the results" message={error.message} action={<Button onClick={() => refresh().catch(() => {})}>Try again</Button>} /> : <Loading />
  }

  const q = query.trim().toLowerCase()
  const isDecided = (r) => r.state === 'won' || r.state === 'nowinner'
  const visible = rows.filter(
    (r) =>
      (filter === 'all' || (filter === 'decided' ? isDecided(r) : filter === 'pending' ? r.state === 'pending' : r.state === 'bye')) &&
      (weight === 'all' || r.weight === weight) &&
      (!q || String(r.number) === q || [r.red, r.blue].some((c) => c && `${c.name} ${c.club}`.toLowerCase().includes(q)))
  )
  const filters = [
    { id: 'all', label: 'All', count: rows.length },
    { id: 'pending', label: 'Still to box', count: totals.pending - waiting },
    { id: 'decided', label: 'Decided', count: totals.decided },
    ...(totals.byes ? [{ id: 'bye', label: 'Byes', count: totals.byes }] : []),
  ]

  const meta = [
    event.eventDate && new Date(event.eventDate).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    event.venue,
    event.location,
  ].filter(Boolean).join(' · ')

  const buildPdf = async () => (await import('../../utils/resultsPdf.js')).buildResultsPdf({ event, bouts })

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

  const patch = (boutId, change) => mutate((ws) => (ws ? { ...ws, bouts: patchBout(ws.bouts, boutId, change) } : ws))

  const saved = (row, bout) => {
    setRecording(null)
    const { boxerAId, boxerBId } = row.bout
    patch(row.id, {
      status: bout.status,
      result: bout.result,
      winnerId: [boxerAId, boxerBId].find((r) => r && r._id === bout.result.winnerId) || null,
      loserId: bout.loserId,
    })
    refresh().catch(() => {})
  }

  // Shown at once and saved in the background; put back if saving fails.
  const removeResult = (row) => {
    setRemoving(null)
    patch(row.id, { status: 'scheduled', winnerId: null, loserId: null, result: null })
    enqueue(workspaceKey(id, 'draws'), fetchWorkspace(id, 'draws'), {
      reload: true,
      run: () => api(`/results/record?id=${row.id}`, { method: 'DELETE' }),
    })
      .then(() => toast(`Result removed from bout ${row.number}`))
      .catch((err) => toast(`Result not removed: ${err.message}`, 'error'))
  }

  const removeCopies = async () => {
    if (!window.confirm('Remove the old copies from the draw? Each boxer keeps one bout, and recorded results are not touched.')) return
    setCleaning(true)
    try {
      const d = await api(`/draws/delete?eventId=${id}`, { method: 'POST', body: { duplicates: true } })
      toast(d.message || 'Old copies removed')
      await refresh()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setCleaning(false)
    }
  }

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-2xl bg-slate-950 text-white shadow-lg">
        <HeroBackdrop />
        <div className="relative p-5 sm:p-7">
          <Link to={`/app/events/${id}`} className="inline-flex min-h-10 items-center gap-1.5 text-xs font-bold text-slate-300 lg:min-h-0 transition hover:text-white">
            <Icon name="chevronRight" className="h-3.5 w-3.5 rotate-180" />
            Back to event
          </Link>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-5">
            <div className="flex min-w-0 items-center gap-4 sm:gap-5">
              <RadialProgress value={totals.pct} size={84} stroke={8} color="#34d399" dark className="shrink-0" />
              <div className="min-w-0">
                <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Official results</h1>
                <p className="mt-1 break-words text-sm font-bold text-slate-200">{event.name}</p>
                <p className="mt-0.5 text-xs text-slate-400">{meta}</p>
              </div>
            </div>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
              <Button variant="secondary" onClick={exportPdf} disabled={exporting || !totals.decided}>
                {exporting ? <Spinner className="h-4 w-4" /> : <Icon name="download" className="h-4 w-4" />}
                Export PDF
              </Button>
              <Button onClick={() => setShareOpen(true)} disabled={!totals.decided}>
                <Icon name="mail" className="h-4 w-4" />
                Share
              </Button>
            </div>
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/10 sm:grid-cols-4">
            {[
              { label: 'Decided', value: `${totals.decided} / ${totals.total}`, tone: 'text-emerald-300' },
              { label: 'Still to box', value: totals.pending, tone: totals.pending ? 'text-amber-300' : 'text-white' },
              { label: 'Stoppages', value: totals.stoppages, tone: 'text-white' },
              { label: 'Walkovers', value: totals.walkovers, tone: 'text-white' },
            ].map((s) => (
              <div key={s.label} className="bg-slate-950/70 px-4 py-3">
                <dt className="text-xs font-semibold text-slate-400">{s.label}</dt>
                <dd className={cn('mt-0.5 text-2xl font-black tabular-nums', s.tone)}>{s.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {hiddenCopies > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="min-w-0 flex-1 basis-60 text-sm text-amber-900">
            {hiddenCopies} old {hiddenCopies === 1 ? 'bout repeats a boxer' : 'bouts repeat boxers'} already on this card, so {hiddenCopies === 1 ? 'it is' : 'they are'} hidden here and in the PDF.
          </p>
          <Button size="sm" variant="secondary" onClick={removeCopies} disabled={cleaning}>Remove old copies</Button>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white">
          <Empty title="No bouts yet" message="Create the draw first. Results are recorded for each bout." />
        </div>
      ) : (
        <div className={cn('grid items-start gap-4', clubs.length > 0 && 'xl:grid-cols-[minmax(0,1fr)_300px]')}>
          <div className="min-w-0 space-y-4">
            <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-col gap-2 sm:flex-row">
                <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 focus-within:border-brand-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-brand-500/10">
                  <Icon name="search" className="h-4 w-4 shrink-0 text-slate-400" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search boxer, club or bout number"
                    aria-label="Search boxer, club or bout number"
                    className="h-10 min-w-0 flex-1 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
                  />
                </label>
                {weights.length > 1 && (
                  <Select value={weight} onChange={(e) => setWeight(e.target.value)} aria-label="Weight class" className="h-10 sm:w-60">
                    <option value="all">All weight classes</option>
                    {weights.map((w) => <option key={w} value={w}>{w}</option>)}
                  </Select>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {filters.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={filter === f.id}
                    onClick={() => setFilter(f.id)}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-lg px-3 lg:h-8 text-xs font-bold transition',
                      filter === f.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    )}
                  >
                    {f.label}
                    <span className={cn('tabular-nums', filter === f.id ? 'text-slate-300' : 'text-slate-400')}>{f.count}</span>
                  </button>
                ))}
              </div>
            </div>
            {waiting > 0 && (
              <p className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
                {waiting === 1 ? 'One more bout appears' : `${waiting} more bouts appear`} here as soon as the winners before {waiting === 1 ? 'it' : 'them'} are recorded.
              </p>
            )}
            {visible.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/80 bg-white">
                <Empty title="No bouts match" message="Try another name, class or filter." />
              </div>
            ) : (
              visible.map((row) => <BoutCard key={row.id} row={row} time={times.get(row.id)} onRecord={setRecording} onRemove={setRemoving} />)
            )}
          </div>
          <ClubTable clubs={clubs} />
        </div>
      )}

      <RecordModal row={recording} isPro={isPro} panel={panel} onClose={() => setRecording(null)} onSaved={saved} beforeSave={() => settled(workspaceKey(id, 'draws'))} />

      <RemoveModal row={removing} isPro={isPro} onClose={() => setRemoving(null)} onConfirm={removeResult} />

      <SharePdfModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        eventId={id}
        kind="results"
        title="Share results PDF"
        placeholder="e.g. Please find the official results for this event."
        build={buildPdf}
      />
    </div>
  )
}

const blankCard = (name) => ({ judgeName: name, boxerAScore: '', boxerBScore: '', preferred: null })
const THREE_JUDGES = ['Judge 1', 'Judge 2', 'Judge 3']

// The judges of the result recorded last, so a panel of five (or their names)
// is entered once and not again for every bout.
function lastPanel(rows) {
  const scored = rows.filter((r) => r.bout.result?.scorecards?.length)
  if (!scored.length) return THREE_JUDGES
  const last = scored.reduce((a, b) => (new Date(b.bout.result.recordedAt || 0) > new Date(a.bout.result.recordedAt || 0) ? b : a))
  return last.bout.result.scorecards.map((c, i) => c.judgeName || `Judge ${i + 1}`)
}

const blankForm = (isPro, panel = THREE_JUDGES) => ({
  winnerId: '',
  method: isPro ? '' : 'Decision',
  round: '',
  knockdownsA: '',
  knockdownsB: '',
  titleChanged: false,
  scorecards: panel.map(blankCard),
  notes: '',
})

// The form filled in with a result already recorded.
function savedForm(row, isPro, panel) {
  const blank = blankForm(isPro, panel)
  const result = row.bout.result || {}
  const winner = row.bout.winnerId || result.winnerId
  return {
    ...blank,
    winnerId: winner ? String(winner._id || winner) : '',
    method: (isPro ? PRO_METHODS : AMATEUR_METHODS).includes(row.method) ? row.method : '',
    round: result.round ? String(result.round) : '',
    knockdownsA: result.knockdownsA ? String(result.knockdownsA) : '',
    knockdownsB: result.knockdownsB ? String(result.knockdownsB) : '',
    titleChanged: !!result.titleChanged,
    scorecards: result.scorecards?.length
      ? result.scorecards.map((card) => ({ ...card, boxerAScore: String(card.boxerAScore ?? ''), boxerBScore: String(card.boxerBScore ?? '') }))
      : blank.scorecards,
    notes: result.notes || '',
  }
}

function RemoveModal({ row, isPro, onClose, onConfirm }) {
  if (!row) return null
  return (
    <Modal
      open
      onClose={onClose}
      title={`Remove result, bout ${row.number}?`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Keep result</Button>
          <Button variant="danger" onClick={() => onConfirm(row)}>Remove result</Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-600">
        <p className="rounded-xl bg-slate-50 px-3 py-2.5 font-bold text-slate-900">
          {row.state === 'won' ? `${row.winner.name} beat ${row.loser.name}` : `${row.red.name} and ${row.blue.name}`}
          <span className="block text-xs font-semibold text-slate-500">{[row.method, row.round && `Round ${row.round}`].filter(Boolean).join(', ')}</span>
        </p>
        <p>The bout goes back to “Still to box” with both boxers in place, and you can record it again. What was entered for this result is deleted.</p>
        {isPro && <p>It is also taken out of both boxers’ career records.</p>}
      </div>
    </Modal>
  )
}

function RecordModal({ row, isPro, panel, onClose, onSaved, beforeSave }) {
  const { toast } = useToast()
  const [form, setForm] = useState(() => blankForm(isPro))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const editing = row?.state === 'won' || row?.state === 'nowinner'

  useEffect(() => {
    if (!row) return
    if (row.state === 'won' || row.state === 'nowinner') setForm(savedForm(row, isPro, panel))
    else setForm({ ...blankForm(isPro, panel), ...(row.state === 'bye' ? { winnerId: (row.red || row.blue).id, method: 'Walkover' } : {}) })
    setError('')
  }, [row, isPro])

  if (!row) return null

  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const scored = isScoredMethod(form.method, isPro) && !!row.red && !!row.blue
  const rounds = row.bout.numberOfRounds
  const votes = countJudges(scored ? form.scorecards : [], { rounds })
  const chosen = votes.winner && (votes.winner === 'A' ? row.red : row.blue)
  const picked = [row.red, row.blue].find((c) => c && c.id === form.winnerId)

  // The judges' points pick the winner; the admin can still choose another.
  const setCards = (change) =>
    setForm((f) => {
      const scorecards = change(f.scorecards)
      const { winner, judges } = countJudges(scorecards, { rounds })
      if (!judges) return { ...f, scorecards }
      return { ...f, scorecards, winnerId: winner ? (winner === 'A' ? row.red : row.blue).id : '' }
    })

  const setCard = (i, patch) => setCards((cards) => cards.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  const renameJudge = (i, judgeName) => set({ scorecards: form.scorecards.map((c, j) => (j === i ? { ...c, judgeName } : c)) })
  // A judge without points yet changes nothing, so the chosen winner stays.
  const addJudge = () => set({ scorecards: [...form.scorecards, blankCard(`Judge ${form.scorecards.length + 1}`)] })
  const lastJudge = form.scorecards.at(-1)?.judgeName || `Judge ${form.scorecards.length}`

  const submit = async (e) => {
    e.preventDefault()
    const problem = scored ? pointsProblem(form.scorecards, { rounds, isPro }) : ''
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    try {
      await beforeSave()
      const score = (v) => (v === '' ? null : Number(v))
      const { bout } = await api(`/results/record?id=${row.id}`, {
        method: 'POST',
        body: {
          winnerId: form.winnerId,
          method: form.method,
          round: form.round ? Number(form.round) : null,
          notes: form.notes,
          scorecards: scored
            ? form.scorecards.map((s) => ({ ...s, boxerAScore: score(s.boxerAScore), boxerBScore: score(s.boxerBScore) }))
            : undefined,
          ...(isPro
            ? {
                proMethod: form.method,
                knockdownsA: Number(form.knockdownsA) || 0,
                knockdownsB: Number(form.knockdownsB) || 0,
                titleChanged: form.titleChanged,
              }
            : {}),
        },
      })
      toast(`Result ${editing ? 'updated' : 'saved'} for bout ${row.number}`)
      onSaved(row, bout)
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
      title={`${editing ? 'Edit' : 'Record'} result, bout ${row.number}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="result-form" disabled={busy || !form.winnerId || !form.method}>
            {busy ? <Spinner className="h-4 w-4 border-white" /> : editing ? 'Save changes' : 'Save result'}
          </Button>
        </>
      }
    >
      <form id="result-form" onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select id="result-method" label="How it ended" value={form.method} onChange={(e) => set({ method: e.target.value })} className="h-11">
            {(isPro || !form.method) && <option value="">Select a method</option>}
            {(isPro ? PRO_METHODS : AMATEUR_METHODS).map((m) => <option key={m} value={m}>{m}</option>)}
          </Select>
          <Input id="result-round" label="Round it ended (optional)" type="number" min="1" inputMode="numeric" value={form.round} onChange={(e) => set({ round: e.target.value })} className="h-11" />
        </div>

        {scored && (
          <fieldset className="rounded-xl bg-slate-50 p-3">
            <legend className="sr-only">Judges' points</legend>
            <div className="grid grid-cols-[minmax(0,1fr)_72px_72px] items-center gap-2 text-xs font-bold text-slate-600">
              <span>Judges' points (optional)</span><span className="text-center text-red-700">Red</span><span className="text-center text-blue-700">Blue</span>
              {form.scorecards.map((card, i) => {
                const level = !isPro && card.boxerAScore !== '' && Number(card.boxerAScore) === Number(card.boxerBScore) && card.boxerBScore !== ''
                const points = (field, corner) => (
                  <Input
                    aria-label={`${card.judgeName || `Judge ${i + 1}`}, ${corner} points`}
                    type="number"
                    min="0"
                    inputMode="numeric"
                    className="h-11 !px-1 text-center font-bold tabular-nums"
                    value={card[field]}
                    onChange={(e) => setCard(i, { [field]: e.target.value })}
                  />
                )
                return (
                  <div key={i} className="contents">
                    <Input aria-label={`Judge ${i + 1} name`} className="h-11" value={card.judgeName} onChange={(e) => renameJudge(i, e.target.value)} />
                    {points('boxerAScore', 'red')}
                    {points('boxerBScore', 'blue')}
                    {level && (
                      <div className="col-span-3 pb-2" role="group" aria-label={`Who ${card.judgeName || `judge ${i + 1}`} prefers`}>
                        <p className="mb-1.5 font-medium">Level on points. Who does {card.judgeName || `Judge ${i + 1}`} prefer?</p>
                        <div className="grid grid-cols-2 gap-2">
                          {[['A', row.red], ['B', row.blue]].map(([side, c]) => (
                            <button
                              key={side}
                              type="button"
                              aria-pressed={card.preferred === side}
                              onClick={() => setCard(i, { preferred: side })}
                              className={cn(
                                'min-h-11 break-words rounded-xl border-2 px-2 py-2 text-sm font-bold transition',
                                card.preferred === side ? 'border-emerald-600 bg-emerald-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                              )}
                            >
                              {c.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {form.scorecards.length < MAX_JUDGES && (
                <Button type="button" size="sm" variant="secondary" onClick={addJudge}>
                  <Icon name="plus" className="mr-1.5 h-4 w-4" />
                  Add judge
                </Button>
              )}
              {form.scorecards.length > 1 && (
                <Button type="button" size="sm" variant="secondary" className="!text-rose-700" onClick={() => setCards((cards) => cards.slice(0, -1))}>
                  Remove {lastJudge}
                </Button>
              )}
            </div>
            {votes.judges > 0 && (
              <p role="status" className="mt-3 text-sm font-bold text-slate-900">
                {chosen
                  ? `${chosen.name} wins ${Math.max(votes.a, votes.b)}-${Math.min(votes.a, votes.b)}${votes.kind && (isPro || !votes.even) ? `, ${votes.kind.toLowerCase()} decision` : ''}`
                  : !isPro && votes.even
                    ? 'Choose who the level judge prefers'
                    : `The judges are ${votes.a}-${votes.b}, so choose the winner below`}
              </p>
            )}
          </fieldset>
        )}

        <fieldset>
          <legend className="mb-1.5 text-xs font-bold text-slate-600">Who won?</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[row.red, row.blue].filter(Boolean).map((c) => {
              const on = form.winnerId === c.id
              return (
                <label
                  key={c.id}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-xl border-2 p-3 transition focus-within:ring-4 focus-within:ring-brand-500/20',
                    on ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 hover:border-slate-300'
                  )}
                >
                  <input type="radio" name="winner" value={c.id} checked={on} onChange={() => set({ winnerId: c.id })} className="sr-only" />
                  <Avatar boxer={c} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-black text-slate-900">{c.name}</span>
                    <span className="block break-words text-xs text-slate-500">{c.club}</span>
                  </span>
                  {on && <Icon name="checkCircle" className="h-5 w-5 shrink-0 text-emerald-600" />}
                </label>
              )
            })}
          </div>
          {chosen && picked && chosen !== picked && (
            <p role="status" className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
              The points say {chosen.name} won, but {picked.name} is chosen. Check before you save.
            </p>
          )}
        </fieldset>

        {isPro && (
          <div className="grid grid-cols-2 gap-4">
            <Input id="result-kd-a" label="Knockdowns, red corner" type="number" min="0" inputMode="numeric" value={form.knockdownsA} onChange={(e) => set({ knockdownsA: e.target.value })} placeholder="0" />
            <Input id="result-kd-b" label="Knockdowns, blue corner" type="number" min="0" inputMode="numeric" value={form.knockdownsB} onChange={(e) => set({ knockdownsB: e.target.value })} placeholder="0" />
          </div>
        )}
        {isPro && row.title && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={form.titleChanged} onChange={(e) => set({ titleChanged: e.target.checked })} className="h-4 w-4 rounded" />
            Title changed hands
          </label>
        )}

        <Textarea id="result-notes" label="Notes (optional)" value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
        {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      </form>
    </Modal>
  )
}

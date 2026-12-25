import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../utils/api.js'
import { enqueue, settled, useSaving } from '../../utils/actionQueue.js'
import { computeBoutTimes, DEFAULT_BOUT_INTERVAL } from '../../utils/boutSchedule.js'
import { cn } from '../../utils/cn.js'
import { deleteBouts, fillCorner, hasResult, idOf, inOrder, isRealBout, moveBout, patchBout, removeCorner, swapCorners, updateEntry } from '../../utils/drawCard.js'
import { ELIGIBLE_STATUS, saveRules } from '../../utils/drawEngine.js'
import { fetchWorkspace, getQueryData, prefetchWorkspace, useEventWorkspace, workspaceKey } from '../../utils/queryCache.js'
import { useToast } from '../../context/ToastContext.jsx'
import { AutoDrawModal } from '../../components/draw/AutoDrawModal.jsx'
import { BoutList } from '../../components/draw/BoutList.jsx'
import { ConfirmModal, EditBoxerModal, FillCornerModal } from '../../components/draw/BoxerModals.jsx'
import { DrawBuilder } from '../../components/draw/DrawBuilder.jsx'
import { parseBouts, validateManualBoxer } from '../../components/draw/BoxerForm.jsx'
import { BoxerAvatar } from '../../components/BoxerAvatar.jsx'
import { Button } from '../../components/Button.jsx'
import { RadialProgress } from '../../components/Charts.jsx'
import { ConsoleSkeleton, HeroBackdrop, LoadError, OverflowMenu, SyncIndicator } from '../../components/Console.jsx'
import { Select } from '../../components/Field.jsx'
import { Icon } from '../../components/Icons.jsx'
import { Empty, Spinner } from '../../components/Loading.jsx'

const LAYOUT_KEY = 'bmx:draw-layout'
const panel = 'rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const numberOrNull = (v) => (v === '' || v == null ? null : Number(v))

const savedLayout = () => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'compact' ? 'compact' : 'cards'
  } catch {
    return 'cards'
  }
}

// Amateur cards: set the first bout's time once; every later bout follows at a
// fixed gap, so nobody has to type a time per bout.
function FightTimes({ schedule, onSave }) {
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

function Unplaced({ boxers, onPlace }) {
  if (!boxers.length) return null
  return (
    <section className={cn(panel, 'overflow-hidden')}>
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-black text-slate-900">Without a bout</h2>
        <span className="text-sm font-black tabular-nums text-amber-700">{boxers.length}</span>
      </div>
      <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
        {boxers.map((r) => (
          <li key={idOf(r)}>
            <button type="button" onClick={() => onPlace(idOf(r))} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-slate-50">
              <BoxerAvatar name={r.boxerId?.fullName} photo={r.boxerId?.photoUrl} className="h-9 w-9" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-bold text-slate-900">{r.boxerId?.fullName || 'Boxer'}</span>
                <span className="block truncate text-xs text-slate-500">{r.clubName || r.boxerId?.clubName || 'Individual'}</span>
                <span className="block truncate text-[11px] font-semibold text-amber-700">{r.category?.weight || 'No weight class'}</span>
              </span>
              <Icon name="plus" className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ClassTable({ rows, active, onPick }) {
  if (rows.length < 2) return null
  return (
    <section className={cn(panel, 'overflow-hidden')}>
      <div className="flex items-end justify-between border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-black text-slate-900">Weight classes</h2>
        <span className="text-[11px] font-semibold text-slate-500">Bouts</span>
      </div>
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => {
          const [name, range] = r.weight.split(' · ')
          return (
            <li key={r.weight}>
              <button type="button" aria-pressed={active === r.weight} onClick={() => onPick(active === r.weight ? '' : r.weight)} className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-left transition', active === r.weight ? 'bg-slate-100' : 'hover:bg-slate-50')}>
                <span className="min-w-0 flex-1 truncate text-xs font-bold text-slate-800">
                  {name}{range && <span className="ml-1.5 text-amber-700">{range}</span>}
                </span>
                <span className="text-[11px] tabular-nums text-slate-500">{plural(r.boxers, 'boxer')}</span>
                <span className="w-5 text-right text-xs font-black tabular-nums text-slate-900">{r.bouts}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function Draws() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { toast } = useToast()

  // One cached request loads the event, every entry and the whole card.
  const { data: workspace, error: loadError, refreshing, updatedAt, refresh, mutate } = useEventWorkspace(id, 'draws')
  const key = workspaceKey(id, 'draws')
  const saving = useSaving(key)

  const [weight, setWeight] = useState('')
  const [age, setAge] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [layout, setLayout] = useState(savedLayout)
  const [openId, setOpenId] = useState('')
  const [dialog, setDialog] = useState(null) // { type, ...props }
  const [autoBusy, setAutoBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const movedId = useRef('')
  const reported = useRef(new WeakSet())

  const event = workspace?.event
  const isPro = event?.eventType === 'professional'
  const entries = useMemo(() => workspace?.registrations || [], [workspace?.registrations])
  const all = useMemo(() => inOrder((workspace?.bouts || []).filter(isRealBout)), [workspace?.bouts])
  const ordered = useMemo(
    () => all.filter((b) => (!weight || b.category?.weight === weight) && (!age || b.category?.age === age)),
    [all, weight, age]
  )
  // Amateur times come from the full card, not the classes on screen.
  const times = useMemo(() => (isPro ? new Map() : computeBoutTimes(all, event?.drawSchedule)), [all, event?.drawSchedule, isPro])
  const placed = useMemo(() => new Set(all.flatMap((b) => [idOf(b.boxerAId), idOf(b.boxerBId)]).filter(Boolean)), [all])
  const eligible = useMemo(
    () => entries.filter((r) => ELIGIBLE_STATUS.includes(r.status) && (!weight || r.category?.weight === weight) && (!age || r.category?.age === age)),
    [entries, weight, age]
  )
  const unplaced = useMemo(() => eligible.filter((r) => !placed.has(idOf(r))), [eligible, placed])

  // Auto draw runs per weight class, so each boxer only meets their own class.
  const autoGroups = useMemo(() => {
    const byWeight = new Map()
    for (const r of eligible) {
      const w = weight || r.category?.weight || ''
      if (!byWeight.has(w)) byWeight.set(w, [])
      byWeight.get(w).push(r)
    }
    const order = event?.weightCategories || []
    const place = (w) => (order.includes(w) ? order.indexOf(w) : order.length)
    return [...byWeight].sort(([a], [b]) => place(a) - place(b)).map(([w, boxers]) => ({ weight: w, boxers }))
  }, [eligible, weight, event?.weightCategories])

  const classRows = useMemo(() => {
    const rows = new Map((event?.weightCategories || []).map((w) => [w, { weight: w, bouts: 0, boxers: 0 }]))
    for (const b of all) if (rows.has(b.category?.weight)) rows.get(b.category.weight).bouts += 1
    for (const r of entries) if (ELIGIBLE_STATUS.includes(r.status) && rows.has(r.category?.weight)) rows.get(r.category.weight).boxers += 1
    return [...rows.values()]
  }, [event?.weightCategories, all, entries])

  // Boxers in more than one bout, left over from an older draw.
  const repeated = useMemo(() => {
    const seen = new Map()
    for (const b of all) {
      for (const reg of [b.boxerAId, b.boxerBId]) {
        if (reg && !b.parentBoutId) seen.set(idOf(reg), { name: reg.boxerId?.fullName || 'Boxer', n: (seen.get(idOf(reg))?.n || 0) + 1 })
      }
    }
    return [...seen.values()].filter((x) => x.n > 1).map((x) => x.name)
  }, [all])

  // Warm the event console so going back is instant.
  useEffect(() => {
    const t = setTimeout(() => prefetchWorkspace(id, 'detail'), 800)
    return () => clearTimeout(t)
  }, [id])

  // Every change goes through here: shown at once, saved in the background, and
  // put back to what the server has if saving fails.
  const act = (path, { change, done, method = 'POST', body, ...options }) => {
    if (change) mutate((ws) => (ws ? change(ws) : ws))
    const job = enqueue(key, fetchWorkspace(id, 'draws'), { ...options, run: () => api(path, { method, body }) })
    if (!reported.current.has(job)) {
      reported.current.add(job)
      job.then(
        (d) => done && toast(typeof done === 'function' ? done(d) : done),
        (err) => toast(`Not saved: ${err.message}`, 'error')
      )
    }
    return job
  }
  const onBouts = (fn) => (ws) => ({ ...ws, bouts: fn(ws.bouts || []) })

  // The cards keep the same handlers for good, so changing one bout redraws
  // only that bout. `latest` lets those handlers see the current card.
  const latest = useRef({})
  latest.current = { act, ordered }
  const on = useMemo(() => {
    const send = (...args) => latest.current.act(...args)
    return {
      toggle: (bout) => setOpenId((cur) => (cur === idOf(bout) ? '' : idOf(bout))),
      move: (bout, toIndex) => {
        const bouts = getQueryData(key)?.bouts || []
        const next = moveBout(bouts, latest.current.ordered, idOf(bout), toIndex)
        if (!next) return
        movedId.current = idOf(bout)
        send(`/bouts?eventId=${id}`, { change: onBouts(() => next), body: { order: next.map(idOf) }, merge: 'order' })
      },
      swap: (bout) => send(`/bout/boxer?boutId=${idOf(bout)}`, { change: onBouts((b) => swapCorners(b, idOf(bout))), body: { action: 'swap' } }),
      saveFormat: (bout, patch) => send(`/bouts?id=${idOf(bout)}`, { method: 'PATCH', change: onBouts((b) => patchBout(b, idOf(bout), patch)), body: patch }),
      editBoxer: (reg) => setDialog({ type: 'edit', reg }),
      fill: (bout, side) => setDialog({ type: 'fill', bout, side }),
      removeBoxer: (bout, side) => {
        const reg = side === 'A' ? bout.boxerAId : bout.boxerBId
        setDialog({
          type: 'confirm',
          title: `Remove ${reg?.boxerId?.fullName || 'this boxer'}?`,
          message: `Bout ${bout.boutNumber} becomes a bye for the other boxer${hasResult(bout) ? ', and its result is deleted' : ''}. You can fill the corner again later.`,
          action: 'Remove boxer',
          onConfirm: () => send(`/bout/boxer?boutId=${idOf(bout)}`, { change: onBouts((b) => removeCorner(b, idOf(bout), side)), body: { action: 'remove', side } }),
        })
      },
      deleteBout: (bout) =>
        setDialog({
          type: 'confirm',
          title: `Delete bout ${bout.boutNumber}?`,
          message: `${[bout.boxerAId, bout.boxerBId].filter(Boolean).map((r) => r.boxerId?.fullName).join(' and ')} will be without a bout${hasResult(bout) ? ', and the result is deleted' : ''}. The bouts after it move up one number.`,
          action: 'Delete bout',
          onConfirm: () => {
            setOpenId('')
            send(`/draws/delete?eventId=${id}`, { change: onBouts((b) => deleteBouts(b, [idOf(bout)])), body: { boutIds: [idOf(bout)] } })
          },
        }),
    }
  }, [id, key])

  if (!event) {
    if (loadError) return <LoadError error={loadError} onRetry={() => refresh().catch(() => {})} onBack={() => navigate(`/app/events/${id}`)} />
    return <ConsoleSkeleton variant="draws" />
  }

  const close = () => setDialog(null)
  const ready = ordered.filter((b) => b.boxerAId && b.boxerBId)
  const byes = ordered.length - ready.length
  const boxed = ready.filter((b) => ['completed', 'walkover'].includes(b.status)).length
  const scopeLabel = [weight || 'all weights', age].filter(Boolean).join(', ')
  const hasDraw = ordered.length > 0

  const q = query.trim().toLowerCase()
  const matches = (b) =>
    (filter === 'all' || (filter === 'byes' ? !b.boxerAId || !b.boxerBId : b.boxerAId && b.boxerBId)) &&
    (!q || String(b.boutNumber) === q || [b.boxerAId, b.boxerBId].some((r) => r && `${r.boxerId?.fullName} ${r.clubName || r.boxerId?.clubName || ''}`.toLowerCase().includes(q)))
  const visible = ordered.filter(matches)
  const filters = [
    { id: 'all', label: 'All', count: ordered.length },
    { id: 'ready', label: 'Paired', count: ready.length },
    { id: 'byes', label: 'Byes', count: byes },
  ]

  const chooseLayout = (value) => {
    setLayout(value)
    try {
      localStorage.setItem(LAYOUT_KEY, value)
    } catch {
      // Not remembered, still works.
    }
  }

  // Saves pairings category by category in one request. Every category now on
  // screen is included, so one left without bouts is cleared.
  const saveDraw = async (pairs, message) => {
    const groups = new Map()
    const groupOf = (c) => {
      const cat = { weight: c?.weight || '', age: c?.age || '', gender: c?.gender || '' }
      const k = JSON.stringify(cat)
      if (!groups.has(k)) groups.set(k, { ...cat, bouts: [] })
      return groups.get(k)
    }
    ordered.forEach((b) => groupOf(b.category))
    pairs.forEach(({ category, ...pair }, order) => groupOf(category).bouts.push({ ...pair, order }))
    await enqueue(key, fetchWorkspace(id, 'draws'), {
      run: async () => {
        const d = await api(`/draws/manual?eventId=${id}`, { method: 'POST', body: { groups: [...groups.values()] } })
        mutate((ws) => ({ ...ws, bouts: d.bouts }))
      },
    })
    setOpenId('')
    setFilter('all')
    setQuery('')
    toast(message)
  }

  const runAutoDraw = async (drawn, rules) => {
    setAutoBusy(true)
    try {
      const pairs = drawn.flatMap((g) => {
        const base = { category: { weight: g.weight, age }, numberOfRounds: 3, minutesPerRound: 3 }
        return [
          ...g.result.pairs.map((p) => ({ ...base, boxerAId: p.a.id, boxerBId: p.b.id })),
          ...g.result.unpaired.map((p) => ({ ...base, boxerAId: p.id, boxerBId: null })),
        ]
      })
      const made = drawn.reduce((n, g) => n + g.result.pairs.length, 0)
      await saveDraw(pairs, `Draw ready: ${plural(made, 'bout')}${pairs.length > made ? `, ${plural(pairs.length - made, 'bye')}` : ''}`)
      saveRules(id, rules)
      close()
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setAutoBusy(false)
    }
  }

  const saveBuilder = async (rows, title) => {
    const byId = new Map(entries.map((r) => [idOf(r), r]))
    const boutById = new Map(ordered.map((b) => [idOf(b), b]))
    const pairs = rows.map((r, i) => {
      const old = boutById.get(r.boutId)
      const same = old && idOf(old.boxerAId) === r.a && idOf(old.boxerBId) === r.b
      const classes = [...new Set([r.a, r.b].filter(Boolean).map((x) => byId.get(x)?.category?.weight || ''))]
      const main = isPro && i === 0 && title.on
      return {
        category: same ? old.category : { weight: weight || (classes.length === 1 ? classes[0] : ''), age },
        boutId: r.boutId,
        boxerAId: r.a || null,
        boxerBId: r.b || null,
        numberOfRounds: numberOrNull(r.rounds),
        minutesPerRound: numberOrNull(r.minutes),
        scheduledTime: r.time,
        boutType: old?.boutType,
        billingOrder: old?.billingOrder,
        titleFight: isPro ? main : old?.titleFight,
        titleName: isPro ? (main ? title.name.trim() : '') : old?.titleName,
        sanctioningBody: isPro ? (main ? title.body.trim() : '') : old?.sanctioningBody,
        division: old?.division,
        contractWeightKg: old?.contractWeightKg,
        commissionApproved: old?.commissionApproved,
      }
    })
    try {
      await saveDraw(pairs, 'Draw saved')
      close()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  // Registers a new boxer in this event; resolves to the entry, or null.
  const createBoxer = async (form) => {
    const invalid = validateManualBoxer(form, event)
    if (invalid) {
      toast(invalid, 'error')
      return null
    }
    try {
      const { registration } = await api(`/draws/boxer?eventId=${id}`, {
        method: 'POST',
        body: { ...form, fullName: form.fullName.trim(), clubName: form.clubName.trim(), numberOfBouts: parseBouts(form.numberOfBouts) },
      })
      mutate((ws) => ({ ...ws, registrations: [registration, ...ws.registrations.filter((r) => idOf(r) !== idOf(registration))] }))
      toast(`${registration.boxerId.fullName} added`)
      return registration
    } catch (err) {
      toast(err.message, 'error')
      return null
    }
  }

  const place = (reg) => {
    const { bout, side } = dialog
    close()
    act(`/bout/boxer?boutId=${idOf(bout)}`, {
      change: onBouts((b) => fillCorner(b, idOf(bout), side, reg)),
      body: { action: 'assign', side, registrationId: idOf(reg) },
    })
  }

  const saveBoxer = (reg, form) => {
    close()
    const { fullName, clubName, gender, photoUrl } = form
    const numberOfBouts = parseBouts(form.numberOfBouts)
    act(`/draws/boxer-update?registrationId=${idOf(reg)}`, {
      change: (ws) =>
        updateEntry(ws, {
          _id: reg._id,
          clubName,
          numberOfBouts,
          category: { ...reg.category, weight: form.weight, age: form.age, gender },
          boxerId: { fullName, clubName, gender: gender || null, photoUrl, weightCategory: form.weight, ageCategory: form.age, numberOfBouts },
        }),
      body: { ...form, numberOfBouts },
    })
  }

  const saveFightTimes = (drawSchedule) =>
    act(`/events/update?id=${id}`, {
      method: 'PATCH',
      change: (ws) => ({ ...ws, event: { ...ws.event, drawSchedule } }),
      body: { drawSchedule },
      done: drawSchedule.startTime ? `First bout at ${drawSchedule.startTime}` : 'Fight times cleared',
    })

  const askDeleteDraw = () => {
    const results = ordered.filter(hasResult).length
    const ids = ordered.map(idOf)
    setDialog({
      type: 'confirm',
      title: `Delete ${plural(ids.length, 'bout')}?`,
      message: `This deletes the draw for ${scopeLabel}${results ? `, with ${plural(results, 'recorded result')}` : ''}. Boxers stay registered. It cannot be undone.`,
      action: 'Delete draw',
      onConfirm: () => act(`/draws/delete?eventId=${id}`, { change: onBouts((b) => deleteBouts(b, ids)), body: { boutIds: ids }, done: 'Draw deleted' }),
    })
  }

  const askRemoveRepeats = () =>
    setDialog({
      type: 'confirm',
      title: 'Remove repeated boxers?',
      message: 'Each boxer keeps one bout and the older copies are deleted. Recorded results are not touched.',
      action: 'Remove copies',
      onConfirm: () => act(`/draws/delete?eventId=${id}`, { body: { duplicates: true }, reload: true, done: (d) => d.message }),
    })

  const copyLink = async () => {
    const url = `${window.location.origin}/draws/${event.registrationToken}`
    try {
      await navigator.clipboard.writeText(url)
      toast('Public draw link copied')
    } catch {
      toast(url, 'info')
    }
  }

  const exportPdf = async () => {
    setExporting(true)
    try {
      await settled(key)
      // Another device may have changed the card if this copy is not recent.
      const ws = Date.now() - updatedAt > 60_000 ? await refresh() : getQueryData(key)
      const { buildFightCardPdf } = await import('../../utils/fightCardPdf.js')
      const { doc, fileName } = await buildFightCardPdf({ event: ws.event, bouts: inOrder(ws.bouts.filter(isRealBout)) })
      doc.save(fileName)
    } catch (err) {
      toast(`Could not create the PDF: ${err.message}`, 'error')
    } finally {
      setExporting(false)
    }
  }

  const meta = [
    event.eventDate && new Date(event.eventDate).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    event.venue,
  ].filter(Boolean).join(' · ')

  return (
    <div className="space-y-4">
      <section className="relative rounded-2xl bg-slate-950 text-white shadow-lg">
        <div className="absolute inset-0 overflow-hidden rounded-2xl"><HeroBackdrop /></div>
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
              <SyncIndicator refreshing={refreshing} updatedAt={updatedAt} onRefresh={() => refresh().catch(() => {})} />
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-5">
            <div className="flex min-w-0 items-center gap-4 sm:gap-5">
              <RadialProgress value={hasDraw ? Math.round((ready.length / ordered.length) * 100) : 0} size={84} stroke={8} color="#38bdf8" dark className="shrink-0" />
              <div className="min-w-0">
                <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Draw room</h1>
                <p className="mt-1 break-words text-sm font-bold text-slate-200">{event.name}</p>
                <p className="mt-0.5 text-xs text-slate-400">{meta}</p>
              </div>
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              {!isPro && (
                <Button className="h-11 basis-full sm:basis-auto" onClick={() => setDialog({ type: 'auto' })}>
                  <Icon name="sparkles" className="h-4 w-4" />Smart auto draw
                </Button>
              )}
              <Button variant="secondary" className="h-11 flex-1 whitespace-nowrap" onClick={() => setDialog({ type: 'build' })}>
                <Icon name={hasDraw ? 'boxers' : 'plus'} className="h-4 w-4" />{hasDraw ? 'Edit pairings' : 'Pair by hand'}
              </Button>
              <Button variant="secondary" className="h-11" onClick={exportPdf} disabled={exporting || !all.length}>
                {exporting ? <Spinner className="h-4 w-4" /> : <Icon name="download" className="h-4 w-4" />}PDF
              </Button>
              <div className="[&_button[aria-label]]:h-11 [&_button[aria-label]]:w-11">
                <OverflowMenu
                  label="More actions"
                  items={[
                    !isPro && { label: 'Weigh-in', icon: 'scale', onClick: () => navigate(`/app/events/${id}/weigh-in`) },
                    { label: 'Record results', icon: 'trophy', onClick: () => navigate(`/app/events/${id}/results`) },
                    { label: 'Copy public draw link', hint: 'Anyone with it can view the card', icon: 'external', onClick: copyLink, disabled: !event.registrationToken },
                    hasDraw && { divider: true, key: 'line' },
                    hasDraw && { label: weight || age ? 'Delete this part of the draw' : 'Delete whole draw', hint: plural(ordered.length, 'bout'), icon: 'close', danger: true, onClick: askDeleteDraw },
                  ]}
                />
              </div>
            </div>
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/10 sm:grid-cols-4">
            {[
              { label: 'Bouts', value: ordered.length },
              { label: 'Open byes', value: byes, tone: byes && 'text-amber-300' },
              { label: 'Without a bout', value: unplaced.length, tone: unplaced.length && 'text-amber-300' },
              { label: 'Decided', value: `${boxed} / ${ready.length}`, tone: 'text-emerald-300' },
            ].map((s) => (
              <div key={s.label} className="bg-slate-950/70 px-4 py-3">
                <dt className="text-xs font-semibold text-slate-400">{s.label}</dt>
                <dd className={cn('mt-0.5 text-2xl font-black tabular-nums', s.tone || 'text-white')}>{s.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {repeated.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="min-w-0 flex-1 basis-60 text-sm text-amber-900">
            <strong>{repeated.slice(0, 4).join(', ')}{repeated.length > 4 && ` and ${repeated.length - 4} more`}</strong> {repeated.length === 1 ? 'is' : 'are'} in more than one bout.
          </p>
          <Button size="sm" variant="secondary" onClick={askRemoveRepeats}>Remove copies</Button>
        </div>
      )}

      <div className={cn('grid items-start gap-4', (unplaced.length > 0 || classRows.length > 1) && 'xl:grid-cols-[minmax(0,1fr)_300px]')}>
        <div className="min-w-0 space-y-4">
          <div className={cn(panel, 'space-y-3 p-4')}>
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
              <div className="grid auto-cols-fr grid-flow-col gap-2 sm:flex">
              {classRows.length > 0 && (
                <Select value={weight} onChange={(e) => setWeight(e.target.value)} aria-label="Weight class" className="h-10 sm:!w-52">
                  <option value="">All weights</option>
                  {classRows.map((r) => <option key={r.weight} value={r.weight}>{r.weight} ({r.bouts})</option>)}
                </Select>
              )}
              {(event.ageCategories || []).length > 0 && (
                <Select value={age} onChange={(e) => setAge(e.target.value)} aria-label="Age group" className="h-10 sm:!w-32">
                  <option value="">All ages</option>
                  {event.ageCategories.map((a) => <option key={a} value={a}>{a}</option>)}
                </Select>
              )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                  className={cn('inline-flex h-9 items-center gap-1.5 rounded-lg px-3 lg:h-8 text-xs font-bold transition', filter === f.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}
                >
                  {f.label}
                  <span className={cn('tabular-nums', filter === f.id ? 'text-slate-300' : 'text-slate-500')}>{f.count}</span>
                </button>
              ))}
              <div className="ml-auto flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Card layout">
                {[['cards', 'Cards', 'grid'], ['compact', 'List', 'menu']].map(([value, label, icon]) => (
                  <button key={value} type="button" aria-label={label} title={label} aria-pressed={layout === value} onClick={() => chooseLayout(value)} className={cn('flex h-9 w-10 items-center lg:h-7 lg:w-8 justify-center rounded-md transition', layout === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
                    <Icon name={icon} className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!isPro && all.length > 0 && <FightTimes schedule={event.drawSchedule} onSave={saveFightTimes} />}

          {!hasDraw ? (
            <div className={panel}>
              <Empty
                title={weight || age ? 'No bouts in this class yet' : 'No bouts yet'}
                message={eligible.length < 2 ? 'At least two eligible boxers are needed to make a bout.' : `${eligible.length} eligible boxers are ready to be drawn.`}
              />
            </div>
          ) : visible.length === 0 ? (
            <div className={panel}><Empty title="No bouts match" message="Try another name, class or filter." /></div>
          ) : (
            <BoutList bouts={visible} ordered={ordered} times={times} openId={openId} canMove={!q && filter === 'all'} isPro={isPro} layout={layout} on={on} movedId={movedId} />
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <Unplaced boxers={unplaced} onPlace={(regId) => setDialog({ type: 'build', startWith: regId })} />
          <ClassTable rows={classRows} active={weight} onPick={setWeight} />
        </div>
      </div>

      {dialog?.type === 'confirm' && <ConfirmModal {...dialog} onClose={close} />}
      {dialog?.type === 'edit' && <EditBoxerModal reg={dialog.reg} event={event} onClose={close} onSave={saveBoxer} />}
      {dialog?.type === 'fill' && (
        <FillCornerModal
          bout={dialog.bout}
          side={dialog.side}
          event={event}
          isPro={isPro}
          entries={entries.filter((r) => !placed.has(idOf(r)))}
          onClose={close}
          onPick={place}
          onCreate={async (form) => {
            const reg = await createBoxer(form)
            if (reg) place(reg)
          }}
        />
      )}
      {dialog?.type === 'auto' && (
        <AutoDrawModal eventId={id} groups={autoGroups} scopeLabel={scopeLabel} existing={ordered.length} results={ordered.filter(hasResult).length} busy={autoBusy} onClose={close} onGenerate={runAutoDraw} />
      )}
      {dialog?.type === 'build' && (
        <DrawBuilder
          event={event}
          isPro={isPro}
          scope={{ weight, age }}
          scopeLabel={scopeLabel}
          bouts={ordered}
          pool={eligible.filter((r) => !placed.has(idOf(r)) || ordered.some((b) => idOf(b.boxerAId) === idOf(r) || idOf(b.boxerBId) === idOf(r)))}
          entries={entries}
          startWith={dialog.startWith}
          onAddBoxer={createBoxer}
          onClose={close}
          onSave={saveBuilder}
        />
      )}
    </div>
  )
}

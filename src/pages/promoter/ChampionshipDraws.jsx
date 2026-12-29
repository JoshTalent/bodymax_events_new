import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../utils/api.js'
import { enqueue, settled, useSaving } from '../../utils/actionQueue.js'
import { computeBoutTimes } from '../../utils/boutSchedule.js'
import { cn } from '../../utils/cn.js'
import { hasResult, idOf, inOrder, swapCorners, updateEntry } from '../../utils/drawCard.js'
import { championOf, classesOf, classKey, classParts, sortClasses } from '../../utils/knockout.js'
import { fetchWorkspace, getQueryData, prefetchWorkspace, useEventWorkspace, workspaceKey } from '../../utils/queryCache.js'
import { useToast } from '../../context/ToastContext.jsx'
import { parseBouts } from '../../components/draw/BoxerForm.jsx'
import { ConfirmModal, EditBoxerModal } from '../../components/draw/BoxerModals.jsx'
import { FightTimes } from '../../components/draw/FightTimes.jsx'
import { KnockoutBracket } from '../../components/draw/KnockoutBracket.jsx'
import { BoxerAvatar } from '../../components/BoxerAvatar.jsx'
import { Button } from '../../components/Button.jsx'
import { RadialProgress } from '../../components/Charts.jsx'
import { HeroBackdrop, OverflowMenu, SyncIndicator } from '../../components/Console.jsx'
import { Select } from '../../components/Field.jsx'
import { Icon } from '../../components/Icons.jsx'
import { Empty, Spinner } from '../../components/Loading.jsx'

const panel = 'rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const clubOf = (reg) => reg.clubName || reg.boxerId?.clubName || 'Individual'
const isOver = (b) => ['completed', 'walkover'].includes(b.status)

const progressOf = (c) =>
  !c.bouts.length ? 'Not drawn' : c.champion ? c.champion.boxerId?.fullName : `${c.bouts.filter(isOver).length} of ${plural(c.bouts.length, 'bout')} boxed`

function BoxerRow({ reg, note, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(reg)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-slate-50">
      <BoxerAvatar name={reg.boxerId?.fullName} photo={reg.boxerId?.photoUrl} className="h-9 w-9" />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[13px] font-bold text-slate-900">{reg.boxerId?.fullName || 'Boxer'}</span>
        <span className="block truncate text-xs text-slate-500">{clubOf(reg)}</span>
      </span>
      {note && <span className="shrink-0 text-xs font-bold text-amber-700">{note}</span>}
    </button>
  )
}

function ClassList({ classes, active, onPick }) {
  return (
    <section className={cn(panel, 'hidden overflow-hidden xl:block')}>
      <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-black text-slate-900">Classes</h2>
      <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
        {classes.map((c) => {
          const { name, range, group } = classParts(c)
          return (
            <li key={c.key}>
              <button type="button" aria-pressed={active === c.key} onClick={() => onPick(c.key)} className={cn('w-full px-4 py-2.5 text-left transition', active === c.key ? 'bg-slate-100' : 'hover:bg-slate-50')}>
                <span className="block text-xs font-bold text-slate-900">
                  {name}{range && <span className="ml-1.5 text-amber-700">{range}</span>}
                </span>
                <span className="mt-0.5 flex justify-between gap-3 text-[11px] text-slate-500">
                  <span>{group}</span>
                  <span className={cn('truncate text-right font-semibold', c.champion ? 'text-emerald-700' : !c.bouts.length && 'text-amber-700')}>{progressOf(c)}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// The draw room of a championship: one knockout per class, up to the final.
export default function ChampionshipDraws() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { data: workspace, refreshing, updatedAt, refresh, mutate } = useEventWorkspace(id, 'draws')
  const key = workspaceKey(id, 'draws')
  const saving = useSaving(key)

  const [picked, setPicked] = useState('')
  const [dialog, setDialog] = useState(null) // { type, ...props }
  const [drawing, setDrawing] = useState(false)
  const [exporting, setExporting] = useState(false)

  const event = workspace.event
  const bouts = useMemo(() => inOrder(workspace.bouts), [workspace.bouts])
  const times = useMemo(() => computeBoutTimes(bouts, event.drawSchedule), [bouts, event.drawSchedule])

  const { classes, incomplete } = useMemo(() => {
    const found = classesOf(event, workspace.registrations)
    const byKey = new Map(found.classes.map((c) => [c.key, { ...c, bouts: [] }]))
    for (const b of bouts) {
      const k = classKey(b.category)
      // A class can keep its draw after its boxers were moved elsewhere.
      if (!byKey.has(k)) byKey.set(k, { key: k, ...b.category, boxers: [], bouts: [] })
      byKey.get(k).bouts.push(b)
    }
    const placed = new Set(bouts.flatMap((b) => [idOf(b.boxerAId), idOf(b.boxerBId)]).filter(Boolean))
    const list = [...byKey.values()].map((c) => ({
      ...c,
      champion: championOf(c.bouts),
      late: c.bouts.length ? c.boxers.filter((r) => !placed.has(idOf(r))) : [],
    }))
    return { classes: sortClasses(event, list), incomplete: found.incomplete.filter((x) => !placed.has(idOf(x.reg))) }
  }, [event, workspace.registrations, bouts])

  // Warm the event console so going back is instant.
  useEffect(() => {
    const t = setTimeout(() => prefetchWorkspace(id, 'detail'), 800)
    return () => clearTimeout(t)
  }, [id])

  const current = classes.find((c) => c.key === picked) || classes[0]
  const undrawn = classes.filter((c) => !c.bouts.length)
  // A boxer alone in a class wins without a bout.
  const fought = bouts.filter((b) => b.status !== 'walkover' || (b.boxerAId && b.boxerBId))
  const boxed = fought.filter(isOver).length
  const champions = classes.filter((c) => c.champion).length

  // Shown at once, saved in the background, put back if saving fails.
  const act = (path, { change, done, method = 'POST', body }) => {
    mutate((ws) => (ws ? change(ws) : ws))
    enqueue(key, fetchWorkspace(id, 'draws'), { run: () => api(path, { method, body }) }).then(
      () => done && toast(done),
      (err) => toast(`Not saved: ${err.message}`, 'error')
    )
  }

  const draw = async (list) => {
    setDrawing(true)
    try {
      await enqueue(key, fetchWorkspace(id, 'draws'), {
        run: async () => {
          const d = await api(`/draws/knockout?eventId=${id}`, {
            method: 'POST',
            body: { classes: list.map(({ weight, age, gender }) => ({ weight, age, gender })) },
          })
          mutate((ws) => ({ ...ws, bouts: d.bouts, registrations: d.registrations }))
        },
      })
      toast(list.length === 1 ? 'Draw ready' : `${list.length} classes drawn`)
    } catch (err) {
      toast(err.message, 'error')
    } finally {
      setDrawing(false)
    }
  }

  const lostResults = (c) => {
    const n = c.bouts.filter(hasResult).length
    return n ? ` ${n === 1 ? 'Its recorded result is' : `Its ${n} recorded results are`} deleted.` : ''
  }
  const labelOf = (c) => {
    const { name, group } = classParts(c)
    return [name, group].filter(Boolean).join(', ')
  }

  const askRedraw = (c) =>
    setDialog({
      type: 'confirm',
      title: `Draw ${labelOf(c)} again?`,
      message: `The ${plural(c.boxers.length, 'boxer')} of this class get a new draw.${lostResults(c)} It cannot be undone.`,
      action: 'Draw again',
      onConfirm: () => draw([c]),
    })

  const askDelete = (c) =>
    setDialog({
      type: 'confirm',
      title: `Delete the draw of ${labelOf(c)}?`,
      message: `Boxers stay registered.${lostResults(c)} It cannot be undone.`,
      action: 'Delete draw',
      onConfirm: () => {
        const gone = new Set(c.bouts.map(idOf))
        enqueue(key, fetchWorkspace(id, 'draws'), {
          reload: true,
          run: () => api(`/draws/delete?eventId=${id}`, { method: 'POST', body: { boutIds: [...gone] } }),
        }).then(() => toast('Draw deleted'), (err) => toast(`Not deleted: ${err.message}`, 'error'))
        mutate((ws) => ({ ...ws, bouts: ws.bouts.filter((b) => !gone.has(idOf(b))) }))
      },
    })

  const swap = (bout) =>
    act(`/bout/boxer?boutId=${idOf(bout)}`, { change: (ws) => ({ ...ws, bouts: swapCorners(ws.bouts, idOf(bout)) }), body: { action: 'swap' } })

  const openBoxer = (reg) => setDialog({ type: 'edit', reg })
  const saveBoxer = (reg, form) => {
    setDialog(null)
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
      const ws = Date.now() - updatedAt > 60_000 ? await refresh() : getQueryData(key)
      const { buildFightCardPdf } = await import('../../utils/fightCardPdf.js')
      const { doc, fileName } = await buildFightCardPdf({ event: ws.event, bouts: inOrder(ws.bouts) })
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
  const parts = current && classParts(current)

  return (
    <div className="space-y-4">
      <section className="relative rounded-2xl bg-slate-950 text-white shadow-lg">
        <div className="absolute inset-0 overflow-hidden rounded-2xl"><HeroBackdrop /></div>
        <div className="relative p-5 sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <Link to={`/app/events/${id}`} className="inline-flex min-h-10 items-center gap-1.5 text-xs font-bold text-slate-300 transition hover:text-white lg:min-h-0">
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
              <RadialProgress value={fought.length ? Math.round((boxed / fought.length) * 100) : 0} size={84} stroke={8} color="#fbbf24" dark className="shrink-0" />
              <div className="min-w-0">
                <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Championship draw</h1>
                <p className="mt-1 break-words text-sm font-bold text-slate-200">{event.name}</p>
                <p className="mt-0.5 text-xs text-slate-400">{meta}</p>
              </div>
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              {undrawn.length > 0 && (
                <Button className="h-11 basis-full sm:basis-auto" onClick={() => draw(undrawn)} disabled={drawing}>
                  {drawing ? <Spinner className="h-4 w-4 border-white" /> : <Icon name="sparkles" className="h-4 w-4" />}
                  {undrawn.length === classes.length ? 'Draw all classes' : `Draw the other ${undrawn.length === 1 ? 'class' : `${undrawn.length} classes`}`}
                </Button>
              )}
              <Button variant="secondary" className="h-11 flex-1 whitespace-nowrap" onClick={() => navigate(`/app/events/${id}/results`)} disabled={!bouts.length}>
                <Icon name="trophy" className="h-4 w-4" />Record results
              </Button>
              <Button variant="secondary" className="h-11" onClick={exportPdf} disabled={exporting || !bouts.length}>
                {exporting ? <Spinner className="h-4 w-4" /> : <Icon name="download" className="h-4 w-4" />}PDF
              </Button>
              <div className="[&_button[aria-label]]:h-11 [&_button[aria-label]]:w-11">
                <OverflowMenu
                  label="More actions"
                  items={[
                    { label: 'Weigh-in', icon: 'scale', onClick: () => navigate(`/app/events/${id}/weigh-in`) },
                    { label: 'Copy public draw link', hint: 'Anyone with it can view the draw', icon: 'external', onClick: copyLink, disabled: !event.registrationToken },
                  ]}
                />
              </div>
            </div>
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/10 sm:grid-cols-4">
            {[
              { label: 'Classes drawn', value: `${classes.length - undrawn.length} / ${classes.length}`, tone: undrawn.length && 'text-amber-300' },
              { label: 'Bouts', value: fought.length },
              { label: 'Still to box', value: fought.length - boxed },
              { label: 'Champions', value: champions, tone: 'text-emerald-300' },
            ].map((s) => (
              <div key={s.label} className="bg-slate-950/70 px-4 py-3">
                <dt className="text-xs font-semibold text-slate-400">{s.label}</dt>
                <dd className={cn('mt-0.5 text-2xl font-black tabular-nums', s.tone || 'text-white')}>{s.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {bouts.length > 0 && <FightTimes schedule={event.drawSchedule} onSave={saveFightTimes} />}

      {!current ? (
        <div className={panel}><Empty title="No boxers to draw yet" message="Approve or weigh in the registered boxers first. They then appear here in their classes." /></div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-4">
            <section className={cn(panel, 'overflow-hidden')}>
              {classes.length > 1 && (
                <div className="border-b border-slate-100 p-4 xl:hidden">
                  <Select id="class" label="Class" value={current.key} onChange={(e) => setPicked(e.target.value)} className="h-11">
                    {classes.map((c) => <option key={c.key} value={c.key}>{labelOf(c)} ({progressOf(c)})</option>)}
                  </Select>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="text-base font-black text-slate-900">
                    {parts.name}{parts.range && <span className="ml-2 text-amber-700">{parts.range}</span>}
                  </h2>
                  <p className="text-xs text-slate-500">{[parts.group, plural(current.boxers.length, 'boxer')].filter(Boolean).join(' · ')}</p>
                </div>
                {current.bouts.length > 0 && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" className="h-10" onClick={() => askRedraw(current)} disabled={drawing || !current.boxers.length}>Draw again</Button>
                    <Button size="sm" variant="secondary" className="h-10 !text-rose-700" onClick={() => askDelete(current)} disabled={drawing}>Delete draw</Button>
                  </div>
                )}
              </div>
              {current.champion && (
                <div className="flex items-center gap-3 border-t border-amber-200 bg-amber-50 px-4 py-3">
                  <Icon name="trophy" className="h-6 w-6 shrink-0 text-amber-600" />
                  <div className="min-w-0">
                    <p className="break-words text-base font-black text-slate-900">{current.champion.boxerId?.fullName}</p>
                    <p className="text-xs text-slate-600">Champion, {clubOf(current.champion)}</p>
                  </div>
                </div>
              )}
              {current.late.length > 0 && (
                <p className="border-t border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <strong>{current.late.map((r) => r.boxerId?.fullName).join(', ')}</strong> joined after this draw. Draw again to include {current.late.length === 1 ? 'this boxer' : 'them'}.
                </p>
              )}
              {!current.bouts.length && (
                <>
                  <ul className="divide-y divide-slate-100 border-t border-slate-100">
                    {current.boxers.map((r) => <li key={idOf(r)}><BoxerRow reg={r} onOpen={openBoxer} /></li>)}
                  </ul>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
                    <p className="text-sm text-slate-600">
                      {current.boxers.length === 1 ? 'Nobody else is in this class, so this boxer wins it without boxing.' : `${plural(current.boxers.length - 1, 'bout')} to find the champion.`}
                    </p>
                    <Button className="h-11 w-full sm:w-auto" onClick={() => draw([current])} disabled={drawing}>Draw this class</Button>
                  </div>
                </>
              )}
            </section>
            {current.bouts.length > 0 && <KnockoutBracket key={current.key} bouts={current.bouts} times={times} onSwap={swap} onBoxer={openBoxer} />}
          </div>
          <div className="min-w-0 space-y-4">
            <ClassList classes={classes} active={current.key} onPick={setPicked} />
            {incomplete.length > 0 && (
              <section className={cn(panel, 'overflow-hidden')}>
                <div className="border-b border-slate-100 px-4 py-3">
                  <h2 className="text-sm font-black text-slate-900">Cannot be drawn yet</h2>
                  <p className="mt-0.5 text-xs text-slate-500">Tap a boxer to add what is missing.</p>
                </div>
                <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                  {incomplete.map(({ reg, missing }) => <li key={idOf(reg)}><BoxerRow reg={reg} note={`No ${missing.join(' or ')}`} onOpen={openBoxer} /></li>)}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}

      {dialog?.type === 'confirm' && <ConfirmModal {...dialog} onClose={() => setDialog(null)} />}
      {dialog?.type === 'edit' && <EditBoxerModal reg={dialog.reg} event={event} onClose={() => setDialog(null)} onSave={saveBoxer} />}
    </div>
  )
}

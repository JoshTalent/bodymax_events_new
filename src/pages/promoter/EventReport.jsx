import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '../../components/Button.jsx'
import { HeroBackdrop, Section } from '../../components/Console.jsx'
import { Icon } from '../../components/Icons.jsx'
import { Empty, Loading, Spinner } from '../../components/Loading.jsx'
import { SharePdfModal } from '../../components/SharePdfModal.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { cn } from '../../utils/cn.js'
import { eventReport, share, shares } from '../../utils/eventReport.js'
import { useEventWorkspace } from '../../utils/queryCache.js'

const BLUE = '#2563eb'
const AMBER = '#d97706'
const GREEN = '#059669'
const RED = '#dc2626'
const REST = '#cbd5e1'

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

// Shows the details of a bar on hover, tap or keyboard focus.
function Tip({ text, children, className }) {
  return (
    <div tabIndex={0} className={cn('group/tip relative rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-500', className)}>
      {children}
      <span className="pointer-events-none absolute bottom-full left-0 z-20 mb-1 hidden max-w-full rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg group-hover/tip:block group-focus/tip:block">
        {text}
      </span>
    </div>
  )
}

function Legend({ parts, values = false }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2">
      {parts.map((p) => (
        <li key={p.name} className="flex items-center gap-2 text-xs font-semibold text-slate-600">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
          {p.name}
          {values && <span className="font-black text-slate-900">{p.value}</span>}
        </li>
      ))}
    </ul>
  )
}

// One row for each label, with its number at the end of the bar.
function Bars({ rows, unit, total }) {
  const most = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const parts = (r.parts || [{ value: r.value, color: BLUE }]).filter((p) => p.value)
        const named = parts.filter((p) => p.name).map((p) => `${p.name} ${p.value}`)
        return (
          <li key={r.key || r.label}>
            <Tip text={[`${count(r.value, unit)}, ${share(r.value, total)}%`, ...(named.length > 1 ? named : [])].join(' · ')}>
              <p className="break-words text-xs font-bold text-slate-800">
                {r.label}
                {r.sub && <span className="ml-1.5 text-amber-700">{r.sub}</span>}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <div className="flex h-3 min-w-0 flex-1 gap-0.5">
                  {parts.map((p, i) => (
                    <span key={p.color} className={cn('h-full', i === parts.length - 1 && 'rounded-r')} style={{ width: `${(p.value / most) * 100}%`, background: p.color }} />
                  ))}
                </div>
                <span className="w-7 shrink-0 text-right text-sm font-black tabular-nums text-slate-900">{r.value}</span>
              </div>
            </Tip>
          </li>
        )
      })}
    </ul>
  )
}

// Parts of one whole, as a ring with the main number in the middle.
function Ring({ parts, unit, center, label }) {
  const percents = shares(parts.map((p) => p.value))
  const withShare = parts.map((p, i) => ({ ...p, percent: percents[i] }))
  const shown = withShare.filter((p) => p.value)
  const total = shown.reduce((n, p) => n + p.value, 0)
  const size = 148
  const r = 62
  const around = 2 * Math.PI * r
  const gap = shown.length > 1 ? 2.5 : 0
  let at = 0
  return (
    <div className="flex flex-wrap items-center gap-x-7 gap-y-4">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" role="img" aria-label={shown.map((p) => `${p.name} ${p.value}`).join(', ')}>
          {shown.map((p) => {
            const len = (p.value / total) * around
            const arc = (
              <circle key={p.name} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth="18" strokeDasharray={`${Math.max(len - gap, 1)} ${around}`} strokeDashoffset={-at}>
                <title>{`${p.name}: ${count(p.value, unit)}, ${p.percent}%`}</title>
              </circle>
            )
            at += len
            return arc
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-black text-slate-900">{center}</span>
          <span className="text-xs font-semibold text-slate-500">{label}</span>
        </div>
      </div>
      <ul className="min-w-40 flex-1 divide-y divide-slate-100">
        {withShare.filter((p) => p.value || p.always).map((p) => (
          <li key={p.name} className="flex items-center gap-2.5 py-2 text-xs font-semibold text-slate-600">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
            <span className="min-w-0 flex-1">{p.name}</span>
            <span className="text-sm font-black tabular-nums text-slate-900">{p.value}</span>
            <span className="w-9 text-right tabular-nums text-slate-500">{p.percent}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Columns({ rows, unit }) {
  const most = Math.max(1, ...rows.map((r) => r.value))
  const total = rows.reduce((n, r) => n + r.value, 0)
  return (
    <ul className="flex h-44 items-stretch">
      {rows.map((r) => (
        <li key={r.label} className="flex min-w-0 flex-1">
          <Tip text={`${count(r.value, unit)}, ${share(r.value, total)}%`} className="flex w-full flex-col items-center justify-end">
            <span className="mb-1 text-sm font-black text-slate-900">{r.value}</span>
            <span className="w-full max-w-6 rounded-t" style={{ height: `${(r.value / most) * 65}%`, background: BLUE }} />
            <span className="w-full border-t border-slate-300 pt-2 text-center text-xs font-semibold text-slate-600">{r.label}</span>
          </Tip>
        </li>
      ))}
    </ul>
  )
}

function ClubStandings({ clubs, withoutClub }) {
  const most = Math.max(1, ...clubs.map((c) => c.wins + c.losses))
  const fought = clubs.some((c) => c.rank)
  return (
    <Section title="Club standings" subtitle="Most wins first, then fewest losses. A walkover counts as a win." icon="trophy" bodyClassName="!px-0 !py-0">
      {fought && (
        <div className="border-b border-slate-100 px-5 py-3">
          <Legend parts={[{ name: 'Won', color: GREEN }, { name: 'Lost', color: REST }]} />
        </div>
      )}
      <ol className="divide-y divide-slate-100">
        {clubs.map((c) => (
          <li key={c.name} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-5 py-3 md:grid-cols-[2rem_minmax(0,15rem)_minmax(0,1fr)_auto]">
            <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg text-sm font-black tabular-nums', c.rank === 1 ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-600')}>
              {c.rank || '–'}
            </span>
            <div className="min-w-0">
              <p className="break-words text-sm font-bold text-slate-900">{c.name}</p>
              <p className="text-xs text-slate-500">{count(c.boxers, 'boxer')}</p>
            </div>
            <div className="order-last col-span-3 md:order-none md:col-span-1">
              {c.rank ? (
                <Tip text={`Won ${c.wins}, lost ${c.losses}`}>
                  <div className="flex h-3 gap-0.5">
                    {c.wins > 0 && <span className={cn('h-full', !c.losses && 'rounded-r')} style={{ width: `${(c.wins / most) * 100}%`, background: GREEN }} />}
                    {c.losses > 0 && <span className="h-full rounded-r" style={{ width: `${(c.losses / most) * 100}%`, background: REST }} />}
                  </div>
                </Tip>
              ) : (
                <p className="text-xs text-slate-500">No bout decided yet</p>
              )}
            </div>
            <dl className="flex gap-3 text-center">
              {[['Won', c.wins], ['Lost', c.losses], ['Win rate', c.rate === null ? '–' : `${c.rate}%`]].map(([name, value]) => (
                <div key={name} className={name === 'Win rate' ? 'w-13' : 'w-7'}>
                  <dt className="whitespace-nowrap text-[11px] text-slate-500">{name}</dt>
                  <dd className="text-sm font-black tabular-nums text-slate-900">{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
      {withoutClub > 0 && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-600">{count(withoutClub, 'boxer')} without a club {withoutClub === 1 ? 'is' : 'are'} not in this list.</p>}
    </Section>
  )
}

export default function EventReport() {
  const { id } = useParams()
  const { toast } = useToast()
  const { data, error, refresh } = useEventWorkspace(id, 'draws')
  const [exporting, setExporting] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const report = useMemo(() => (data?.event ? eventReport(data) : null), [data])

  if (!report) {
    return error ? <Empty title="Could not load the report" message={error.message} action={<Button onClick={() => refresh().catch(() => {})}>Try again</Button>} /> : <Loading />
  }

  const { event } = data
  const { totals, clubs, weighIn } = report
  const meta = [
    event.eventDate && new Date(event.eventDate).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    event.venue,
    event.location,
  ].filter(Boolean).join(' · ')

  const buildPdf = async () => (await import('../../utils/eventReportPdf.js')).buildEventReportPdf(data)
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

  const waiting = <p className="py-6 text-center text-sm text-slate-500">This graph appears after the first result is recorded.</p>
  const genders = [
    { name: 'Men', value: report.men, color: BLUE },
    { name: 'Women', value: report.women, color: AMBER },
    { name: 'Not set', value: report.boxers - report.men - report.women, color: REST },
  ]

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-2xl bg-slate-950 text-white shadow-lg">
        <HeroBackdrop />
        <div className="relative p-5 sm:p-7">
          <Link to={`/app/events/${id}`} className="inline-flex min-h-10 items-center gap-1.5 text-xs font-bold text-slate-300 transition hover:text-white lg:min-h-0">
            <Icon name="chevronRight" className="h-3.5 w-3.5 rotate-180" />
            Back to event
          </Link>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-5">
            <div className="min-w-0">
              <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-3xl">Event report</h1>
              <p className="mt-1 break-words text-sm font-bold text-slate-200">{event.name}</p>
              <p className="mt-0.5 text-xs text-slate-400">{meta}</p>
            </div>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
              <Button variant="secondary" onClick={exportPdf} disabled={exporting || !report.boxers}>
                {exporting ? <Spinner className="h-4 w-4" /> : <Icon name="download" className="h-4 w-4" />}
                Export PDF
              </Button>
              <Button onClick={() => setShareOpen(true)} disabled={!report.boxers}>
                <Icon name="mail" className="h-4 w-4" />
                Share
              </Button>
            </div>
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/10 sm:grid-cols-4">
            {[
              ['Boxers', report.boxers],
              ['Clubs', clubs.length],
              ['Bouts decided', `${totals.decided} / ${totals.total}`],
              ['Stoppages', totals.stoppages],
            ].map(([name, value]) => (
              <div key={name} className="bg-slate-950/70 px-4 py-3">
                <dt className="text-xs font-semibold text-slate-400">{name}</dt>
                <dd className="mt-0.5 text-2xl font-black text-white">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {!report.boxers ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white">
          <Empty title="Nothing to report yet" message="Add boxers to this event first." />
        </div>
      ) : (
        <>
          {clubs.length > 0 && <ClubStandings clubs={clubs} withoutClub={report.withoutClub} />}

          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Section title="Bouts decided" subtitle={`${totals.decided} of ${count(totals.total, 'bout')}`} icon="activity">
              {totals.total ? (
                <Ring
                  unit="bout"
                  center={`${totals.pct}%`}
                  label="decided"
                  parts={[
                    { name: 'With a winner', value: report.won.length, color: GREEN, always: true },
                    { name: 'No winner', value: report.noWinner.length, color: AMBER },
                    { name: 'Still to box', value: totals.pending, color: REST, always: true },
                  ]}
                />
              ) : (
                <p className="py-6 text-center text-sm text-slate-500">This graph appears after the draw is made.</p>
              )}
            </Section>

            <Section title="How the bouts ended" subtitle="Bouts for each kind of result" icon="flag">
              {report.methods.length ? <Bars rows={report.methods} unit="bout" total={totals.decided} /> : waiting}
            </Section>

            {clubs.length > 0 && (
              <Section title="Boxers from each club" subtitle={count(report.boxers, 'boxer')} icon="clubs">
                <Bars unit="boxer" total={report.boxers} rows={[...clubs].sort((a, b) => b.boxers - a.boxers).filter((c) => c.boxers).map((c) => ({ label: c.name, value: c.boxers }))} />
              </Section>
            )}

            <Section title="Boxers in each weight class" subtitle={count(report.boxers, 'boxer')} icon="boxers">
              <div className="mb-4">
                <Legend parts={genders.filter((g) => g.value)} />
              </div>
              <Bars
                unit="boxer"
                total={report.boxers}
                rows={report.classes.map((c) => ({
                  key: c.label + c.range,
                  label: c.label,
                  sub: c.range,
                  value: c.value,
                  parts: [
                    { name: 'Men', value: c.men, color: BLUE },
                    { name: 'Women', value: c.women, color: AMBER },
                    { name: 'Not set', value: c.value - c.men - c.women, color: REST },
                  ],
                }))}
              />
            </Section>

            <Section title="Men and women" subtitle={count(report.boxers, 'boxer')} icon="users">
              <Ring unit="boxer" center={report.boxers} label="boxers" parts={genders.map((g) => ({ ...g, always: g.name !== 'Not set' }))} />
            </Section>

            {report.ages.length > 0 && (
              <Section title="Boxers in each age group" subtitle={count(report.boxers, 'boxer')} icon="events">
                <Bars rows={report.ages} unit="boxer" total={report.boxers} />
              </Section>
            )}

            {weighIn && (
              <Section title="Weigh-in" subtitle={`${weighIn.weighed} of ${count(weighIn.total, 'boxer')} weighed`} icon="scale">
                <Ring
                  unit="boxer"
                  center={`${weighIn.pct}%`}
                  label="weighed"
                  parts={[
                    { name: 'Within limit', value: weighIn.within, color: GREEN, always: true },
                    { name: 'Outside limit', value: weighIn.outside, color: AMBER, always: true },
                    { name: 'Weight recorded', value: weighIn.recorded, color: BLUE },
                    { name: 'Not weighed', value: weighIn.pending, color: REST, always: true },
                  ]}
                />
                {weighIn.outsideList.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <p className="text-xs font-bold text-slate-800">Outside the limit</p>
                    <ul className="mt-1 divide-y divide-slate-100">
                      {weighIn.outsideList.map((r) => (
                        <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                          <span className="min-w-0">
                            <span className="block break-words font-bold text-slate-900">{r.name}</span>
                            <span className="block break-words text-slate-500">{r.club}</span>
                          </span>
                          <span className="shrink-0 font-bold text-amber-800">{r.gap || `${r.kg} kg`}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Section>
            )}

            <Section title="Wins by corner" subtitle={count(report.won.length, 'win')} icon="medal">
              {report.won.length ? (
                <Ring
                  unit="win"
                  center={report.won.length}
                  label={report.won.length === 1 ? 'win' : 'wins'}
                  parts={[
                    { name: 'Red corner', value: report.corners.red, color: RED, always: true },
                    { name: 'Blue corner', value: report.corners.blue, color: BLUE, always: true },
                  ]}
                />
              ) : waiting}
            </Section>

            {report.rounds.length > 0 && (
              <Section title="Round of each stoppage" subtitle="When bouts were stopped before the end" icon="clock">
                <Columns rows={report.rounds} unit="stoppage" />
              </Section>
            )}
          </div>
        </>
      )}

      <SharePdfModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        eventId={id}
        kind="report"
        title="Share event report PDF"
        placeholder="e.g. Please find the full report for this event."
        build={buildPdf}
      />
    </div>
  )
}

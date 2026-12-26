import { eventReport, share, shares } from './eventReport.js'
import { fmtLongDate } from './fightCardPdf.js'
import { TONES, createReport } from './pdfReport.js'
import { reportCharts } from './reportCharts.js'
import { endings, isDecision, isStoppage } from './resultsPdf.js'

// The event in figures and graphs, for people who want to study it. Single
// bouts are left to the results document.

const INK = [15, 23, 42]
const GREEN = [5, 150, 105]
const AMBER = [217, 119, 6]
const BRAND = [249, 155, 28]
const BLUE = [37, 99, 235]
const RED = [220, 38, 38]
const GRAY = [100, 116, 139]
const REST = [203, 213, 225]

const MOST_CLUBS = 24 // rows of the club and weight class grid
const MOST_CLASSES = 18

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// Ring parts with their percentages; the optional ones only when not empty.
const ring = (parts, optional = []) => {
  const all = [...parts, ...optional.filter((p) => p.count)]
  const percents = shares(all.map((p) => p.count))
  return all.map((p, i) => ({ ...p, percent: percents[i] }))
}

// The highest of a list, or how many share that place.
const top = (list, valueOf, nameOf, many) => {
  const most = Math.max(...list.map(valueOf))
  const first = list.filter((x) => valueOf(x) === most)
  return { most, level: first.length > 1, item: first[0], name: first.length > 1 ? `${first.length} ${many} level` : nameOf(first[0]) }
}

function keyFigures(r) {
  const { totals, weighIn, judged } = r
  const votes = judged.Unanimous + judged.Majority + judged.Split
  const inLimits = weighIn ? weighIn.within + weighIn.outside : 0
  const figure = (label, n, total, detail) => ({ label, value: `${share(n, total)}%`, pct: (n / total) * 100, detail })
  return [
    totals.total && figure('Bouts decided', totals.decided, totals.total, `${totals.decided} of ${count(totals.total, 'bout')}`),
    r.won.length && figure('Won by stoppage', totals.stoppages, r.won.length, `${totals.stoppages} of ${count(r.won.length, 'win')}`),
    votes && figure('Judges all agreed', judged.Unanimous, votes, `${judged.Unanimous} of ${count(votes, 'decision')}`),
    inLimits && figure('Within weight limit', weighIn.within, inLimits, `${weighIn.within} of ${inLimits} weighed`),
    r.men + r.women && figure('Women', r.women, r.boxers, `${r.women} of ${count(r.boxers, 'boxer')}`),
    totals.walkovers && figure('Walkovers', totals.walkovers, r.won.length, `${totals.walkovers} of ${count(r.won.length, 'win')}`),
  ].filter(Boolean).slice(0, 4)
}

function standOuts(r) {
  const { totals, corners } = r
  const out = []
  const add = (label, value, detail) => out.push({ label, value, detail })
  const each = (t, text) => (t.level ? `${text} each` : text)

  const ranked = r.clubs.filter((c) => c.rank)
  if (ranked.length) {
    const first = ranked.filter((c) => c.rank === 1)
    const [best] = first
    add('Leading club', first.length > 1 ? `${first.length} clubs level` : best.name, each({ level: first.length > 1 }, `${count(best.wins, 'win')}, ${count(best.losses, 'loss', 'losses')}`))
  }
  const teams = r.clubs.filter((c) => c.boxers)
  if (teams.length) {
    const t = top(teams, (c) => c.boxers, (c) => c.name, 'clubs')
    add('Largest team', t.name, each(t, count(t.most, 'boxer')))
  }
  const classes = r.classes.filter((c) => c.label !== 'Not set')
  if (classes.length) {
    const t = top(classes, (c) => c.value, (c) => c.label, 'classes')
    add('Busiest weight class', t.name, each(t, [!t.level && t.item.range, count(t.most, 'boxer')].filter(Boolean).join(', ')))
  }
  if (r.methods.length) {
    const t = top(r.methods, (m) => m.value, (m) => m.label, 'results')
    add('Most common result', t.name, each(t, `${t.most} of ${count(totals.decided, 'bout')}`))
  }
  if (r.won.length) {
    const { red, blue } = corners
    add('Stronger corner', red === blue ? 'Even' : red > blue ? 'Red corner' : 'Blue corner', `${Math.max(red, blue)} of ${count(r.won.length, 'win')}${red === blue ? ' each' : ''}`)
  }
  const stopped = r.rounds.reduce((n, x) => n + x.value, 0)
  if (stopped) {
    const t = top(r.rounds, (x) => x.value, (x) => x.label, 'rounds')
    add('Most stoppages', t.name, each(t, `${t.most} of ${count(stopped, 'stoppage')}`))
  }
  return out
}

// Boxers of each club in each weight class. The smallest clubs and classes
// share one line when there are too many to read.
function clubGrid(r) {
  const teams = [
    ...[...r.clubs].filter((c) => c.boxers).sort((a, b) => b.boxers - a.boxers || a.name.localeCompare(b.name)).map((c) => ({ label: c.name, keys: [c.key] })),
    ...(r.withoutClub ? [{ label: 'Without a club', keys: [''] }] : []),
  ]
  const kept = teams.length > MOST_CLUBS ? teams.slice(0, MOST_CLUBS - 1) : teams
  const small = teams.slice(kept.length)
  if (small.length) kept.push({ label: `${small.length} smaller clubs`, keys: small.flatMap((t) => t.keys) })

  const shown = r.classes.length > MOST_CLASSES ? new Set([...r.classes].sort((a, b) => b.value - a.value).slice(0, MOST_CLASSES - 1)) : new Set(r.classes)
  const others = r.classes.filter((c) => !shown.has(c))
  const columns = [
    ...r.classes.filter((c) => shown.has(c)).map((c) => ({ label: c.label, sub: c.range, from: [c] })),
    ...(others.length ? [{ label: `${others.length} other classes`, sub: '', from: others }] : []),
  ]
  for (const c of columns) {
    const [all, men, women] = ['value', 'men', 'women'].map((k) => c.from.reduce((n, x) => n + x[k], 0))
    c.parts = [men, women, all - men - women]
  }
  const rows = kept.map((t) => {
    const values = columns.map((c) => c.from.reduce((n, x) => n + t.keys.reduce((m, k) => m + (x.clubs[k] || 0), 0), 0))
    return { label: t.label, values, total: values.reduce((n, v) => n + v, 0) }
  })
  return { columns, rows }
}

export async function buildEventReportPdf({ event, registrations, bouts }) {
  const r = eventReport({ event, registrations, bouts })
  const { totals } = r

  const report = await createReport({
    event,
    label: 'Event report',
    status: !totals.total
      ? { text: 'No bouts yet', tone: TONES.slate }
      : totals.pending
        ? { text: `${count(totals.pending, 'bout')} still to box`, tone: TONES.amber }
        : { text: 'Final', tone: TONES.green },
    facts: [
      ['Date', fmtLongDate(event?.eventDate)],
      ['Venue', [event?.venue, event?.location].filter(Boolean).join(', ')],
      ['Boxers', String(r.boxers)],
      ['Clubs', String(r.clubs.length)],
      ['Bouts', String(totals.total)],
    ].filter(([, value]) => value),
  })
  const charts = reportCharts(report.canvas)

  // ---------- Summary ----------
  const figures = keyFigures(r)
  if (figures.length) charts.tiles(figures)
  const notable = standOuts(r)
  if (notable.length) charts.findings('What stands out', notable)

  // ---------- Clubs ----------
  const ranked = r.clubs.filter((c) => c.rank)
  if (ranked.length) charts.winLoss('Club performance', 'Win rate: share of bouts won', ranked)

  // ---------- Boxers ----------
  const one = (label, value) => ({ label, parts: [{ value, color: BLUE }] })
  const men = { name: 'Men', count: r.men, color: BLUE }
  const women = { name: 'Women', count: r.women, color: AMBER }
  const unset = { name: 'Not set', count: r.boxers - r.men - r.women, color: REST }
  if (r.classes.length) {
    const { columns, rows } = clubGrid(r)
    charts.heatmap('Weight classes and clubs', 'Boxers in each weight class, from each club', [men, women, unset], columns, rows)
  }
  const boxerPanels = [
    r.men + r.women && {
      heading: 'Men and women',
      center: r.boxers,
      centerNote: r.boxers === 1 ? 'boxer' : 'boxers',
      ring: ring([men, women], [unset]),
    },
    r.weighIn?.total && {
      heading: 'Weigh-in',
      center: `${r.weighIn.pct}%`,
      centerNote: 'weighed',
      ring: ring(
        [
          { name: 'Within limit', count: r.weighIn.within, color: GREEN },
          { name: 'Outside limit', count: r.weighIn.outside, color: AMBER },
          { name: 'Not weighed', count: r.weighIn.pending, color: REST },
        ],
        [{ name: 'Recorded', count: r.weighIn.recorded, color: BLUE }]
      ),
    },
    r.ages.length && { heading: 'Age groups', rows: r.ages.map((a) => one(a.label, a.value)) },
  ].filter(Boolean)
  if (boxerPanels.length) charts.panels('Boxers', count(r.boxers, 'boxer'), boxerPanels)

  // ---------- Bouts ----------
  if (totals.decided) {
    const kinds = [
      { name: 'Decision', color: INK, is: (x) => x.state === 'won' && isDecision(x) },
      { name: 'Stoppage', color: BRAND, is: (x) => x.state === 'won' && isStoppage(x) },
    ]
    const other = { name: 'Other', color: REST }
    const byClass = r.classes.filter((c) => c.bouts.length).map((c) => {
      const parts = kinds.map((k) => ({ value: c.bouts.filter(k.is).length, color: k.color }))
      const rest = c.bouts.length - parts.reduce((n, p) => n + p.value, 0)
      return { label: c.label, sub: c.range, parts: [...parts, { value: rest, color: other.color }] }
    })
    const used = [...kinds, other].filter((_, i) => byClass.some((c) => c.parts[i].value))
    const votes = Object.entries(r.judged)
    const voted = votes.reduce((n, [, v]) => n + v, 0)
    const stopped = r.rounds.reduce((n, x) => n + x.value, 0)
    const ended = endings(r.rows).parts.filter((p) => p.count && p.name !== 'Still to box')
    const between = (from, to) => r.margins.filter((m) => m > from && m <= to).length

    charts.panels('Bouts', `${totals.decided} of ${count(totals.total, 'bout')} decided`, [
      {
        heading: 'How the bouts ended',
        center: totals.decided,
        centerNote: 'decided',
        ring: ring(ended),
      },
      // Only when it says more than the ring.
      r.methods.length > ended.length && { heading: 'Kinds of result', rows: r.methods.map((m) => one(m.label, m.value)) },
      byClass.length && { heading: 'Results by weight class', legend: used, rows: byClass },
      r.won.length && {
        heading: 'Wins by corner',
        center: r.won.length,
        centerNote: r.won.length === 1 ? 'win' : 'wins',
        ring: ring([
          { name: 'Red corner', count: r.corners.red, color: RED },
          { name: 'Blue corner', count: r.corners.blue, color: BLUE },
        ]),
      },
      voted && {
        heading: 'How the judges voted',
        center: voted,
        centerNote: voted === 1 ? 'decision' : 'decisions',
        ring: ring(votes.map(([name, n], i) => ({ name, count: n, color: [GREEN, GRAY, AMBER][i] }))),
      },
      r.margins.length && {
        heading: 'How close it was',
        note: 'Average points between boxers',
        columns: [
          { label: '1 or less', value: between(-Infinity, 1) },
          { label: '1 to 2', value: between(1, 2) },
          { label: '2 to 3', value: between(2, 3) },
          { label: 'Over 3', value: between(3, Infinity) },
        ],
      },
      stopped && {
        heading: 'When bouts were stopped',
        note: count(stopped, 'stoppage'),
        columns: r.rounds.map((x) => ({ label: r.rounds.length > 4 ? x.label.replace('Round ', 'R') : x.label, value: x.value })),
      },
    ].filter(Boolean))
  }

  return report.finish('event-report')
}

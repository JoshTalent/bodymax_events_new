import { eventReport, shares } from './eventReport.js'
import { fmtLongDate } from './fightCardPdf.js'
import { TONES, createReport } from './pdfReport.js'
import { boutTable, clubTable, endings, resultsNote } from './resultsPdf.js'

// The whole event on paper: how it ended, club standings, the boxers, the
// weigh-in and every result.

const GREEN = [5, 150, 105]
const AMBER = [217, 119, 6]
const BLUE = [37, 99, 235]
const RED = [220, 38, 38]
const REST = [203, 213, 225]

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

// Ring parts with their percentages; the optional ones only when not empty.
const ring = (parts, optional = []) => {
  const all = [...parts, ...optional.filter((p) => p.count)]
  const percents = shares(all.map((p) => p.count))
  return all.map((p, i) => ({ ...p, percent: percents[i] }))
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
    summary: endings(r.rows),
  })

  if (r.clubs.some((c) => c.rank)) report.table(clubTable(r.clubs))

  const boxers = count(r.boxers, 'boxer')
  const one = (label, value) => ({ label, parts: [{ value, color: BLUE }] })
  const stoppages = r.rounds.reduce((n, x) => n + x.value, 0)
  const men = { name: 'Men', count: r.men, color: BLUE }
  const women = { name: 'Women', count: r.women, color: AMBER }

  report.panels('Event in graphs', [
    r.clubs.length && {
      heading: 'Boxers from each club',
      note: boxers,
      rows: [...r.clubs].sort((a, b) => b.boxers - a.boxers).filter((c) => c.boxers).map((c) => one(c.name, c.boxers)),
    },
    r.classes.length && {
      heading: 'Weight classes',
      note: boxers,
      legend: [men, women].filter((g) => g.count),
      rows: r.classes.map((c) => ({
        label: c.label,
        sub: c.range,
        parts: [
          { value: c.men, color: BLUE },
          { value: c.women, color: AMBER },
          { value: c.value - c.men - c.women, color: REST },
        ],
      })),
    },
    r.men + r.women && {
      heading: 'Men and women',
      center: r.boxers,
      centerNote: r.boxers === 1 ? 'boxer' : 'boxers',
      ring: ring([men, women], [{ name: 'Not set', count: r.boxers - r.men - r.women, color: REST }]),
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
    r.ages.length && { heading: 'Age groups', note: boxers, rows: r.ages.map((a) => one(a.label, a.value)) },
    r.methods.length && { heading: 'Kinds of result', note: count(totals.decided, 'bout'), rows: r.methods.map((m) => one(m.label, m.value)) },
    r.won.length && {
      heading: 'Wins by corner',
      center: r.won.length,
      centerNote: r.won.length === 1 ? 'win' : 'wins',
      ring: ring([
        { name: 'Red corner', count: r.corners.red, color: RED },
        { name: 'Blue corner', count: r.corners.blue, color: BLUE },
      ]),
    },
    r.rounds.length && { heading: 'Round of each stoppage', note: count(stoppages, 'stoppage'), rows: r.rounds.map((x) => one(x.label, x.value)) },
  ].filter(Boolean))

  if (r.won.length) {
    report.table(boutTable(r.won, 'Results', TONES.green))
    report.footnote(resultsNote(r.won))
  }
  if (r.noWinner.length) report.table(boutTable(r.noWinner, 'No winner', TONES.amber))
  if (totals.decided && !totals.pending) report.signatures('Confirmed by', ['Chief official', 'Event organiser'])

  return report.finish('event-report')
}

import { eventReport } from './eventReport.js'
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

  const fought = r.clubs.some((c) => c.rank)
  if (r.clubs.length && fought) report.table(clubTable(r.clubs))
  if (r.clubs.length) {
    report.bars({
      heading: 'Boxers from each club',
      note: count(r.boxers, 'boxer'),
      rows: [...r.clubs].sort((a, b) => b.boxers - a.boxers).filter((c) => c.boxers).map((c) => ({ label: c.name, parts: [{ value: c.boxers, color: BLUE }] })),
    })
  }

  if (r.classes.length) {
    report.bars({
      heading: 'Boxers in each weight class',
      note: count(r.boxers, 'boxer'),
      legend: [r.men && { name: 'Men', color: BLUE }, r.women && { name: 'Women', color: AMBER }].filter(Boolean),
      rows: r.classes.map((c) => ({
        label: c.label,
        sub: c.range,
        parts: [
          { value: c.men, color: BLUE },
          { value: c.women, color: AMBER },
          { value: c.value - c.men - c.women, color: REST },
        ],
      })),
    })
  }
  if (r.men + r.women) {
    report.segments({
      heading: 'Men and women',
      note: count(r.boxers, 'boxer'),
      parts: [
        { name: 'Men', count: r.men, color: BLUE },
        { name: 'Women', count: r.women, color: AMBER },
      ],
    })
  }
  if (r.ages.length) {
    report.bars({ heading: 'Boxers in each age group', note: count(r.boxers, 'boxer'), rows: r.ages.map((a) => ({ label: a.label, parts: [{ value: a.value, color: BLUE }] })) })
  }

  if (r.weighIn?.total) {
    report.segments({
      heading: 'Weigh-in',
      note: `${r.weighIn.weighed} of ${count(r.weighIn.total, 'boxer')} weighed`,
      parts: [
        { name: 'Within limit', count: r.weighIn.within, color: GREEN },
        { name: 'Outside limit', count: r.weighIn.outside, color: AMBER },
        { name: 'Recorded', count: r.weighIn.recorded, color: BLUE },
        { name: 'Not weighed', count: r.weighIn.pending, color: REST },
      ],
    })
  }

  if (r.won.length) {
    report.segments({
      heading: 'Wins by corner',
      note: count(r.won.length, 'win'),
      parts: [
        { name: 'Red corner', count: r.corners.red, color: RED },
        { name: 'Blue corner', count: r.corners.blue, color: BLUE },
      ],
    })
  }
  if (r.rounds.length) {
    const stoppages = r.rounds.reduce((n, x) => n + x.value, 0)
    report.bars({ heading: 'Round of each stoppage', note: count(stoppages, 'stoppage'), rows: r.rounds.map((x) => ({ label: x.label, parts: [{ value: x.value, color: BLUE }] })) })
  }

  if (r.won.length) {
    report.table(boutTable(r.won, 'Results', TONES.green))
    report.footnote(resultsNote(r.won))
  }
  if (r.noWinner.length) report.table(boutTable(r.noWinner, 'No winner', TONES.amber))
  if (totals.decided && !totals.pending) report.signatures('Confirmed by', ['Chief official', 'Event organiser'])

  return report.finish('event-report')
}

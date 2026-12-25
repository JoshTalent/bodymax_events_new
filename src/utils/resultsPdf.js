import { TONES, createReport } from './pdfReport.js'
import { clubStandings, resultRows, resultTotals } from './results.js'

// The official results report. Winners and losers have their own columns, so
// every name is written once and nobody has to work out who won.

const INK = [15, 23, 42]
const SLATE = [51, 65, 85]
const GRAY = [100, 116, 139]
const ORANGE = [196, 106, 6]
const GREEN_TINT = [240, 253, 246]

const MEANINGS = {
  KO: 'knockout',
  TKO: 'technical knockout',
  RSC: 'referee stopped contest',
  RTD: 'retired',
  DQ: 'disqualification',
  WO: 'walkover',
}

const bouts = (n) => `${n} bout${n === 1 ? '' : 's'}`
const number = (n) => ({ lines: [{ text: String(n), size: 13, style: 'bold', color: INK }] })
const boxer = (c, quiet = false) => ({ boxer: c, quiet })
const weight = (r) => ({
  lines: [
    { text: r.className || 'Not set', size: 10, style: 'bold', color: SLATE },
    { text: r.classRange, size: 10, style: 'bold', color: ORANGE },
    r.title && { text: r.title, size: 8.5, style: 'bold', color: TONES.amber.text },
  ],
})
const outcome = (r, tone) => ({
  lines: [
    { text: r.method, size: 10.5, style: 'bold', color: tone.text, pill: tone.soft },
    r.round && { text: `Round ${r.round}`, size: 9.5, color: SLATE },
    r.scores.length > 0 && { text: r.scores.map((s) => s.score).join('   '), size: 9.5, color: SLATE },
    r.knockdowns && { text: `Knockdowns ${r.knockdowns}`, size: 9, color: GRAY },
    r.titleChanged && { text: 'New champion', size: 9, style: 'bold', color: TONES.amber.text },
  ],
})

export async function buildResultsPdf({ event, bouts: card }) {
  const { rows } = resultRows(card, event?.eventType === 'professional')
  const totals = resultTotals(rows)
  const of = (state) => rows.filter((r) => r.state === state)
  const [won, noWinner, pending, byes] = ['won', 'nowinner', 'pending', 'bye'].map(of)

  const report = await createReport({
    event,
    label: 'Official results',
    progress: totals.pct,
    figures: [
      ['Bouts decided', `${totals.decided} / ${totals.total}`, [110, 231, 183]],
      ['Stoppages', String(totals.stoppages)],
      ['Walkovers', String(totals.walkovers)],
      ['Still to box', String(totals.pending), totals.pending ? [252, 211, 77] : undefined],
    ],
  })

  const no = { title: 'Bout', width: 14, align: 'center' }
  const weightColumn = { title: 'Weight', width: 33, align: 'center' }

  if (won.length) {
    report.table({
      heading: 'Results',
      note: bouts(won.length),
      columns: [no, { title: 'Winner', width: 58, tint: GREEN_TINT }, { title: 'Result', width: 35, align: 'center' }, { title: 'Loser', width: 54 }, weightColumn],
      rows: won.map((r) => [number(r.number), boxer(r.winner), outcome(r, TONES.green), boxer(r.loser, true), weight(r)]),
    })
    const used = [...new Set(won.map((r) => r.method.toUpperCase()))].filter((m) => MEANINGS[m])
    report.footnote(['Red and blue tiles show each boxer\'s corner.', ...used.map((m) => `${m}: ${MEANINGS[m]}.`)].join('  '))
  }

  // Draws and no contests: nobody belongs under Winner or Loser.
  const corners = (width) => [{ title: 'Red corner', width }, { title: 'Blue corner', width }]
  if (noWinner.length) {
    const [red, blue] = corners(56)
    report.table({
      heading: 'No winner',
      note: bouts(noWinner.length),
      columns: [no, red, { title: 'Result', width: 35, align: 'center' }, blue, weightColumn],
      rows: noWinner.map((r) => [number(r.number), boxer(r.red), outcome(r, TONES.amber), boxer(r.blue), weight(r)]),
    })
  }

  if (pending.length) {
    const [red, blue] = corners(68)
    report.table({
      heading: 'Still to box',
      note: bouts(pending.length),
      columns: [no, red, { title: '', width: 11, align: 'center' }, blue, weightColumn],
      rows: pending.map((r) => [number(r.number), boxer(r.red), { lines: [{ text: 'vs', size: 9.5, color: GRAY }] }, boxer(r.blue), weight(r)]),
    })
  }

  if (byes.length) {
    report.table({
      heading: 'Byes',
      note: 'No opponent in this draw',
      columns: [no, { title: 'Boxer', width: 147 }, weightColumn],
      rows: byes.map((r) => [number(r.number), boxer(r.red || r.blue), weight(r)]),
    })
  }

  const clubs = clubStandings(rows)
  if (clubs.length > 1) {
    const count = (n, color) => ({ lines: [{ text: String(n), size: 11.5, style: 'bold', color }] })
    report.table({
      heading: 'Club standings',
      note: 'Share of bouts won',
      rowHeight: 11,
      columns: [
        { title: 'Rank', width: 14, align: 'center' },
        { title: 'Club', width: 82 },
        { title: 'Won', width: 20, align: 'center' },
        { title: 'Lost', width: 20, align: 'center' },
        { title: '', width: 58 },
      ],
      rows: clubs.map((c, i) => [
        number(i + 1),
        { lines: [{ text: c.name, size: 11, style: 'bold', color: INK }] },
        count(c.wins, TONES.green.text),
        count(c.losses, GRAY),
        { bar: c.wins / (c.wins + c.losses) },
      ]),
    })
  }

  return report.finish('results')
}

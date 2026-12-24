import { GRAY, INK, LIGHT, ORANGE, SLATE, cell, createSheet } from './pdfSheet.js'
import { clubStandings, resultRows, resultTotals } from './results.js'

// The official results sheet. Winners and losers have their own columns, so
// every name is written once and nobody has to work out who won.

const GREEN = [4, 120, 87]
const GREEN_SOFT = [236, 253, 245]
const AMBER = [180, 83, 9]
const RED = [220, 38, 38]
const BLUE = [37, 99, 235]

export async function buildResultsPdf({ event, bouts }) {
  const { rows } = resultRows(bouts, event?.eventType === 'professional')
  const totals = resultTotals(rows)
  const won = rows.filter((r) => r.state === 'won')
  const noWinner = rows.filter((r) => r.state === 'nowinner')
  const pending = rows.filter((r) => r.state === 'pending')
  const byes = rows.filter((r) => r.state === 'bye')
  const sheet = await createSheet({ event, label: 'Official results' })

  const boxer = (c, { color = INK, styles } = {}) =>
    cell(
      [
        { text: c.name, size: 11.5, style: 'bold', color },
        { text: c.club, size: 9.5, color: ORANGE },
      ],
      { bar: c.corner === 'red' ? RED : BLUE, styles }
    )
  const weight = (r) =>
    cell([
      { text: r.className || '—', size: 9.5, style: 'bold', color: SLATE },
      { text: r.classRange, size: 9.5, style: 'bold', color: ORANGE },
      r.title && { text: r.title, size: 8, style: 'bold', color: AMBER },
    ], { align: 'center' })
  const outcome = (r, color) =>
    cell([
      { text: r.method, size: 10.5, style: 'bold', color },
      r.round && { text: `Round ${r.round}`, size: 9, color: GRAY },
      r.scores.length > 0 && { text: r.scores.map((s) => s.score).join('  '), size: 9, color: SLATE },
      r.knockdowns && { text: `Knockdowns ${r.knockdowns}`, size: 8.5, color: GRAY },
      r.titleChanged && { text: 'New champion', size: 8.5, style: 'bold', color: AMBER },
    ], { align: 'center' })
  const left = (content, fillColor) => ({ content, styles: { halign: 'left', ...(fillColor ? { fillColor } : {}) } })
  const number = { 0: { halign: 'center', fontStyle: 'bold', textColor: SLATE } }

  sheet.stats([
    ['Bouts decided', `${totals.decided} / ${totals.total}`, GREEN],
    ['Stoppages', String(totals.stoppages)],
    ['Walkovers', String(totals.walkovers)],
    ['Still to box', String(totals.pending), totals.pending ? AMBER : INK],
  ])

  if (won.length) {
    sheet.section('Results', 'The strip beside each name shows the red or blue corner.')
    sheet.table({
      head: ['#', left('WINNER', GREEN), 'RESULT', left('LOSER'), 'WEIGHT'],
      widths: [11, 62, 35, 58, 30],
      columnStyles: number,
      body: won.map((r) => [
        String(r.number),
        boxer(r.winner, { styles: { fillColor: GREEN_SOFT } }),
        outcome(r, GREEN),
        boxer(r.loser, { color: GRAY }),
        weight(r),
      ]),
    })
  }

  // Draws and no contests: nobody belongs under WINNER or LOSER.
  if (noWinner.length) {
    sheet.section('No winner')
    sheet.table({
      head: ['#', left('RED CORNER', RED), 'RESULT', left('BLUE CORNER', BLUE), 'WEIGHT'],
      widths: [11, 60, 35, 60, 30],
      columnStyles: number,
      body: noWinner.map((r) => [String(r.number), boxer(r.red), outcome(r, AMBER), boxer(r.blue), weight(r)]),
    })
  }

  if (pending.length) {
    sheet.section('Still to box')
    sheet.table({
      head: ['#', left('RED CORNER', RED), 'VS', left('BLUE CORNER', BLUE), 'WEIGHT'],
      widths: [11, 72, 11, 72, 30],
      columnStyles: { ...number, 2: { halign: 'center', fontSize: 8.5, fontStyle: 'bold', textColor: LIGHT } },
      body: pending.map((r) => [String(r.number), boxer(r.red), 'vs', boxer(r.blue), weight(r)]),
    })
  }

  if (byes.length) {
    sheet.section('Byes', 'No opponent in this draw.')
    sheet.table({
      head: ['#', left('BOXER'), 'WEIGHT'],
      widths: [11, 155, 30],
      columnStyles: number,
      body: byes.map((r) => [String(r.number), boxer(r.red || r.blue), weight(r)]),
    })
  }

  const clubs = clubStandings(rows)
  if (clubs.length > 1) {
    sheet.section('Club standings')
    sheet.table({
      head: ['#', left('CLUB'), 'WON', 'LOST'],
      widths: [11, 125, 30, 30],
      columnStyles: {
        ...number,
        1: { fontStyle: 'bold' },
        2: { halign: 'center', fontStyle: 'bold', textColor: GREEN },
        3: { halign: 'center', textColor: GRAY },
      },
      body: clubs.map((c, i) => [String(i + 1), c.name, String(c.wins), String(c.losses)]),
    })
  }

  return sheet.finish('results')
}

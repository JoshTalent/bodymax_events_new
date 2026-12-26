import { fmtLongDate } from './fightCardPdf.js'
import { TONES, createReport } from './pdfReport.js'
import { clubStandings, resultRows, resultTotals } from './results.js'

// The official results report. Each bout is one block with the winner on top
// and each judge in a column, so every name is written once and each boxer's
// points sit beside their name.

const INK = [15, 23, 42]
const SLATE = [51, 65, 85]
const GRAY = [100, 116, 139]
const ORANGE = [196, 106, 6]
const BRAND = [249, 155, 28]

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
// "Unanimous Decision" is too wide for its column: "Decision" goes below.
const outcome = (r, tone) => {
  const kind = r.method.match(/^(\w+) decision$/i)?.[1]
  const votes = kind ? r.verdict.replace('Judges', 'Decision') || 'Decision' : r.verdict
  return {
    lines: [
      { text: kind || r.method, size: 11.5, style: 'bold', color: tone.text },
      r.round && { text: `Round ${r.round}`, size: 9.5, color: SLATE },
      votes && { text: votes, size: 9.5, style: 'bold', color: SLATE },
      r.knockdowns && { text: `Knockdowns ${r.knockdowns}`, size: 9, color: GRAY },
      r.titleChanged && { text: 'New champion', size: 9, style: 'bold', color: TONES.amber.text },
    ],
  }
}

const isDecision = (r) => /decision/i.test(r.method)
const isStoppage = (r) => /^(KO|TKO|RSC|RTD)$/i.test(r.method)

// Both boxers of a bout and a column for each judge.
export function boutTable(rows, heading, tone) {
  const judges = Math.max(...rows.map((r) => r.scores.length))
  const judgeW = judges > 5 ? 7 : 8.5
  const [noW, resultW, weightW] = [13, 34, 32]
  return {
    heading,
    note: bouts(rows.length),
    columns: [
      { title: 'Bout', width: noW, align: 'center' },
      { title: 'Boxer and club', width: 194 - noW - resultW - weightW - judges * judgeW },
      ...Array.from({ length: judges }, (_, i) => ({ title: `J${i + 1}`, width: judgeW, align: 'center' })),
      { title: 'Result', width: resultW, align: 'center' },
      { title: 'Weight', width: weightW, align: 'center' },
    ],
    rows: rows.map((r) => {
      const won = r.state === 'won'
      const pair = won ? [{ ...r.winner, won }, { ...r.loser, quiet: true }] : [r.red, r.blue]
      return [
        number(r.number),
        { pair },
        ...Array.from({ length: judges }, (_, i) => {
          const s = r.scores[i]
          return {
            marks: s ? s.pair.map((n, k) => ({ text: n + (s.level && s.choice === k ? '*' : ''), best: n > s.pair[1 - k] || (s.level && s.choice === k) })) : [],
          }
        }),
        outcome(r, tone),
        weight(r),
      ]
    }),
  }
}

// Named judges are listed once, when the same panel scored every bout.
function panelLine(rows) {
  const panels = rows.filter((r) => r.scores.length).map((r) => r.scores.map((s) => s.judge))
  if (!panels.length) return ''
  const longest = panels.reduce((a, b) => (b.length > a.length ? b : a))
  const same = panels.every((p) => p.every((name, i) => name === longest[i]))
  const named = longest.some((name, i) => name !== `Judge ${i + 1}` && name !== 'Judge')
  return same && named ? `Judges: ${longest.map((name, i) => `J${i + 1} ${name}`).join(', ')}.` : 'J1, J2, J3: points from each judge.'
}

export function resultsNote(won) {
  const used = [...new Set(won.map((r) => r.method.toUpperCase()))].filter((m) => MEANINGS[m])
  return [
    'Red and blue circles show each boxer\'s corner.',
    panelLine(won),
    won.some((r) => r.scores.some((s) => s.level)) && '* Level on points, this boxer was that judge\'s choice.',
    ...used.map((m) => `${m}: ${MEANINGS[m]}.`),
  ].filter(Boolean).join('  ')
}

// One bar split by how the bouts ended.
export function endings(rows) {
  const totals = resultTotals(rows)
  const won = rows.filter((r) => r.state === 'won')
  const part = (one, many, count, color) => ({ name: count === 1 ? one : many, count, color })
  const endedBy = (fn) => won.filter(fn).length
  return {
    heading: 'How the bouts ended',
    note: `${totals.decided} of ${bouts(totals.total)} decided`,
    parts: [
      part('Decision', 'Decisions', endedBy(isDecision), INK),
      part('Stoppage', 'Stoppages', endedBy(isStoppage), BRAND),
      part('Walkover', 'Walkovers', totals.walkovers, GRAY),
      part('Other', 'Other', endedBy((r) => !isDecision(r) && !isStoppage(r) && !/walkover/i.test(r.method)), [20, 148, 136]),
      part('No winner', 'No winner', rows.filter((r) => r.state === 'nowinner').length, TONES.amber.text),
      part('Still to box', 'Still to box', totals.pending, [203, 213, 225]),
    ],
  }
}

// Club standings; with the number of boxers when the clubs carry it.
export function clubTable(clubs) {
  const count = (n, color) => ({ lines: [{ text: String(n), size: 11.5, style: 'bold', color }] })
  const withBoxers = clubs.some((c) => c.boxers !== undefined)
  return {
    heading: 'Club standings',
    note: 'Win rate: share of bouts won',
    rowHeight: 11,
    columns: [
      { title: 'Rank', width: 13, align: 'center' },
      { title: 'Club', width: withBoxers ? 68 : 78 },
      withBoxers && { title: 'Boxers', width: 17, align: 'center' },
      { title: 'Bouts', width: 17, align: 'center' },
      { title: 'Won', width: 17, align: 'center' },
      { title: 'Lost', width: 17, align: 'center' },
      { title: 'Win rate', width: withBoxers ? 45 : 52 },
    ].filter(Boolean),
    rows: clubs.map((c) => {
      const fought = c.wins + c.losses
      return [
        // Clubs with the same record share a rank.
        number(fought ? clubs.findIndex((o) => o.wins === c.wins && o.losses === c.losses) + 1 : '-'),
        { lines: [{ text: c.name, size: 11, style: 'bold', color: INK }] },
        withBoxers && count(c.boxers, SLATE),
        count(fought, SLATE),
        count(c.wins, TONES.green.text),
        count(c.losses, GRAY),
        fought ? { bar: c.wins / fought } : { lines: [{ text: 'No bout decided', size: 9.5, color: GRAY }] },
      ].filter(Boolean)
    }),
  }
}

export async function buildResultsPdf({ event, bouts: card }) {
  const { rows } = resultRows(card, event?.eventType === 'professional')
  const totals = resultTotals(rows)
  const of = (state) => rows.filter((r) => r.state === state)
  const [won, noWinner, pending, byes] = ['won', 'nowinner', 'pending', 'bye'].map(of)

  const report = await createReport({
    event,
    label: totals.pending ? 'Provisional results' : 'Official results',
    status: totals.pending
      ? { text: `${bouts(totals.pending)} still to box`, tone: TONES.amber }
      : { text: 'Final', tone: TONES.green },
    facts: [
      ['Date', fmtLongDate(event?.eventDate)],
      ['Venue', event?.venue],
      ['Location', event?.location],
      ['Competition', event?.eventType === 'professional' ? 'Professional boxing' : 'Amateur boxing'],
    ].filter(([, value]) => value),
    summary: endings(rows),
  })

  const no = { title: 'Bout', width: 13, align: 'center' }
  const weightColumn = { title: 'Weight', width: 32, align: 'center' }

  if (won.length) {
    report.table(boutTable(won, 'Results', TONES.green))
    report.footnote(resultsNote(won))
  }

  // Draws and no contests: red corner on top, and nobody marked as winner.
  if (noWinner.length) report.table(boutTable(noWinner, 'No winner', TONES.amber))

  if (pending.length) {
    const [red, blue] = ['Red corner', 'Blue corner'].map((title) => ({ title, width: 69 }))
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
      columns: [no, { title: 'Boxer', width: 149 }, weightColumn],
      rows: byes.map((r) => [number(r.number), boxer(r.red || r.blue), weight(r)]),
    })
  }

  const clubs = clubStandings(rows)
  if (clubs.length > 1) report.table(clubTable(clubs))

  if (totals.decided && !totals.pending) report.signatures('Confirmed by', ['Chief official', 'Event organiser'])

  return report.finish('results')
}

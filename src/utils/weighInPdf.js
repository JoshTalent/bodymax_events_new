import { GRAY, INK, LIGHT, ORANGE, SLATE, cell, createSheet } from './pdfSheet.js'
import { WEIGH_STATES, weighInRows, weighInTotals } from './weighIn.js'

// The official weigh-in sheet, in the same style as the amateur fight card.

const STATE_COLOR = { within: [4, 120, 87], outside: [190, 18, 60], recorded: [29, 78, 216], pending: LIGHT }
const DECISION = { eligible: 'Eligible', completed: 'Completed', not_eligible: 'Not eligible', withdrawn: 'Withdrawn' }

export async function buildWeighInPdf({ event, regs }) {
  // By weight class, lightest first; within a class, weighed boxers first.
  const rows = weighInRows(event, regs).sort(
    (a, b) =>
      a.classOrder - b.classOrder ||
      a.classLabel.localeCompare(b.classLabel) ||
      (a.kg === null) - (b.kg === null) ||
      a.name.localeCompare(b.name)
  )
  const totals = weighInTotals(rows)
  const sheet = await createSheet({ event, label: 'Official weigh-in' })

  sheet.stats([
    ['Weighed', `${totals.weighed} / ${totals.total}`],
    ['Within limit', String(totals.within), STATE_COLOR.within],
    ['Outside limit', String(totals.outside), totals.outside ? STATE_COLOR.outside : INK],
    ['Not weighed', String(totals.pending)],
  ])

  sheet.table({
    head: ['#', { content: 'BOXER', styles: { halign: 'left' } }, 'ENTERED IN', 'WEIGHT', 'RESULT'],
    widths: [11, 74, 40, 30, 41],
    columnStyles: { 0: { halign: 'center', fontStyle: 'bold', textColor: SLATE } },
    body: rows.map((r, i) => [
      String(i + 1),
      cell([
        { text: r.name, size: 11.5, style: 'bold', color: INK },
        { text: r.club, size: 9.5, color: ORANGE },
      ]),
      cell([
        { text: r.className || 'No class set', size: 10, style: 'bold', color: SLATE },
        { text: r.classRange, size: 9.5, style: 'bold', color: ORANGE },
      ], { align: 'center' }),
      cell([
        r.kg === null
          ? { text: '—', size: 11, color: LIGHT }
          : { text: `${r.kg} kg`, size: 13, style: 'bold', color: INK },
      ], { align: 'center' }),
      cell([
        { text: r.gap || WEIGH_STATES[r.state].label, size: 10, style: r.state === 'pending' ? 'normal' : 'bold', color: STATE_COLOR[r.state] },
        r.state !== 'pending' && { text: DECISION[r.reg.status] || '', size: 9, color: GRAY },
      ], { align: 'center' }),
    ]),
  })

  return sheet.finish('weigh-in')
}

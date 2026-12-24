import { drawLogoBadge, fitText, fmtLongDate, loadLogo } from './fightCardPdf.js'
import { WEIGH_STATES, weighInRows, weighInTotals } from './weighIn.js'

// The official weigh-in sheet, in the same style as the amateur fight card.
// Slim margins and large type, because most people open it on a phone.

const INK = [15, 23, 42]
const DARK = [30, 41, 59]
const SLATE = [51, 65, 85]
const GRAY = [100, 116, 139]
const LIGHT = [148, 163, 184]
const PALE = [203, 213, 225]
const WHITE = [255, 255, 255]
const ORANGE = [196, 106, 6]
const GOLD = [245, 158, 11]
const STATE_COLOR = { within: [4, 120, 87], outside: [190, 18, 60], recorded: [29, 78, 216], pending: LIGHT }
const DECISION = { eligible: 'Eligible', completed: 'Completed', not_eligible: 'Not eligible', withdrawn: 'Withdrawn' }

const M = 7
const PAD = 2.4

export async function buildWeighInPdf({ event, regs }) {
  const { jsPDF } = await import('jspdf')
  const { autoTable } = await import('jspdf-autotable')
  const [logo, mark] = await Promise.all([loadLogo('/logo.png'), loadLogo('/logo-mark.png')])

  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const contentW = pageW - M * 2

  // By weight class, lightest first; within a class, weighed boxers first.
  const rows = weighInRows(event, regs).sort(
    (a, b) =>
      a.classOrder - b.classOrder ||
      a.classLabel.localeCompare(b.classLabel) ||
      (a.kg === null) - (b.kg === null) ||
      a.name.localeCompare(b.name)
  )
  const totals = weighInTotals(rows)

  // jsPDF ignores letter spacing when centring, so measure and place by hand.
  const spaced = (text, y, space) => {
    doc.setCharSpace(space)
    doc.text(text, (pageW - doc.getTextWidth(text) - space * text.length) / 2, y)
    doc.setCharSpace(0)
  }
  const type = (size, style = 'normal', color = INK) => {
    doc.setFont('helvetica', style)
    doc.setFontSize(size)
    doc.setTextColor(...color)
  }

  // ---------- Masthead ----------
  type(20, 'bold')
  const title = doc.splitTextToSize(event?.name || 'Event', contentW - 10).slice(0, 2)
  const meta = [fmtLongDate(event?.eventDate), event?.venue, event?.location].filter(Boolean).join('   ·   ')
  const logoH = 16
  const labelY = logo ? 31 : 14
  const titleY = labelY + 10
  const metaY = titleY + (title.length - 1) * 8 + 7
  const bandH = metaY + (meta ? 6 : 0)

  doc.setFillColor(...INK)
  doc.rect(0, 0, pageW, bandH, 'F')
  doc.setFillColor(...GOLD)
  doc.rect(0, bandH - 1.2, pageW, 1.2, 'F')
  if (logo) {
    const w = logoH * logo.ratio
    doc.setFillColor(...WHITE)
    doc.roundedRect((pageW - w) / 2 - 4, 4.5, w + 8, logoH + 4, 2.4, 2.4, 'F')
    doc.addImage(logo.dataUrl, logo.format, (pageW - w) / 2, 6.5, w, logoH)
  }
  type(9, 'bold', GOLD)
  spaced('OFFICIAL WEIGH-IN', labelY, 2)
  type(20, 'bold', WHITE)
  title.forEach((line, i) => doc.text(line, pageW / 2, titleY + i * 8, { align: 'center' }))
  if (meta) {
    type(10.5, 'normal', PALE)
    doc.text(fitText(doc, meta, contentW - 8), pageW / 2, metaY, { align: 'center' })
  }

  // ---------- Totals ----------
  const stats = [
    ['Weighed', `${totals.weighed} / ${totals.total}`, INK],
    ['Within limit', String(totals.within), STATE_COLOR.within],
    ['Outside limit', String(totals.outside), totals.outside ? STATE_COLOR.outside : INK],
    ['Not weighed', String(totals.pending), INK],
  ]
  const gap = 3
  const boxW = (contentW - gap * 3) / 4
  const boxY = bandH + 5
  stats.forEach(([label, value, color], i) => {
    const x = M + i * (boxW + gap)
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(226, 232, 240)
    doc.setLineWidth(0.2)
    doc.roundedRect(x, boxY, boxW, 16, 2, 2, 'FD')
    type(8.5, 'bold', GRAY)
    doc.text(label, x + 3.5, boxY + 5.6)
    type(15, 'bold', color)
    doc.text(value, x + 3.5, boxY + 12.6)
  })

  // ---------- Table ----------
  // Two-line cells: `lines` are drawn by hand so each gets its own style.
  const cell = (lines, align = 'left') => {
    const used = lines.filter((l) => l?.text)
    return { content: used.map((l) => l.text).join('\n') || ' ', _lines: used, _align: align }
  }
  const body = rows.map((r, i) => [
    String(i + 1),
    cell([
      { text: r.name, size: 11.5, style: 'bold', color: INK },
      { text: r.club, size: 9.5, color: ORANGE },
    ]),
    cell([
      { text: r.className || 'No class set', size: 10, style: 'bold', color: SLATE },
      { text: r.classRange, size: 9.5, style: 'bold', color: ORANGE },
    ], 'center'),
    r.kg === null
      ? cell([{ text: '—', size: 11, color: LIGHT }], 'center')
      : cell([{ text: `${r.kg} kg`, size: 13, style: 'bold', color: INK }], 'center'),
    cell([
      { text: r.gap || WEIGH_STATES[r.state].label, size: 10, style: r.state === 'pending' ? 'normal' : 'bold', color: STATE_COLOR[r.state] },
      r.state !== 'pending' && { text: DECISION[r.reg.status] || '', size: 9, color: GRAY },
    ], 'center'),
  ])

  autoTable(doc, {
    startY: boxY + 21,
    head: [['#', { content: 'BOXER', styles: { halign: 'left' } }, 'ENTERED IN', 'WEIGHT', 'RESULT']],
    body,
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 10.5, cellPadding: PAD, valign: 'middle', textColor: INK, fillColor: WHITE, lineColor: PALE, lineWidth: 0.1 },
    headStyles: { fontStyle: 'bold', fontSize: 9.5, halign: 'center', fillColor: DARK, textColor: WHITE, cellPadding: 2.6 },
    columnStyles: {
      0: { cellWidth: 11, halign: 'center', fontStyle: 'bold', textColor: SLATE },
      1: { cellWidth: 74 },
      2: { cellWidth: 40 },
      3: { cellWidth: 30 },
      4: { cellWidth: 41 },
    },
    rowPageBreak: 'avoid',
    didParseCell: (d) => {
      if (d.section === 'body' && d.row.index % 2 === 1) d.cell.styles.fillColor = [250, 250, 251]
    },
    willDrawCell: (d) => {
      if (d.section === 'body' && d.cell.raw?._lines) d.cell.text = []
    },
    didDrawCell: (d) => {
      const lines = d.section === 'body' && d.cell.raw?._lines
      if (!lines) return
      const { x, y, width, height } = d.cell
      const center = d.cell.raw._align === 'center'
      const maxW = width - PAD * 2
      const mid = y + height / 2
      const at = lines.length === 2 ? [mid - 0.7, mid + 3.7] : [mid + 1.4]
      lines.forEach((l, i) => {
        type(l.size, l.style, l.color)
        // Shrink a long class name a little before cutting it.
        const w = doc.getTextWidth(l.text)
        if (w > maxW) doc.setFontSize(Math.max(8, (l.size * maxW) / w))
        doc.text(fitText(doc, l.text, maxW), center ? x + width / 2 : x + PAD, at[i], center ? { align: 'center' } : undefined)
      })
    },
    willDrawPage: (d) => {
      if (d.pageNumber === 1) return
      doc.setFillColor(...INK)
      doc.rect(0, 0, pageW, 15, 'F')
      doc.setFillColor(...GOLD)
      doc.rect(0, 13.8, pageW, 1.2, 'F')
      if (mark) drawLogoBadge(doc, mark, { x: M, y: 1.6, w: 10.6, h: 10.6, radius: 1.6 })
      type(11, 'bold', WHITE)
      doc.text(fitText(doc, event?.name || 'Event', contentW - 32), pageW / 2, 6.8, { align: 'center' })
      type(8, 'normal', PALE)
      doc.text('Official weigh-in, continued', pageW / 2, 11, { align: 'center' })
    },
    margin: { top: 19, left: M, right: M, bottom: 16 },
  })

  // ---------- Footer ----------
  const pages = doc.getNumberOfPages()
  const generated = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setDrawColor(226, 232, 240)
    doc.setLineWidth(0.3)
    doc.line(M, pageH - 12, pageW - M, pageH - 12)
    type(8.5, 'normal', GRAY)
    doc.text(`Bodymax Boxing Club · Generated ${generated}`, M, pageH - 7)
    doc.text(`Page ${i} of ${pages}`, pageW - M, pageH - 7, { align: 'right' })
  }

  const slug = String(event?.name || 'event').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase()
  return { doc, fileName: `weigh-in-${slug || 'event'}.pdf` }
}

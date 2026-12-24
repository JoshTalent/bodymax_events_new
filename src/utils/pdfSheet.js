import { drawLogoBadge, fitText, fmtLongDate, loadLogo } from './fightCardPdf.js'

// The shared look of Bodymax's official sheets (weigh-in, results): masthead
// with the logo, stat boxes, hand-drawn multi-line table cells and footer.
// Slim margins and large type, because most people open them on a phone.

export const INK = [15, 23, 42]
export const DARK = [30, 41, 59]
export const SLATE = [51, 65, 85]
export const GRAY = [100, 116, 139]
export const LIGHT = [148, 163, 184]
export const PALE = [203, 213, 225]
export const WHITE = [255, 255, 255]
export const ORANGE = [196, 106, 6]
const GOLD = [245, 158, 11]

export const M = 7
const PAD = 2.4

// Lines drawn by hand so each gets its own style. `bar` is an optional colour
// strip down the left edge of the cell.
export function cell(lines, { align = 'left', bar = null, styles } = {}) {
  const used = lines.filter((l) => l?.text)
  return { content: used.map(() => 'x').join('\n') || ' ', _lines: used, _align: align, _bar: bar, ...(styles ? { styles } : {}) }
}

export async function createSheet({ event, label }) {
  const { jsPDF } = await import('jspdf')
  const { autoTable } = await import('jspdf-autotable')
  const [logo, mark] = await Promise.all([loadLogo('/logo.png'), loadLogo('/logo-mark.png')])

  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const contentW = pageW - M * 2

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
  // jsPDF ignores letter spacing when centring, so measure and place by hand.
  type(9, 'bold', GOLD)
  const heading = label.toUpperCase()
  doc.setCharSpace(2)
  doc.text(heading, (pageW - doc.getTextWidth(heading) - 2 * heading.length) / 2, labelY)
  doc.setCharSpace(0)
  type(20, 'bold', WHITE)
  title.forEach((line, i) => doc.text(line, pageW / 2, titleY + i * 8, { align: 'center' }))
  if (meta) {
    type(10.5, 'normal', PALE)
    doc.text(fitText(doc, meta, contentW - 8), pageW / 2, metaY, { align: 'center' })
  }

  let y = bandH + 5
  const mastheadPages = new Set([1])

  const stats = (items) => {
    const gap = 3
    const w = (contentW - gap * (items.length - 1)) / items.length
    items.forEach(([name, value, color = INK], i) => {
      const x = M + i * (w + gap)
      doc.setFillColor(248, 250, 252)
      doc.setDrawColor(226, 232, 240)
      doc.setLineWidth(0.2)
      doc.roundedRect(x, y, w, 16, 2, 2, 'FD')
      type(8.5, 'bold', GRAY)
      doc.text(name, x + 3.5, y + 5.6)
      type(15, 'bold', color)
      doc.text(value, x + 3.5, y + 12.6)
    })
    y += 21
  }

  const continuation = () => {
    const page = doc.getCurrentPageInfo().pageNumber
    if (mastheadPages.has(page)) return
    mastheadPages.add(page)
    doc.setFillColor(...INK)
    doc.rect(0, 0, pageW, 15, 'F')
    doc.setFillColor(...GOLD)
    doc.rect(0, 13.8, pageW, 1.2, 'F')
    if (mark) drawLogoBadge(doc, mark, { x: M, y: 1.6, w: 10.6, h: 10.6, radius: 1.6 })
    type(11, 'bold', WHITE)
    doc.text(fitText(doc, event?.name || 'Event', contentW - 32), pageW / 2, 6.8, { align: 'center' })
    type(8, 'normal', PALE)
    doc.text(`${label}, continued`, pageW / 2, 11, { align: 'center' })
  }

  // Section title above a table; moves to a new page when little room is left.
  const section = (text, note = '') => {
    if (y > pageH - 55) {
      doc.addPage()
      continuation()
      y = 21
    }
    type(12, 'bold', INK)
    doc.text(text, M, y + 3)
    if (note) {
      const x = M + doc.getTextWidth(text) + 3
      type(9, 'normal', GRAY)
      doc.text(note, x, y + 3)
    }
    y += 6
  }

  const table = ({ head, body, widths, columnStyles = {} }) => {
    autoTable(doc, {
      startY: y,
      head: [head],
      body,
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 10.5, cellPadding: PAD, valign: 'middle', textColor: INK, fillColor: WHITE, lineColor: PALE, lineWidth: 0.1 },
      headStyles: { fontStyle: 'bold', fontSize: 9.5, halign: 'center', fillColor: DARK, textColor: WHITE, cellPadding: 2.6 },
      columnStyles: Object.fromEntries(widths.map((cellWidth, i) => [i, { cellWidth, ...columnStyles[i] }])),
      rowPageBreak: 'avoid',
      didParseCell: (d) => {
        if (d.section === 'body' && d.row.index % 2 === 1 && !d.cell.raw?.styles?.fillColor) d.cell.styles.fillColor = [250, 250, 251]
      },
      willDrawCell: (d) => {
        if (d.section === 'body' && d.cell.raw?._lines) d.cell.text = []
      },
      didDrawCell: (d) => {
        const raw = d.section === 'body' && d.cell.raw
        if (!raw?._lines) return
        const { x, y: top, width, height } = d.cell
        if (raw._bar) {
          doc.setFillColor(...raw._bar)
          doc.rect(x, top, 1.4, height, 'F')
        }
        const inset = raw._bar ? 1.6 : 0
        const center = raw._align === 'center'
        const maxW = width - PAD * 2 - inset
        const first = top + height / 2 + 1.5 - (raw._lines.length - 1) * 2.2
        raw._lines.forEach((l, i) => {
          type(l.size, l.style, l.color)
          // Shrink a long name a little before cutting it.
          const w = doc.getTextWidth(l.text)
          if (w > maxW) doc.setFontSize(Math.max(8, (l.size * maxW) / w))
          doc.text(fitText(doc, l.text, maxW), center ? x + width / 2 : x + PAD + inset, first + i * 4.4, center ? { align: 'center' } : undefined)
        })
      },
      willDrawPage: continuation,
      margin: { top: 19, left: M, right: M, bottom: 16 },
    })
    y = doc.lastAutoTable.finalY + 8
  }

  // Footer on every page, then the finished file.
  const finish = (filePrefix) => {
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
    return { doc, fileName: `${filePrefix}-${slug || 'event'}.pdf` }
  }

  return { stats, section, table, finish }
}

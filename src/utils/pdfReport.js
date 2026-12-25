import { drawLogoBadge, fitText, fmtLongDate, loadLogo } from './fightCardPdf.js'

// The results report: a dark masthead that holds the key figures, and open
// tables ruled only between rows. Cells are described as plain objects and
// drawn here, so the report code only says what goes where.

const INK = [15, 23, 42]
const NAVY = [30, 41, 59]
const SLATE = [51, 65, 85]
const GRAY = [100, 116, 139]
const PALE = [203, 213, 225]
const LINE = [226, 232, 240]
const WHITE = [255, 255, 255]
const ORANGE = [196, 106, 6] // clubs and kg ranges, as on the fight card
const GOLD = [245, 158, 11]
const GREEN = [4, 120, 87]
const AMBER = [180, 83, 9]
const RED = [220, 38, 38]
const BLUE = [37, 99, 235]

export const TONES = {
  green: { text: GREEN, soft: [220, 252, 231] },
  amber: { text: AMBER, soft: [254, 243, 199] },
  slate: { text: SLATE, soft: [241, 245, 249] },
}

const M = 8
const TILE = 9.4
const STEP = 0.42 // line height in mm for each point of type

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

export async function createReport({ event, label, figures, progress }) {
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
  const cornerLine = (y) => {
    doc.setFillColor(...RED)
    doc.rect(0, y, pageW / 2, 1.3, 'F')
    doc.setFillColor(...BLUE)
    doc.rect(pageW / 2, y, pageW / 2, 1.3, 'F')
  }

  // ---------- Masthead ----------
  type(22, 'bold')
  const title = doc.splitTextToSize(event?.name || 'Event', contentW).slice(0, 2)
  const meta = [fmtLongDate(event?.eventDate), event?.venue, event?.location].filter(Boolean).join('   |   ')
  const titleY = 38
  const metaY = titleY + (title.length - 1) * 8.8 + 7
  const railY = metaY + 7
  const bandH = railY + 29

  doc.setFillColor(...INK)
  doc.rect(0, 0, pageW, bandH, 'F')
  // Slanted panels behind the heading, one shade up from the band.
  doc.setFillColor(20, 30, 52)
  doc.triangle(pageW - 92, 0, pageW, 0, pageW, railY + 6, 'F')
  doc.setFillColor(26, 38, 64)
  doc.triangle(pageW - 44, 0, pageW, 0, pageW, 29, 'F')

  if (logo) {
    const h = 15
    const w = h * logo.ratio
    doc.setFillColor(...WHITE)
    doc.roundedRect(M, 7, w + 6, h + 4, 2.2, 2.2, 'F')
    doc.addImage(logo.dataUrl, logo.format, M + 3, 9, w, h)
  }
  type(10, 'bold')
  const tagW = doc.getTextWidth(label) + 9
  doc.setFillColor(...GOLD)
  doc.roundedRect(pageW - M - tagW, 12, tagW, 8.6, 2, 2, 'F')
  doc.setTextColor(...INK)
  doc.text(label, pageW - M - tagW / 2, 17.6, { align: 'center' })

  type(22, 'bold', WHITE)
  title.forEach((line, i) => doc.text(line, M, titleY + i * 8.8))
  type(10.5, 'normal', PALE)
  doc.text(fitText(doc, meta, contentW), M, metaY)

  const colW = contentW / figures.length
  figures.forEach(([name, value, color = WHITE], i) => {
    const x = M + i * colW + (i ? 5 : 0)
    if (i) {
      doc.setDrawColor(51, 65, 85)
      doc.setLineWidth(0.25)
      doc.line(M + i * colW, railY, M + i * colW, railY + 14)
    }
    type(9.5, 'normal', [148, 163, 184])
    doc.text(name, x, railY + 3.4)
    type(19, 'bold', color)
    doc.text(value, x, railY + 12.6)
  })
  doc.setFillColor(...SLATE)
  doc.roundedRect(M, railY + 19, contentW, 1.8, 0.9, 0.9, 'F')
  if (progress > 0) {
    doc.setFillColor(52, 211, 153)
    doc.roundedRect(M, railY + 19, Math.max(2, (contentW * Math.min(100, progress)) / 100), 1.8, 0.9, 0.9, 'F')
  }
  cornerLine(bandH - 1.3)

  let y = bandH + 10
  const headed = new Set([1])
  const continuation = () => {
    const page = doc.getCurrentPageInfo().pageNumber
    if (headed.has(page)) return
    headed.add(page)
    doc.setFillColor(...INK)
    doc.rect(0, 0, pageW, 16, 'F')
    cornerLine(14.7)
    if (mark) drawLogoBadge(doc, mark, { x: M, y: 2, w: 10.6, h: 10.6, radius: 1.6 })
    type(11, 'bold', WHITE)
    doc.text(fitText(doc, event?.name || 'Event', contentW - 62), M + 14, 9)
    type(9, 'bold', GOLD)
    doc.text(label, pageW - M, 9, { align: 'right' })
  }

  // ---------- Cells ----------
  const nameLines = (name, size, maxW, style = 'bold') => {
    type(size, style)
    if (doc.getTextWidth(name) <= maxW) return { size, lines: [name] }
    if (doc.getTextWidth(name) * 0.9 <= maxW) return { size: size * 0.9, lines: [name] }
    // Long names go on more lines, never cut short.
    doc.setFontSize(size * 0.9)
    return { size: size * 0.9, lines: doc.splitTextToSize(name, maxW).slice(0, 3) }
  }

  // Works out the lines of a cell for its width; used for its height and to draw it.
  const layout = (c, width) => {
    if (c.boxer) {
      const { name, club } = c.boxer
      const maxW = width - TILE - 8
      const n = nameLines(name, 11.5, maxW)
      const clubText = nameLines(club, 9.5, maxW, 'normal')
      return [
        ...n.lines.map((text) => ({ text, size: n.size, style: 'bold', color: c.quiet ? SLATE : INK })),
        ...(club ? clubText.lines.map((text) => ({ text, size: clubText.size, color: ORANGE })) : []),
      ]
    }
    return (c.lines || []).filter((l) => l?.text)
  }
  const heightOf = (lines) => lines.reduce((h, l) => h + l.size * STEP + (l.pill ? 2.2 : 0), 0)

  const draw = (c, { x, y: top, width, height }) => {
    const lines = layout(c, width)
    const mid = top + height / 2
    let left = x + 3
    if (c.boxer) {
      const tileY = mid - TILE / 2
      const base = c.boxer.corner === 'red' ? RED : BLUE
      doc.setFillColor(...base)
      doc.roundedRect(left, tileY, TILE, TILE, 2, 2, 'F')
      type(9.5, 'bold', WHITE)
      doc.text(initials(c.boxer.name), left + TILE / 2, mid + 1.2, { align: 'center' })
      left += TILE + 3
    }
    const center = c.align === 'center'
    const maxW = c.boxer ? x + width - 2 - left : width - 5
    let at = mid - heightOf(lines) / 2
    for (const l of lines) {
      const lineH = l.size * STEP + (l.pill ? 2.2 : 0)
      type(l.size, l.style, l.color)
      const w = doc.getTextWidth(l.text)
      const room = maxW - (l.pill ? 4 : 0)
      // A hair under the exact fit, or rounding makes fitText cut the text.
      if (w > room) doc.setFontSize(Math.max(7.5, (l.size * room * 0.99) / w))
      const text = fitText(doc, l.text, room)
      const base = at + lineH / 2 + l.size * 0.125
      if (l.pill) {
        const pw = doc.getTextWidth(text) + 6
        doc.setFillColor(...l.pill)
        doc.roundedRect(x + width / 2 - pw / 2, at + 0.1, pw, lineH - 0.6, 1.8, 1.8, 'F')
        doc.text(text, x + width / 2, base - 0.2, { align: 'center' })
      } else {
        doc.text(text, center ? x + width / 2 : left, base, center ? { align: 'center' } : undefined)
      }
      at += lineH
    }
    if (c.bar !== undefined) {
      doc.setFillColor(...LINE)
      doc.roundedRect(x + 3, mid - 1, width - 6, 2, 1, 1, 'F')
      if (c.bar > 0) {
        doc.setFillColor(5, 150, 105)
        doc.roundedRect(x + 3, mid - 1, Math.max(2, (width - 6) * c.bar), 2, 1, 1, 'F')
      }
    }
  }

  // ---------- Tables ----------
  // columns: [{ title, width, align, tint }]; rows: arrays of cell objects.
  const table = ({ heading, note, columns, rows, rowHeight = 16 }) => {
    if (y > pageH - 58) {
      doc.addPage()
      continuation()
      y = 26
    }
    type(14, 'bold', INK)
    doc.text(heading, M, y)
    type(10, 'normal', GRAY)
    doc.text(note, pageW - M, y, { align: 'right' })
    y += 4

    autoTable(doc, {
      startY: y,
      head: [columns.map((c) => ({ content: c.title, styles: { halign: c.align || 'left' } }))],
      body: rows.map((row) =>
        row.map((c, i) => ({
          content: '',
          _cell: { align: columns[i].align, ...c },
          styles: {
            minCellHeight: Math.max(rowHeight, heightOf(layout(c, columns[i].width)) + 5),
            ...(columns[i].tint ? { fillColor: columns[i].tint } : {}),
          },
        }))
      ),
      theme: 'plain',
      tableWidth: contentW,
      styles: { font: 'helvetica', cellPadding: 0, lineColor: LINE, lineWidth: { bottom: 0.25 } },
      headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: 'bold', fontSize: 9.5, valign: 'middle', minCellHeight: 9, cellPadding: { left: 3, right: 3 }, lineWidth: 0 },
      columnStyles: Object.fromEntries(columns.map((c, i) => [i, { cellWidth: c.width }])),
      rowPageBreak: 'avoid',
      didDrawCell: (d) => {
        if (d.section === 'body' && d.cell.raw?._cell) draw(d.cell.raw._cell, d.cell)
      },
      willDrawPage: continuation,
      margin: { top: 21, left: M, right: M, bottom: 18 },
    })
    y = doc.lastAutoTable.finalY + 12
  }

  // One small line under the table before it.
  const footnote = (text) => {
    type(9, 'normal', GRAY)
    const lines = doc.splitTextToSize(text, contentW)
    y -= 6
    if (y + lines.length * 4 > pageH - 18) {
      doc.addPage()
      continuation()
      y = 24
    }
    doc.text(lines, M, y)
    y += lines.length * 4 + 9
  }

  const finish = (filePrefix) => {
    const pages = doc.getNumberOfPages()
    const generated = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i)
      doc.setDrawColor(...LINE)
      doc.setLineWidth(0.3)
      doc.line(M, pageH - 13, pageW - M, pageH - 13)
      type(9, 'bold', SLATE)
      doc.text('Bodymax Boxing Club', M, pageH - 7.5)
      type(9, 'normal', GRAY)
      doc.text(`Generated ${generated}`, pageW / 2, pageH - 7.5, { align: 'center' })
      doc.text(`Page ${i} of ${pages}`, pageW - M, pageH - 7.5, { align: 'right' })
    }
    const slug = String(event?.name || 'event').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase()
    return { doc, fileName: `${filePrefix}-${slug || 'event'}.pdf` }
  }

  return { table, footnote, finish }
}

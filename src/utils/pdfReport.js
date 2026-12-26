import { fitText, loadLogo } from './fightCardPdf.js'

// The results report, laid out like an international results sheet: logo and
// document title on white, the event in a dark band, then a summary and ruled
// tables. Cells are described as plain objects and drawn here, so the report
// code only says what goes where.

const INK = [15, 23, 42]
const SLATE = [51, 65, 85]
const GRAY = [100, 116, 139]
const PALE = [203, 213, 225]
const LINE = [226, 232, 240]
const WHITE = [255, 255, 255]
const ORANGE = [196, 106, 6] // clubs and kg ranges, as on the fight card
const HEAD = [244, 246, 249]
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
const PAIR_TILE = 8
const STEP = 0.42 // line height in mm for each point of type

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

export async function createReport({ event, label, status, facts, summary }) {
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
  const cornerLine = (y, h) => {
    doc.setFillColor(...RED)
    doc.rect(0, y, pageW / 2, h, 'F')
    doc.setFillColor(...BLUE)
    doc.rect(pageW / 2, y, pageW / 2, h, 'F')
  }

  // ---------- First page heading ----------
  cornerLine(0, 1.4)
  if (logo) doc.addImage(logo.dataUrl, logo.format, M, 7, 17 * logo.ratio, 17)
  type(19, 'bold')
  doc.text(label, pageW - M, 14.5, { align: 'right' })
  type(10.5, 'bold', status.tone.text)
  doc.text(status.text, pageW - M, 21.5, { align: 'right' })

  const bandY = 29
  const pad = 7
  const innerW = contentW - pad * 2
  type(23, 'bold')
  const title = doc.splitTextToSize(event?.name || 'Event', innerW).slice(0, 4)
  const factsY = bandY + 15 + title.length * 9
  // Each fact gets the room its text needs; equal columns if that is too much.
  type(11, 'bold')
  const needs = facts.map(([name, value]) => Math.max(doc.getTextWidth(value), doc.getTextWidth(name)) + 6)
  const spare = (innerW - needs.reduce((n, w) => n + w, 0)) / Math.max(1, facts.length)
  const factW = needs.map((w) => (spare >= 0 ? w + spare : innerW / facts.length))
  const factX = factW.map((_, i) => M + pad + factW.slice(0, i).reduce((n, w) => n + w, 0))
  const factLines = facts.map(([, value], i) => doc.splitTextToSize(value, factW[i] - 5).slice(0, 3))
  const bandH = factsY - bandY + 5 + Math.max(0, ...factLines.map((l) => l.length)) * 4.8 + 3

  doc.setFillColor(...INK)
  doc.roundedRect(M, bandY, contentW, bandH, 4, 4, 'F')
  type(23, 'bold', WHITE)
  title.forEach((line, i) => doc.text(line, M + pad, bandY + 13 + i * 9))
  if (facts.length) {
    doc.setDrawColor(...SLATE)
    doc.setLineWidth(0.25)
    doc.line(M + pad, factsY - 6, pageW - M - pad, factsY - 6)
  }
  facts.forEach(([name], i) => {
    const x = factX[i]
    type(9, 'normal', PALE)
    doc.text(name, x, factsY)
    type(11, 'bold', WHITE)
    factLines[i].forEach((line, k) => doc.text(line, x, factsY + 5.6 + k * 4.8))
  })

  let y = bandY + bandH + 11

  const headed = new Set([1])
  const continuation = () => {
    const page = doc.getCurrentPageInfo().pageNumber
    if (headed.has(page)) return
    headed.add(page)
    cornerLine(0, 1.3)
    let x = M
    if (mark) {
      doc.addImage(mark.dataUrl, mark.format, M, 3.6, 10.5 * mark.ratio, 10.5)
      x += 10.5 * mark.ratio + 3
    }
    type(9.5, 'normal', SLATE)
    const labelW = doc.getTextWidth(label)
    doc.text(label, pageW - M, 10.3, { align: 'right' })
    type(11, 'bold')
    doc.text(fitText(doc, event?.name || 'Event', pageW - M - labelW - 6 - x), x, 10.3)
    doc.setDrawColor(...PALE)
    doc.setLineWidth(0.25)
    doc.line(M, 16, pageW - M, 16)
  }

  // Starts a new page when the next block needs more room than is left.
  const room = (needed) => {
    if (y + needed <= pageH - 18) return
    doc.addPage()
    continuation()
    y = 26
  }

  // ---------- One bar, split into parts ----------
  const segments = ({ heading, note, parts: all }) => {
    const parts = all.filter((p) => p.count)
    const total = parts.reduce((n, p) => n + p.count, 0)
    room(total ? 24 : 6)
    type(14, 'bold')
    doc.text(heading, M, y)
    type(10, 'normal', GRAY)
    doc.text(note, pageW - M, y, { align: 'right' })
    y += 4.5
    if (!total) return
    const gap = 0.8
    const barW = contentW - gap * (parts.length - 1)
    let x = M
    parts.forEach((p) => {
      const w = (barW * p.count) / total
      doc.setFillColor(...p.color)
      doc.roundedRect(x, y, w, 3, Math.min(1.5, w / 2), 1.5, 'F')
      x += w + gap
    })
    y += 12
    const partW = contentW / Math.max(4, parts.length)
    parts.forEach((p, i) => {
      const px = M + i * partW
      type(17, 'bold')
      doc.text(String(p.count), px, y)
      const after = px + doc.getTextWidth(String(p.count)) + 2.5
      doc.setFillColor(...p.color)
      doc.circle(after + 1.2, y - 1.3, 1.2, 'F')
      type(10, 'normal', SLATE)
      doc.text(p.name, after + 4, y - 0.1)
    })
    y += 13
  }

  // ---------- Bar graph: one row for each label ----------
  // rows: [{ label, sub, parts: [{ value, color }] }]
  const bars = ({ heading, note, rows, legend = [] }) => {
    const labelW = 62
    const barX = M + labelW + 4
    const most = Math.max(1, ...rows.map((r) => r.parts.reduce((n, p) => n + p.value, 0)))
    const full = pageW - M - 10 - barX
    type(10, 'bold')
    const sized = rows.map((r) => {
      const lines = doc.splitTextToSize(r.label, labelW)
      return { ...r, lines, h: Math.max(8, lines.length * 4.4 + (r.sub ? 4.2 : 0) + 3) }
    })
    const height = sized.reduce((n, r) => n + r.h, 0) + 8 + (legend.length > 1 ? 7 : 0)
    // Kept on one page when it fits on one.
    room(height <= pageH - 44 ? height : 50)
    type(14, 'bold')
    doc.text(heading, M, y)
    type(10, 'normal', GRAY)
    doc.text(note, pageW - M, y, { align: 'right' })
    y += 5
    if (legend.length > 1) {
      let x = barX
      legend.forEach((l) => {
        doc.setFillColor(...l.color)
        doc.circle(x + 1.2, y + 0.9, 1.2, 'F')
        type(10, 'normal', SLATE)
        doc.text(l.name, x + 4, y + 2.1)
        x += doc.getTextWidth(l.name) + 11
      })
      y += 6
    }
    sized.forEach((r) => {
      room(r.h)
      const mid = y + r.h / 2
      const textH = r.lines.length * 4.4 + (r.sub ? 4.2 : 0)
      type(10, 'bold', INK)
      r.lines.forEach((line, i) => doc.text(line, M, mid - textH / 2 + 3.3 + i * 4.4))
      if (r.sub) {
        type(9, 'bold', ORANGE)
        doc.text(r.sub, M, mid - textH / 2 + 3.2 + r.lines.length * 4.4)
      }
      const parts = r.parts.filter((p) => p.value)
      const total = parts.reduce((n, p) => n + p.value, 0)
      const gap = 0.6
      let x = barX
      parts.forEach((p) => {
        const w = Math.max(1, (full * p.value) / most - gap)
        doc.setFillColor(...p.color)
        doc.rect(x, mid - 2, w, 4, 'F')
        x += w + gap
      })
      type(10.5, 'bold', INK)
      doc.text(String(total), x + 1.6, mid + 1.4)
      y += r.h
    })
    y += 10
  }

  segments(summary)

  // ---------- Cells ----------
  const nameLines = (name, size, maxW, style = 'bold') => {
    type(size, style)
    if (doc.getTextWidth(name) <= maxW) return { size, lines: [name] }
    if (doc.getTextWidth(name) * 0.9 <= maxW) return { size: size * 0.9, lines: [name] }
    // Long names go on more lines, never cut short.
    doc.setFontSize(size * 0.9)
    return { size: size * 0.9, lines: doc.splitTextToSize(name, maxW).slice(0, 6) }
  }

  // Works out the lines of a cell for its width; used for its height and to draw it.
  const layout = (c, width) => {
    if (c.pair || c.marks) return []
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
  const heightOf = (lines) => lines.reduce((h, l) => h + l.size * STEP, 0)

  // Two boxers in one cell, one above the other.
  const wonW = 11
  const half = (b, width) => {
    const maxW = width - PAIR_TILE - 9 - (b.won ? wonW : 0)
    const n = nameLines(b.name, 12, maxW, b.quiet ? 'normal' : 'bold')
    const club = b.club ? nameLines(b.club, 9.5, maxW, 'normal') : { lines: [] }
    return [
      ...n.lines.map((text) => ({ text, size: n.size, style: b.quiet ? 'normal' : 'bold', color: b.quiet ? SLATE : INK })),
      ...club.lines.map((text) => ({ text, size: club.size, color: ORANGE })),
    ]
  }
  const halves = (pair, width) => pair.map((b) => Math.max(11.5, heightOf(half(b, width)) + 3.4))

  // The upper boxer's part of a bout; the points use the same split, so each
  // boxer's points stay level with their name.
  const splitAt = (row, height) => (height * row[0]) / (row[0] + row[1])
  const drawPair = (c, cell) => {
    const { x, y: top, width, height } = cell
    const cut = splitAt(c.split, height)
    c.pair.forEach((b, i) => {
      const mid = i ? top + cut + (height - cut) / 2 : top + cut / 2
      doc.setFillColor(...(b.corner === 'red' ? RED : BLUE))
      doc.roundedRect(x + 3, mid - PAIR_TILE / 2, PAIR_TILE, PAIR_TILE, PAIR_TILE / 2, PAIR_TILE / 2, 'F')
      type(9, 'bold', WHITE)
      doc.text(initials(b.name), x + 3 + PAIR_TILE / 2, mid + 1.15, { align: 'center' })
      const lines = half(b, width)
      let at = mid - heightOf(lines) / 2
      for (const l of lines) {
        type(l.size, l.style, l.color)
        doc.text(l.text, x + PAIR_TILE + 6, at + (l.size * STEP) / 2 + l.size * 0.125)
        at += l.size * STEP
      }
      if (b.won) {
        doc.setFillColor(...TONES.green.soft)
        doc.roundedRect(x + width - wonW, mid - 2.6, wonW - 1.5, 5.2, 2.6, 2.6, 'F')
        type(8.5, 'bold', GREEN)
        doc.text('Won', x + width - (wonW + 1.5) / 2, mid + 1.05, { align: 'center' })
      }
    })
  }
  const drawMarks = (c, cell) => {
    const { x, y: top, width, height } = cell
    const cut = splitAt(c.split, height)
    c.marks.forEach((m, i) => {
      if (!m) return
      type(11, m.best ? 'bold' : 'normal', m.best ? INK : GRAY)
      const w = doc.getTextWidth(m.text)
      if (w > width - 1.6) doc.setFontSize((11 * (width - 1.6)) / w)
      const mid = i ? top + cut + (height - cut) / 2 : top + cut / 2
      doc.text(m.text, x + width / 2, mid + 1.4, { align: 'center' })
    })
  }

  const draw = (c, cell) => {
    if (c.pair) return drawPair(c, cell)
    if (c.marks) return drawMarks(c, cell)
    const { x, y: top, width, height } = cell
    const lines = layout(c, width)
    const mid = top + height / 2
    let left = x + 3
    if (c.boxer) {
      const tileY = mid - TILE / 2
      const base = c.boxer.corner === 'red' ? RED : BLUE
      doc.setFillColor(...base)
      doc.roundedRect(left, tileY, TILE, TILE, TILE / 2, TILE / 2, 'F')
      type(9.5, 'bold', WHITE)
      doc.text(initials(c.boxer.name), left + TILE / 2, mid + 1.2, { align: 'center' })
      left += TILE + 3
    }
    const center = c.align === 'center'
    const maxW = c.boxer ? x + width - 2 - left : width - 5
    let at = mid - heightOf(lines) / 2
    for (const l of lines) {
      const lineH = l.size * STEP
      type(l.size, l.style, l.color)
      const w = doc.getTextWidth(l.text)
      // A hair under the exact fit, or rounding makes fitText cut the text.
      if (w > maxW) doc.setFontSize(Math.max(7.5, (l.size * maxW * 0.99) / w))
      const text = fitText(doc, l.text, maxW)
      const base = at + lineH / 2 + l.size * 0.125
      doc.text(text, center ? x + width / 2 : left, base, center ? { align: 'center' } : undefined)
      at += lineH
    }
    if (c.bar !== undefined) {
      const w = width - 17
      doc.setFillColor(...LINE)
      doc.roundedRect(x + 3, mid - 1, w, 2, 1, 1, 'F')
      doc.setFillColor(...GREEN)
      if (c.bar > 0) doc.roundedRect(x + 3, mid - 1, Math.max(2, w * c.bar), 2, 1, 1, 'F')
      type(10.5, 'bold', INK)
      doc.text(`${Math.round(c.bar * 100)}%`, x + width - 2, mid + 1.3, { align: 'right' })
    }
  }

  // ---------- Tables ----------
  // columns: [{ title, width, align }]; rows: arrays of cell objects.
  const table = ({ heading, note, columns, rows: given, rowHeight = 16 }) => {
    // Every cell of a bout shares the height split between its two boxers.
    const rows = given.map((row) => {
      const at = row.findIndex((c) => c.pair)
      if (at < 0) return row
      const split = halves(row[at].pair, columns[at].width)
      return row.map((c) => ({ ...c, split }))
    })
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
      head: [columns.map((c) => ({ content: c.title, styles: { halign: c.align || 'left', ...(c.align ? {} : { cellPadding: { left: 3, right: 3 } }) } }))],
      body: rows.map((row) =>
        row.map((c, i) => ({
          content: '',
          _cell: { align: columns[i].align, ...c },
          styles: {
            minCellHeight: Math.max(rowHeight, c.split ? c.split[0] + c.split[1] : 0, heightOf(layout(c, columns[i].width)) + 5),
          },
        }))
      ),
      theme: 'plain',
      tableWidth: contentW,
      styles: { font: 'helvetica', cellPadding: 0, lineColor: LINE, lineWidth: { bottom: 0.25 } },
      headStyles: { fillColor: HEAD, textColor: SLATE, fontStyle: 'bold', fontSize: 9.5, valign: 'middle', minCellHeight: 9, cellPadding: { left: 1.5, right: 1.5 }, lineWidth: 0 },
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

  // Lines for the officials to sign, kept together on one page.
  const signatures = (heading, people) => {
    if (y > pageH - 58) {
      doc.addPage()
      continuation()
      y = 26
    }
    type(14, 'bold', INK)
    doc.text(heading, M, y)
    const gap = 10
    const w = (contentW - gap * (people.length - 1)) / people.length
    people.forEach((who, i) => {
      const x = M + i * (w + gap)
      type(10.5, 'bold', SLATE)
      doc.text(who, x, y + 8)
      doc.setDrawColor(...GRAY)
      doc.setLineWidth(0.25)
      doc.line(x, y + 24, x + w, y + 24)
      type(9, 'normal', GRAY)
      doc.text('Name and signature', x, y + 28.5)
      doc.text('Date', x + w - 22, y + 28.5)
    })
    y += 40
  }

  // One small line under the table before it.
  const footnote = (text) => {
    type(9, 'normal', GRAY)
    const lines = doc.splitTextToSize(text, contentW - 4)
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
    const now = new Date()
    const generated = `${now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, ${now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i)
      doc.setDrawColor(...LINE)
      doc.setLineWidth(0.3)
      doc.line(M, pageH - 13, pageW - M, pageH - 13)
      type(9, 'bold', SLATE)
      doc.text('Bodymax Boxing Club', M, pageH - 7.5)
      type(9, 'normal', GRAY)
      doc.text(`Issued ${generated}`, pageW / 2, pageH - 7.5, { align: 'center' })
      doc.text(`Page ${i} of ${pages}`, pageW - M, pageH - 7.5, { align: 'right' })
    }
    const slug = String(event?.name || 'event').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase()
    return { doc, fileName: `${filePrefix}-${slug || 'event'}.pdf` }
  }

  return { table, segments, bars, footnote, signatures, finish }
}

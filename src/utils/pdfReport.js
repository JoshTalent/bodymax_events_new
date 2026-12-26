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
  const room = (needed, top = 26) => {
    if (y + needed <= pageH - 18) return
    doc.addPage()
    continuation()
    y = top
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

  // ---------- Graph panels, two side by side ----------
  // Each panel has a heading, a note and either `ring` parts
  // [{ name, count, percent, color }] or bar `rows`
  // [{ label, sub, parts: [{ value, color }] }] with an optional `legend`.
  const PANEL_GAP = 5
  const PAD = 6
  const RING = 32
  const MOST_ROWS = 14 // more than this and the panel takes the full width

  const pill = (x, top, w, h, color) => {
    doc.setFillColor(...color)
    doc.roundedRect(x, top, w, h, Math.min(w, h) / 2, Math.min(w, h) / 2, 'F')
  }

  const barRows = (panel, width) => {
    const columns = panel.wide ? 2 : 1
    const colW = (width - PAD * 2 - (columns - 1) * 10) / columns
    const rows = panel.rows.map((r) => {
      type(9.5, 'bold')
      const text = r.sub ? `${r.label}  ` : r.label
      const subW = r.sub ? doc.getTextWidth(r.sub) : 0
      const oneLine = doc.getTextWidth(text) + subW <= colW - 12
      const lines = oneLine ? [r.label] : doc.splitTextToSize(r.label, colW - 12)
      return { ...r, lines, subX: oneLine ? doc.getTextWidth(text) : 0, h: (lines.length + (r.sub && !oneLine ? 1 : 0)) * 4.2 + 6 }
    })
    const each = Math.ceil(rows.length / columns)
    const cols = Array.from({ length: columns }, (_, k) => rows.slice(k * each, (k + 1) * each))
    return { cols, colW, height: Math.max(...cols.map((l) => l.reduce((n, r) => n + r.h, 0))) }
  }

  const legendH = (panel) => (panel.legend?.length > 1 ? 7 : 0)
  const panelHeight = (panel, width) => 16 + legendH(panel) + (panel.ring ? Math.max(RING, panel.ring.length * 7.5) + 4 : barRows(panel, width).height) + 3

  const drawRing = (panel, x, top, width, height) => {
    const total = panel.ring.reduce((n, p) => n + p.count, 0)
    const mid = top + height / 2
    const cx = x + PAD + RING / 2
    const thick = 4.6
    const radius = (RING - thick) / 2
    const shown = panel.ring.filter((p) => p.count)
    const gap = 0.045
    let from = -Math.PI / 2
    doc.setLineWidth(thick)
    doc.setLineJoin('round')
    if (shown.length === 1) {
      // Two filled circles: an outline would show where it joins.
      doc.setFillColor(...shown[0].color)
      doc.circle(cx, mid, radius + thick / 2, 'F')
      doc.setFillColor(...WHITE)
      doc.circle(cx, mid, radius - thick / 2, 'F')
    }
    for (const p of shown.length > 1 ? shown : []) {
      const sweep = (p.count / total) * Math.PI * 2
      const start = from + gap
      const span = Math.max(0.02, sweep - gap * 2)
      const steps = Math.max(2, Math.ceil(span / 0.04))
      const at = (k) => [cx + radius * Math.cos(start + (span * k) / steps), mid + radius * Math.sin(start + (span * k) / steps)]
      const moves = Array.from({ length: steps }, (_, k) => {
        const [a, b] = [at(k), at(k + 1)]
        return [b[0] - a[0], b[1] - a[1]]
      })
      doc.setDrawColor(...p.color)
      doc.lines(moves, ...at(0), [1, 1], 'S', false)
      from += sweep
    }
    type(16, 'bold', INK)
    doc.text(String(panel.center), cx, mid + (panel.centerNote ? 1 : 2), { align: 'center' })
    if (panel.centerNote) {
      type(8, 'normal', GRAY)
      doc.text(panel.centerNote, cx, mid + 5, { align: 'center' })
    }
    const lx = x + PAD + RING + 8
    const right = Math.min(x + width - PAD, lx + 70)
    let ly = mid - (panel.ring.length * 7.5) / 2 + 3.75
    for (const p of panel.ring) {
      doc.setFillColor(...p.color)
      doc.circle(lx + 1.1, ly, 1.1, 'F')
      type(9.5, 'normal', SLATE)
      doc.text(p.name, lx + 4.4, ly + 1.2)
      type(9, 'normal', GRAY)
      doc.text(`${p.percent}%`, right, ly + 1.2, { align: 'right' })
      type(10.5, 'bold', INK)
      doc.text(String(p.count), right - 11, ly + 1.2, { align: 'right' })
      ly += 7.5
    }
  }

  const drawBars = (panel, x, top, width) => {
    const { cols, colW } = barRows(panel, width)
    const most = panel.most || Math.max(1, ...panel.rows.map((r) => r.parts.reduce((n, p) => n + p.value, 0)))
    cols.forEach((list, k) => {
      const left = x + PAD + k * (colW + 10)
      let ry = top
      for (const r of list) {
        const parts = r.parts.filter((p) => p.value)
        const total = parts.reduce((n, p) => n + p.value, 0)
        type(9.5, 'bold', INK)
        r.lines.forEach((line, i) => doc.text(line, left, ry + 3 + i * 4.2))
        doc.text(String(total), left + colW, ry + 3, { align: 'right' })
        if (r.sub) {
          type(9.5, 'bold', ORANGE)
          doc.text(r.sub, left + r.subX, ry + 3 + (r.subX ? 0 : r.lines.length * 4.2))
        }
        const barY = ry + r.h - 5
        pill(left, barY, colW, 2.2, [238, 241, 246])
        const gap = 0.6
        const full = (colW * total) / most - gap * Math.max(0, parts.length - 1)
        let bx = left
        for (const p of parts) {
          const w = Math.max(1.2, (full * p.value) / total)
          pill(bx, barY, w, 2.2, p.color)
          bx += w + gap
        }
        ry += r.h
      }
    })
  }

  const drawPanel = (panel, x, width, height) => {
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.3)
    doc.roundedRect(x, y, width, height, 3, 3, 'S')
    type(11.5, 'bold', INK)
    doc.text(panel.heading, x + PAD, y + 8.5)
    if (panel.note) {
      type(9, 'normal', GRAY)
      doc.text(panel.note, x + width - PAD, y + 8.5, { align: 'right' })
    }
    let top = y + 15
    if (legendH(panel)) {
      let lx = x + PAD
      type(9, 'normal', SLATE)
      for (const l of panel.legend) {
        doc.setFillColor(...l.color)
        doc.circle(lx + 1.1, top + 0.6, 1.1, 'F')
        doc.text(l.name, lx + 3.8, top + 1.7)
        lx += doc.getTextWidth(l.name) + 9
      }
      top += legendH(panel)
    }
    if (panel.ring) drawRing(panel, x, top - 2, width, y + height - top - 1)
    else drawBars(panel, x, top, width)
  }

  const panels = (heading, list) => {
    // Long lists take the full width, in more than one panel if needed.
    const ready = list.flatMap((p) => {
      if (!p.rows || p.rows.length <= MOST_ROWS) return [p]
      const most = Math.max(1, ...p.rows.map((r) => r.parts.reduce((n, x) => n + x.value, 0)))
      const size = 32
      return Array.from({ length: Math.ceil(p.rows.length / size) }, (_, k) => ({
        ...p, most, wide: true, heading: k ? `${p.heading} (continued)` : p.heading, rows: p.rows.slice(k * size, (k + 1) * size),
      }))
    })
    const lines = []
    let open = null
    for (const p of ready) {
      if (p.wide) lines.push([p])
      else if (open) {
        open.push(p)
        open = null
      } else lines.push((open = [p]))
    }
    const half = (contentW - PANEL_GAP) / 2
    lines.forEach((line, i) => {
      if (line.length === 1) line[0].wide = true
      const width = line.length === 1 ? contentW : half
      const height = Math.max(...line.map((p) => panelHeight(p, width)))
      const title = i ? 0 : 5
      room(height + title, i ? 21 : 26)
      if (!i) {
        type(14, 'bold')
        doc.text(heading, M, y)
        y += title
      }
      line.forEach((p, k) => drawPanel(p, M + k * (width + PANEL_GAP), width, height))
      y += height + PANEL_GAP
    })
    y += 8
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
    if (c.name) {
      const n = nameLines(c.name, 11, width - 5.5)
      return n.lines.map((text) => ({ text, size: n.size, style: 'bold', color: INK }))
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

  return { table, panels, footnote, signatures, finish }
}

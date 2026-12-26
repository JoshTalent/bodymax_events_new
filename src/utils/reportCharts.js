// Charts for the PDF reports, drawn on the page that createReport made.
// Colours, page breaks and the current position come from the report itself.

const INK = [15, 23, 42]
const SLATE = [51, 65, 85]
const GRAY = [100, 116, 139]
const LINE = [226, 232, 240]
const TRACK = [238, 241, 246]
const WHITE = [255, 255, 255]
const ORANGE = [196, 106, 6] // kg ranges, as on every other document
const GREEN = [5, 150, 105]
const LOST = [148, 163, 184]
const BLUE = [37, 99, 235]

const GAP = 5
const PAD = 6
const RING = 32
const PLOT = 40 // height of a column chart
const MOST_ROWS = 14 // a longer list takes the full width

const sum = (list, of) => list.reduce((n, x) => n + of(x), 0)
const rowTotal = (r) => sum(r.parts, (p) => p.value)

export function reportCharts({ doc, type, room, flow, margin: M, contentW, space, left }) {
  const pill = (x, top, w, h, color) => {
    const r = Math.min(w, h) / 2
    doc.setFillColor(...color)
    doc.roundedRect(x, top, w, h, r, r, 'F')
  }
  const dot = (x, mid, color) => {
    doc.setFillColor(...color)
    doc.circle(x + 1.1, mid, 1.1, 'F')
  }
  const frame = (x, top, w, h) => {
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.3)
    doc.roundedRect(x, top, w, h, 3, 3, 'S')
  }
  const legend = (items, x, mid) => {
    for (const l of items) {
      dot(x, mid, l.color)
      type(9, 'normal', SLATE)
      doc.text(l.name, x + 3.8, mid + 1.1)
      x += doc.getTextWidth(l.name) + 9
    }
  }
  const wrap = (text, size, style, width) => {
    type(size, style)
    return doc.splitTextToSize(text, width)
  }

  const HEADING = 6
  const heading = (text, note) => {
    type(14, 'bold', INK)
    doc.text(text, M, flow.y)
    if (note) {
      type(9.5, 'normal', GRAY)
      doc.text(note, M + contentW, flow.y, { align: 'right' })
    }
    flow.y += HEADING
  }

  // A column with a flat foot and a rounded top.
  const column = (x, base, w, h, color, rounded = true) => {
    const r = rounded ? Math.min(1, h, w / 2) : 0
    const k = r * 0.45
    doc.setFillColor(...color)
    doc.lines(
      [[0, r - h], [0, k - r, r - k, -r, r, -r], [w - 2 * r, 0], [r - k, 0, r, r - k, r, r], [0, h - r]],
      x, base, [1, 1], 'F', true
    )
  }

  // ---------- Key figures: [{ label, value, detail, pct }] ----------
  const tiles = (list) => {
    const w = (contentW - GAP * (list.length - 1)) / list.length
    const h = 31
    flow.y -= 3
    room(h)
    list.forEach((t, i) => {
      const x = M + i * (w + GAP)
      frame(x, flow.y, w, h)
      type(9.5, 'normal', SLATE)
      doc.text(t.label, x + 5, flow.y + 7.5)
      type(21, 'bold', INK)
      doc.text(t.value, x + 5, flow.y + 17)
      type(8.5, 'normal', GRAY)
      doc.text(t.detail, x + 5, flow.y + 22.3)
      pill(x + 5, flow.y + 25.4, w - 10, 1.8, TRACK)
      if (t.pct > 0) pill(x + 5, flow.y + 25.4, Math.max(1.8, ((w - 10) * t.pct) / 100), 1.8, BLUE)
    })
    flow.y += h + 11
  }

  // ---------- What stands out: [{ label, value, detail }], three in a row ----------
  const findings = (title, list) => {
    const perRow = list.length === 4 ? 2 : 3
    const w = contentW / perRow
    const ready = list.map((f) => ({ ...f, lines: wrap(f.value, 12, 'bold', w - 9) }))
    const lines = []
    for (let i = 0; i < ready.length; i += perRow) lines.push(ready.slice(i, i + perRow))
    const heights = lines.map((l) => Math.max(...l.map((f) => f.lines.length)) * 5 + 14)
    room(HEADING + sum(heights, (h) => h))
    heading(title)
    lines.forEach((line, k) => {
      line.forEach((f, i) => {
        const x = M + i * w
        pill(x, flow.y, 0.9, heights[k] - 5, BLUE)
        type(9, 'normal', GRAY)
        doc.text(f.label, x + 4, flow.y + 2.8)
        type(12, 'bold', INK)
        f.lines.forEach((text, n) => doc.text(text, x + 4, flow.y + 8.2 + n * 5))
        type(9.5, 'normal', SLATE)
        doc.text(f.detail, x + 4, flow.y + 8 + f.lines.length * 5)
      })
      flow.y += heights[k]
    })
    flow.y += 7
  }

  // ---------- Won to the right, lost to the left, one line for each club ----------
  const winLoss = (title, note, clubs) => {
    const [nameX, nameW] = [M + 11, 62]
    const rateX = M + contentW - 19
    const boxersX = M + contentW - 1
    const plotX = nameX + nameW + 7
    const plotW = rateX - 17 - plotX
    const most = [Math.max(0, ...clubs.map((c) => c.losses)), Math.max(0, ...clubs.map((c) => c.wins))]
    const unit = plotW / Math.max(1, most[0] + most[1])
    const zero = plotX + most[0] * unit
    const rows = clubs.map((c) => {
      const lines = wrap(c.name, 10, 'bold', nameW)
      return { ...c, lines, h: 3.6 + lines.length * 4.1 }
    })
    const columns = () => {
      type(9, 'bold', SLATE)
      doc.text('Club', nameX, flow.y)
      legend([{ name: 'Lost', color: LOST }, { name: 'Won', color: GREEN }], plotX, flow.y - 1.1)
      type(9, 'bold', SLATE)
      doc.text('Win rate', rateX, flow.y, { align: 'right' })
      doc.text('Boxers', boxersX, flow.y, { align: 'right' })
      doc.setDrawColor(...LINE)
      doc.setLineWidth(0.3)
      doc.line(M, flow.y + 2.6, M + contentW, flow.y + 2.6)
      flow.y += 4.4
    }
    const need = sum(rows, (r) => r.h)
    // Kept on one page when it fits there; a longer list starts here and goes on.
    room(HEADING + 6 + (need < space() - 20 ? need : sum(rows.slice(0, 6), (r) => r.h)))
    heading(title, note)
    flow.y += 1
    columns()
    rows.forEach((r) => {
      if (room(r.h, 24)) columns()
      const mid = flow.y + r.h / 2
      type(10, 'bold', r.rank === 1 ? ORANGE : GRAY)
      doc.text(String(r.rank), M + 4, mid + 1.3, { align: 'center' })
      type(10, 'bold', INK)
      r.lines.forEach((text, i) => doc.text(text, nameX, mid + 1.3 + (i - (r.lines.length - 1) / 2) * 4.1))
      const h = 3.6
      type(9, 'bold', SLATE)
      if (r.losses) {
        const w = r.losses * unit - 0.4
        pill(zero - 0.4 - w, mid - h / 2, w, h, LOST)
        doc.text(String(r.losses), zero - 1.9 - w, mid + 1.1, { align: 'right' })
      }
      type(9, 'bold', INK)
      if (r.wins) {
        const w = r.wins * unit - 0.4
        pill(zero + 0.4, mid - h / 2, w, h, GREEN)
        doc.text(String(r.wins), zero + 1.9 + w, mid + 1.1)
      }
      doc.setDrawColor(...LOST)
      doc.setLineWidth(0.25)
      doc.line(zero, flow.y, zero, flow.y + r.h)
      type(10, 'bold', INK)
      doc.text(`${r.rate}%`, rateX, mid + 1.3, { align: 'right' })
      type(10, 'normal', SLATE)
      doc.text(String(r.boxers), boxersX, mid + 1.3, { align: 'right' })
      flow.y += r.h
    })
    flow.y += 10
  }

  // ---------- A grid of numbers, darker where there are more ----------
  // Above it a graph of each column's total, split into the `parts` of `keys`.
  // columns: [{ label, sub, parts: [value] }]; rows: [{ label, values, total }]
  const heatmap = (title, note, keys, columns, rows) => {
    const [nameW, totalW] = [58, 13]
    const cell = Math.min(15, (contentW - nameW - totalW) / columns.length)
    const cellH = 6.6
    type(8, 'bold')
    const headH = Math.max(...columns.map((c) => Math.max(doc.getTextWidth(c.label), doc.getTextWidth(c.sub)))) + 4
    const ready = rows.map((r) => {
      const lines = wrap(r.label, 9.5, 'bold', nameW - 4)
      return { ...r, lines, h: Math.max(cellH, lines.length * 4 + 2.4) }
    })
    const most = Math.max(1, ...rows.flatMap((r) => r.values))
    const totalX = M + nameW + cell * columns.length + totalW - 2
    const head = () => {
      columns.forEach((c, i) => {
        const x = M + nameW + (i + 0.5) * cell
        const two = c.sub ? 1.6 : 0
        type(8, 'bold', INK)
        doc.text(c.label, x + 1 - two, flow.y + headH - 2, { angle: 90 })
        type(8, 'bold', ORANGE)
        if (c.sub) doc.text(c.sub, x + 1 + two, flow.y + headH - 2, { angle: 90 })
      })
      type(9, 'bold', SLATE)
      doc.text('Total', totalX, flow.y + headH - 2, { align: 'right' })
      flow.y += headH
    }
    const tall = 20
    const graph = () => {
      const totals = columns.map((c) => sum(c.parts, (v) => v))
      const highest = Math.max(1, ...totals)
      const base = flow.y + tall + 5
      legend(keys.filter((k) => k.count), M, base - 1.2)
      columns.forEach((c, i) => {
        const w = Math.min(9, cell * 0.7)
        const cx = M + nameW + (i + 0.5) * cell
        const last = c.parts.reduce((at, v, k) => (v ? k : at), -1)
        let foot = base
        c.parts.forEach((v, k) => {
          if (!v) return
          const h = (tall * v) / highest
          column(cx - w / 2, foot, w, h - (k === last ? 0 : 0.4), keys[k].color, k === last)
          foot -= h
        })
        type(9.5, 'bold', INK)
        doc.text(String(totals[i]), cx, foot - 1.4, { align: 'center' })
      })
      doc.setDrawColor(...LOST)
      doc.setLineWidth(0.25)
      doc.line(M + nameW, base, M + nameW + cell * columns.length, base)
      flow.y = base
    }
    const need = tall + 5 + sum(ready, (r) => r.h)
    room(HEADING + headH + (need < space() - headH - 20 ? need : tall + 5 + sum(ready.slice(0, 6), (r) => r.h)))
    heading(title, note)
    graph()
    head()
    ready.forEach((r) => {
      if (room(r.h, 21)) head()
      const mid = flow.y + r.h / 2
      type(9.5, 'bold', INK)
      r.lines.forEach((text, i) => doc.text(text, M, mid + 1.2 + (i - (r.lines.length - 1) / 2) * 4))
      r.values.forEach((v, i) => {
        // One blue, from pale to full.
        const deep = v ? 0.16 + 0.84 * (v / most) : 0
        const fill = v ? BLUE.map((c) => Math.round(255 - (255 - c) * deep)) : [247, 248, 250]
        doc.setFillColor(...fill)
        doc.roundedRect(M + nameW + i * cell + 0.4, flow.y + 0.4, cell - 0.8, r.h - 0.8, 1, 1, 'F')
        if (!v) return
        type(9.5, 'bold', deep > 0.75 ? WHITE : INK)
        doc.text(String(v), M + nameW + (i + 0.5) * cell, mid + 1.2, { align: 'center' })
      })
      type(10, 'bold', INK)
      doc.text(String(r.total), totalX, mid + 1.2, { align: 'right' })
      flow.y += r.h
    })
    flow.y += 11
  }

  // ---------- Panels ----------
  // Each has a heading, a note and one of: `ring` parts [{ name, count,
  // percent, color }], bar `rows` [{ label, sub, parts: [{ value, color }] }]
  // with an optional `legend`, or `columns` [{ label, value }].
  const barRows = (panel, width) => {
    const count = panel.wide ? 2 : 1
    const colW = (width - PAD * 2 - (count - 1) * 10) / count
    const rows = panel.rows.map((r) => {
      type(9.5, 'bold')
      const text = r.sub ? `${r.label}  ` : r.label
      const oneLine = doc.getTextWidth(text) + (r.sub ? doc.getTextWidth(r.sub) : 0) <= colW - 12
      const lines = oneLine ? [r.label] : doc.splitTextToSize(r.label, colW - 12)
      return { ...r, lines, subX: oneLine ? doc.getTextWidth(text) : 0, h: (lines.length + (r.sub && !oneLine ? 1 : 0)) * 4.2 + 6 }
    })
    const each = Math.ceil(rows.length / count)
    const cols = Array.from({ length: count }, (_, k) => rows.slice(k * each, (k + 1) * each))
    return { cols, colW, height: Math.max(...cols.map((l) => sum(l, (r) => r.h))) }
  }

  const legendH = (panel) => (panel.legend?.length > 1 ? 7 : 0)
  const bodyH = (panel, width) =>
    panel.ring ? Math.max(RING, panel.ring.length * 7.5) + 4 : panel.columns ? PLOT : barRows(panel, width).height
  const panelH = (panel, width) => 16 + legendH(panel) + bodyH(panel, width) + 3

  const drawRing = (panel, x, top, width, height) => {
    const total = sum(panel.ring, (p) => p.count)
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
    const lx = x + PAD + RING + 7
    const right = Math.min(x + width - PAD, lx + 70)
    let ly = mid - (panel.ring.length * 7.5) / 2 + 3.75
    for (const p of panel.ring) {
      dot(lx, ly, p.color)
      type(9.5, 'normal', SLATE)
      doc.text(p.name, lx + 4.2, ly + 1.2)
      type(9, 'normal', GRAY)
      doc.text(`${p.percent}%`, right, ly + 1.2, { align: 'right' })
      type(10.5, 'bold', INK)
      doc.text(String(p.count), right - 10, ly + 1.2, { align: 'right' })
      ly += 7.5
    }
  }

  const drawBars = (panel, x, top, width, height) => {
    const { cols, colW, height: need } = barRows(panel, width)
    const most = panel.most || Math.max(1, ...panel.rows.map(rowTotal))
    // Spare height is shared out between the rows.
    const extra = Math.min(5, Math.max(0, height - need) / Math.max(...cols.map((l) => l.length)))
    cols.forEach((list, k) => {
      const left = x + PAD + k * (colW + 10)
      let ry = top
      for (const r of list) {
        const parts = r.parts.filter((p) => p.value)
        const total = rowTotal(r)
        type(9.5, 'bold', INK)
        r.lines.forEach((line, i) => doc.text(line, left, ry + 3 + i * 4.2))
        doc.text(String(total), left + colW, ry + 3, { align: 'right' })
        if (r.sub) {
          type(9.5, 'bold', ORANGE)
          doc.text(r.sub, left + r.subX, ry + 3 + (r.subX ? 0 : r.lines.length * 4.2))
        }
        const barY = ry + r.h - 5
        pill(left, barY, colW, 2.4, TRACK)
        const gap = 0.6
        const full = (colW * total) / most - gap * Math.max(0, parts.length - 1)
        let bx = left
        for (const p of parts) {
          const w = Math.max(1.2, (full * p.value) / total)
          pill(bx, barY, w, 2.4, p.color)
          bx += w + gap
        }
        ry += r.h + extra
      }
    })
  }

  const drawColumns = (panel, x, top, width, height) => {
    const list = panel.columns
    const total = sum(list, (c) => c.value)
    const most = Math.max(1, ...list.map((c) => c.value))
    const base = top + height - 7
    const step = (width - PAD * 2) / list.length
    const w = Math.min(13, step * 0.6)
    const tall = base - top - 6
    list.forEach((c, i) => {
      const cx = x + PAD + (i + 0.5) * step
      const h = (tall * c.value) / most
      if (h) column(cx - w / 2, base, w, h, BLUE)
      type(10, 'bold', INK)
      const text = String(c.value)
      const percent = step > 17 && c.value ? ` ${Math.round((c.value / total) * 100)}%` : ''
      const textW = doc.getTextWidth(text)
      doc.setFontSize(8.5)
      const both = textW + (percent ? doc.getTextWidth(percent) : 0)
      doc.setFontSize(10)
      doc.text(text, cx - both / 2, base - h - 1.8)
      type(8.5, 'normal', GRAY)
      if (percent) doc.text(percent, cx - both / 2 + textW, base - h - 1.8)
      type(9, 'normal', SLATE)
      doc.text(c.label, cx, base + 4.6, { align: 'center' })
    })
    doc.setDrawColor(...LOST)
    doc.setLineWidth(0.3)
    doc.line(x + PAD, base, x + width - PAD, base)
  }

  const drawPanel = (panel, x, y, width, height) => {
    frame(x, y, width, height)
    type(11.5, 'bold', INK)
    doc.text(panel.heading, x + PAD, y + 8.5)
    if (panel.note) {
      type(9, 'normal', GRAY)
      doc.text(panel.note, x + width - PAD, y + 8.5, { align: 'right' })
    }
    let top = y + 15
    if (legendH(panel)) {
      legend(panel.legend, x + PAD, top + 0.6)
      top += legendH(panel)
    }
    const left = y + height - top
    if (panel.ring) drawRing(panel, x, top - 2, width, left - 1)
    else if (panel.columns) drawColumns(panel, x, top, width, left - 2)
    else drawBars(panel, x, top, width, left - 3)
  }

  // Splits panels over two columns so both end as level as possible.
  const half = (contentW - GAP) / 2
  const stackH = (list) => sum(list, (p) => panelH(p, half)) + GAP * Math.max(0, list.length - 1)
  const balance = (list) => {
    let best = null
    for (let mask = 0; mask < 1 << (list.length - 1); mask++) {
      const sides = [[], []]
      // The first panel always stays top left.
      list.forEach((p, i) => sides[i && (mask >> (i - 1)) & 1].push(p))
      if (!sides[1].length) continue
      const [a, b] = sides.map(stackH)
      if (!best || Math.max(a, b) < best.height - 0.01) best = { sides, height: Math.max(a, b) }
    }
    return best
  }

  const panels = (title, note, list) => {
    let begun = false
    // Draws one block of panels, with the section heading before the first.
    const place = (height, draw) => {
      room(height + (begun ? 0 : HEADING), begun ? 21 : 26)
      if (!begun) heading(title, note)
      begun = true
      draw()
      flow.y += height + GAP
    }
    const wide = (panel) => {
      const p = { ...panel, wide: true }
      const height = panelH(p, contentW)
      place(height, () => drawPanel(p, M, flow.y, contentW, height))
    }
    const pairs = ({ sides, height }) =>
      place(height, () =>
        sides.forEach((side, k) => {
          const more = (height - stackH(side)) / side.length
          let y = flow.y
          for (const p of side) {
            const h = panelH(p, half) + more
            drawPanel(p, M + k * (half + GAP), y, half, h)
            y += h + GAP
          }
        })
      )

    let group = []
    const flush = () => {
      while (group.length > 1) {
        // All of them on this page or the next one if they fit there, unless
        // that would leave much of this page empty.
        const page = space() - HEADING
        const free = left() - (begun ? 0 : HEADING)
        const fits = (n, height) => balance(group.slice(0, n)).height <= height
        let n = group.length
        while (n > 2 && !fits(n, free)) n -= 1
        if (!fits(n, free) || (free < 90 && n < group.length)) {
          n = group.length
          while (n > 2 && !fits(n, page)) n -= 1
        }
        const some = group.splice(0, n)
        const best = balance(some)
        const [a, b] = best.sides.map(stackH)
        const flat = some.reduce((at, p, i) => (p.ring ? at : i), -1)
        // Three can be too uneven for two columns: the last graph takes the full width.
        if (n === 3 && Math.abs(a - b) > 30 && flat >= 0) {
          const [last] = some.splice(flat, 1)
          pairs(balance(some))
          wide(last)
        } else pairs(best)
      }
      group.splice(0).forEach(wide)
    }
    for (const p of list) {
      if (!p.rows || p.rows.length <= MOST_ROWS) {
        group.push(p)
        continue
      }
      flush()
      const most = Math.max(1, ...p.rows.map(rowTotal))
      const size = 32
      for (let k = 0; k * size < p.rows.length; k++) {
        wide({ ...p, most, heading: k ? `${p.heading} (continued)` : p.heading, rows: p.rows.slice(k * size, (k + 1) * size) })
      }
    }
    flush()
    flow.y += 6
  }

  return { tiles, findings, winLoss, heatmap, panels }
}

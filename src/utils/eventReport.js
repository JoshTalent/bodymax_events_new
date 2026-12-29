import { clubKey, clubStandings, resultRows, resultTotals } from './results.js'
import { weighInRows, weighInTotals } from './weighIn.js'

// Every number of the event report. Shared by the Report page and its PDF so
// the screen and the paper always say the same thing.

// Entries that never became part of the event.
const LEFT_OUT = new Set(['rejected', 'withdrawn'])

export const share = (n, total) => (total ? Math.round((n / total) * 100) : 0)

// Whole percentages of the parts of one total, always adding up to 100.
export function shares(values) {
  const total = values.reduce((n, v) => n + v, 0)
  if (!total) return values.map(() => 0)
  const exact = values.map((v) => (v / total) * 100)
  const out = exact.map(Math.floor)
  const spare = 100 - out.reduce((n, v) => n + v, 0)
  exact
    .map((v, i) => [v - out[i], i])
    .sort((a, b) => b[0] - a[0])
    .slice(0, spare)
    .forEach(([, i]) => (out[i] += 1))
  return out
}

const tally = (items, labelOf) => {
  const groups = new Map()
  for (const item of items) {
    const label = labelOf(item)
    if (label) groups.set(label, (groups.get(label) || 0) + 1)
  }
  return [...groups].map(([label, value]) => ({ label, value }))
}

export function eventReport({ event, registrations, bouts }) {
  const isPro = event?.eventType === 'professional'
  const entries = (registrations || []).filter((r) => !LEFT_OUT.has(r.status))
  const { rows, waiting } = resultRows(bouts, isPro)
  const totals = resultTotals(rows, waiting)
  const won = rows.filter((r) => r.state === 'won')
  const noWinner = rows.filter((r) => r.state === 'nowinner')
  const scale = weighInRows(event, entries)

  // ---------- Clubs ----------
  const clubOf = (reg) => {
    const name = String(reg.clubName || reg.boxerId?.clubName || '').trim()
    const key = clubKey(name)
    return key === 'unattached' ? { name: '', key: '' } : { name, key }
  }
  const clubs = new Map(
    clubStandings(rows).map((c) => [clubKey(c.name), { ...c, key: clubKey(c.name), boxers: 0 }])
  )
  let withoutClub = 0
  for (const r of entries) {
    const { name, key } = clubOf(r)
    if (!key) {
      withoutClub += 1
      continue
    }
    if (!clubs.has(key)) clubs.set(key, { name, key, wins: 0, losses: 0, boxers: 0 })
    clubs.get(key).boxers += 1
  }
  const standings = [...clubs.values()].sort(
    (a, b) => !!(b.wins + b.losses) - !!(a.wins + a.losses) || b.wins - a.wins || a.losses - b.losses || b.boxers - a.boxers || a.name.localeCompare(b.name)
  )
  // Clubs with the same record share a rank; without a decided bout there is none.
  standings.forEach((c) => {
    const fought = c.wins + c.losses
    c.rank = fought ? standings.findIndex((o) => o.wins === c.wins && o.losses === c.losses) + 1 : null
    c.rate = fought ? share(c.wins, fought) : null
  })

  // ---------- Boxers ----------
  const classLabelOf = (r) => (isPro && r.reg.boxerId?.professional?.division) || r.classLabel || 'Not set'
  const classes = new Map()
  scale.forEach((r) => {
    const label = classLabelOf(r)
    const [name, ...range] = label.split(/\s*·\s*/)
    const c = classes.get(label) || { label: name, range: range.join(' · '), order: label === 'Not set' ? Infinity : r.classOrder, men: 0, women: 0, value: 0, clubs: {}, bouts: [] }
    c.value += 1
    if (r.gender === 'M') c.men += 1
    if (r.gender === 'F') c.women += 1
    const { key } = clubOf(r.reg)
    c.clubs[key] = (c.clubs[key] || 0) + 1 // '' for boxers without a club
    classes.set(label, c)
  })

  const ageOrder = (label) => {
    const i = (event?.ageCategories || []).indexOf(label)
    return i < 0 ? 999 : i
  }
  const ages = tally(entries, (r) => r.category?.age || r.boxerId?.ageCategory || 'Not set').sort(
    (a, b) => ageOrder(a.label) - ageOrder(b.label) || a.label.localeCompare(b.label)
  )

  // ---------- Bouts ----------
  const methods = tally([...won, ...noWinner], (r) => r.method).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
  const stopped = won.filter((r) => /^(KO|TKO|RSC|RTD)$/i.test(r.method) && Number(r.round) > 0)
  // Each decided bout goes to the weight class its boxers entered.
  const classOfEntry = new Map(scale.map((r) => [r.id, classLabelOf(r)]))
  for (const r of [...won, ...noWinner]) {
    classes.get(classOfEntry.get(r.red.id) || classOfEntry.get(r.blue.id))?.bouts.push(r)
  }
  // How the judges voted, and how far apart the boxers were on average.
  const judged = { Unanimous: 0, Majority: 0, Split: 0 }
  const margins = []
  for (const r of won) {
    const vote = `${r.method} ${r.verdict}`.match(/unanimous|majority|split/i)?.[0].toLowerCase()
    const name = Object.keys(judged).find((k) => k.toLowerCase() === vote)
    if (name) judged[name] += 1
    if (r.scores.length) margins.push(r.scores.reduce((n, s) => n + s.pair[0] - s.pair[1], 0) / r.scores.length)
  }
  const lastRound = Math.max(0, ...stopped.map((r) => Number(r.round)))
  const rounds = Array.from({ length: lastRound }, (_, i) => ({
    label: `Round ${i + 1}`,
    value: stopped.filter((r) => Number(r.round) === i + 1).length,
  }))

  return {
    isPro,
    rows,
    won,
    noWinner,
    totals,
    boxers: entries.length,
    men: scale.filter((r) => r.gender === 'M').length,
    women: scale.filter((r) => r.gender === 'F').length,
    clubs: standings,
    withoutClub,
    classes: [...classes.values()].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label)),
    ages: ages.length === 1 && ages[0].label === 'Not set' ? [] : ages,
    methods,
    rounds,
    judged,
    margins,
    corners: { red: won.filter((r) => r.winner.corner === 'red').length, blue: won.filter((r) => r.winner.corner === 'blue').length },
    // Professional weigh-ins are not kept in this system.
    weighIn: isPro
      ? null
      : {
          ...weighInTotals(scale),
          recorded: scale.filter((r) => r.state === 'recorded').length,
          outsideList: scale.filter((r) => r.state === 'outside'),
        },
  }
}

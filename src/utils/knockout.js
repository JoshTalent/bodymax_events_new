// Championship (knockout) draws. Shared by the server, which makes the draw,
// and the pages that show it, so both always agree on classes and rounds.
//
// Every bout of a knockout carries `bracket: { stage, slot }`:
//   stage  how far it is from the final: 0 final, 1 semi-final, 2 quarter-final
//   slot   its place in that round, counted from the top
// A bout's winner goes to `parentBoutId`, into the corner named by `feedSide`.

import { ELIGIBLE_STATUS, genderOf } from './drawEngine.js'

const idOf = (ref) => (ref ? String(ref._id || ref) : '')

export const isKnockout = (event) => event?.format === 'knockout' && event?.eventType !== 'professional'

// Still waiting for the winner of an earlier bout.
export const isWaiting = (b) => !!b?.bracket && (!b.boxerAId || !b.boxerBId) && !['completed', 'walkover'].includes(b.status)

export const roundName = (stage) => ['Final', 'Semi-final', 'Quarter-final'][stage] || `Round of ${2 ** (stage + 1)}`
export const roundTitle = (stage) => (stage === 1 || stage === 2 ? `${roundName(stage)}s` : roundName(stage))

// ---------- Classes ----------

const GENDERS = { M: 'Men', F: 'Women' }

export const classKey = (c) => JSON.stringify([c?.weight || '', c?.age || '', c?.gender || ''])

// "Lightweight · 57–60 kg" → { name: 'Lightweight', range: '57–60 kg', group: 'Men, Elite' }
export function classParts(c) {
  const [name, ...range] = String(c?.weight || '').split(/\s*·\s*/)
  return { name: name || 'Open class', range: range.join(' · '), group: [GENDERS[c?.gender], c?.age].filter(Boolean).join(', ') }
}

const classOrder = (event) => {
  const place = (list, value) => {
    const i = (list || []).indexOf(value)
    return i < 0 ? 999 : i
  }
  return (a, b) =>
    place(event?.weightCategories, a.weight) - place(event?.weightCategories, b.weight) ||
    place(event?.ageCategories, a.age) - place(event?.ageCategories, b.age) ||
    (a.gender === b.gender ? 0 : a.gender === 'M' ? -1 : 1)
}

// Boxers knocked out in an earlier draw can be drawn again.
export const canBeDrawn = (reg) => ELIGIBLE_STATUS.includes(reg.status) || reg.status === 'eliminated'

// Groups the entries into championship classes: weight, age group and gender.
// Boxers who cannot be placed come back with what is missing.
export function classesOf(event, entries) {
  const groups = new Map()
  const incomplete = []
  for (const reg of entries || []) {
    if (!canBeDrawn(reg)) continue
    const weight = reg.category?.weight || ''
    const age = (event?.ageCategories || []).length ? reg.category?.age || '' : ''
    const gender = genderOf(reg) || ''
    const missing = [
      event?.weightCategories?.length && !event.weightCategories.includes(weight) && 'weight class',
      event?.ageCategories?.length && !event.ageCategories.includes(age) && 'age group',
      !gender && 'gender',
    ].filter(Boolean)
    if (missing.length) {
      incomplete.push({ reg, missing })
      continue
    }
    const key = classKey({ weight, age, gender })
    if (!groups.has(key)) groups.set(key, { key, weight, age, gender, boxers: [] })
    groups.get(key).boxers.push(reg)
  }
  return { classes: [...groups.values()].sort(classOrder(event)), incomplete }
}

export const sortClasses = (event, classes) => [...classes].sort(classOrder(event))

// ---------- Draw ----------

function shuffled(list, random) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

// Halves a group, sharing every club out evenly between the two halves. Doing
// this at each round keeps clubmates apart for as long as the numbers allow.
function halves(boxers, random) {
  const clubs = new Map()
  for (const b of shuffled(boxers, random)) {
    const key = b.club || `alone:${b.id}`
    if (!clubs.has(key)) clubs.set(key, [])
    clubs.get(key).push(b)
  }
  const sides = [[], []]
  let next = random() < 0.5 ? 0 : 1
  for (const b of [...clubs.values()].flat()) {
    sides[next].push(b)
    next = 1 - next
  }
  return sides
}

// boxers: [{ id, club }]. Returns every bout of the class as
// { stage, slot, a, b }, where a corner is null until an earlier bout fills it.
// With uneven numbers some boxers simply start one round later.
export function drawClass(boxers, random = Math.random) {
  if (!boxers.length) return []
  if (boxers.length === 1) return [{ stage: 0, slot: 0, a: boxers[0].id, b: null }]
  const bouts = []
  const place = (group, stage, slot) => {
    const corners = halves(group, random).map((half, side) => {
      if (half.length === 1) return half[0].id
      place(half, stage + 1, slot * 2 + side)
      return null
    })
    bouts.push({ stage, slot, a: corners[0], b: corners[1] })
  }
  place(boxers, 0, 0)
  return bouts
}

// Adds bouts to the running order after everything of their round or earlier,
// so all classes box their early rounds first and the finals close the event.
export function addToRunningOrder(card, added) {
  const out = [...card]
  for (const bout of [...added].sort((x, y) => y.bracket.stage - x.bracket.stage)) {
    let at = out.length
    while (at > 0 && (out[at - 1].bracket?.stage ?? Infinity) < bout.bracket.stage) at -= 1
    out.splice(at, 0, bout)
  }
  return out
}

// ---------- Reading a draw ----------

// For each bout, the earlier bouts that fill its corners: id → { A, B }.
export function feedersOf(bouts) {
  const map = new Map()
  for (const b of bouts || []) {
    const parent = idOf(b.parentBoutId)
    if (!parent || !b.feedSide) continue
    if (!map.has(parent)) map.set(parent, {})
    map.get(parent)[b.feedSide] = b
  }
  return map
}

// Fills empty corners with "Winner of bout 3" for lists that need a name there.
export function withPlaceholders(bouts, label = (n) => `Winner of bout ${n}`) {
  const feeders = feedersOf(bouts)
  return (bouts || []).map((b) => {
    if (!isWaiting(b)) return b
    const from = feeders.get(idOf(b)) || {}
    const corner = (reg, feeder) => reg || (feeder ? { placeholder: true, boxerId: { fullName: label(feeder.boutNumber) } } : null)
    return { ...b, boxerAId: corner(b.boxerAId, from.A), boxerBId: corner(b.boxerBId, from.B) }
  })
}

// Rounds of one class, first round first: [{ stage, bouts }].
export function roundsOf(bouts) {
  const rounds = new Map()
  for (const b of bouts) {
    if (!rounds.has(b.bracket.stage)) rounds.set(b.bracket.stage, [])
    rounds.get(b.bracket.stage).push(b)
  }
  return [...rounds]
    .sort(([a], [b]) => b - a)
    .map(([stage, list]) => ({ stage, bouts: list.sort((x, y) => x.bracket.slot - y.bracket.slot) }))
}

export function championOf(bouts) {
  const final = bouts.find((b) => b.bracket?.stage === 0)
  if (!final || !['completed', 'walkover'].includes(final.status) || !final.winnerId) return null
  return [final.boxerAId, final.boxerBId].find((r) => r && idOf(r) === idOf(final.winnerId)) || null
}

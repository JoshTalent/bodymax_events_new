// Turns the raw card into result rows. Shared by the Results page and its PDF
// so both always say the same thing about who won and who lost.

import { pointsOf } from './points.js'
import { isWaiting } from './knockout.js'

const idOf = (ref) => (ref ? String(ref._id || ref) : '')

// Results that name a boxer on record but have no real winner.
const NO_WINNER = /^(no contest|technical draw)$/i

function cornerOf(reg, corner, knockdowns, isPro) {
  if (!reg?._id) return null
  const boxer = reg.boxerId || {}
  const pro = boxer.professional || {}
  const name = (isPro && pro.ringName) || boxer.fullName || ''
  if (!name) return null
  return {
    id: idOf(reg),
    corner,
    name,
    club: reg.clubName || boxer.clubName || '',
    photo: pro.photos?.headshotUrl || boxer.photoUrl || '',
    weight: (isPro && pro.division) || reg.category?.weight || boxer.weightCategory || '',
    age: reg.category?.age || boxer.ageCategory || '',
    gender: boxer.gender || reg.category?.gender || '',
    knockdowns: Number(knockdowns) || 0,
  }
}

const isRealResult = (b) => b.status === 'completed' && !!b.boxerAId && !!b.boxerBId

// A boxer boxes once per event, except in a knockout bracket. Older draws can
// leave a second, unfought copy behind: keep the best place for each boxer
// (same order of preference as "Remove duplicates" in the draw room).
function leftoverIds(bouts) {
  if (bouts.some((b) => b.bracket || b.parentBoutId)) return new Set()
  const rank = (b) => [
    isRealResult(b) || b.status === 'in_progress' ? 1 : 0,
    b.category?.weight ? 1 : 0,
    new Date(b.createdAt || 0).getTime(),
  ]
  const better = (x, y) => {
    const a = rank(x)
    const c = rank(y)
    const i = a.findIndex((v, k) => v !== c[k])
    return i >= 0 && a[i] > c[i]
  }
  const best = new Map()
  for (const b of bouts) {
    for (const reg of [b.boxerAId, b.boxerBId]) {
      const key = idOf(reg)
      if (key && (!best.has(key) || better(b, best.get(key)))) best.set(key, b)
    }
  }
  const out = new Set()
  for (const b of bouts) {
    if (rank(b)[0]) continue // never hide a real result
    if ([b.boxerAId, b.boxerBId].some((r) => r && best.get(idOf(r)) !== b)) out.add(String(b._id))
  }
  return out
}

// state: 'won' (winner and loser known), 'nowinner' (draw / no contest),
// 'pending' (still to box) or 'bye' (no opponent). Championship bouts whose
// boxers are not known yet are only counted, in `waiting`.
export function resultRows(bouts, isPro = false) {
  const leftovers = leftoverIds(bouts || [])
  const rows = []
  const waiting = (bouts || []).filter(isWaiting).length
  for (const b of [...(bouts || [])].sort((x, y) => (x.boutNumber || 0) - (y.boutNumber || 0))) {
    if (leftovers.has(String(b._id)) || isWaiting(b)) continue
    const red = cornerOf(b.boxerAId, 'red', b.result?.knockdownsA, isPro)
    const blue = cornerOf(b.boxerBId, 'blue', b.result?.knockdownsB, isPro)
    if (!red && !blue) continue

    const recorded = b.status === 'completed' || b.status === 'walkover'
    const method = b.result?.proMethod || b.result?.method || (b.status === 'walkover' ? 'Walkover' : recorded ? 'Decision' : '')
    const winnerId = idOf(b.winnerId || b.result?.winnerId)
    const winner = recorded ? [red, blue].find((c) => c && c.id === winnerId) || null : null
    const loser = winner ? (winner === red ? blue : red) : null
    const state =
      !red || !blue ? 'bye'
        : !recorded ? 'pending'
          : winner && !NO_WINNER.test(method) ? 'won' : 'nowinner'

    // Points and knockdowns are stored red first; read them winner first.
    const flip = state === 'won' && winner === blue
    const pair = (a, c) => (flip ? `${c}-${a}` : `${a}-${c}`)
    const { scores, verdict } = pointsOf(recorded ? b.result : null, { bWon: flip })
    const knockdowns = recorded && red && blue && red.knockdowns + blue.knockdowns > 0 ? pair(red.knockdowns, blue.knockdowns) : ''

    const weight = b.category?.weight || red?.weight || blue?.weight || ''
    const [className, ...range] = weight.split(/\s*·\s*/)
    rows.push({
      id: String(b._id),
      bout: b,
      number: b.boutNumber,
      state,
      status: b.status,
      red,
      blue,
      winner,
      loser,
      method,
      round: b.result?.round || null,
      scores,
      verdict,
      knockdowns,
      titleChanged: !!b.result?.titleChanged,
      notes: b.result?.notes || '',
      title: b.titleFight ? b.titleName || 'Title fight' : '',
      weight,
      className: range.length ? className : weight,
      classRange: range.join(' · '),
      roundName: b.bracket ? [b.roundName, { M: 'Men', F: 'Women' }[b.category?.gender]].filter(Boolean).join(' · ') : '',
      age: b.category?.age || red?.age || blue?.age || '',
    })
  }
  return { rows, waiting, hiddenCopies: leftovers.size }
}

export function resultTotals(rows, waiting = 0) {
  const count = (fn) => rows.filter(fn).length
  const total = count((r) => r.state !== 'bye') + waiting
  const decided = count((r) => r.state === 'won' || r.state === 'nowinner')
  return {
    total,
    decided,
    pending: total - decided,
    walkovers: count((r) => r.state === 'won' && /walkover/i.test(r.method)),
    stoppages: count((r) => r.state === 'won' && /^(KO|TKO|RSC|RTD)$/i.test(r.method)),
    byes: count((r) => r.state === 'bye'),
    pct: total ? Math.round((decided / total) * 100) : 0,
  }
}

// The same club can be typed with other capitals or spaces.
export const clubKey = (name) => String(name || '').replace(/\s+/g, ' ').trim().toLowerCase()

// Wins and losses per club, best first.
export function clubStandings(rows) {
  const clubs = new Map()
  const add = (name, field) => {
    if (!name) return
    const key = clubKey(name)
    const c = clubs.get(key) || { name, wins: 0, losses: 0 }
    c[field] += 1
    clubs.set(key, c)
  }
  for (const r of rows) {
    if (r.state !== 'won') continue
    add(r.winner.club, 'wins')
    add(r.loser?.club, 'losses')
  }
  return [...clubs.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name))
}

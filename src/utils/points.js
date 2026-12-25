// Judges' points for one bout. The form, the server, the bout cards and the
// PDF all read them through here, so they always agree on who the judges chose.
//
// A card holds one judge's totals: boxerAScore (red), boxerBScore (blue) and,
// when a judge has both boxers level, `preferred` ('A' or 'B').

// Most bouts have three judges; some panels are larger.
export const MAX_JUDGES = 9

export const isScoredMethod = (method, isPro) =>
  isPro ? /^(unanimous|split|majority|technical) decision$/i.test(method || '') : method === 'Decision'

const total = (v) => (v === '' || v === null || v === undefined ? null : Number(v))
const isFull = (c) => total(c.boxerAScore) !== null && total(c.boxerBScore) !== null
const isBlank = (c) => total(c.boxerAScore) === null && total(c.boxerBScore) === null

// A boxer gets 10 points at most for a round.
const highest = (rounds) => (Number(rounds) || 12) * 10

const inRange = (v, rounds) => Number.isInteger(v) && v >= 0 && v <= highest(rounds)

// What must be put right before the points can be saved, or ''.
export function pointsProblem(cards, { rounds, isPro } = {}) {
  for (const [i, c] of (cards || []).entries()) {
    if (isBlank(c)) continue
    const judge = String(c.judgeName || '').trim() || `Judge ${i + 1}`
    if (!isFull(c)) return `${judge}: enter points for both boxers`
    const a = total(c.boxerAScore)
    const b = total(c.boxerBScore)
    if (!inRange(a, rounds) || !inRange(b, rounds)) {
      return `${judge}: points must be whole numbers from 0 to ${highest(rounds)}${rounds ? ` for ${rounds} round${Number(rounds) === 1 ? '' : 's'}` : ''}`
    }
    if (!isPro && a === b && !['A', 'B'].includes(c.preferred)) return `${judge} has both boxers level: choose who that judge prefers`
  }
  return ''
}

// How the judges voted. The boxer more than half of them chose wins, however
// many points were given in all. Cards not finished yet are left out.
export function countJudges(cards, { rounds } = {}) {
  let a = 0
  let b = 0
  let even = 0
  for (const c of cards || []) {
    if (!isFull(c) || !inRange(total(c.boxerAScore), rounds) || !inRange(total(c.boxerBScore), rounds)) continue
    const diff = total(c.boxerAScore) - total(c.boxerBScore)
    const pick = diff > 0 ? 'A' : diff < 0 ? 'B' : c.preferred
    if (pick === 'A') a += 1
    else if (pick === 'B') b += 1
    else even += 1
  }
  const judges = a + b + even
  const winner = a * 2 > judges ? 'A' : b * 2 > judges ? 'B' : null
  const against = winner === 'A' ? b : a
  const kind = !winner || judges < 3 ? '' : against ? 'Split' : even ? 'Majority' : 'Unanimous'
  return { a, b, even, judges, winner, kind }
}

// The points of a recorded bout, ready to show: winner's points first, or red
// first when nobody won. `bWon` says the blue corner won.
export function pointsOf(result, { bWon = false } = {}) {
  const cards = (result?.scorecards || []).filter(isFull)
  if (!cards.length) return { scores: [], verdict: '' }
  const pair = (a, b) => (bWon ? `${b}-${a}` : `${a}-${b}`)
  const { a, b, winner, kind } = countJudges(cards)
  // Professional methods already say split, unanimous or majority.
  const agrees = result.method === 'Decision' && winner === (bWon ? 'B' : 'A')
  return {
    scores: cards.map((c) => ({
      judge: c.judgeName || 'Judge',
      score: pair(c.boxerAScore, c.boxerBScore),
      // Level on points, so the judge's own choice decided it.
      level: c.boxerAScore === c.boxerBScore && !!c.preferred,
      pair: bWon ? [c.boxerBScore, c.boxerAScore] : [c.boxerAScore, c.boxerBScore],
      choice: c.preferred ? ((c.preferred === 'B') === bWon ? 0 : 1) : null,
    })),
    verdict: `${agrees && kind ? kind : 'Judges'} ${pair(a, b)}`,
  }
}

// The same result seen from swapped corners.
export function flipResult(result) {
  if (!result) return result
  return {
    ...result,
    knockdownsA: result.knockdownsB,
    knockdownsB: result.knockdownsA,
    scorecards: (result.scorecards || []).map((c) => ({
      ...c,
      boxerAScore: c.boxerBScore,
      boxerBScore: c.boxerAScore,
      boxerARounds: c.boxerBRounds,
      boxerBRounds: c.boxerARounds,
      preferred: c.preferred === 'A' ? 'B' : c.preferred === 'B' ? 'A' : c.preferred,
    })),
  }
}

// Points are for the people running the event, not for links anyone can open.
export function withoutPoints(bout) {
  if (!bout?.result?.scorecards) return bout
  const { scorecards, ...result } = bout.result
  return { ...bout, result }
}

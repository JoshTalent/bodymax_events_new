// Changes to the fight card worked out in the browser, matching what the server
// does, so every action shows at once. Bouts that do not change keep the same
// object, so only the cards that did change are drawn again.

import { flipResult } from './points.js'

export const idOf = (ref) => (ref ? String(ref._id || ref) : '')

export const isRealBout = (b) => !!(b.boxerAId?.boxerId?.fullName || b.boxerBId?.boxerId?.fullName)

// A fought bout, as opposed to a bye recorded as a walkover.
export const hasResult = (b) => ['completed', 'in_progress'].includes(b.status) && !!b.boxerAId && !!b.boxerBId

export const inOrder = (bouts) =>
  [...(bouts || [])].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || (a.boutNumber || 0) - (b.boutNumber || 0))

export const numbered = (ordered) =>
  ordered.map((b, i) => (b.sortOrder === i && b.boutNumber === i + 1 ? b : { ...b, sortOrder: i, boutNumber: i + 1 }))

// Moves a bout to `toIndex` within the bouts on screen (`scoped`). Bouts outside
// that scope keep their exact places on the full card.
export function moveBout(all, scoped, boutId, toIndex) {
  const ids = scoped.map(idOf)
  const from = ids.indexOf(boutId)
  if (from < 0 || toIndex < 0 || toIndex >= ids.length || from === toIndex) return null
  ids.splice(toIndex, 0, ids.splice(from, 1)[0])
  const byId = new Map(all.map((b) => [idOf(b), b]))
  const inScope = new Set(ids)
  let next = 0
  return numbered(inOrder(all).map((b) => (inScope.has(idOf(b)) ? byId.get(ids[next++]) : b)))
}

const change = (all, boutId, fn) => all.map((b) => (idOf(b) === boutId ? fn(b) : b))

export const patchBout = (all, boutId, patch) => change(all, boutId, (b) => ({ ...b, ...patch }))

// In a championship, earlier bouts then send their winners to the other corner.
export const swapCorners = (all, boutId) =>
  change(all, boutId, (b) => ({ ...b, boxerAId: b.boxerBId, boxerBId: b.boxerAId, result: flipResult(b.result) })).map((b) =>
    idOf(b.parentBoutId) === boutId ? { ...b, feedSide: b.feedSide === 'A' ? 'B' : 'A' } : b
  )

const bye = (b, notes) => {
  const lone = b.boxerAId || b.boxerBId || null
  return { ...b, status: 'walkover', winnerId: lone, loserId: null, result: { winnerId: idOf(lone), method: 'Walkover', round: null, notes } }
}

export function removeCorner(all, boutId, side) {
  return change(all, boutId, (b) => bye({ ...b, [side === 'A' ? 'boxerAId' : 'boxerBId']: null }, 'Removed from draw'))
}

export function fillCorner(all, boutId, side, reg) {
  return change(all, boutId, (b) => {
    const next = { ...b, [side === 'A' ? 'boxerAId' : 'boxerBId']: reg }
    return next.boxerAId && next.boxerBId
      ? { ...next, status: 'scheduled', winnerId: null, loserId: null, result: null }
      : bye(next, 'Bye in draw')
  })
}

export function deleteBouts(all, ids) {
  const gone = new Set(ids)
  return numbered(inOrder(all).filter((b) => !gone.has(idOf(b))))
}

// Puts a boxer's new details everywhere they appear.
export function updateEntry(workspace, reg) {
  const id = idOf(reg)
  const swap = (r) => (r && idOf(r) === id ? { ...r, ...reg, boxerId: { ...r.boxerId, ...reg.boxerId } } : r)
  const touches = (b) => [b.boxerAId, b.boxerBId, b.winnerId].some((r) => r && idOf(r) === id)
  return {
    ...workspace,
    registrations: workspace.registrations.map(swap),
    bouts: workspace.bouts.map((b) =>
      touches(b) ? { ...b, boxerAId: swap(b.boxerAId), boxerBId: swap(b.boxerBId), winnerId: typeof b.winnerId === 'object' ? swap(b.winnerId) : b.winnerId } : b
    ),
  }
}

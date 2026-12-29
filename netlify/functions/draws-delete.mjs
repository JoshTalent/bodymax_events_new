import { connectDB } from './_shared/db.js'
import Event from './_shared/models/Event.js'
import Bout from './_shared/models/Bout.js'
import { requireRole, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'
import { renumberBouts } from './_shared/renumberBouts.js'
import { releaseEntries } from './_shared/knockout.js'
import { classKey, isKnockout } from '../../src/utils/knockout.js'

export default async (event) => {
  event = await normalizeRequest(event)
  try {
    await requireRole('promoter')(event)

    if (event.httpMethod === 'OPTIONS') return success({})
    if (event.httpMethod !== 'POST') {
      return errorResponse({ message: 'Method not allowed', status: 405 })
    }

    const params = event.queryStringParameters || {}
    const { eventId } = params
    if (!eventId) return errorResponse({ message: 'eventId required', status: 400 })

    const body = JSON.parse(event.body || '{}')
    await connectDB()

    const ev = await Event.findById(eventId)
    if (!ev) return errorResponse({ message: 'Event not found', status: 404 })

    // Rounds depend on each other, so a championship class is deleted as a whole.
    if (isKnockout(ev)) {
      const picked = Array.isArray(body.boutIds) ? new Set(body.boutIds.map(String)) : null
      if (!picked?.size) return errorResponse({ message: 'Choose which draw to delete', status: 400 })
      const all = await Bout.find({ eventId }).lean()
      const classes = new Set(all.filter((b) => picked.has(String(b._id))).map((b) => classKey(b.category)))
      const gone = all.filter((b) => classes.has(classKey(b.category)))
      await Bout.deleteMany({ eventId, _id: { $in: gone.map((b) => b._id) } })
      await releaseEntries(gone)
      const left = await renumberBouts(eventId)
      return success({ message: 'Draw deleted', deleted: gone.length, remaining: left.length })
    }

    if (body.duplicates === true) {
      const cleaned = await removeDuplicateBoxers(eventId)
      return success({
        message: cleaned.removed
          ? `Removed ${cleaned.removed} duplicate place${cleaned.removed === 1 ? '' : 's'} from the draw`
          : 'No duplicate boxers found',
        ...cleaned,
      })
    }

    let filter = { eventId }

    if (Array.isArray(body.boutIds) && body.boutIds.length > 0) {
      // Delete the exact bouts the promoter is looking at
      filter = { eventId, _id: { $in: body.boutIds } }
    } else if (body.weight || body.age || body.gender) {
      // Delete a whole category's draw
      const { weight = '', age = '', gender = '' } = body
      filter = {
        eventId,
        'category.weight': weight,
        'category.age': age,
        'category.gender': gender,
      }
    } else {
      // No scope given — clear the entire event's draw
      filter = { eventId }
    }

    const res = await Bout.deleteMany(filter)
    // Close the gaps so the card stays numbered 1, 2, 3…
    const remaining = res.deletedCount ? (await renumberBouts(eventId)).length : await Bout.countDocuments({ eventId })

    return success({
      message: `Deleted ${res.deletedCount} bout${res.deletedCount === 1 ? '' : 's'}`,
      deleted: res.deletedCount,
      remaining,
    })
  } catch (err) {
    return errorResponse(err)
  }
}

const hasRealResult = (b) => ['completed', 'in_progress'].includes(b.status) && b.boxerAId && b.boxerBId

// A boxer fights once per event. When a boxer sits in more than one bout (left
// over from an older draw), keep one place and take them out of the rest:
// prefer a bout with a real result, then one with a weight category, then the
// newest. Bouts with real results are never rewritten.
async function removeDuplicateBoxers(eventId) {
  const bouts = await Bout.find({ eventId }).lean()
  const placesByReg = new Map()
  for (const b of bouts) {
    for (const slot of [b.boxerAId, b.boxerBId]) {
      if (!slot) continue
      const key = String(slot)
      if (!placesByReg.has(key)) placesByReg.set(key, [])
      placesByReg.get(key).push(b)
    }
  }

  const rank = (b) => [hasRealResult(b) ? 1 : 0, b.category?.weight ? 1 : 0, new Date(b.createdAt || 0).getTime()]
  const better = (x, y) => {
    const [a, c] = [rank(x), rank(y)]
    for (let i = 0; i < a.length; i++) if (a[i] !== c[i]) return a[i] > c[i]
    return false
  }

  const keeper = new Map()
  for (const [reg, places] of placesByReg) {
    if (places.length < 2) continue
    keeper.set(reg, places.reduce((best, b) => (better(b, best) ? b : best)))
  }

  let removed = 0
  let deletedBouts = 0
  for (const b of bouts) {
    if (hasRealResult(b)) continue
    const drop = (slot) => slot && keeper.has(String(slot)) && String(keeper.get(String(slot))._id) !== String(b._id)
    const dropA = drop(b.boxerAId)
    const dropB = drop(b.boxerBId)
    if (!dropA && !dropB) continue
    removed += (dropA ? 1 : 0) + (dropB ? 1 : 0)
    const keepA = dropA ? null : b.boxerAId || null
    const keepB = dropB ? null : b.boxerBId || null
    if (!keepA && !keepB) {
      await Bout.deleteOne({ _id: b._id })
      deletedBouts += 1
      continue
    }
    const lone = keepA || keepB
    await Bout.updateOne(
      { _id: b._id },
      {
        $set: {
          boxerAId: keepA,
          boxerBId: keepB,
          status: 'walkover',
          winnerId: lone,
          loserId: null,
          result: { winnerId: lone, method: 'Walkover', round: null, notes: 'Bye in draw', recordedAt: new Date() },
        },
      }
    )
  }

  // Close the gaps left by deleted bouts so the card is numbered 1, 2, 3…
  if (deletedBouts > 0) await renumberBouts(eventId)

  return { removed, deletedBouts }
}

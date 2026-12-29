import { connectDB } from './_shared/db.js'
import Bout from './_shared/models/Bout.js'
import Registration from './_shared/models/Registration.js'
import Boxer from './_shared/models/Boxer.js'
import Club from './_shared/models/Club.js'
import { loadCard } from './_shared/eventCard.js'
import { requireAuth, authAndLoad, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'

export default async (event) => {
  event = await normalizeRequest(event)
  try {
    const params = event.queryStringParameters || {}
    const { id } = params

    if (event.httpMethod === 'OPTIONS') return success({})

    if (event.httpMethod === 'GET') {
      // List bouts for an event (optionally filtered)
      const { eventId, weight = '', round } = params
      if (!eventId) return errorResponse({ message: 'eventId required', status: 400 })
      const query = { 'category.weight': weight }
      if (round) query.round = Number(round)
      const [, { bouts }] = await authAndLoad(event, () => loadCard(eventId, { query }))
      return success({ bouts })
    }

    await connectDB()
    const user = await requireAuth(event)

    if (event.httpMethod === 'POST') {
      if (user.role !== 'promoter') {
        return errorResponse({ message: 'Forbidden', status: 403 })
      }
      // Reorder an event's bouts: recompute boutNumber, sortOrder and bracketPosition
      // for the whole event so schedules, results and the public draw all follow.
      const { eventId } = params
      if (!eventId) return errorResponse({ message: 'eventId required', status: 400 })
      const body = JSON.parse(event.body || '{}')
      const { order } = body
      if (!Array.isArray(order)) return errorResponse({ message: 'order array required', status: 400 })

      const all = await Bout.find({ eventId }).select('_id parentBoutId').sort({ sortOrder: 1, boutNumber: 1 }).lean()

      const idSet = new Set(order.map((x) => String(x)))
      if (order.some((id) => !all.some((b) => String(b._id) === String(id)))) {
        return errorResponse({ message: 'One of the bouts does not belong to this event', status: 400 })
      }

      // Reordered bouts keep the new order first; any remaining bouts (other categories)
      // follow in their existing natural order.
      const reordered = order.map((id) => all.find((b) => String(b._id) === String(id)))
      const rest = all.filter((b) => !idSet.has(String(b._id)))
      const finalOrder = [...reordered, ...rest]

      const place = new Map(finalOrder.map((b, i) => [String(b._id), i]))
      if (finalOrder.some((b, i) => b.parentBoutId && place.get(String(b.parentBoutId)) < i)) {
        return errorResponse({ message: 'A bout must come after the bouts its boxers come from', status: 400 })
      }

      const ops = finalOrder.map((bout, idx) => ({
        updateOne: {
          filter: { _id: bout._id },
          update: { $set: { sortOrder: idx, boutNumber: idx + 1, bracketPosition: idx } },
        },
      }))

      if (ops.length) await Bout.bulkWrite(ops)

      // The draw room already shows the new order, so only the numbers go back.
      return success({ message: 'Draw reordered', order: finalOrder.map((b) => b._id) })
    }

    if (event.httpMethod === 'PATCH' || event.httpMethod === 'PUT') {
      if (user.role !== 'promoter') {
        return errorResponse({ message: 'Forbidden', status: 403 })
      }
      if (!id) return errorResponse({ message: 'Bout id required', status: 400 })

      const body = JSON.parse(event.body || '{}')
      const allowed = ['ring', 'scheduledDate', 'scheduledTime', 'status', 'officials']
      const update = {}
      for (const k of allowed) {
        if (body[k] !== undefined) update[k] = body[k]
      }

      // Bout format: number of rounds and minutes per round. An empty value
      // clears the setting rather than saving NaN.
      for (const k of ['numberOfRounds', 'minutesPerRound']) {
        if (body[k] !== undefined) {
          const n = Number(body[k])
          update[k] = body[k] === '' || body[k] === null || !Number.isFinite(n) || n <= 0
            ? null
            : Math.round(n)
        }
      }
      const bout = await Bout.findByIdAndUpdate(id, update, { new: true }).lean()
      if (!bout) return errorResponse({ message: 'Bout not found', status: 404 })
      return success({ bout })
    }

    return errorResponse({ message: 'Method not allowed', status: 405 })
  } catch (err) {
    return errorResponse(err)
  }
}

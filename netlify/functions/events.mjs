import { connectDB } from './_shared/db.js'
import Event from './_shared/models/Event.js'
import Registration from './_shared/models/Registration.js'
import { authAndLoad, requireRole, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'

const APPROVED = ['approved', 'payment_pending', 'payment_confirmed', 'awaiting_weighin', 'weighed', 'eligible', 'eliminated', 'completed']

export default async (event) => {
  event = await normalizeRequest(event)
  try {
    await connectDB()

    const params = event.queryStringParameters || {}
    const { id, isPublic, eventType } = params

    if (id && event.httpMethod === 'DELETE') {
      await requireRole('promoter')(event)
      const ev = await Event.findById(id)
      if (!ev) {
        return errorResponse({ message: 'Event not found', status: 404 })
      }
      await Registration.deleteMany({ eventId: ev._id })
      await ev.deleteOne()
      return success({ message: 'Event deleted' })
    }

    if (id) {
      const [, ev] = await authAndLoad(event, () => Event.findById(id))
      if (!ev) {
        return errorResponse({ message: 'Event not found', status: 404 })
      }
      // Legacy events created before event types existed can carry a populated
      // professional block while still being stored as amateur. Promote them
      // once so the professional cockpit and roster work on those events.
      const hasProData = ev.pro && (ev.pro.promotionName || ev.pro.seriesName || ev.pro.sanctioningBody)
      if (ev.eventType !== 'professional' && hasProData) {
        ev.eventType = 'professional'
        ev.registrationOpen = false
        await ev.save()
      }
      if (!ev.registrationToken) {
        ev.registrationToken = undefined
        await ev.save()
      }
      return success({ event: ev.toObject() })
    }

    let query = {}

    if (isPublic === 'true') {
      query = { public: true }
    }

    if (eventType) {
      query.eventType = eventType
    }

    // Count every event's entries in one query instead of two per event.
    const [, [events, counts]] = await authAndLoad(event, () =>
      Promise.all([
        Event.find(query).sort({ eventDate: -1 }).lean(),
        Registration.aggregate([
          { $group: { _id: '$eventId', total: { $sum: 1 }, approved: { $sum: { $cond: [{ $in: ['$status', APPROVED] }, 1, 0] } } } },
        ]),
      ])
    )
    const byEvent = new Map(counts.map((c) => [String(c._id), c]))
    for (const ev of events) {
      const c = byEvent.get(String(ev._id))
      ev.registrationCount = c?.total || 0
      ev.approvedCount = c?.approved || 0
    }

    return success({ events })
  } catch (err) {
    return errorResponse(err)
  }
}


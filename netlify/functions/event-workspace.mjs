import mongoose from 'mongoose'
import Event from './_shared/models/Event.js'
import Bout from './_shared/models/Bout.js'
import { renumberBouts } from './_shared/renumberBouts.js'
import Boxer from './_shared/models/Boxer.js'
import Club from './_shared/models/Club.js'
import RoleLink from './_shared/models/RoleLink.js'
import { loadCard, loadEntries, withSlimBoxer } from './_shared/eventCard.js'
import { authAndLoad, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'

// Everything the event console and the draw room need, in ONE request.
//
// The pages used to fire up to six separate function calls on load, and each
// paid its own cold start, DB handshake and user lookup. This endpoint does a
// single auth check and runs every query in parallel.
//
//   GET /event-workspace?eventId=...&view=detail   event console
//   GET /event-workspace?eventId=...&view=draws    draw room (all bouts)

const CLUB_FIELDS = 'name contactName contactEmail contactPhone address logoUrl active'

async function repairEvent(ev) {
  if (!ev) return null
  // Same legacy fix-ups the events endpoint applies, so opening an event from
  // here behaves identically.
  const hasProData = ev.pro && (ev.pro.promotionName || ev.pro.seriesName || ev.pro.sanctioningBody)
  let dirty = false
  if (ev.eventType !== 'professional' && hasProData) {
    ev.eventType = 'professional'
    ev.registrationOpen = false
    dirty = true
  }
  // Amateur events need a registration token; the pre-save hook generates one.
  // Professional events never get one, so they must not trigger a save.
  if (ev.eventType !== 'professional' && !ev.registrationToken) dirty = true
  if (dirty) await ev.save()
  return ev.toObject()
}

async function loadDirectory() {
  const [clubs, counts] = await Promise.all([
    Club.find().select(CLUB_FIELDS).sort({ name: 1 }).lean(),
    Boxer.aggregate([{ $match: { clubId: { $ne: null } } }, { $group: { _id: '$clubId', n: { $sum: 1 } } }]),
  ])
  const byClub = new Map(counts.map((c) => [String(c._id), c.n]))
  return clubs.map((c) => ({ ...c, boxerCount: byClub.get(String(c._id)) || 0 }))
}

export default async (event) => {
  event = await normalizeRequest(event)
  try {
    if (event.httpMethod === 'OPTIONS') return success({})
    if (event.httpMethod !== 'GET') return errorResponse({ message: 'Method not allowed', status: 405 })

    const params = event.queryStringParameters || {}
    const { eventId } = params
    const view = params.view === 'draws' ? 'draws' : 'detail'
    if (!eventId || !/^[a-f0-9]{24}$/i.test(eventId)) {
      return errorResponse({ message: 'A valid eventId is required', status: 400 })
    }

    if (view === 'draws') {
      const [user, [doc, { entries, bouts }]] = await authAndLoad(event, () =>
        Promise.all([
          Event.findById(eventId),
          loadCard(eventId, { waiting: true, sort: { sortOrder: 1, round: 1, bracketPosition: 1 } }),
        ])
      )
      if (user.role !== 'promoter') return errorResponse({ message: 'You do not have permission to perform this action', status: 403 })
      const ev = await repairEvent(doc)
      if (!ev) return errorResponse({ message: 'Event not found', status: 404 })

      // Cards made or trimmed before renumbering existed can start at e.g. 18
      // or skip numbers; fix them so the page and PDF always count from 1.
      const card = await renumberBouts(eventId, bouts)

      return success({ event: ev, registrations: entries.map(withSlimBoxer), bouts: card })
    }

    const [user, [doc, entries, boutCount, completedBouts, links, directory]] = await authAndLoad(event, () =>
      Promise.all([
        Event.findById(eventId),
        loadEntries({ eventId: new mongoose.Types.ObjectId(eventId) }, { slim: true }),
        Bout.countDocuments({ eventId, $or: [{ boxerAId: { $ne: null } }, { boxerBId: { $ne: null } }, { bracket: { $ne: null } }] }),
        Bout.countDocuments({ eventId, status: { $in: ['completed', 'walkover'] } }),
        RoleLink.find({ eventId }).lean(),
        loadDirectory(),
      ])
    )
    const isPromoter = user.role === 'promoter'
    const ev = await repairEvent(doc)

    const ownsEvent = (ev) => !ev.createdBy || String(ev.createdBy) === String(user._id)

    if (!ev) return errorResponse({ message: 'Event not found', status: 404 })

    // Assigned clubs come straight from the directory we already loaded, so no
    // extra query is needed.
    let assignedClubs = []
    if (isPromoter) {
      const byId = new Map(directory.map((c) => [String(c._id), c]))
      assignedClubs = (ev.clubIds || []).map((cid) => byId.get(String(cid))).filter(Boolean)
    }

    return success({
      event: ev,
      registrations: entries.map(withSlimBoxer),
      stats: { boutCount, completedBouts },
      portals: isPromoter && ownsEvent(ev) ? links : [],
      assignedClubs,
      directory: isPromoter ? directory : [],
    })
  } catch (err) {
    return errorResponse(err)
  }
}

import { connectDB } from './_shared/db.js'
import Event from './_shared/models/Event.js'
import Registration from './_shared/models/Registration.js'
import Bout from './_shared/models/Bout.js'
import { renumberBouts } from './_shared/renumberBouts.js'
import Boxer from './_shared/models/Boxer.js'
import Club from './_shared/models/Club.js'
import RoleLink from './_shared/models/RoleLink.js'
import { requireAuth, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'

// Everything the event console and the draw room need, in ONE request.
//
// The pages used to fire up to six separate function calls on load, and each
// paid its own cold start, DB handshake and user lookup. This endpoint does a
// single auth check and runs every query in parallel.
//
//   GET /event-workspace?eventId=...&view=detail   event console
//   GET /event-workspace?eventId=...&view=draws    draw room (all bouts)

// Only the boxer fields the pages actually render. Full profiles carry the
// professional block (medicals, photos, documents) that the lists never show.
const BOXER_FIELDS = [
  'fullName', 'gender', 'nationality', 'country', 'countryCode', 'clubId', 'clubName',
  'weightCategory', 'ageCategory', 'registeredWeightKg', 'boxingRecord', 'photoUrl',
  'dateOfBirth', 'numberOfBouts', 'experience', 'boxerType', 'active',
].join(' ')

const CLUB_FIELDS = 'name contactName contactEmail contactPhone address logoUrl active'

const populateCorner = (path) => ({ path, populate: { path: 'boxerId' } })

async function loadEvent(id) {
  const ev = await Event.findById(id)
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

    await connectDB()
    const user = await requireAuth(event)
    const isPromoter = user.role === 'promoter'

    const registrationsQuery = Registration.find({ eventId })
      .populate({ path: 'boxerId', select: BOXER_FIELDS })
      .sort({ createdAt: -1 })
      .lean()

    if (view === 'draws') {
      if (!isPromoter) return errorResponse({ message: 'You do not have permission to perform this action', status: 403 })

      const [ev, registrations, rawBouts] = await Promise.all([
        loadEvent(eventId),
        registrationsQuery,
        Bout.find({ eventId })
          .sort({ sortOrder: 1, round: 1, bracketPosition: 1 })
          .populate(populateCorner('boxerAId'))
          .populate(populateCorner('boxerBId'))
          .populate(populateCorner('winnerId'))
          .lean(),
      ])
      if (!ev) return errorResponse({ message: 'Event not found', status: 404 })

      // Bouts whose boxers were both deleted are dead rows: hide them now and
      // clean them up without making the response wait for the delete.
      const bouts = rawBouts.filter((b) => b.boxerAId || b.boxerBId)
      if (bouts.length !== rawBouts.length) {
        Bout.deleteMany({ eventId, boxerAId: null, boxerBId: null }).catch(() => {})
      }

      // Cards made or trimmed before renumbering existed can start at e.g. 18
      // or skip numbers; fix them so the page and PDF always count from 1.
      const card = await renumberBouts(eventId, bouts)

      return success({ event: ev, registrations, bouts: card })
    }

    const ownsEvent = (ev) => !ev.createdBy || String(ev.createdBy) === String(user._id)

    const [ev, registrations, boutCount, completedBouts, links, directory] = await Promise.all([
      loadEvent(eventId),
      registrationsQuery,
      Bout.countDocuments({ eventId, $or: [{ boxerAId: { $ne: null } }, { boxerBId: { $ne: null } }] }),
      Bout.countDocuments({ eventId, status: { $in: ['completed', 'walkover'] } }),
      isPromoter ? RoleLink.find({ eventId }).lean() : Promise.resolve([]),
      isPromoter ? loadDirectory() : Promise.resolve([]),
    ])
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
      registrations,
      stats: { boutCount, completedBouts },
      portals: isPromoter && ownsEvent(ev) ? links : [],
      assignedClubs,
      directory,
    })
  } catch (err) {
    return errorResponse(err)
  }
}

import { connectDB } from './_shared/db.js'
import Event from './_shared/models/Event.js'
import Club from './_shared/models/Club.js'
import Boxer from './_shared/models/Boxer.js'
import Registration from './_shared/models/Registration.js'
import Bout from './_shared/models/Bout.js'
import { requireRole, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'
import { refuseIfInKnockout } from './_shared/knockout.js'

// Clubs assigned to an event. Boxers are then entered into the event under one
// of these clubs, so the participant list stays event-scoped instead of global.
export default async (event) => {
  event = await normalizeRequest(event)
  try {
    await requireRole('promoter')(event)

    if (event.httpMethod === 'OPTIONS') return success({})

    await connectDB()

    const params = event.queryStringParameters || {}
    const method = event.httpMethod
    const body = method === 'GET' ? {} : JSON.parse(event.body || '{}')
    const eventId = params.eventId || body.eventId
    const clubId = params.clubId || body.clubId

    if (!eventId) {
      return errorResponse({ message: 'eventId is required', status: 400 })
    }

    const ev = await Event.findById(eventId)
    if (!ev) {
      return errorResponse({ message: 'Event not found', status: 404 })
    }

    if (method === 'GET') {
      await ev.populate('clubIds')
      return success({ clubs: ev.clubIds || [] })
    }

    if (method === 'PATCH') {
      if (body.transfer) return transferBoxers({ ev, ...body.transfer })
      return renameClub({ ev, clubId, fromName: body.fromName, name: body.name })
    }

    if (!clubId) {
      return errorResponse({ message: 'clubId is required', status: 400 })
    }

    const club = await Club.findById(clubId)
    if (!club) {
      return errorResponse({ message: 'Club not found', status: 404 })
    }

    if (method === 'POST') {
      if (!ev.clubIds) ev.clubIds = []
      const already = ev.clubIds.some((id) => String(id) === String(clubId))
      if (!already) {
        ev.clubIds.push(club._id)
        await ev.save()
      }
      await ev.populate('clubIds')
      return success({ club, clubs: ev.clubIds || [], alreadyAssigned: already })
    }

    if (method === 'DELETE') {
      const boxers = await Boxer.find({ clubId: club._id }).select('_id').lean()
      const boxerIds = boxers.map((b) => b._id)
      const regs = boxerIds.length
        ? await Registration.find({ eventId: ev._id, boxerId: { $in: boxerIds } }).select('_id').lean()
        : []
      const force = params.force === 'true' || body.force === true

      if (regs.length && !force) {
        return success({
          requiresConfirmation: true,
          boxerCount: regs.length,
          message: `${club.name} has ${regs.length} boxer${regs.length === 1 ? '' : 's'} in this event.`,
        })
      }

      if (regs.length) {
        const regIds = regs.map((r) => r._id)
        await refuseIfInKnockout(regIds)
        await Bout.deleteMany({ $or: [{ boxerAId: { $in: regIds } }, { boxerBId: { $in: regIds } }] })
        await Registration.deleteMany({ _id: { $in: regIds } })
      }

      ev.clubIds = (ev.clubIds || []).filter((id) => String(id) !== String(clubId))
      await ev.save()
      await ev.populate('clubIds')
      return success({
        removed: true,
        boxersRemoved: regs.length,
        clubs: ev.clubIds || [],
      })
    }

    return errorResponse({ message: 'Method not allowed', status: 405 })
  } catch (err) {
    return errorResponse(err)
  }
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

// Move boxers of this event to another club: a club profile (toClubId) or a club
// that only exists as a name typed on the registration form (toName). The boxer
// belongs to the new club from now on; entries in other events keep the club
// they were entered under.
async function transferBoxers({ ev, registrationIds, toClubId, toName }) {
  const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ''))
  const ids = Array.isArray(registrationIds) ? [...new Set(registrationIds.map(String))] : []
  if (!ids.length || !ids.every(isId)) return errorResponse({ message: 'Choose at least one boxer', status: 400 })

  const entries = await Registration.find({ eventId: ev._id }).populate({ path: 'boxerId', select: 'clubId clubName' }).lean()
  const chosen = new Set(ids)
  const moving = entries.filter((r) => chosen.has(String(r._id)) && r.boxerId)
  if (moving.length !== ids.length) {
    return errorResponse({ message: 'Some of these boxers are no longer in this event. Refresh and try again.', status: 409 })
  }

  let club = null
  let members = []
  if (toClubId) {
    club = isId(toClubId) ? await Club.findById(toClubId).lean() : null
    if (!club) return errorResponse({ message: 'Club not found', status: 404 })
    members = entries.filter((r) => String(r.boxerId?.clubId || '') === String(club._id))
  } else {
    if (!String(toName || '').trim()) return errorResponse({ message: 'Choose the new club', status: 400 })
    members = entries.filter((r) => r.boxerId && !r.boxerId.clubId && sameName(r.boxerId.clubName || r.clubName, toName))
    if (!members.length) return errorResponse({ message: 'Club not found in this event', status: 404 })
  }
  const name = club ? club.name : members[0].boxerId.clubName || members[0].clubName

  const already = new Set(members.map((r) => String(r._id)))
  const moved = moving.filter((r) => !already.has(String(r._id)))
  if (!moved.length) return errorResponse({ message: `Already in ${name}`, status: 400 })

  // Messages about these boxers should reach the new club, when we know how.
  const contact = {}
  const whatsapp = members.find((r) => r.whatsapp)?.whatsapp || club?.contactPhone
  const email = members.find((r) => r.email)?.email || club?.contactEmail
  if (whatsapp) contact.whatsapp = whatsapp
  if (email) contact.email = email

  await Boxer.updateMany({ _id: { $in: moved.map((r) => r.boxerId._id) } }, { $set: { clubId: club?._id || null, clubName: name } })
  await Registration.updateMany({ _id: { $in: moved.map((r) => r._id) } }, { $set: { clubName: name, ...contact } })
  if (club) await Event.updateOne({ _id: ev._id }, { $addToSet: { clubIds: club._id } })

  // Bouts still to box that now put two boxers of this club against each other.
  const team = [...already, ...moved.map((r) => String(r._id))]
  const clashes = await Bout.find({
    eventId: ev._id,
    status: { $nin: ['completed', 'walkover', 'cancelled'] },
    boxerAId: { $in: team },
    boxerBId: { $in: team },
  }).select('boutNumber').sort({ boutNumber: 1 }).lean()

  return success({ moved: moved.length, name, sameClubBouts: clashes.map((b) => b.boutNumber) })
}

// Rename a club as it appears in this event. The club name is stored on the
// Club profile, on each Boxer and on each Registration, so all three are kept
// in step. A club profile (clubId) is renamed everywhere it is used; a club that
// only exists as a name typed on the registration form (fromName) is renamed
// for this event's entries.
async function renameClub({ ev, clubId, fromName, name }) {
  const newName = String(name || '').trim().replace(/\s+/g, ' ')
  if (!newName) return errorResponse({ message: 'Club name is required', status: 400 })
  if (newName.length > 120) return errorResponse({ message: 'Club name is too long', status: 400 })

  if (clubId) {
    const club = await Club.findById(clubId)
    if (!club) return errorResponse({ message: 'Club not found', status: 404 })
    const clash = await Club.findOne({ _id: { $ne: club._id }, name: new RegExp(`^${escapeRegex(newName)}$`, 'i') }).lean()
    if (clash) return errorResponse({ message: 'Another club already has this name', status: 400 })

    club.name = newName
    await club.save()
    const boxers = await Boxer.find({ clubId: club._id }).select('_id').lean()
    const boxerIds = boxers.map((b) => b._id)
    await Boxer.updateMany({ clubId: club._id }, { $set: { clubName: newName } })
    const regs = boxerIds.length
      ? await Registration.updateMany({ boxerId: { $in: boxerIds } }, { $set: { clubName: newName } })
      : { modifiedCount: 0 }
    return success({ message: 'Club renamed', name: newName, boxers: boxerIds.length, registrations: regs.modifiedCount })
  }

  if (!String(fromName || '').trim()) {
    return errorResponse({ message: 'clubId or fromName is required', status: 400 })
  }

  // Entries grouped under this name on the event page: boxers with no club
  // profile whose club name matches, ignoring case and spaces.
  const regs = await Registration.find({ eventId: ev._id }).populate({ path: 'boxerId', select: 'clubId clubName' }).lean()
  const matches = regs.filter((r) => !r.boxerId?.clubId && sameName(r.boxerId?.clubName || r.clubName, fromName))
  if (!matches.length) return errorResponse({ message: 'No boxers in this event use that club name', status: 404 })

  const regIds = matches.map((r) => r._id)
  const boxerIds = matches.map((r) => r.boxerId?._id).filter(Boolean)
  await Registration.updateMany({ _id: { $in: regIds } }, { $set: { clubName: newName } })
  if (boxerIds.length) await Boxer.updateMany({ _id: { $in: boxerIds }, clubId: null }, { $set: { clubName: newName } })
  return success({ message: 'Club renamed', name: newName, boxers: boxerIds.length, registrations: regIds.length })
}

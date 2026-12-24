import { connectDB } from './_shared/db.js'
import Event from './_shared/models/Event.js'
import Club from './_shared/models/Club.js'
import Boxer from './_shared/models/Boxer.js'
import Registration from './_shared/models/Registration.js'
import { requireRole, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'

export default async (event) => {
  event = await normalizeRequest(event)
  try {
    await requireRole('promoter')(event)

    if (event.httpMethod === 'OPTIONS') return success({})
    if (event.httpMethod !== 'POST') return errorResponse({ message: 'Method not allowed', status: 405 })

    const params = event.queryStringParameters || {}
    const { eventId } = params
    if (!eventId) return errorResponse({ message: 'eventId required', status: 400 })

    const body = JSON.parse(event.body || '{}')
    const { fullName, gender = '', weight = '', age = '', clubName = '' } = body
    if (!fullName || !fullName.trim()) {
      return errorResponse({ message: 'Boxer full name required', status: 400 })
    }
    const cleanClub = String(clubName || '').trim()

    await connectDB()

    const ev = await Event.findById(eventId)
    if (!ev) return errorResponse({ message: 'Event not found', status: 404 })

    const weightCategories = ev.weightCategories || []
    const ageCategories = ev.ageCategories || []
    if (weightCategories.length && weight && !weightCategories.includes(weight)) {
      return errorResponse({ message: `Select a valid weight category (${weightCategories.join(', ')})`, status: 400 })
    }
    if (ageCategories.length && age && !ageCategories.includes(age)) {
      return errorResponse({ message: `Select a valid age category (${ageCategories.join(', ')})`, status: 400 })
    }

    const cleanName = fullName.trim()

    // Bouts played, as on the public registration form: 0 is valid, blank means 1.
    const rawBouts = String(body.numberOfBouts ?? '').trim()
    const boutsPlayed = rawBouts !== '' && Number.isFinite(Number(rawBouts))
      ? Math.max(0, Math.trunc(Number(rawBouts)))
      : 1

    // Link to an existing club by name, or create the club on the fly.
    let clubId = null
    if (cleanClub) {
      let club = await Club.findOne({ name: new RegExp(`^${cleanClub}$`, 'i') })
      if (!club) club = await Club.create({ name: cleanClub })
      clubId = club._id
    }

    let boxer = await Boxer.findOne({
      fullName: new RegExp(`^${cleanName}$`, 'i'),
      ...(cleanClub ? { clubName: new RegExp(`^${cleanClub}$`, 'i') } : { clubId: null }),
    })
    if (!boxer) {
      boxer = await Boxer.create({
        clubId,
        clubName: cleanClub,
        fullName: cleanName,
        gender: gender || null,
        weightCategory: weight,
        ageCategory: age,
        numberOfBouts: boutsPlayed,
      })
    } else if (cleanClub && (!boxer.clubId || String(boxer.clubId) !== String(clubId))) {
      boxer.clubId = clubId
      boxer.clubName = cleanClub
      await boxer.save()
    }

    let registration = await Registration.findOne({ eventId, boxerId: boxer._id })
    if (registration) {
      registration.category = {
        weight: weight || registration.category?.weight || '',
        age: age || registration.category?.age || '',
        gender: gender || registration.category?.gender || '',
      }
      registration.clubName = cleanClub
      if (rawBouts !== '') registration.numberOfBouts = boutsPlayed
      registration.status = 'eligible'
      await registration.save()
    } else {
      registration = await Registration.create({
        eventId,
        clubName: cleanClub,
        numberOfBouts: boutsPlayed,
        boxerId: boxer._id,
        category: { weight, age, gender },
        status: 'eligible',
      })
    }

    // Sent back with the boxer filled in, so the draw room can use it at once.
    return success({ registration: { ...registration.toObject(), boxerId: boxer.toObject() } })
  } catch (err) {
    return errorResponse(err)
  }
}
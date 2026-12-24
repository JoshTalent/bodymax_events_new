import { connectDB } from './_shared/db.js'
import Registration from './_shared/models/Registration.js'
import Event from './_shared/models/Event.js'
import Bout from './_shared/models/Bout.js'
import { checkWeight, weightClassLabel, weightClassesOfEvent } from './_shared/weightClasses.js'
import { requireAuth, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'

export default async (event) => {
  event = await normalizeRequest(event)
  try {
    const user = await requireAuth(event)

    if (event.httpMethod === 'OPTIONS') return success({})
    if (event.httpMethod !== 'PUT' && event.httpMethod !== 'POST') {
      return errorResponse({ message: 'Method not allowed', status: 405 })
    }

    const params = event.queryStringParameters || {}
    const { registrationId } = params
    if (!registrationId) return errorResponse({ message: 'registrationId required', status: 400 })

    const body = JSON.parse(event.body || '{}')
    const { officialWeightKg, notes } = body
    if (officialWeightKg == null) {
      return errorResponse({ message: 'officialWeightKg required', status: 400 })
    }

    // Only promoter or weigh-in officials can record weigh-ins
    if (user.role !== 'promoter' && !(user.role === 'official' && user.officialRole === 'weighin')) {
      return errorResponse({ message: 'Forbidden', status: 403 })
    }

    await connectDB()
    const reg = await Registration.findById(registrationId)
    if (!reg) return errorResponse({ message: 'Registration not found', status: 404 })

    const weight = Number(officialWeightKg)
    if (!Number.isFinite(weight) || weight < 15 || weight > 300) {
      return errorResponse({ message: 'Enter the weight in kg, e.g. 50.4', status: 400 })
    }

    // The class the boxer was entered to box in. Picking another one at the
    // scale corrects the entry, so draws use the right class from then on.
    const ev = await Event.findById(reg.eventId).select('weightClasses weightCategories').lean()
    const classes = weightClassesOfEvent(ev)
    const current = reg.category?.weight || ''
    const chosen = body.weightCategory === undefined ? current : String(body.weightCategory || '').trim()
    if (chosen !== current && !classes.some((c) => weightClassLabel(c) === chosen)) {
      return errorResponse({ message: 'Select a valid weight class for this event', status: 400 })
    }
    const changedClass = chosen !== current
    if (changedClass) reg.set('category.weight', chosen)

    const check = checkWeight(classes.find((c) => weightClassLabel(c) === chosen) || chosen, weight)
    const outside = check ? !check.ok : false

    reg.weighIn = {
      status: outside ? 'outside_category' : 'successful',
      officialWeightKg: weight,
      weighedAt: new Date(),
      weighedBy: user._id,
      notes: notes || '',
    }

    // Outside the limit is only flagged: the event manager decides eligibility.
    if (!outside && ['payment_confirmed', 'awaiting_weighin', 'approved'].includes(reg.status)) {
      reg.status = 'weighed'
    }

    await reg.save()

    // A bout already drawn keeps its class, so say so when the class changed.
    const drawn = changedClass
      ? await Bout.exists({ eventId: reg.eventId, status: { $in: ['scheduled', 'ready'] }, $or: [{ boxerAId: reg._id }, { boxerBId: reg._id }] })
      : null
    return success({ registration: reg, outside, check, alreadyDrawn: !!drawn })
  } catch (err) {
    return errorResponse(err)
  }
}

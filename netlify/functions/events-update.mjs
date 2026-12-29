import { connectDB } from './_shared/db.js'
import Event from './_shared/models/Event.js'
import Bout from './_shared/models/Bout.js'
import { requireRole, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'
import { normalizeWeightClasses, validateWeightClasses, weightCategoryLabels } from './_shared/weightClasses.js'

export default async (event) => {
  event = await normalizeRequest(event)
  try {
    await requireRole('promoter')(event)

    if (event.httpMethod === 'OPTIONS') {
      return success({})
    }
    if (event.httpMethod !== 'PUT' && event.httpMethod !== 'POST' && event.httpMethod !== 'PATCH') {
      return errorResponse({ message: 'Method not allowed', status: 405 })
    }

    const params = event.queryStringParameters || {}
    const { id } = params
    if (!id) {
      return errorResponse({ message: 'Event id required', status: 400 })
    }

    const body = JSON.parse(event.body || '{}')
    await connectDB()

    const existing = await Event.findById(id)
    if (!existing) {
      return errorResponse({ message: 'Event not found', status: 404 })
    }

    if (body.registrationToken !== undefined && body.registrationToken === null) {
      delete body.registrationToken
    }

    // Keep `weightCategories` derived from the structured classes so the
    // exact labels used by registrations and draws stay in sync.
    if (Object.prototype.hasOwnProperty.call(body, 'weightClasses')) {
      const invalid = validateWeightClasses(body.weightClasses)
      if (invalid) return errorResponse({ message: invalid, status: 400 })
      body.weightClasses = normalizeWeightClasses(body.weightClasses)
      body.weightCategories = weightCategoryLabels(body.weightClasses)
    }

    // The two kinds of draw cannot be mixed, so the format is fixed once drawn.
    if (body.format !== undefined || body.eventType !== undefined) {
      const type = body.eventType ?? existing.eventType
      const format = type !== 'professional' && (body.format ?? existing.format) === 'knockout' ? 'knockout' : 'single'
      if (format !== (existing.format || 'single') && (await Bout.exists({ eventId: id }))) {
        return errorResponse({ message: 'Delete the draw before changing between a championship and a one-bout event', status: 409 })
      }
      if (format === 'knockout' && !(body.weightCategories ?? existing.weightCategories)?.length) {
        return errorResponse({ message: 'A championship needs at least one weight class', status: 400 })
      }
      body.format = format
    }

    if (body.drawSchedule !== undefined) {
      const raw = String(body.drawSchedule?.startTime ?? '').trim()
      const match = raw.match(/^(\d{1,2}):(\d{2})$/)
      if (raw && (!match || Number(match[1]) > 23 || Number(match[2]) > 59)) {
        return errorResponse({ message: 'Start time must be a valid time, e.g. 14:00', status: 400 })
      }
      const interval = Number(body.drawSchedule?.intervalMinutes ?? 15)
      if (!Number.isInteger(interval) || interval < 1 || interval > 180) {
        return errorResponse({ message: 'Minutes between bouts must be a whole number from 1 to 180', status: 400 })
      }
      body.drawSchedule = {
        startTime: match ? String(Number(match[1])).padStart(2, '0') + ':' + match[2] : '',
        intervalMinutes: interval,
      }
    }

    let ev
    if (existing.registrationToken) {
      ev = await Event.findByIdAndUpdate(id, body, { new: true, runValidators: true }).lean()
    } else {
      existing.set(body)
      await existing.save()
      ev = existing.toObject()
    }
    return success({ event: ev })
  } catch (err) {
    return errorResponse(err)
  }
}

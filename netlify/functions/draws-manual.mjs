import { connectDB } from './_shared/db.js'
import Event from './_shared/models/Event.js'
import Club from './_shared/models/Club.js'
import Boxer from './_shared/models/Boxer.js'
import Registration from './_shared/models/Registration.js'
import Bout from './_shared/models/Bout.js'
import { requireRole, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'

const ELIGIBLE = { $in: ['approved', 'eligible', 'payment_confirmed', 'weighed', 'completed'] }

const positiveInt = (value) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

// Store bout times as 24-hour HH:mm strings, matching the boxer/official portal.
const normalizeTime = (value) => {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  const match = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (!match) return ''
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return ''
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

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
    const { weight = '', age = '', gender = '', bouts, clearAllWeights = false } = body
    if (!Array.isArray(bouts) || bouts.length === 0) {
      return errorResponse({ message: 'Provide at least one pairing (bouts)', status: 400 })
    }

    await connectDB()

    const ev = await Event.findById(eventId)
    if (!ev) return errorResponse({ message: 'Event not found', status: 404 })

    const category = { weight, age, gender }

    const usedIds = bouts.flatMap((p) => [p.boxerAId, p.boxerBId]).filter(Boolean)
    if (usedIds.length === 0) {
      return errorResponse({ message: 'Select at least one boxer in the pairings', status: 400 })
    }

    const catFilter = {}
    if (weight) catFilter['category.weight'] = weight
    if (age) catFilter['category.age'] = age
    if (gender) catFilter['category.gender'] = gender

    const valid = await Registration.find({
      _id: { $in: usedIds },
      eventId,
      status: ELIGIBLE,
      ...catFilter,
    }).lean()

    const validSet = new Set(valid.map((r) => String(r._id)))

    // Boxers already placed in this event's draw keep their slots when re-saving
    const existing = await Bout.find({ eventId }).select('boxerAId boxerBId').lean()
    const existingIds = new Set(
      existing.flatMap((b) => [b.boxerAId, b.boxerBId]).filter(Boolean).map((x) => String(x))
    )

    for (const pid of usedIds) {
      if (!validSet.has(String(pid)) && !existingIds.has(String(pid))) {
        return errorResponse({ message: 'One of the selected boxers is not eligible for this category', status: 400 })
      }
    }

    const sameCategory = {
      'category.weight': weight,
      'category.age': age,
      'category.gender': gender,
    }
    const usedSet = new Set(usedIds.map(String))

    // A boxer can only fight once per event. Bouts in other categories (e.g. an
    // older draw made before weights were set) may still hold these boxers, so
    // they are pulled out of those bouts below. Bouts that already have a real
    // result are never rewritten.
    const elsewhere = await Bout.find({
      eventId,
      $nor: [sameCategory],
      $or: [{ boxerAId: { $in: usedIds } }, { boxerBId: { $in: usedIds } }],
    })
      .populate({ path: 'boxerAId', select: 'boxerId', populate: { path: 'boxerId', select: 'fullName' } })
      .populate({ path: 'boxerBId', select: 'boxerId', populate: { path: 'boxerId', select: 'fullName' } })

    const locked = elsewhere.find(
      (b) => ['completed', 'in_progress'].includes(b.status) && b.boxerAId && b.boxerBId
    )
    if (locked) {
      const reg = usedSet.has(String(locked.boxerAId?._id)) ? locked.boxerAId : locked.boxerBId
      const name = reg?.boxerId?.fullName || 'A selected boxer'
      return errorResponse({
        message: `${name} already fought in bout ${locked.boutNumber}. Remove that result before drawing them again.`,
        status: 400,
      })
    }

    // Remove existing drawn bouts for this event/category (allow re-making the draw)
    await Bout.deleteMany({ eventId, ...sameCategory })

    for (const bout of elsewhere) {
      const keepA = bout.boxerAId && !usedSet.has(String(bout.boxerAId._id)) ? bout.boxerAId._id : null
      const keepB = bout.boxerBId && !usedSet.has(String(bout.boxerBId._id)) ? bout.boxerBId._id : null
      if (!keepA && !keepB) {
        await Bout.deleteOne({ _id: bout._id })
        continue
      }
      // The boxer left behind gets a bye, which the promoter can fill later.
      const lone = keepA || keepB
      await Bout.updateOne(
        { _id: bout._id },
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

    // Create a flat list of bouts for the event (single round, no bracket rounds).
    // New bouts go after any other category's bouts; the whole card is then
    // renumbered from 1 below.
    const isProEvent = ev.eventType === 'professional'
    const remainingBouts = await Bout.find({ eventId }).select('boutNumber bracketPosition sortOrder').lean()
    const lastSort = remainingBouts.reduce((max, b) => Math.max(max, Number(b.sortOrder) || 0), -1)
    const lastNumber = remainingBouts.reduce((max, b) => Math.max(max, Number(b.boutNumber) || 0), 0)
    const lastPosition = remainingBouts.reduce((max, b) => {
      const n = Number(b.bracketPosition)
      return Number.isFinite(n) ? Math.max(max, n) : max
    }, -1)
    let boutNumber = lastNumber + 1
    const saved = []
    for (const p of bouts) {
      const a = p.boxerAId || null
      const b = p.boxerBId || null
      const bout = new Bout({
        eventId,
        category,
        round: 1,
        roundName: 'Bout',
        boutNumber: boutNumber++,
        sortOrder: lastSort + 1 + saved.length,
        bracketPosition: lastPosition + 1 + saved.length,
        numberOfRounds: positiveInt(p.numberOfRounds),
        minutesPerRound: positiveInt(p.minutesPerRound),
        scheduledTime: isProEvent ? normalizeTime(p.scheduledTime) : '',
        boxerAId: a,
        boxerBId: b,
        status: a && b ? 'scheduled' : 'walkover',
        boutType: isProEvent
          ? (saved.length === 0 ? 'main_event' : saved.length === 1 ? 'co_main' : 'undercard')
          : (p.boutType || ''),
        billingOrder: isProEvent ? saved.length + 1 : Number(p.billingOrder) || 0,
        titleFight: isProEvent ? Boolean(p.titleFight) : Boolean(p.titleFight),
        titleName: isProEvent ? (p.titleName || 'Undisputed Championship') : (p.titleName || ''),
        sanctioningBody: isProEvent ? (p.sanctioningBody || '') : (p.sanctioningBody || ''),
        division: isProEvent ? (p.division || p.category?.weight || '') : (p.division || ''),
        contractWeightKg: isProEvent ? (p.contractWeightKg ?? null) : (p.contractWeightKg ?? null),
        commissionApproved: isProEvent ? Boolean(p.commissionApproved) : Boolean(p.commissionApproved),
      })
      if (!a || !b) {
        bout.winnerId = a || b || null
        bout.result = { winnerId: bout.winnerId, method: 'Walkover', recordedAt: new Date() }
      }
      saved.push(await bout.save())
    }

    // Renumber the whole card 1, 2, 3… in its running order, so re-making a
    // draw (including a smart auto draw) always starts again from bout 1.
    const runningOrder = await Bout.find({ eventId }).sort({ sortOrder: 1, boutNumber: 1 }).select('_id').lean()
    if (runningOrder.length) {
      await Bout.bulkWrite(
        runningOrder.map((b, idx) => ({
          updateOne: { filter: { _id: b._id }, update: { $set: { sortOrder: idx, boutNumber: idx + 1, bracketPosition: idx } } },
        }))
      )
    }

    const allBouts = await Bout.find({
      eventId,
      'category.weight': weight,
      'category.age': age,
      'category.gender': gender,
    })
      .sort({ boutNumber: 1 })
      .populate({
        path: 'boxerAId',
        populate: { path: 'boxerId' },
      })
      .populate({
        path: 'boxerBId',
        populate: { path: 'boxerId' },
      })
      .populate('winnerId')
      .lean()

    return success({ message: 'Manual draw created', bouts: allBouts, size: saved.length })
  } catch (err) {
    return errorResponse(err)
  }
}
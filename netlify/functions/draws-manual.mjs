import mongoose from 'mongoose'
import Event from './_shared/models/Event.js'
import Registration from './_shared/models/Registration.js'
import Bout from './_shared/models/Bout.js'
import { isKnockout } from '../../src/utils/knockout.js'
import { loadCard } from './_shared/eventCard.js'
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

const str = (id) => (id ? String(id) : '')
const sameCategory = (bout, g) =>
  (bout.category?.weight || '') === g.weight &&
  (bout.category?.age || '') === g.age &&
  (bout.category?.gender || '') === g.gender

const badRequest = (message) => errorResponse({ message, status: 400 })

// Creates or re-makes the draw for one category, or for several at once:
//   { weight, age, gender, bouts: [...] }            one category
//   { groups: [{ weight, age, gender, bouts }] }     several, in one request
//
// Everything is read once, worked out in memory and written in one batch.
// A pairing that names its existing `boutId` and still has the same two boxers
// keeps that bout, with its result; an empty `bouts` clears a category.
export default async (event) => {
  event = await normalizeRequest(event)
  try {
    await requireRole('promoter')(event)

    if (event.httpMethod === 'OPTIONS') return success({})
    if (event.httpMethod !== 'POST') return errorResponse({ message: 'Method not allowed', status: 405 })

    const { eventId } = event.queryStringParameters || {}
    if (!eventId) return badRequest('eventId required')
    if (!mongoose.isValidObjectId(eventId)) return badRequest('Invalid eventId')

    const body = JSON.parse(event.body || '{}')
    const groups = (Array.isArray(body.groups) ? body.groups : [body]).map((g) => ({
      weight: String(g?.weight || ''),
      age: String(g?.age || ''),
      gender: String(g?.gender || ''),
      bouts: Array.isArray(g?.bouts) ? g.bouts : [],
    }))

    const pairs = groups.flatMap((group) => group.bouts.map((p) => ({ ...p, group, a: str(p.boxerAId), b: str(p.boxerBId) })))
    if (pairs.length === 0) return badRequest('Provide at least one pairing (bouts)')
    const used = new Set(pairs.flatMap((p) => [p.a, p.b]).filter(Boolean))
    if (used.size === 0) return badRequest('Select at least one boxer in the pairings')
    if (pairs.some((p) => p.a && p.a === p.b)) return badRequest('A boxer cannot be in both corners of a bout')

    const [ev, all, regs] = await Promise.all([
      Event.findById(eventId).select('eventType format').lean(),
      Bout.find({ eventId }).lean(),
      Registration.find({ eventId, status: ELIGIBLE }).select('category').lean(),
    ])
    if (!ev) return errorResponse({ message: 'Event not found', status: 404 })
    if (isKnockout(ev)) return badRequest('A championship is drawn class by class, not by hand')

    // Boxers already placed in this event's draw keep their slots when re-saving
    const regById = new Map(regs.map((r) => [str(r._id), r]))
    const placed = new Set(all.flatMap((b) => [str(b.boxerAId), str(b.boxerBId)]).filter(Boolean))
    const allowed = (rid, g) => {
      if (placed.has(rid)) return true
      const c = regById.get(rid)?.category
      return !!regById.get(rid) && (!g.weight || c?.weight === g.weight) && (!g.age || c?.age === g.age) && (!g.gender || c?.gender === g.gender)
    }
    if (pairs.some((p) => [p.a, p.b].some((rid) => rid && !allowed(rid, p.group)))) {
      return badRequest('One of the selected boxers is not eligible for this category')
    }

    all.sort((x, y) => (x.sortOrder || 0) - (y.sortOrder || 0) || (x.boutNumber || 0) - (y.boutNumber || 0))
    const replaced = all.filter((b) => groups.some((g) => sameCategory(b, g)))
    const replacedIds = new Set(replaced.map((b) => str(b._id)))
    const others = all.filter((b) => !replacedIds.has(str(b._id)))

    // A boxer can only fight once per event. Bouts in other categories (e.g. an
    // older draw made before weights were set) may still hold these boxers, so
    // they are pulled out of those bouts. Real results are never rewritten.
    const elsewhere = others.filter((b) => used.has(str(b.boxerAId)) || used.has(str(b.boxerBId)))
    const locked = elsewhere.find((b) => ['completed', 'in_progress'].includes(b.status) && b.boxerAId && b.boxerBId)
    if (locked) {
      const regId = used.has(str(locked.boxerAId)) ? locked.boxerAId : locked.boxerBId
      const reg = await Registration.findById(regId).populate('boxerId', 'fullName').lean()
      return badRequest(
        `${reg?.boxerId?.fullName || 'A selected boxer'} already fought in bout ${locked.boutNumber}. Remove that result before drawing them again.`
      )
    }

    const now = new Date()
    const inserts = []
    const updates = []
    const removed = new Set()

    for (const b of elsewhere) {
      const keepA = used.has(str(b.boxerAId)) ? null : b.boxerAId || null
      const keepB = used.has(str(b.boxerBId)) ? null : b.boxerBId || null
      const lone = keepA || keepB
      if (!lone) {
        removed.add(str(b._id))
        continue
      }
      // The boxer left behind gets a bye, which the promoter can fill later.
      updates.push([b._id, {
        boxerAId: keepA,
        boxerBId: keepB,
        status: 'walkover',
        winnerId: lone,
        loserId: null,
        result: { winnerId: lone, method: 'Walkover', round: null, notes: 'Bye in draw', recordedAt: now },
      }])
    }

    // The new bouts take the place of the ones they replace (or go last).
    const rest = others.filter((b) => !removed.has(str(b._id)))
    const firstReplaced = replaced.length ? all.indexOf(replaced[0]) : all.length
    const insertAt = rest.filter((b) => all.indexOf(b) < firstReplaced).length

    const isPro = ev.eventType === 'professional'
    const replacedById = new Map(replaced.map((b) => [str(b._id), b]))
    const drawn = pairs
      .map((p, i) => ({ ...p, order: Number.isFinite(Number(p.order)) && p.order !== null ? Number(p.order) : i }))
      .sort((x, y) => x.order - y.order)
      .map((p, i) => {
        const fields = {
          category: { weight: p.group.weight, age: p.group.age, gender: p.group.gender },
          numberOfRounds: positiveInt(p.numberOfRounds),
          minutesPerRound: positiveInt(p.minutesPerRound),
          scheduledTime: isPro ? normalizeTime(p.scheduledTime) : '',
          boutType: isPro ? (i === 0 ? 'main_event' : i === 1 ? 'co_main' : 'undercard') : p.boutType || '',
          billingOrder: isPro ? i + 1 : Number(p.billingOrder) || 0,
          titleFight: Boolean(p.titleFight),
          titleName: p.titleName || (isPro ? 'Undisputed Championship' : ''),
          sanctioningBody: p.sanctioningBody || '',
          division: p.division || '',
          contractWeightKg: p.contractWeightKg ?? null,
          commissionApproved: Boolean(p.commissionApproved),
        }
        const old = replacedById.get(str(p.boutId))
        if (old && str(old.boxerAId) === p.a && str(old.boxerBId) === p.b) {
          replacedById.delete(str(p.boutId)) // kept, and never matched twice
          updates.push([old._id, fields])
          return { _id: old._id, kept: old }
        }
        const bye = !p.a || !p.b
        const lone = bye ? p.a || p.b || null : null
        const doc = new Bout({
          eventId,
          ...fields,
          round: 1,
          roundName: 'Bout',
          boxerAId: p.a || null,
          boxerBId: p.b || null,
          status: bye ? 'walkover' : 'scheduled',
          ...(bye ? { winnerId: lone, result: { winnerId: lone, method: 'Walkover', recordedAt: now } } : {}),
        })
        inserts.push(doc)
        return doc
      })

    // Number the whole card 1, 2, 3… so re-making a draw always starts from 1.
    const card = [...rest.slice(0, insertAt), ...drawn, ...rest.slice(insertAt)]
    card.forEach((b, idx) => {
      if (b instanceof Bout) {
        b.set({ sortOrder: idx, boutNumber: idx + 1, bracketPosition: idx })
        return
      }
      const current = b.kept || b
      if (current.sortOrder === idx && current.boutNumber === idx + 1 && current.bracketPosition === idx) return
      updates.push([b._id, { sortOrder: idx, boutNumber: idx + 1, bracketPosition: idx }])
    })

    // A batch write skips the model's own checks, so run them first.
    await Promise.all(inserts.map((doc) => doc.validate())).catch((err) => {
      throw Object.assign(err, { status: 400 })
    })

    // New bouts are written before old ones are deleted, so a failure part way
    // can never leave the event without its draw.
    const deletions = [...replacedById.keys(), ...removed]
    await Bout.bulkWrite([
      ...inserts.map((doc) => ({ insertOne: { document: doc.toObject() } })),
      ...updates.map(([_id, $set]) => ({ updateOne: { filter: { _id }, update: { $set } } })),
      ...(deletions.length ? [{ deleteMany: { filter: { eventId, _id: { $in: deletions } } } }] : []),
    ])

    const { bouts } = await loadCard(eventId, { slim: true })
    return success({ message: 'Draw saved', bouts, size: pairs.length })
  } catch (err) {
    return errorResponse(err)
  }
}

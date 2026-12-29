import mongoose from 'mongoose'
import Event from './_shared/models/Event.js'
import Registration from './_shared/models/Registration.js'
import Bout from './_shared/models/Bout.js'
import './_shared/models/Boxer.js'
import { loadCard } from './_shared/eventCard.js'
import { releaseEntries } from './_shared/knockout.js'
import { requireRole, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'
import { addToRunningOrder, classesOf, classKey, classParts, drawClass, isKnockout, roundName } from '../../src/utils/knockout.js'
import { clubKey } from '../../src/utils/results.js'

const str = (id) => (id ? String(id) : '')
const badRequest = (message) => errorResponse({ message, status: 400 })
const label = (c) => {
  const { name, group } = classParts(c)
  return [name, group].filter(Boolean).join(', ')
}

// Makes the knockout draw of a championship, from the first round to the final.
//   POST /draws-knockout?eventId=...   { classes: [{ weight, age, gender }] }
// Classes that already have a draw are drawn again and lose their results.
export default async (event) => {
  event = await normalizeRequest(event)
  try {
    await requireRole('promoter')(event)

    if (event.httpMethod === 'OPTIONS') return success({})
    if (event.httpMethod !== 'POST') return errorResponse({ message: 'Method not allowed', status: 405 })

    const { eventId } = event.queryStringParameters || {}
    if (!mongoose.isValidObjectId(eventId)) return badRequest('A valid eventId is required')
    const { classes } = JSON.parse(event.body || '{}')
    if (!Array.isArray(classes) || !classes.length) return badRequest('Choose at least one class to draw')

    const [ev, all, entries] = await Promise.all([
      Event.findById(eventId).lean(),
      Bout.find({ eventId }).sort({ sortOrder: 1, boutNumber: 1 }).lean(),
      Registration.find({ eventId }).populate('boxerId', 'fullName gender clubName').lean(),
    ])
    if (!ev) return errorResponse({ message: 'Event not found', status: 404 })
    if (!isKnockout(ev)) return badRequest('Only a championship has a knockout draw')

    const wanted = new Set(classes.map(classKey))
    const chosen = classesOf(ev, entries).classes.filter((c) => wanted.has(c.key))
    if (chosen.length !== wanted.size) return errorResponse({ message: 'A class has no eligible boxers any more. Refresh and try again.', status: 409 })

    const replaced = all.filter((b) => wanted.has(classKey(b.category)))
    const kept = all.filter((b) => !wanted.has(classKey(b.category)))

    // A boxer whose class was changed may still sit in the old class's draw.
    const elsewhere = new Map(kept.flatMap((b) => [b.boxerAId, b.boxerBId].filter(Boolean).map((id) => [str(id), b])))
    const twice = chosen.flatMap((c) => c.boxers).find((r) => elsewhere.has(str(r._id)))
    if (twice) {
      return errorResponse({
        message: `${twice.boxerId?.fullName || 'A boxer'} is still in the draw of ${label(elsewhere.get(str(twice._id)).category)}. Draw that class again first.`,
        status: 409,
      })
    }

    const now = new Date()
    const drawn = chosen.flatMap((c) => {
      const plan = drawClass(c.boxers.map((r) => ({ id: r._id, club: clubKey(r.clubName || r.boxerId?.clubName) })))
      const place = (stage, slot) => `${stage}:${slot}`
      const ids = new Map(plan.map((p) => [place(p.stage, p.slot), new mongoose.Types.ObjectId()]))
      return plan.map((p) => {
        const alone = plan.length === 1 && !p.b // nobody else in the class
        return new Bout({
          _id: ids.get(place(p.stage, p.slot)),
          eventId,
          category: { weight: c.weight, age: c.age, gender: c.gender },
          round: plan.reduce((n, x) => Math.max(n, x.stage), 0) - p.stage + 1,
          roundName: roundName(p.stage),
          bracket: { stage: p.stage, slot: p.slot },
          parentBoutId: p.stage ? ids.get(place(p.stage - 1, p.slot >> 1)) : null,
          feedSide: p.stage ? (p.slot % 2 ? 'B' : 'A') : null,
          numberOfRounds: 3,
          minutesPerRound: 3,
          boxerAId: p.a,
          boxerBId: p.b,
          status: alone ? 'walkover' : 'scheduled',
          ...(alone ? { winnerId: p.a, result: { winnerId: p.a, method: 'Walkover', notes: 'Only boxer in the class', recordedAt: now } } : {}),
        })
      })
    })

    const card = addToRunningOrder(kept, drawn)
    const moved = []
    card.forEach((b, idx) => {
      const order = { sortOrder: idx, boutNumber: idx + 1, bracketPosition: idx }
      if (b instanceof Bout) b.set(order)
      else if (b.sortOrder !== idx || b.boutNumber !== idx + 1) moved.push([b._id, order])
    })
    await Promise.all(drawn.map((doc) => doc.validate()))

    // New bouts are written before old ones are deleted, so a failure part way
    // can never leave a class without its draw.
    await Bout.bulkWrite([
      ...drawn.map((doc) => ({ insertOne: { document: doc.toObject() } })),
      ...moved.map(([_id, $set]) => ({ updateOne: { filter: { _id }, update: { $set } } })),
      ...(replaced.length ? [{ deleteMany: { filter: { eventId, _id: { $in: replaced.map((b) => b._id) } } } }] : []),
    ])
    await releaseEntries(replaced)

    const { entries: registrations, bouts } = await loadCard(eventId, { slim: true, waiting: true })
    return success({ bouts, registrations, classes: chosen.length })
  } catch (err) {
    return errorResponse(err)
  }
}

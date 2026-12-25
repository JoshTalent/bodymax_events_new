import mongoose from 'mongoose'
import { connectDB } from './_shared/db.js'
import Bout from './_shared/models/Bout.js'
import Event from './_shared/models/Event.js'
import './_shared/models/Registration.js'
import './_shared/models/Boxer.js'
import './_shared/models/Club.js'
import {
  changeTitle,
  entriesBefore,
  isRecorded,
  markEntriesBoxed,
  openParent,
  restoreEntries,
  restoreTitle,
  saveBout,
  setParentCorner,
  updateCareers,
} from './_shared/boutResult.js'
import { requireAuth, success, errorResponse } from './_shared/middleware/auth.js'
import { normalizeRequest } from './_shared/request.js'
import { MAX_JUDGES, isScoredMethod, pointsProblem } from '../../src/utils/points.js'

const AMATEUR_METHODS = ['Decision', 'KO', 'TKO', 'RSC', 'Disqualification', 'Walkover', 'Other']
const PRO_METHODS = [
  'Unanimous Decision',
  'Split Decision',
  'Majority Decision',
  'KO',
  'TKO',
  'RTD',
  'Disqualification',
  'No Contest',
  'Walkover',
  'Technical Decision',
  'Technical Draw',
]

//   POST   /results-record?id=...   record a result, or replace the one recorded
//   DELETE /results-record?id=...   remove a recorded result (promoter only)
export default async (event) => {
  event = await normalizeRequest(event)
  try {
    const user = await requireAuth(event)

    if (event.httpMethod === 'OPTIONS') return success({})
    const removing = event.httpMethod === 'DELETE'
    if (!removing && event.httpMethod !== 'POST' && event.httpMethod !== 'PUT') {
      return errorResponse({ message: 'Method not allowed', status: 405 })
    }

    // Only promoter or results official
    if (user.role !== 'promoter' && !(!removing && user.role === 'official' && user.officialRole === 'results')) {
      return errorResponse({ message: 'Forbidden', status: 403 })
    }

    const params = event.queryStringParameters || {}
    const { id } = params
    if (!id) return errorResponse({ message: 'Bout id required', status: 400 })
    if (!mongoose.isValidObjectId(id)) {
      return errorResponse({ message: 'Invalid bout id', status: 400 })
    }

    if (removing) {
      await connectDB()
      return success({ bout: await removeResult(id) })
    }

    const body = JSON.parse(event.body || '{}')
    const {
      winnerId,
      method,
      proMethod,
      round,
      knockdownsA,
      knockdownsB,
      titleChanged,
      scorecards,
      notes,
    } = body

    if (!winnerId) return errorResponse({ message: 'winnerId required', status: 400 })

    await connectDB()

    const bout = await Bout.findById(id).select('+resultBefore').lean()
    if (!bout) return errorResponse({ message: 'Bout not found', status: 404 })

    // Determine winner/loser. A bracket bye or an unfilled slot leaves the
    // losing side empty, so it must stay null instead of becoming "null".
    const winnerIsA = bout.boxerAId && String(bout.boxerAId) === String(winnerId)
    const winnerIsB = bout.boxerBId && String(bout.boxerBId) === String(winnerId)
    if (!winnerIsA && !winnerIsB) {
      return errorResponse({ message: 'Winner must be one of the two boxers in this bout', status: 400 })
    }

    const losingSide = winnerIsA ? bout.boxerBId : bout.boxerAId
    const loserId = losingSide ? String(losingSide) : null

    // Resolve event type to pick the right method validation
    const evt = await Event.findById(bout.eventId).select('eventType pro').lean()
    const isPro = evt && evt.eventType === 'professional'
    const chosenMethod = isPro && proMethod ? proMethod : method || 'Decision'

    // Validate method against the allowed set for this event type
    const allowed = isPro ? PRO_METHODS : AMATEUR_METHODS
    if (!allowed.includes(chosenMethod)) {
      return errorResponse({ message: `Invalid method for ${isPro ? 'professional' : 'amateur'} event`, status: 400 })
    }

    // Judges' points belong to decisions only. A judge left blank keeps their
    // name, but if every judge is blank there are no points to keep.
    const given = isScoredMethod(chosenMethod, isPro) && Array.isArray(scorecards) ? scorecards.slice(0, MAX_JUDGES) : []
    const cards = given.some((s) => s?.boxerAScore != null || s?.boxerBScore != null) ? given.map((s) => s || {}) : []
    const problem = pointsProblem(cards, { rounds: bout.numberOfRounds, isPro })
    if (problem) return errorResponse({ message: problem, status: 400 })

    // Replacing a result: what the old one changed is taken back out below.
    const old = isRecorded(bout) ? bout : null
    const sameWinner = !!old && String(old.winnerId) === String(winnerId)
    const parent = sameWinner ? null : await openParent(bout)
    const entries = old ? old.resultBefore?.entries : await entriesBefore(bout)

    const result = {
      winnerId,
      method: chosenMethod,
      proMethod: isPro ? chosenMethod : undefined,
      round: round ? Number(round) : null,
      knockdownsA: Number.isFinite(Number(knockdownsA)) ? Math.max(0, Math.round(Number(knockdownsA))) : 0,
      knockdownsB: Number.isFinite(Number(knockdownsB)) ? Math.max(0, Math.round(Number(knockdownsB))) : 0,
      titleChanged: Boolean(titleChanged),
      scorecards: cards.map((s) => ({
        judgeName: String(s.judgeName || '').trim() || 'Judge',
        judgeId: s.judgeId || null,
        boxerAScore: s.boxerAScore != null ? Number(s.boxerAScore) : null,
        boxerBScore: s.boxerBScore != null ? Number(s.boxerBScore) : null,
        preferred: !isPro && s.boxerAScore != null && Number(s.boxerAScore) === Number(s.boxerBScore) ? s.preferred : null,
        boxerARounds: Array.isArray(s.boxerARounds) ? s.boxerARounds.map((r) => (r != null ? Number(r) : null)) : [],
        boxerBRounds: Array.isArray(s.boxerBRounds) ? s.boxerBRounds.map((r) => (r != null ? Number(r) : null)) : [],
      })),
      notes: notes || '',
      recordedBy: user._id,
      recordedAt: new Date(),
    }

    const saved = await saveBout(bout, { $set: { winnerId, loserId, status: 'completed', result, resultBefore: { entries } } })

    await markEntriesBoxed(bout, winnerId, loserId)
    if (isPro) {
      await updateCareers(old, saved)
      if (old && evt.pro) await restoreTitle(old)
      const titles = evt.pro ? await changeTitle(saved) : null
      if (titles) await Bout.updateOne({ _id: id }, { $set: { 'resultBefore.titles': titles } }, { timestamps: false })
    }
    await setParentCorner(parent, bout.feedSide, winnerId)

    // Re-fetch with populated data
    const fresh = await Bout.findById(id)
      .populate({ path: 'boxerAId', populate: { path: 'boxerId' } })
      .populate({ path: 'boxerBId', populate: { path: 'boxerId' } })
      .populate({ path: 'winnerId', populate: { path: 'boxerId' } })
      .lean()

    return success({ bout: fresh, isPro })
  } catch (err) {
    console.error('[results-record]', err)
    return errorResponse(err)
  }
}

// Puts the bout back to "still to box" and undoes everything its result changed.
async function removeResult(id) {
  const bout = await Bout.findById(id).select('+resultBefore').lean()
  if (!bout) throw Object.assign(new Error('Bout not found'), { status: 404 })
  if (!isRecorded(bout)) throw Object.assign(new Error('This bout has no recorded result'), { status: 409 })
  if (!bout.boxerAId || !bout.boxerBId) {
    throw Object.assign(new Error('This boxer has no opponent, so there is no result to remove'), { status: 400 })
  }

  const parent = await openParent(bout)
  const saved = await saveBout(bout, {
    $set: { status: 'scheduled', winnerId: null, loserId: null },
    $unset: { result: 1, resultBefore: 1 },
  })

  await restoreEntries(bout)
  const evt = await Event.findById(bout.eventId).select('eventType pro').lean()
  if (evt?.eventType === 'professional') {
    await updateCareers(bout, null)
    if (evt.pro) await restoreTitle(bout)
  }
  await setParentCorner(parent, bout.feedSide, null)
  return saved
}

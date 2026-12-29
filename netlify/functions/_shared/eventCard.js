import mongoose from 'mongoose'
import Bout from './models/Bout.js'
import Boxer from './models/Boxer.js'
import Registration from './models/Registration.js'
import { isWaiting } from '../../../src/utils/knockout.js'

// Loading a fight card with nested populate() costs three database trips, one
// after the other (bouts, then entries, then boxers). Here the entries arrive
// already joined to their boxers, at the same time as the bouts, and the two
// are put together in memory: one trip's worth of waiting.

// Only the boxer fields the lists and public cards render. Full profiles also
// carry the professional block (medicals, contacts, documents).
const BOXER_FIELDS = [
  '_id', 'fullName', 'gender', 'nationality', 'country', 'countryCode', 'clubId', 'clubName',
  'weightCategory', 'ageCategory', 'registeredWeightKg', 'boxingRecord', 'photoUrl',
  'dateOfBirth', 'numberOfBouts', 'experience', 'boxerType', 'active',
]

function slimBoxer(boxer) {
  if (!boxer) return null
  const out = {}
  for (const k of BOXER_FIELDS) if (boxer[k] !== undefined) out[k] = boxer[k]
  return out
}

export const withSlimBoxer = (reg) => ({ ...reg, boxerId: slimBoxer(reg.boxerId) })

// For links anyone can open: no contact details or private notes.
function publicEntry(reg) {
  if (!reg) return reg
  const { whatsapp, email, promoterFeedback, ...rest } = reg
  return withSlimBoxer(rest)
}

export const publicBout = (b) => ({
  ...b,
  boxerAId: publicEntry(b.boxerAId),
  boxerBId: publicEntry(b.boxerBId),
  winnerId: publicEntry(b.winnerId),
})

// Entries with `boxerId` replaced by the boxer, newest first. `slim` asks the
// database for the list fields only, instead of whole profiles.
export async function loadEntries(match = {}, { slim = false } = {}) {
  const regs = await Registration.aggregate([
    { $match: match },
    { $sort: { createdAt: -1 } },
    {
      $lookup: {
        from: Boxer.collection.name,
        localField: 'boxerId',
        foreignField: '_id',
        as: 'boxerDoc',
        ...(slim ? { pipeline: [{ $project: Object.fromEntries(BOXER_FIELDS.map((k) => [k, 1])) }] } : {}),
      },
    },
  ])
  return regs.map(({ boxerDoc, ...r }) => ({ ...r, boxerId: boxerDoc[0] || null }))
}

// The event's entries plus its bouts with corners and winner filled in.
// Bouts with neither corner are dead rows left by deleted boxers: they are
// dropped here and cleaned up without making the response wait. Later rounds of
// a championship are empty until winners reach them: `waiting` asks for those
// too, otherwise only bouts with known boxers are returned.
export async function loadCard(eventId, { query = {}, sort = { sortOrder: 1, boutNumber: 1 }, slim = false, waiting = false } = {}) {
  const [entries, raw] = await Promise.all([
    loadEntries({ eventId: new mongoose.Types.ObjectId(String(eventId)) }, { slim }),
    Bout.find({ ...query, eventId }).sort(sort).lean(),
  ])
  const byId = new Map(entries.map((r) => [String(r._id), r]))

  // An entry should always belong to the same event; look up any that do not.
  const refs = raw.flatMap((b) => [b.boxerAId, b.boxerBId, b.winnerId]).filter(Boolean)
  const missing = refs.filter((id) => !byId.has(String(id)))
  if (missing.length) {
    for (const r of await loadEntries({ _id: { $in: missing } }, { slim })) byId.set(String(r._id), r)
  }

  const entryOf = (id) => (id ? byId.get(String(id)) || null : id)
  const live = raw.filter((b) => (b.bracket ? waiting || !isWaiting(b) : b.boxerAId || b.boxerBId))
  if (raw.some((b) => !b.bracket && !b.boxerAId && !b.boxerBId)) {
    Bout.deleteMany({ eventId, boxerAId: null, boxerBId: null, bracket: null }).catch(() => {})
  }
  const bouts = live.map((b) => ({
    ...b,
    boxerAId: entryOf(b.boxerAId),
    boxerBId: entryOf(b.boxerBId),
    winnerId: entryOf(b.winnerId),
  }))
  return { entries, bouts }
}

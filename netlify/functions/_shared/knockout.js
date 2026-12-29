import Bout from './models/Bout.js'
import Registration from './models/Registration.js'

const fail = (message, status) => Object.assign(new Error(message), { status })

// Boxers of a deleted knockout draw are free to be drawn again.
export async function releaseEntries(bouts) {
  const ids = bouts.flatMap((b) => [b.boxerAId, b.boxerBId]).filter(Boolean)
  if (!ids.length) return
  const boxed = { _id: { $in: ids }, status: { $in: ['completed', 'eliminated'] } }
  await Registration.updateMany({ ...boxed, 'weighIn.status': 'successful' }, { $set: { status: 'eligible' } })
  await Registration.updateMany(boxed, { $set: { status: 'approved' } })
}

// Taking an entry away would leave a hole in the rounds after it, so that has
// to be settled in the draw first.
export async function refuseIfInKnockout(regIds) {
  const bout = await Bout.findOne({ bracket: { $ne: null }, $or: [{ boxerAId: { $in: regIds } }, { boxerBId: { $in: regIds } }] })
    .select('boxerAId boxerBId')
    .lean()
  if (!bout) return
  const ids = new Set(regIds.map(String))
  const reg = await Registration.findById([bout.boxerAId, bout.boxerBId].find((id) => id && ids.has(String(id))))
    .populate('boxerId', 'fullName')
    .lean()
  throw fail(
    `${reg?.boxerId?.fullName || 'A boxer'} is in a championship draw. Mark the boxer as not eligible to give the opponent a walkover, or delete the draw of that class first.`,
    409
  )
}

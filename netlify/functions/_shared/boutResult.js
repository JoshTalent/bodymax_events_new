import Bout from './models/Bout.js'
import Boxer from './models/Boxer.js'
import Registration from './models/Registration.js'

// Everything a recorded result changes outside the bout itself: entry statuses,
// professional career records, titles and the next bout of a bracket. Recording,
// editing and removing a result all go through here, so a result that is
// replaced or removed never leaves anything counted behind.

const str = (v) => (v ? String(v) : '')
const fail = (message, status) => Object.assign(new Error(message), { status })

export const isRecorded = (bout) => ['completed', 'walkover'].includes(bout.status)

// Saves the bout only if nobody changed it since it was read. This comes before
// any other change, so two people (or a double tap) cannot both apply theirs.
export async function saveBout(bout, update) {
  const saved = await Bout.findOneAndUpdate({ _id: bout._id, updatedAt: bout.updatedAt }, update, { returnDocument: 'after' }).lean()
  if (!saved) throw fail('This bout was changed a moment ago. Check it and try again.', 409)
  return saved
}

// ---------- Brackets ----------

// The next bout, when this one feeds it. Refuses if that bout was already boxed
// by the winner this result sent there.
export async function openParent(bout) {
  const parent = bout.parentBoutId ? await Bout.findById(bout.parentBoutId).lean() : null
  if (parent && (isRecorded(parent) || parent.status === 'in_progress')) {
    throw fail(`The winner has already gone on to bout ${parent.boutNumber}. Remove that result first.`, 409)
  }
  return parent
}

export async function setParentCorner(parent, feedSide, regId) {
  if (!parent) return
  const [mine, other] = feedSide === 'A' ? ['boxerAId', 'boxerBId'] : ['boxerBId', 'boxerAId']
  await Bout.updateOne({ _id: parent._id }, { $set: { [mine]: regId, status: regId && !parent[other] ? 'ready' : 'scheduled' } })
}

// ---------- Entry statuses ----------

export async function entriesBefore(bout) {
  const regs = await Registration.find({ _id: { $in: [bout.boxerAId, bout.boxerBId].filter(Boolean) } }).select('status').lean()
  return regs.map((r) => ({ id: str(r._id), status: r.status }))
}

export async function markEntriesBoxed(bout, winnerId, loserId) {
  const set = (id, status) => Registration.updateOne({ _id: id, status: { $nin: ['not_eligible', 'withdrawn'] } }, { $set: { status } })
  await Promise.all([set(winnerId, 'completed'), loserId && set(loserId, bout.parentBoutId ? 'eliminated' : 'completed')])
}

export async function restoreEntries(bout) {
  const ids = [bout.boxerAId, bout.boxerBId].filter(Boolean)
  const [regs, others] = await Promise.all([
    Registration.find({ _id: { $in: ids }, status: { $in: ['completed', 'eliminated'] } }).select('status weighIn').lean(),
    Bout.find({ eventId: bout.eventId, _id: { $ne: bout._id }, status: 'completed', $or: [{ boxerAId: { $in: ids } }, { boxerBId: { $in: ids } }] })
      .select('boxerAId boxerBId')
      .lean(),
  ])
  const boxedElsewhere = new Set(others.flatMap((b) => [str(b.boxerAId), str(b.boxerBId)]))
  const before = new Map((bout.resultBefore?.entries || []).map((e) => [e.id, e.status]))
  await Promise.all(
    regs.map((r) => {
      // Results recorded before statuses were kept: work it out instead.
      const status = before.get(str(r._id)) || (boxedElsewhere.has(str(r._id)) ? 'completed' : r.weighIn?.status === 'successful' ? 'eligible' : 'approved')
      return Registration.updateOne({ _id: r._id }, { $set: { status } })
    })
  )
}

// ---------- Professional career records ----------

// What one result adds to one boxer's record.
function careerEntry(bout, regId) {
  const result = bout?.result
  // Walkovers given by the system carry no recordedBy and were never counted.
  if (!result?.recordedBy || !bout.winnerId) return null
  const won = str(bout.winnerId) === regId
  if (!won && str(bout.loserId) !== regId) return null
  const method = result.proMethod || result.method
  return {
    wins: won ? 1 : 0,
    losses: won ? 0 : 1,
    koWins: won && /^KO|TKO|RTD|DQ$/i.test(method) ? 1 : 0,
    roundsBoxed: result.round > 0 ? Math.round(result.round) : 0,
    result: won ? 'Win' : 'Loss',
    method,
  }
}

// Takes the old result out of both boxers' records and adds the new one.
// Either may be null. An edited bout keeps its place in the last five.
export async function updateCareers(oldBout, newBout) {
  const bout = newBout || oldBout
  const regs = await Registration.find({ _id: { $in: [bout.boxerAId, bout.boxerBId].filter(Boolean) } }).populate('boxerId').lean()
  for (const reg of regs) {
    const boxer = reg.boxerId
    if (boxer?.boxerType !== 'professional') continue
    const was = careerEntry(oldBout, str(reg._id))
    const now = careerEntry(newBout, str(reg._id))
    if (!was && !now) continue
    const opponent = regs.find((r) => r !== reg)?.boxerId?.fullName || 'Opponent'

    const record = { ...(boxer.professional?.record || {}) }
    for (const k of ['wins', 'losses', 'koWins', 'roundsBoxed']) {
      record[k] = Math.max(0, Number(record[k] || 0) - (was?.[k] || 0)) + (now?.[k] || 0)
    }
    const lastFive = [...(record.lastFive || [])]
    let at = -1
    if (was) {
      at = lastFive.findIndex((f) => str(f.boutId) === str(bout._id))
      if (at < 0) at = lastFive.findIndex((f) => !f.boutId && f.result === was.result && f.method === was.method && f.opponent === opponent)
    }
    const [old] = at >= 0 ? lastFive.splice(at, 1) : []
    // An edited bout that already dropped out of the last five stays out.
    if (now && (!was || old)) {
      lastFive.splice(Math.max(0, at), 0, {
        result: now.result,
        opponent,
        date: old?.date || new Date(),
        method: now.method,
        rounds: now.roundsBoxed || null,
        boutId: bout._id,
      })
    }
    record.lastFive = lastFive.slice(0, 5)
    await Boxer.updateOne({ _id: boxer._id }, { $set: { 'professional.record': record } })
  }
}

// ---------- Titles ----------

async function titleHolders(bout) {
  const regs = await Registration.find({ _id: { $in: [bout.winnerId, bout.loserId].filter(Boolean) } }).populate('boxerId', 'professional.titles').lean()
  const find = (id) => {
    const boxer = regs.find((r) => str(r._id) === str(id))?.boxerId
    const title = boxer?.professional?.titles?.find((t) => (t.division || '') === (bout.division || ''))
    return title ? { boxerId: str(boxer._id), titleId: str(title._id), current: !!title.current, wonDate: title.wonDate || null, lostDate: title.lostDate || null } : null
  }
  return { winner: find(bout.winnerId), loser: find(bout.loserId) }
}

const setTitle = (t, patch) =>
  t &&
  Boxer.updateOne(
    { _id: t.boxerId, 'professional.titles._id': t.titleId },
    { $set: Object.fromEntries(Object.entries(patch).map(([k, v]) => [`professional.titles.$.${k}`, v])) }
  )

// Hands the title over and returns how it stood before.
export async function changeTitle(bout) {
  if (!bout.result?.titleChanged || !bout.loserId) return null
  const { winner, loser } = await titleHolders(bout)
  await setTitle(winner, { current: true, wonDate: new Date() })
  await setTitle(loser, { current: false, lostDate: new Date() })
  return [winner, loser].filter(Boolean)
}

export async function restoreTitle(bout) {
  if (!bout.result?.titleChanged || !bout.result.recordedBy || !bout.loserId) return
  const before = bout.resultBefore?.titles
  if (before) {
    for (const t of before) await setTitle(t, { current: t.current, wonDate: t.wonDate, lostDate: t.lostDate })
    return
  }
  const { winner, loser } = await titleHolders(bout)
  await setTitle(winner, { current: false, wonDate: null })
  await setTitle(loser, { current: true, lostDate: null })
}

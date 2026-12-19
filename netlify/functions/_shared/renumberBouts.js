import Bout from './models/Bout.js'

// Number an event's card 1, 2, 3… in its running order (sortOrder, then the
// current bout number). Pass the event's bouts if they are already loaded;
// they are updated in place. Only bouts whose numbers change are written.
export async function renumberBouts(eventId, loaded = null) {
  const bouts = loaded || (await Bout.find({ eventId }).select('_id sortOrder boutNumber bracketPosition').lean())
  const ordered = [...bouts].sort(
    (a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) || (Number(a.boutNumber) || 0) - (Number(b.boutNumber) || 0)
  )

  const ops = []
  ordered.forEach((b, idx) => {
    if (b.boutNumber === idx + 1 && b.sortOrder === idx && b.bracketPosition === idx) return
    b.boutNumber = idx + 1
    b.sortOrder = idx
    b.bracketPosition = idx
    ops.push({ updateOne: { filter: { _id: b._id }, update: { $set: { sortOrder: idx, boutNumber: idx + 1, bracketPosition: idx } } } })
  })
  if (ops.length) await Bout.bulkWrite(ops)
  return ordered
}

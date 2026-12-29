// Amateur fight times. The promoter sets the time of the first bout and the
// minutes between bouts; every bout's time then follows from its place on the
// card. Byes are not fought, so they take no time slot. Later rounds of a
// championship do, even before their boxers are known.

export const DEFAULT_BOUT_INTERVAL = 15

const parseStart = (value) => {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const h = Number(match[1])
  const m = Number(match[2])
  if (h > 23 || m > 59) return null
  return h * 60 + m
}

const fmt = (minutes) => {
  const day = 24 * 60
  const t = ((minutes % day) + day) % day
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

export const isFoughtBout = (b) => !!(b?.boxerAId && b?.boxerBId) || (!!b?.bracket && b.status !== 'walkover')

// Returns a Map of bout id -> "HH:mm" for every bout that will be boxed,
// or an empty Map when no start time is set. `bouts` should be the full card.
export function computeBoutTimes(bouts, schedule) {
  const times = new Map()
  const start = parseStart(schedule?.startTime)
  if (start === null) return times
  const interval = Number(schedule?.intervalMinutes) > 0 ? Number(schedule.intervalMinutes) : DEFAULT_BOUT_INTERVAL
  const ordered = [...(bouts || [])].sort(
    (a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) || (Number(a.boutNumber) || 0) - (Number(b.boutNumber) || 0)
  )
  let slot = 0
  for (const b of ordered) {
    if (!isFoughtBout(b)) continue
    times.set(String(b._id), fmt(start + slot * interval))
    slot += 1
  }
  return times
}


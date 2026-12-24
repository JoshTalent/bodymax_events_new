import { checkWeight, weightClassLabel, weightClassesOfEvent, weightLimitsOf } from './weightClasses.js'

// How each boxer stands at the scale. Shared by the weigh-in desk and its PDF
// so the screen and the paper always say the same thing.
export const WEIGH_STATES = {
  pending: { label: 'Not weighed' },
  within: { label: 'Within limit' },
  outside: { label: 'Outside limit' },
  recorded: { label: 'Weight recorded' }, // class has no kg limits to compare with
}

const loose = (value) => String(value ?? '').replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase()

// Older entries store only the class name or only its kg range.
function findClass(classes, raw) {
  const key = loose(raw)
  if (!key) return null
  return (
    classes.find((c) => loose(weightClassLabel(c)) === key) ||
    classes.find((c) => loose(c.name) === key || weightClassLabel(c).split('·').some((part) => loose(part) === key)) ||
    null
  )
}

export function weighInRows(event, regs) {
  const classes = weightClassesOfEvent(event)
  return regs.map((reg) => {
    const raw = String(reg.category?.weight || reg.boxerId?.weightCategory || '').trim()
    const cls = findClass(classes, raw)
    const classLabel = cls ? weightClassLabel(cls) : raw
    const [first, ...rest] = classLabel.split(/\s*·\s*/)
    const kg = Number(reg.weighIn?.officialWeightKg) > 0 ? Number(reg.weighIn.officialWeightKg) : null
    const check = kg === null ? null : checkWeight(cls || raw, kg)
    const state =
      kg === null ? 'pending'
        : check ? (check.ok ? 'within' : 'outside')
          : reg.weighIn?.status === 'outside_category' ? 'outside' : 'recorded'
    return {
      reg,
      id: String(reg._id),
      name: reg.boxerId?.fullName || 'Boxer',
      club: reg.boxerId?.clubName || reg.clubName || 'Individual',
      gender: reg.boxerId?.gender || reg.category?.gender || '',
      classLabel,
      className: rest.length ? first : classLabel,
      classRange: rest.join(' · '),
      classOrder: cls ? classes.indexOf(cls) : classes.length,
      limits: weightLimitsOf(cls || raw),
      kg,
      check,
      state,
      // "1.3 kg over", only when outside the limits.
      gap: check && !check.ok ? `${check.diffKg} kg ${check.side}` : '',
    }
  })
}

export function weighInTotals(rows) {
  const count = (s) => rows.filter((r) => r.state === s).length
  const weighed = rows.length - count('pending')
  return {
    total: rows.length,
    weighed,
    pending: count('pending'),
    within: count('within'),
    outside: count('outside'),
    pct: rows.length ? Math.round((weighed / rows.length) * 100) : 0,
  }
}

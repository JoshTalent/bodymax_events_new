// Named weight classes with optional weight limits.
//
// An event stores the structured definitions in `weightClasses`
// ({ name, minKg, maxKg }) and the derived display labels in
// `weightCategories`. Registrations, draws and validation all compare the
// label string, so both must always be derived through this module.
//
// `maxKg: null` means the class is open ended ("Over 92 kg").
// A class with a name but no limits behaves like a free-form legacy label, so
// events created before this feature keep working unchanged.
//
// Keep netlify/functions/_shared/weightClasses.js in sync with this file.

export const STANDARD_WEIGHT_CLASSES = [
  { name: 'Minimumweight', minKg: 46, maxKg: 48 },
  { name: 'Flyweight', minKg: 48, maxKg: 51 },
  { name: 'Bantamweight', minKg: 51, maxKg: 54 },
  { name: 'Featherweight', minKg: 54, maxKg: 57 },
  { name: 'Lightweight', minKg: 57, maxKg: 60 },
  { name: 'Light Welterweight', minKg: 60, maxKg: 63.5 },
  { name: 'Welterweight', minKg: 63.5, maxKg: 67 },
  { name: 'Light Middleweight', minKg: 67, maxKg: 71 },
  { name: 'Middleweight', minKg: 71, maxKg: 75 },
  { name: 'Light Heavyweight', minKg: 75, maxKg: 80 },
  { name: 'Cruiserweight', minKg: 80, maxKg: 86 },
  { name: 'Heavyweight', minKg: 86, maxKg: 92 },
  { name: 'Super Heavyweight', minKg: 92, maxKg: null },
]

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function formatKg(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return ''
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)))
}

// "46–48 kg", "Over 92 kg", "Under 46 kg" or "" when no limit is set.
export function weightClassLimit(cls) {
  const min = toNumber(cls?.minKg)
  const max = toNumber(cls?.maxKg)
  if (min !== null && min > 0 && max !== null && max > 0) {
    return `${formatKg(min)}–${formatKg(max)} kg`
  }
  if (min !== null && min > 0) return `Over ${formatKg(min)} kg`
  if (max !== null && max > 0) return `Under ${formatKg(max)} kg`
  return ''
}

// The exact string stored on registrations and used for validation,
// e.g. "Flyweight · 48–51 kg".
export function weightClassLabel(cls) {
  if (typeof cls === 'string') return cls.trim()
  const override = String(cls?.label ?? '').trim()
  if (override) return override
  const name = String(cls?.name ?? '').trim()
  const limit = weightClassLimit(cls)
  if (name && limit) return `${name} · ${limit}`
  return name || limit
}

// Accepts structured objects (including edits from the form) and legacy
// strings from events created before named weight classes existed.
export function normalizeWeightClass(input) {
  if (typeof input === 'string') {
    const label = input.trim()
    if (!label) return null
    return { name: label, minKg: null, maxKg: null, label }
  }
  if (!input || typeof input !== 'object') return null

  const name = String(input.name ?? '').trim()
  let minKg = toNumber(input.minKg)
  let maxKg = toNumber(input.maxKg)
  if (minKg !== null && maxKg !== null && maxKg < minKg) {
    ;[minKg, maxKg] = [maxKg, minKg]
  }
  const label = String(input.label ?? '').trim()
  if (!name && minKg === null && maxKg === null && !label) return null

  const out = { name, minKg, maxKg }
  if (label) out.label = label
  return out
}

export function normalizeWeightClasses(input) {
  if (!Array.isArray(input)) return []
  const seen = new Set()
  const out = []
  for (const raw of input) {
    const cls = normalizeWeightClass(raw)
    if (!cls) continue
    const label = weightClassLabel(cls)
    if (!label || seen.has(label)) continue
    seen.add(label)
    out.push(cls)
  }
  return out
}

export function weightCategoryLabels(classes) {
  return normalizeWeightClasses(classes).map(weightClassLabel).filter(Boolean)
}

// Structured classes for an event. Falls back to the legacy string list when
// no structured definitions were saved.
export function weightClassesOfEvent(event) {
  const structured = normalizeWeightClasses(event?.weightClasses)
  if (structured.length) return structured
  return normalizeWeightClasses(event?.weightCategories)
}

export function validateWeightClasses(classes) {
  if (!Array.isArray(classes)) return ''
  for (const cls of classes) {
    if (!cls || typeof cls !== 'object') continue
    const min = toNumber(cls.minKg)
    const max = toNumber(cls.maxKg)
    if (min !== null && min <= 0) return 'Weight limits must be greater than zero'
    if (max !== null && max <= 0) return 'Weight limits must be greater than zero'
    if (min !== null && max !== null && max <= min) {
      return `${weightClassLabel(cls)}: the upper limit must be higher than the lower limit`
    }
  }
  return ''
}

// The kg limits of a class, given the class or just its label. Labels carry
// their limits ("Flyweight · 48–51 kg", "Over 92 kg"), including older ones
// typed by hand ("48-51kg", "+92 kg"). Null when there is nothing to compare.
export function weightLimitsOf(cls) {
  if (!cls) return null
  if (typeof cls === 'object') {
    const min = toNumber(cls.minKg)
    const max = toNumber(cls.maxKg)
    if (min !== null || max !== null) return { min, max }
  }
  const text = weightClassLabel(cls).replace(/,/g, '.')
  const range = text.match(/(\d+(?:\.\d+)?)\s*(?:kgs?)?\s*[-\u2010-\u2015]\s*(\d+(?:\.\d+)?)/i)
  if (range) return { min: Number(range[1]), max: Number(range[2]) }
  const over = text.match(/(?:over|above|\+)\s*(\d+(?:\.\d+)?)/i) || text.match(/(\d+(?:\.\d+)?)\s*(?:kgs?)?\s*\+/i)
  if (over) return { min: Number(over[1]), max: null }
  const under = text.match(/(?:under|below)\s*(\d+(?:\.\d+)?)/i)
  if (under) return { min: null, max: Number(under[1]) }
  return null
}

// Compares a recorded weight with a class: { ok, diffKg, side }, where side is
// 'over' or 'under' when outside. Null when the class has no limits.
export function checkWeight(cls, kg) {
  const limits = weightLimitsOf(cls)
  const weight = toNumber(kg)
  if (!limits || weight === null) return null
  const gap = (a, b) => Number((a - b).toFixed(2))
  if (limits.max !== null && weight > limits.max) return { ok: false, side: 'over', diffKg: gap(weight, limits.max) }
  if (limits.min !== null && weight < limits.min) return { ok: false, side: 'under', diffKg: gap(limits.min, weight) }
  return { ok: true, side: null, diffKg: 0 }
}

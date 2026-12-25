import { Input, Select } from '../Field.jsx'

// Same fields, order and wording as the public registration form
// (/register/:token), so a boxer added here carries the same data.
export const EMPTY_MANUAL_BOXER = { fullName: '', clubName: '', weight: '', age: '', gender: '', numberOfBouts: 1 }

export const parseBouts = (value) => {
  const raw = String(value ?? '').trim()
  if (raw === '') return 1
  const n = Number(raw)
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 1
}

export function validateManualBoxer(form, event) {
  if (!form.fullName.trim()) return "Enter the boxer's full name"
  if (event?.weightCategories?.length && !form.weight) return 'Select a weight category'
  if (event?.ageCategories?.length && !form.age) return 'Select an age category'
  if (!form.gender) return 'Select a gender'
  if (String(form.numberOfBouts ?? '').trim() === '' || Number(form.numberOfBouts) < 0) return 'Enter the number of bouts played (0 or more)'
  return ''
}

export function ManualBoxerFields({ form, setForm, event }) {
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  const weights = event?.weightCategories || []
  const ages = event?.ageCategories || []
  return (
    <div className="space-y-3">
      <Input label="Full Name" value={form.fullName} onChange={set('fullName')} required placeholder="Boxer's full name" />
      <Input label="Club / Team (optional)" value={form.clubName} onChange={set('clubName')} placeholder="Leave empty for an individual boxer" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {weights.length ? (
          <Select label="Weight Category" value={form.weight} onChange={set('weight')} required>
            <option value="">Select weight…</option>
            {weights.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        ) : (
          <Input label="Weight Category" value={form.weight} onChange={set('weight')} placeholder="e.g. 60kg" />
        )}
        {ages.length ? (
          <Select label="Age Category" value={form.age} onChange={set('age')} required>
            <option value="">Select age…</option>
            {ages.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        ) : (
          <Input label="Age Category" value={form.age} onChange={set('age')} placeholder="e.g. Elite" />
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select label="Gender" value={form.gender} onChange={set('gender')} required>
          <option value="">Select gender…</option>
          <option value="M">Male</option>
          <option value="F">Female</option>
        </Select>
        <Input label="Number of Bouts Played" type="number" min="0" step="1" required value={form.numberOfBouts} onChange={set('numberOfBouts')} />
      </div>
    </div>
  )
}

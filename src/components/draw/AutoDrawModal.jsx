import { useMemo, useState } from 'react'
import { cn } from '../../utils/cn.js'
import { generatePairings, loadRules } from '../../utils/drawEngine.js'
import { Button } from '../Button.jsx'
import { Select } from '../Field.jsx'
import { Icon } from '../Icons.jsx'
import { Spinner } from '../Loading.jsx'
import { Modal } from '../Modal.jsx'

function Toggle({ checked, onChange, label, description }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={cn(
        'flex w-full items-start gap-3 rounded-xl border p-3 text-left transition',
        checked ? 'border-brand-200 bg-brand-50/40' : 'border-slate-200 bg-white hover:border-slate-300'
      )}
    >
      <span className={cn('mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition', checked ? 'bg-brand-600' : 'bg-slate-300')}>
        <span className={cn('h-4 w-4 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-bold text-slate-900">{label}</span>
        {description && <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">{description}</span>}
      </span>
    </button>
  )
}

function BandEditor({ bands, onChange, unit, disabled }) {
  const update = (i, key, value) =>
    onChange(bands.map((b, x) => (x === i ? { ...b, [key]: value === '' ? '' : Number(value) } : b)))

  return (
    <div className="space-y-2">
      {bands.length === 0 && (
        <p className="text-xs text-slate-500">No ranges yet — add one, or switch this rule off.</p>
      )}
      {bands.map((band, i) => (
        <div key={i} className="flex items-center gap-2">
          <input
            type="number"
            min="0"
            value={band.min}
            disabled={disabled}
            onChange={(e) => update(i, 'min', e.target.value)}
            className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-sm text-slate-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10 disabled:bg-slate-100"
            aria-label="Range start"
          />
          <span className="text-xs font-bold text-slate-400">to</span>
          <input
            type="number"
            min="0"
            value={band.max}
            disabled={disabled}
            onChange={(e) => update(i, 'max', e.target.value)}
            className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-sm text-slate-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-500/10 disabled:bg-slate-100"
            aria-label="Range end"
          />
          <span className="text-xs font-semibold text-slate-500">{unit}</span>
          <button
            type="button"
            onClick={() => onChange(bands.filter((_, x) => x !== i))}
            disabled={disabled}
            className="ml-auto rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
            title="Remove this range"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...bands, { min: '', max: '' }])}
        disabled={disabled}
        className="text-[11px] font-bold text-brand-600 transition hover:text-brand-700 disabled:opacity-40"
      >
        + Add range
      </button>
    </div>
  )
}


function Rule({ checked, onChange, label, description, children }) {
  return (
    <div>
      <Toggle checked={checked} onChange={onChange} label={label} description={description} />
      {checked && children && <div className="mt-2 rounded-xl bg-slate-50 p-3">{children}</div>}
    </div>
  )
}

// `groups`: one set of boxers per weight class. The preview is only worked out
// while this window is open.
export function AutoDrawModal({ eventId, groups, scopeLabel, existing, results, busy, onClose, onGenerate }) {
  const [rules, setRules] = useState(() => loadRules(eventId))
  const set = (patch) => setRules((r) => ({ ...r, ...patch }))
  const drawn = useMemo(() => groups.map((g) => ({ ...g, result: generatePairings(g.boxers, rules) })), [groups, rules])
  const total = (key) => drawn.reduce((n, g) => n + g.result.summary[key], 0)
  const unpaired = drawn.flatMap((g) => g.result.unpaired)
  const bouts = total('bouts')
  const byes = total('byes')

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Smart auto draw, ${scopeLabel}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => onGenerate(drawn, rules)} disabled={busy || total('boxers') === 0}>
            {busy ? <Spinner className="h-4 w-4 border-white" /> : existing ? 'Replace draw' : 'Create draw'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-xl bg-slate-800 text-white">
          {[['Boxers', total('boxers')], ['Bouts', bouts], ['Byes', byes]].map(([label, value]) => (
            <div key={label} className="bg-slate-950 px-4 py-3">
              <p className="text-xs font-semibold text-slate-400">{label}</p>
              <p className={cn('mt-0.5 text-2xl font-black tabular-nums', label === 'Byes' && value > 0 && 'text-amber-300')}>{value}</p>
            </div>
          ))}
        </div>
        {total('boxers') === 0 && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">No eligible boxers here. Choose another weight or age, or add boxers first.</p>}
        {existing > 0 && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
            This replaces the {existing} bout{existing === 1 ? '' : 's'} already drawn
            {results > 0 ? `, and deletes ${results} recorded result${results === 1 ? '' : 's'}` : ''}.
          </p>
        )}
        <p className="flex items-start gap-2 text-sm text-slate-600">
          <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          Boxers always meet someone of the same gender, in the same weight class.
        </p>
        <Toggle checked={rules.avoidSameClub} onChange={(v) => set({ avoidSameClub: v })} label="Keep boxers from the same club apart" />
        <Rule checked={rules.useExperience} onChange={(v) => set({ useExperience: v })} label="Match by bouts played" description="Boxers only meet others in the same range.">
          <BandEditor bands={rules.experienceBands} onChange={(b) => set({ experienceBands: b })} unit="bouts" />
        </Rule>
        <Rule checked={rules.useAge} onChange={(v) => set({ useAge: v })} label="Match by age" description="Ranges can overlap, so a boxer may fit two of them.">
          <BandEditor bands={rules.ageBands} onChange={(b) => set({ ageBands: b })} unit="years" />
        </Rule>
        <Rule checked={rules.useWeight} onChange={(v) => set({ useWeight: v })} label="Match by exact weight" description="Uses the weigh-in weight, or the registered weight if there is none.">
          <BandEditor bands={rules.weightBands} onChange={(b) => set({ weightBands: b })} unit="kg" />
        </Rule>
        <Select id="auto-strict" label="When nobody fits" value={rules.strict ? 'strict' : 'balanced'} onChange={(e) => set({ strict: e.target.value === 'strict' })} className="h-11">
          <option value="balanced">Relax the rules to avoid a bye</option>
          <option value="strict">Keep the rules and give a bye</option>
        </Select>
        {unpaired.length > 0 && (
          <div>
            <p className="text-xs font-bold text-slate-600">Boxers left with a bye</p>
            <ul className="mt-1.5 divide-y divide-slate-100 text-sm">
              {unpaired.map((p) => (
                <li key={p.id} className="py-2"><span className="font-bold text-slate-900">{p.name}</span> <span className="text-slate-500">{p.reason}</span></li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  )
}

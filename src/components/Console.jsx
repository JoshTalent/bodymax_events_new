import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons.jsx'
import { Button } from './Button.jsx'
import { cn } from '../utils/cn.js'

// Shared building blocks for the event console and the draw room.

// ---- Skeletons ------------------------------------------------------------

export function Shimmer({ className }) {
  return (
    <div className={cn('relative overflow-hidden rounded-xl bg-slate-200/70', className)}>
      <div className="absolute inset-0 -translate-x-full animate-[shimmer_1.4s_infinite] bg-gradient-to-r from-transparent via-white/60 to-transparent" />
    </div>
  )
}

export function ConsoleSkeleton({ variant = 'detail' }) {
  return (
    <div className="space-y-5 animate-fade" aria-busy="true" aria-label="Loading">
      <div className="rounded-3xl bg-slate-900 px-6 py-7">
        <div className="h-3 w-40 rounded-full bg-white/10" />
        <div className="mt-5 h-8 w-2/3 max-w-md rounded-xl bg-white/15" />
        <div className="mt-3 h-3 w-1/2 max-w-sm rounded-full bg-white/10" />
        <div className="mt-7 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[74px] rounded-2xl bg-white/[0.06]" />
          ))}
        </div>
      </div>
      <Shimmer className="h-12 rounded-2xl" />
      {variant === 'draws' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="space-y-3 xl:col-span-2">
            {[0, 1, 2].map((i) => (
              <Shimmer key={i} className="h-44 rounded-2xl" />
            ))}
          </div>
          <div className="space-y-3">
            <Shimmer className="h-40 rounded-2xl" />
            <Shimmer className="h-64 rounded-2xl" />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <Shimmer className="h-48 rounded-2xl" />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Shimmer className="h-56 rounded-2xl" />
              <Shimmer className="h-56 rounded-2xl" />
            </div>
          </div>
          <div className="space-y-4">
            <Shimmer className="h-52 rounded-2xl" />
            <Shimmer className="h-64 rounded-2xl" />
          </div>
        </div>
      )}
    </div>
  )
}

export function LoadError({ error, onRetry, onBack }) {
  const notFound = error?.status === 404
  return (
    <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
        <Icon name="alert" className="h-6 w-6" />
      </span>
      <h2 className="mt-4 text-lg font-black text-slate-900">{notFound ? 'Event not found' : 'Could not load this event'}</h2>
      <p className="mt-1 text-sm text-slate-500">
        {notFound ? 'It may have been deleted, or the link is wrong.' : error?.message || 'Check your connection and try again.'}
      </p>
      <div className="mt-5 flex justify-center gap-2">
        {onBack && (
          <Button variant="secondary" onClick={onBack}>
            Back to events
          </Button>
        )}
        {!notFound && onRetry && <Button onClick={onRetry}>Try again</Button>}
      </div>
    </div>
  )
}

// ---- Live sync indicator --------------------------------------------------

function ago(ts) {
  if (!ts) return 'never'
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 10) return 'just now'
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  return `${Math.round(m / 60)}h ago`
}

export function SyncIndicator({ refreshing, updatedAt, onRefresh, dark = true }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15000)
    return () => clearInterval(t)
  }, [])
  return (
    <button
      type="button"
      onClick={onRefresh}
      title="Refresh now"
      className={cn(
        'group inline-flex h-8 items-center gap-2 rounded-full px-3 text-[10px] font-bold uppercase tracking-[0.12em] ring-1 ring-inset transition',
        dark
          ? 'bg-white/[0.06] text-slate-300 ring-white/10 hover:bg-white/10 hover:text-white'
          : 'bg-white text-slate-500 ring-slate-200 hover:text-slate-900'
      )}
    >
      <span className="relative flex h-1.5 w-1.5">
        {refreshing && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />}
        <span className={cn('relative inline-flex h-1.5 w-1.5 rounded-full', refreshing ? 'bg-sky-400' : 'bg-emerald-400')} />
      </span>
      {refreshing ? 'Syncing…' : `Synced ${ago(updatedAt)}`}
      <svg
        className={cn('h-3.5 w-3.5 opacity-60 transition group-hover:opacity-100', refreshing && 'animate-spin')}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992V4.356M2.985 19.644v-4.992h4.992m0 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
      </svg>
    </button>
  )
}

// ---- Hero pieces ----------------------------------------------------------

export function HeroBackdrop() {
  return (
    <>
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,.7) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.7) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
          maskImage: 'radial-gradient(ellipse at 70% 0%, black 30%, transparent 75%)',
          WebkitMaskImage: 'radial-gradient(ellipse at 70% 0%, black 30%, transparent 75%)',
        }}
      />
      <div className="pointer-events-none absolute -right-20 -top-28 h-80 w-80 rounded-full bg-brand-500/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 left-1/4 h-80 w-80 rounded-full bg-indigo-500/15 blur-3xl" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent" />
    </>
  )
}

const TONES = {
  blue: 'from-sky-400 to-blue-500',
  emerald: 'from-emerald-400 to-teal-500',
  violet: 'from-violet-400 to-fuchsia-500',
  amber: 'from-amber-300 to-orange-500',
  rose: 'from-rose-400 to-pink-500',
}

export function KpiTile({ label, value, sub, pct, tone = 'blue', icon, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.045] px-4 py-3.5 text-left backdrop-blur-sm transition',
        onClick && 'hover:border-white/20 hover:bg-white/[0.08]'
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-400">{label}</p>
        {icon && <Icon name={icon} className="h-3.5 w-3.5 text-slate-500 transition group-hover:text-slate-300" />}
      </div>
      <p className="mt-1.5 text-2xl font-black leading-none tracking-tight text-white tabular-nums">{value}</p>
      <p className="mt-1.5 text-[10px] leading-snug lg:truncate font-medium text-slate-400">{sub}</p>
      {pct !== undefined && (
        <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-white/10">
          <div
            className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-700', TONES[tone] || TONES.blue)}
            style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
          />
        </div>
      )}
    </Tag>
  )
}

// Horizontal phase tracker: registration -> deadline -> weigh-in -> fight night.
export function MilestoneTimeline({ steps }) {
  const visible = steps.filter((s) => s.date)
  if (visible.length < 2) return null
  const today = new Date().setHours(0, 0, 0, 0)
  const states = visible.map((s) => {
    const d = new Date(s.date).setHours(0, 0, 0, 0)
    return d < today ? 'done' : d === today ? 'today' : 'upcoming'
  })
  const currentIdx = states.findIndex((s) => s !== 'done')
  const doneCount = currentIdx === -1 ? visible.length : currentIdx
  const progress = visible.length > 1 ? Math.min(100, (Math.max(doneCount - 0.5, 0) / (visible.length - 1)) * 100) : 0

  return (
    <div className="relative mt-6 rounded-2xl border border-white/[0.08] bg-black/20 px-4 pb-3.5 pt-4">
      <div className="absolute left-[calc(1rem+6px)] right-[calc(1rem+6px)] top-[22px] hidden h-0.5 rounded-full bg-white/10 sm:block">
        <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-700" style={{ width: `${progress}%` }} />
      </div>
      <ol className="relative grid gap-3 sm:gap-2" style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(0, 1fr))` }}>
        {visible.map((s, i) => {
          const state = states[i]
          const isNext = i === currentIdx
          return (
            <li key={s.label} className={cn('flex min-w-0 flex-col', i === 0 ? 'items-start' : i === visible.length - 1 ? 'items-end text-right' : 'items-center text-center')}>
              <span
                className={cn(
                  'relative flex h-3 w-3 items-center justify-center rounded-full ring-4',
                  state === 'done'
                    ? 'bg-emerald-400 ring-emerald-400/20'
                    : isNext
                      ? 'bg-sky-400 ring-sky-400/25'
                      : 'bg-slate-600 ring-white/5'
                )}
              >
                {isNext && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />}
              </span>
              <span className={cn('mt-2 max-w-full truncate text-[9px] font-bold uppercase tracking-[0.1em] sm:tracking-[0.14em]', isNext ? 'text-sky-300' : 'text-slate-500')}>
                <span className="sm:hidden">{s.short || s.label}</span>
                <span className="hidden sm:inline">{s.label}</span>
              </span>
              <span className={cn('truncate text-[11px] font-bold', state === 'done' ? 'text-slate-400' : 'text-slate-100')}>
                {new Date(s.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// ---- Overflow menu --------------------------------------------------------

export function OverflowMenu({ items, dark = true, label = 'More' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'inline-flex h-9 w-9 items-center justify-center rounded-xl ring-1 ring-inset transition',
          dark ? 'bg-white/10 text-white ring-white/15 hover:bg-white/15' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'
        )}
      >
        <Icon name="more" className="h-4 w-4" />
      </button>
      {open && (
        <div className="animate-pop absolute right-0 top-11 z-40 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 text-slate-700 shadow-2xl shadow-slate-900/15">
          {items.filter(Boolean).map((item) =>
            item.divider ? (
              <div key={item.key} className="my-1 h-px bg-slate-100" />
            ) : (
              <button
                key={item.label}
                type="button"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false)
                  item.onClick()
                }}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition disabled:opacity-40',
                  item.danger ? 'text-rose-600 hover:bg-rose-50' : 'hover:bg-slate-50 hover:text-slate-900'
                )}
              >
                {item.icon && <Icon name={item.icon} className="h-4 w-4 opacity-70" />}
                <span className="min-w-0 flex-1">
                  <span className="block">{item.label}</span>
                  {item.hint && <span className="block text-[10px] font-medium text-slate-400">{item.hint}</span>}
                </span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  )
}

// ---- Sticky tab bar -------------------------------------------------------

export function ConsoleTabs({ tabs, active, onChange, right }) {
  const strip = useRef(null)

  // On phones the strip is wider than the screen: keep the open tab in view.
  useEffect(() => {
    const el = strip.current
    const tab = el?.querySelector('[aria-selected="true"]')
    if (!tab) return
    const offset = tab.getBoundingClientRect().left - el.getBoundingClientRect().left
    el.scrollTo({ left: el.scrollLeft + offset - (el.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' })
  }, [active])

  return (
    <div className="sticky top-14 z-20 -mx-1 px-1 md:top-[76px]">
      <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-white/90 p-1.5 shadow-[0_8px_30px_-18px_rgba(15,23,42,0.35)] backdrop-blur-xl">
        <div ref={strip} className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist">
          {tabs.map((t) => {
            const on = active === t.id
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={on}
                onClick={() => onChange(t.id)}
                className={cn(
                  'relative flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-bold transition-all lg:py-2',
                  on ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-900'
                )}
              >
                <Icon name={t.icon} className={cn('h-4 w-4', on ? 'text-white' : 'text-slate-400')} />
                {t.label}
                {t.count !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none tabular-nums',
                      on ? 'bg-white/15 text-white' : t.attention ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'
                    )}
                  >
                    {t.count}
                  </span>
                )}
                {t.attention && !on && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-500" />}
              </button>
            )
          })}
        </div>
        {right && <div className="hidden shrink-0 items-center gap-2 pr-1 lg:flex">{right}</div>}
      </div>
    </div>
  )
}

// ---- Panels ---------------------------------------------------------------

export function Section({ title, subtitle, action, icon, children, className, bodyClassName }) {
  return (
    <section className={cn('overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]', className)}>
      <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          {icon && (
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <Icon name={icon} className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
        </div>
        {action}
      </header>
      <div className={cn('px-5 py-4', bodyClassName)}>{children}</div>
    </section>
  )
}

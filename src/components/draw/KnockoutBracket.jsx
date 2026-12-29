import { useRef, useState } from 'react'
import { cn } from '../../utils/cn.js'
import { idOf } from '../../utils/drawCard.js'
import { feedersOf, roundsOf, roundTitle } from '../../utils/knockout.js'

const isOver = (b) => ['completed', 'walkover'].includes(b.status)

function Corner({ bout, side, feeder, onBoxer }) {
  const reg = side === 'A' ? bout.boxerAId : bout.boxerBId
  const strip = <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', side === 'A' ? 'bg-red-600' : 'bg-blue-600')} />
  const box = 'relative flex min-h-[54px] w-full items-center gap-2 py-2 pl-4 pr-3 text-left'

  if (!reg) {
    return (
      <div className={box}>
        {strip}
        <span className="text-xs italic text-slate-500">{feeder ? `Winner of bout ${feeder.boutNumber}` : 'No opponent'}</span>
      </div>
    )
  }
  const over = isOver(bout) && !!bout.winnerId
  const won = over && idOf(bout.winnerId) === idOf(reg)
  const out = !over && reg.status === 'not_eligible'
  return (
    <button type="button" onClick={() => onBoxer(reg)} className={cn(box, 'transition', won ? 'bg-emerald-50 hover:bg-emerald-100/70' : 'hover:bg-slate-50')}>
      {strip}
      <span className="min-w-0 flex-1">
        <span className={cn('block break-words text-[13px] leading-tight', over && !won ? 'font-semibold text-slate-500' : 'font-black text-slate-900')}>{reg.boxerId?.fullName || 'Boxer'}</span>
        <span className="mt-0.5 block truncate text-[11px] text-slate-500">{reg.clubName || reg.boxerId?.clubName || 'Individual'}</span>
      </span>
      {won && <span className="shrink-0 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-black uppercase text-white">Won</span>}
      {out && <span className="shrink-0 rounded-md bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700">Not eligible</span>}
    </button>
  )
}

function Bout({ bout, time, feeders, onSwap, onBoxer }) {
  const over = isOver(bout)
  const result = over && [bout.result?.method, bout.result?.round && `round ${bout.result.round}`].filter(Boolean).join(', ')
  return (
    <article className="w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
      <header className="flex min-h-10 items-center gap-2 border-b border-slate-100 bg-slate-50 pl-3 pr-1 text-xs">
        <span className="font-black tabular-nums text-slate-900">Bout {bout.boutNumber}</span>
        {result ? <span className="truncate font-bold text-emerald-700">{result}</span> : time && <span className="font-bold tabular-nums text-slate-600">{time}</span>}
        {!over && (bout.boxerAId || bout.boxerBId) && (
          <button type="button" onClick={() => onSwap(bout)} aria-label={`Swap corners of bout ${bout.boutNumber}`} className="ml-auto h-10 rounded-lg px-2 text-[11px] font-bold text-slate-500 transition hover:bg-slate-200/60 hover:text-slate-900">
            Swap
          </button>
        )}
      </header>
      <div className="divide-y divide-slate-100">
        <Corner bout={bout} side="A" feeder={feeders?.A} onBoxer={onBoxer} />
        <Corner bout={bout} side="B" feeder={feeders?.B} onBoxer={onBoxer} />
      </div>
    </article>
  )
}

// One class from its first round to the final. On a phone each round fills the
// screen and you swipe to the next one; wider screens show the whole tree.
export function KnockoutBracket({ bouts, times, onSwap, onBoxer }) {
  const rounds = roundsOf(bouts)
  const feeders = feedersOf(bouts)
  const scroller = useRef(null)
  // Start at the round being boxed now.
  const [first] = useState(() => Math.max(0, rounds.findIndex((r) => r.bouts.some((b) => !isOver(b)))))
  const [shown, setShown] = useState(first)
  const started = useRef(false)

  const goTo = (i, behavior = 'smooth') => {
    const el = scroller.current
    setShown(i)
    if (el?.children[i]) el.scrollTo({ left: el.children[i].offsetLeft - el.children[0].offsetLeft, behavior })
  }
  const attach = (el) => {
    scroller.current = el
    if (!el || started.current) return
    started.current = true
    if (first) goTo(first, 'instant')
  }
  const onScroll = (e) => {
    const el = e.currentTarget
    const step = (el.children[1]?.offsetLeft ?? Infinity) - el.children[0].offsetLeft
    setShown(Math.min(rounds.length - 1, Math.round(el.scrollLeft / step)))
  }

  return (
    <section aria-label="Rounds">
      {rounds.length > 1 && (
        <div className="mb-3 grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-slate-200/70 p-1 sm:hidden">
          {rounds.map((r, i) => (
            <button key={r.stage} type="button" aria-pressed={shown === i} onClick={() => goTo(i)} className={cn('min-h-10 rounded-lg px-1 text-[11px] font-bold leading-tight transition', shown === i ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')}>
              {roundTitle(r.stage)}
            </button>
          ))}
        </div>
      )}
      <div ref={attach} onScroll={onScroll} className="relative flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 sm:snap-none sm:gap-8">
        {rounds.map((r) => {
          const bySlot = new Map(r.bouts.map((b) => [b.bracket.slot, b]))
          return (
            <div key={r.stage} className="flex w-full shrink-0 snap-start flex-col sm:w-64 sm:min-w-60 sm:flex-1 sm:shrink">
              <h3 className="mb-2 hidden text-xs font-black text-slate-700 sm:block">
                {roundTitle(r.stage)} <span className="ml-1 font-semibold text-slate-500">{r.bouts.filter(isOver).length} of {r.bouts.length} boxed</span>
              </h3>
              {Array.from({ length: 2 ** r.stage }, (_, slot) => {
                const bout = bySlot.get(slot)
                if (!bout) return <div key={slot} className="hidden flex-1 sm:block" />
                const lower = slot % 2 === 1
                return (
                  <div key={slot} className="relative flex items-center py-1.5 sm:flex-1">
                    {r.stage > 0 && (
                      <span aria-hidden="true" className={cn('absolute -right-4 hidden w-4 border-r-2 border-slate-300 sm:block', lower ? 'bottom-1/2 top-0 rounded-br-lg border-b-2' : 'bottom-0 top-1/2 rounded-tr-lg border-t-2')} />
                    )}
                    {feeders.has(idOf(bout)) && <span aria-hidden="true" className="absolute -left-4 top-1/2 hidden w-4 border-t-2 border-slate-300 sm:block" />}
                    <Bout bout={bout} time={times.get(idOf(bout))} feeders={feeders.get(idOf(bout))} onSwap={onSwap} onBoxer={onBoxer} />
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </section>
  )
}

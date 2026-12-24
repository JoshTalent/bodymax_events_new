import { useLayoutEffect, useRef } from 'react'
import { cn } from '../../utils/cn.js'
import { idOf } from '../../utils/drawCard.js'
import { BoutCard } from './BoutCard.jsx'

// The bouts, with moves shown as motion: the other bouts slide past while the
// one being moved stays under the finger, so it can be tapped again.
export function BoutList({ bouts, ordered, times, openId, canMove, isPro, layout, on, movedId }) {
  const nodes = useRef(new Map())
  const tops = useRef(new Map())
  const indexOf = new Map(ordered.map((b, i) => [idOf(b), i]))

  useLayoutEffect(() => {
    const before = tops.current
    const after = new Map()
    for (const [id, el] of nodes.current) after.set(id, el.offsetTop)
    tops.current = after

    const moved = movedId.current
    movedId.current = ''
    if (!moved || !before.has(moved) || !after.has(moved)) return
    const scrolledFrom = window.scrollY
    window.scrollBy({ top: after.get(moved) - before.get(moved), behavior: 'instant' })
    const scrolled = window.scrollY - scrolledFrom
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const [id, el] of nodes.current) {
      if (!before.has(id)) continue
      const shift = before.get(id) - after.get(id) + scrolled
      if (Math.abs(shift) < 1 || Math.abs(shift) > 900) continue
      el.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
    }
  })

  return (
    <ol className={cn('relative', layout === 'compact' ? 'divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200/80 bg-white' : 'space-y-3')}>
      {bouts.map((b) => {
        const id = idOf(b)
        return (
          <li key={id} ref={(el) => { if (el) nodes.current.set(id, el); else nodes.current.delete(id) }}>
            <BoutCard
              bout={b}
              index={indexOf.get(id)}
              total={ordered.length}
              time={times.get(id) || ''}
              open={openId === id}
              canMove={canMove}
              isPro={isPro}
              layout={layout}
              on={on}
            />
          </li>
        )
      })}
    </ol>
  )
}

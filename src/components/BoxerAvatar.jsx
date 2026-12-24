import { useState } from 'react'
import { cn } from '../utils/cn.js'

const TONES = { red: 'bg-red-600', blue: 'bg-blue-600', slate: 'bg-slate-700' }

export const initials = (name = '') =>
  name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'

// Photo, or initials when there is none or the link is broken.
export function BoxerAvatar({ name, photo, tone = 'slate', dim = false, className = 'h-11 w-11' }) {
  const [broken, setBroken] = useState('')
  const box = cn('shrink-0 rounded-xl', className, dim && 'opacity-50 grayscale')
  if (photo && broken !== photo) {
    return <img src={photo} alt="" loading="lazy" decoding="async" onError={() => setBroken(photo)} className={cn(box, 'object-cover object-top')} />
  }
  return <span className={cn(box, 'flex items-center justify-center text-xs font-black text-white', TONES[tone])}>{initials(name)}</span>
}

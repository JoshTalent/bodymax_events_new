import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../utils/cn'

export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  useEffect(() => {
    const handler = (e) => {
      if (e.key === 'Escape') onClose()
    }
    if (open) {
      document.addEventListener('keydown', handler)
      document.body.style.overflow = 'hidden'
    }
    return () => {
      document.removeEventListener('keydown', handler)
      document.body.style.overflow = ''
    }
  }, [open, onClose])

  if (!open) return null

  // Render at the top of the page so no parent stacking context (or the
  // mobile bottom navigation) can sit above the dialog and hide its buttons.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm animate-fade" onClick={onClose} />
      <div
          className={cn(
            'animate-pop relative z-10 flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl',
            size === 'lg' ? 'sm:max-w-2xl' : size === 'xl' ? 'sm:max-w-4xl' : 'max-w-lg'
          )}
        >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 py-2.5 pl-5 pr-3 sm:py-4 sm:pr-5">
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="shrink-0 rounded-md p-2.5 text-slate-400 sm:p-1 hover:bg-slate-100 hover:text-slate-600"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain sm:max-h-[70vh] px-5 py-4">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-200 px-5 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 sm:pb-3 [&>button]:flex-1 sm:[&>button]:flex-none">{footer}</div>}
      </div>
    </div>,
    document.body
  )
}

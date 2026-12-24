import { cn } from '../utils/cn.js'

// Bodymax Boxing Club branding. The -sm files are sized for the screen; the
// PDFs use the large originals (/logo.png, /logo-mark.png).
// - variant "mark" (default): the glove-on-target icon for small square slots.
//   It sits on a white tile so the black ring stays visible on dark headers;
//   pass tile={false} when the parent already provides a light background.
// - variant "full": the full "BODYMAX BOXING CLUB" wordmark. Its lettering is
//   black, so place it on a light background.
export function Logo({ className, variant = 'mark', tile = true, ...props }) {
  if (variant === 'full') {
    return <img src="/logo-sm.png" alt="Bodymax Boxing Club" className={cn('object-contain', className)} {...props} />
  }
  if (!tile) {
    return <img src="/logo-mark-sm.png" alt="Bodymax" className={cn('object-contain', className)} {...props} />
  }
  return (
    <span className={cn('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white', className)}>
      <img src="/logo-mark-sm.png" alt="Bodymax" className="h-full w-full object-contain p-[10%]" {...props} />
    </span>
  )
}

export default Logo

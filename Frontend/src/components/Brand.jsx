import { Link } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { cn } from './ui'

export function Logo({ className, compact }) {
  return (
    <Link to="/" className={cn('flex flex-col leading-none', className)} aria-label="GoAhead Mobility home">
      <span className={cn('font-extrabold tracking-tight', compact ? 'text-xl' : 'text-2xl')}>
        <span className="text-sky">Go</span>
        <span className="text-card">Ahead</span>
      </span>
      <span className="self-end text-xs font-semibold text-card/90">Mobility</span>
    </Link>
  )
}

export function FooterLinks({ className, extra = [] }) {
  const links = ['Privacy Policy', 'Terms of Use', ...extra, 'Support']
  return (
    <nav aria-label="Legal" className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-xs', className)}>
      {links.map((l, i) => (
        <span key={l} className="flex items-center gap-4">
          {i > 0 && <span aria-hidden className="h-3 w-px bg-current opacity-30" />}
          <a href="#" className="hover:underline">
            {l}
          </a>
        </span>
      ))}
    </nav>
  )
}

export function RestrictedNote({ className }) {
  return (
    <p className={cn('flex items-center gap-2 text-xs', className)}>
      <ShieldCheck className="size-4" aria-hidden />
      Access is restricted to authorised corporate users
    </p>
  )
}

import { BriefcaseBusiness, ChevronDown, CircleHelp, Globe } from 'lucide-react'
import { Logo, FooterLinks, RestrictedNote } from './Brand'

export function AuthHeader({ title = 'Corporate Travel Portal' }) {
  return (
    <header className="flex items-center justify-between gap-4 bg-navy px-4 py-3 text-card sm:px-8">
      <div className="flex items-center gap-4">
        <Logo />
        <span aria-hidden className="hidden h-8 w-px bg-card/20 sm:block" />
        <p className="hidden items-center gap-2 text-sm font-medium sm:flex">
          <BriefcaseBusiness className="size-5" aria-hidden />
          {title}
        </p>
      </div>
      <div className="flex items-center gap-4 text-sm">
        <a href="#help" className="flex items-center gap-1.5 hover:underline">
          <CircleHelp className="size-5" aria-hidden />
          <span className="hidden sm:inline">Help</span>
        </a>
        <button type="button" className="flex items-center gap-1.5" aria-label="Language: English">
          <Globe className="size-5" aria-hidden />
          <span className="hidden sm:inline">English</span>
          <ChevronDown className="size-4" aria-hidden />
        </button>
      </div>
    </header>
  )
}

export function AuthFooter() {
  return (
    <footer className="flex flex-col gap-3 border-t border-card/10 bg-navy px-4 py-4 text-card/85 sm:flex-row sm:items-center sm:justify-between sm:px-8">
      <RestrictedNote />
      <div className="flex flex-wrap items-center gap-4">
        <FooterLinks />
        <span className="text-xs">© GoAhead Mobility {new Date().getFullYear()}</span>
      </div>
    </footer>
  )
}

export function AuthShell({ aside, children }) {
  return (
    <div className="flex min-h-screen flex-col bg-navy">
      <AuthHeader />
      <main className="flex flex-1 flex-col lg:flex-row">
        <aside className="relative overflow-hidden text-card lg:w-[38%] lg:min-w-[340px]">
          <img src="/images/airport.png" alt="" className="absolute inset-0 size-full object-cover opacity-60" />
          <div className="absolute inset-0 bg-gradient-to-b from-navy via-navy/80 to-navy/40" aria-hidden />
          <div className="relative flex h-full flex-col gap-8 px-6 py-10 sm:px-10">{aside}</div>
        </aside>
        <div className="flex flex-1 items-start justify-center bg-surface px-3 py-6 sm:px-6 lg:rounded-tl-2xl lg:py-8">{children}</div>
      </main>
      <AuthFooter />
    </div>
  )
}

export function StepRail({ steps, current, completed = [] }) {
  return (
    <ol className="flex flex-col">
      {steps.map((s, i) => {
        const n = i + 1
        const done = completed.includes(n)
        const active = n === current
        return (
          <li key={s.title} className="relative flex gap-4 pb-7 last:pb-0">
            {i < steps.length - 1 && <span aria-hidden className="absolute left-4 top-9 h-[calc(100%-2.25rem)] w-px bg-card/25" />}
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-semibold ${active ? 'border-sky bg-primary text-card' : done ? 'border-success bg-success text-card' : 'border-card/40 text-card/80'}`}
              aria-current={active ? 'step' : undefined}
            >
              {n}
            </span>
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-semibold">{s.title}</p>
              <p className="text-xs leading-relaxed text-card/70">{s.sub}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

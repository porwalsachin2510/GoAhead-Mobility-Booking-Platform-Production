import { useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity, BarChart3, Bell, BookOpen, Building2, Car, CircleDollarSign, ClipboardList, FileSignature, Hotel, LayoutDashboard,
  LifeBuoy, LogOut, Menu, Plane, Plug, Scale, Search, Settings, ShieldCheck, Truck, UserCog, UserPlus, Users, Wrench, X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Spinner, cn } from '../components/ui'
import { Logo } from '../components/Brand'
import { useAdmin } from './kit'

export const ADMIN_NAV = [
  { group: 'Platform', items: [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, perm: 'overview', end: true },
    { to: '/admin/organisations', label: 'Organisations', icon: Building2, perm: 'organisations' },
    { to: '/admin/users', label: 'Users & Roles', icon: UserCog, perm: 'users' },
  ] },
  { group: 'Booking engine', items: [
    { to: '/admin/bookings', label: 'Bookings', icon: ClipboardList, perm: 'bookings' },
    { to: '/admin/travel-policies', label: 'Travel Policies', icon: Scale, perm: 'policies' },
    { to: '/admin/travellers', label: 'Traveller Profiles', icon: Users, perm: 'bookings' },
    { to: '/admin/hotels', label: 'Hotels', icon: Hotel, perm: 'bookings' },
    { to: '/admin/flights', label: 'Flights', icon: Plane, perm: 'bookings' },
    { to: '/admin/ground', label: 'Ground Transport', icon: Car, perm: 'bookings' },
  ] },
  { group: 'Operations', items: [
    { to: '/admin/operations', label: 'Operations', icon: Wrench, perm: 'operations' },
    { to: '/admin/support', label: 'Support Cases', icon: LifeBuoy, perm: 'support', badge: 'support' },
    { to: '/admin/notifications', label: 'Notifications', icon: Bell, perm: 'notifications' },
  ] },
  { group: 'Finance', items: [{ to: '/admin/finance', label: 'Finance', icon: CircleDollarSign, perm: 'finance' }] },
  { group: 'Suppliers', items: [
    { to: '/admin/suppliers', label: 'Supplier Contracts', icon: FileSignature, perm: 'suppliers' },
    { to: '/admin/suppliers/onboarding', label: 'Supplier Onboarding', icon: UserPlus, perm: 'suppliers' },
    { to: '/admin/suppliers/performance', label: 'Performance & Recon', icon: Truck, perm: 'suppliers' },
    { to: '/admin/integrations', label: 'Integrations', icon: Plug, perm: 'integrations' },
  ] },
  { group: 'Governance', items: [
    { to: '/admin/reports', label: 'Reports', icon: BarChart3, perm: 'reports' },
    { to: '/admin/audit', label: 'Audit Logs', icon: ShieldCheck, perm: 'audit' },
    { to: '/admin/monitoring', label: 'Platform Monitoring', icon: Activity, perm: 'monitoring' },
    { to: '/admin/settings', label: 'Settings', icon: Settings, perm: 'settings' },
  ] },
]

function Sidebar({ me, onNavigate }) {
  const perms = me?.permissions || {}
  return (
    <div className="flex h-full flex-col gap-4 bg-navy px-3 py-4 text-card">
      <div className="flex items-center justify-between px-2">
        <Logo />
      </div>
      <nav aria-label="Admin" className="flex flex-1 flex-col gap-4 overflow-y-auto">
        {ADMIN_NAV.map((g) => {
          const items = g.items.filter((i) => perms[i.perm] && perms[i.perm] !== 'none')
          if (!items.length) return null
          return (
            <div key={g.group} className="flex flex-col gap-0.5">
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-card/50">{g.group}</p>
              {items.map((i) => (
                <NavLink
                  key={i.to}
                  to={i.to}
                  end={i.end || i.to === '/admin/suppliers'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-primary text-card' : 'text-card/80 hover:bg-navy-2 hover:text-card')
                  }
                >
                  <i.icon className="size-4 shrink-0" aria-hidden />
                  <span className="flex-1 truncate">{i.label}</span>
                  {i.badge && me?.badges?.[i.badge] > 0 && <span className="rounded-full bg-danger px-1.5 text-[10px] font-bold text-card">{me.badges[i.badge]}</span>}
                </NavLink>
              ))}
            </div>
          )
        })}
      </nav>
      <div className="flex flex-col gap-2 rounded-xl border border-card/10 bg-navy-2 p-3 text-xs">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-card/50">Admin console</p>
        <p className="font-semibold">{me?.user?.fullName}</p>
        <p className="text-card/70">{me?.role?.label}</p>
        {me?.user?.mfaEnabled ? (
          <span className="flex items-center gap-1.5 text-success"><span className="size-2 rounded-full bg-success" aria-hidden /> MFA enabled</span>
        ) : (
          <span className="flex items-center gap-1.5 text-warning"><span className="size-2 rounded-full bg-warning" aria-hidden /> MFA not enrolled</span>
        )}
      </div>
    </div>
  )
}

function GlobalSearch() {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const { data } = useAdmin(q.trim().length >= 2 ? '/overview/search' : null, { q: q.trim() })
  const results = data?.results || []
  return (
    <div className="relative w-full max-w-lg">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        type="search"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search organisations, users, bookings, cases..."
        aria-label="Global search"
        className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm placeholder:text-muted focus:border-primary focus:bg-card focus:outline-none"
      />
      {open && q.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-12 z-40 overflow-hidden rounded-xl border border-line bg-card shadow-lg">
          {results.length ? (
            <ul>
              {results.map((r) => (
                <li key={`${r.type}-${r.id}`}>
                  <button type="button" onMouseDown={() => { navigate(r.href); setQ(''); setOpen(false) }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-surface">
                    <span className="w-24 shrink-0 text-xs capitalize text-muted">{r.type}</span>
                    <span className="truncate text-ink">{r.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-3 text-sm text-muted">No matches for “{q}”.</p>
          )}
        </div>
      )}
    </div>
  )
}

export function AdminShell() {
  const { user, logout } = useAuth()
  const { data: me, error } = useAdmin('/me')
  const [open, setOpen] = useState(false)
  const location = useLocation()
  if (!user?.isPlatform) return <Navigate to="/dashboard" replace />
  if (error) return <div className="p-10 text-sm text-danger">Admin access could not be verified: {error.message}</div>
  if (!me) return <Spinner label="Loading admin console" className="min-h-screen" />
  const env = me.environment || 'production'

  return (
    <div className="flex min-h-screen bg-surface">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 lg:block">
        <Sidebar me={me} />
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72"><Sidebar me={me} onNavigate={() => setOpen(false)} /></div>
          <button type="button" aria-label="Close menu" className="flex-1 bg-navy/50" onClick={() => setOpen(false)} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-card px-4 lg:px-6">
          <button type="button" className="rounded-md p-2 text-ink lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink sm:flex">
              <span className="size-2 rounded-full bg-success" aria-hidden /> {env === 'production' ? 'Production' : env}
            </span>
            <Link to="/admin/support" className="relative rounded-md p-2 text-muted hover:text-ink" aria-label={`Support cases${me.badges?.support ? `, ${me.badges.support} open` : ''}`}>
              <Bell className="size-5" />
              {me.badges?.support > 0 && <span className="absolute right-0.5 top-0.5 rounded-full bg-danger px-1 text-[9px] font-bold text-card">{me.badges.support}</span>}
            </Link>
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-ink">{me.user.fullName}</p>
              <p className="text-xs text-muted">{me.role.label}</p>
            </div>
            <button type="button" onClick={logout} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface">
              <LogOut className="size-3.5" aria-hidden /> Sign out
            </button>
          </div>
        </header>
        <main key={location.pathname} className="flex flex-1 flex-col gap-5 p-4 lg:p-6">
          <Outlet context={{ me }} />
        </main>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-card px-6 py-3 text-xs text-muted">
          <span className="flex items-center gap-1.5"><BookOpen className="size-3.5" aria-hidden /> GoAhead Mobility Admin Console</span>
          <span>All admin actions are authorised on the server and recorded in the immutable audit log.</span>
        </footer>
      </div>
    </div>
  )
}

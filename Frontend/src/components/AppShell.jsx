import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import useSWR from 'swr'
import {
  Bell,
  Building2,
  CalendarCheck,
  ChevronDown,
  ChevronsLeft,
  CircleHelp,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Receipt,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/api'
import { ROLE_LABELS, fmtDateTime } from '../lib/format'
import { Avatar, cn } from './ui'
import { FooterLinks, Logo } from './Brand'

const NAV = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/company-profile', label: 'Company Profile', icon: Building2 },
  {
    to: '/organisation',
    label: 'Organisation',
    icon: Network,
    children: [
      { to: '/organisation', label: 'Structure', end: true },
      { to: '/organisation/branches', label: 'Branches' },
      { to: '/organisation/departments', label: 'Departments' },
      { to: '/organisation/business-units', label: 'Business Units' },
      { to: '/organisation/cost-centres', label: 'Cost Centres' },
      { to: '/organisation/projects', label: 'Projects' },
    ],
  },
  {
    to: '/employees',
    label: 'Employees',
    icon: Users,
    children: [
      { to: '/employees', label: 'Directory', end: true },
      { to: '/employees/invitations', label: 'Invitations' },
    ],
  },
  {
    to: '/travel-policies',
    label: 'Travel Policies',
    icon: FileText,
    children: [
      { to: '/travel-policies', label: 'Policies', end: true },
      { to: '/travel-policies/assignments', label: 'Assignments' },
      { to: '/travel-policies/budgets', label: 'Budgets', end: true },
      { to: '/travel-policies/budget-rules', label: 'Budget Rules' },
      { to: '/travel-policies/suppliers', label: 'Suppliers' },
    ],
  },
  {
    to: '/approvals',
    label: 'Approvals',
    icon: ClipboardCheck,
    children: [
      { to: '/approvals', label: 'Approval Inbox', end: true },
      { to: '/approvals/delegations', label: 'Delegations' },
      { to: '/approvals/exceptions', label: 'Policy Exceptions' },
      { to: '/approvals/history', label: 'Approval History' },
    ],
  },
  {
    to: '/bookings',
    label: 'Bookings',
    icon: CalendarCheck,
    children: [
      { to: '/bookings', label: 'All Bookings', end: true },
      { to: '/bookings/new', label: 'Create Booking' },
    ],
  },
  { to: '/finance/invoices', label: 'Finance & Invoices', icon: Receipt },
  { to: '/settings/roles', label: 'Roles & Permissions', icon: ShieldCheck },
]

const CRUMBS = {
  '/dashboard': ['Home', 'Corporate Dashboard'],
  '/company-profile': ['Corporate Settings', 'Company Profile'],
  '/organisation': ['Home', 'Organisation'],
  '/organisation/branches': ['Organisation', 'Branch Management'],
  '/organisation/departments': ['Organisation', 'Departments'],
  '/organisation/business-units': ['Organisation', 'Business Units'],
  '/organisation/cost-centres': ['Organisation', 'Cost Centres'],
  '/organisation/projects': ['Organisation', 'Projects'],
  '/employees': ['Organisation', 'Employees'],
  '/employees/invitations': ['Employees', 'Invitations'],
  '/travel-policies': ['Settings', 'Travel Policies'],
  '/travel-policies/new': ['Travel Policies', 'Create Policy'],
  '/travel-policies/assignments': ['Travel Policies', 'Assignments'],
  '/travel-policies/budgets': ['Travel Policies', 'Budgets'],
  '/travel-policies/budget-rules': ['Budgets', 'Rules'],
  '/travel-policies/suppliers': ['Travel Policies', 'Suppliers'],
  '/approvals': ['Travel Management', 'Approvals'],
  '/approvals/delegations': ['Approvals', 'Delegations'],
  '/approvals/exceptions': ['Approvals', 'Policy Exceptions'],
  '/approvals/history': ['Approvals', 'Approval History'],
  '/bookings': ['Corporate', 'Bookings'],
  '/bookings/new': ['Bookings', 'Create Booking'],
  '/settings/roles': ['Roles & Permissions', 'Corporate Roles'],
  '/finance/invoices': ['Finance', 'Invoices & Payments'],
}

function Sidebar({ collapsed, onCollapse, onNavigate }) {
  const { pathname } = useLocation()
  const { organization } = useAuth()
  return (
    <div className="flex h-full flex-col gap-6 bg-navy px-3 py-5 text-card">
      <div className="px-2">
        <Logo compact={collapsed} />
      </div>
      {!collapsed && (
        <div className="rounded-lg border border-card/10 bg-navy-2 px-3 py-2.5">
          <p className="text-[11px] uppercase tracking-wide text-card/50">Current organisation</p>
          <p className="truncate text-sm font-semibold">{organization?.legalName || 'Your company'}</p>
        </div>
      )}
      <nav aria-label="Main" className="flex flex-1 flex-col gap-1 overflow-y-auto">
        {NAV.map((item) => {
          const groupActive = item.children && pathname.startsWith(item.to)
          return (
            <div key={item.to} className="flex flex-col gap-1">
              <NavLink
                to={item.to}
                end={!item.children}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                    isActive || groupActive ? 'bg-primary text-card' : 'text-card/75 hover:bg-navy-2 hover:text-card',
                  )
                }
                title={collapsed ? item.label : undefined}
              >
                <item.icon className="size-4.5 shrink-0" aria-hidden />
                {!collapsed && <span className="flex-1">{item.label}</span>}
                {!collapsed && item.children && <ChevronDown className={cn('size-4 transition-transform', groupActive && 'rotate-180')} aria-hidden />}
              </NavLink>
              {!collapsed && item.children && groupActive && (
                <div className="ml-5 flex flex-col gap-0.5 border-l border-card/15 pl-3">
                  {item.children.map((c) => (
                    <NavLink
                      key={c.to}
                      to={c.to}
                      end={c.end}
                      onClick={onNavigate}
                      className={({ isActive }) => cn('rounded-md px-3 py-2 text-sm', isActive ? 'bg-navy-3 font-semibold text-card' : 'text-card/65 hover:text-card')}
                    >
                      {c.label}
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </nav>
      {onCollapse && (
        <button type="button" onClick={onCollapse} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-card/70 hover:bg-navy-2 hover:text-card">
          <ChevronsLeft className={cn('size-4 transition-transform', collapsed && 'rotate-180')} aria-hidden />
          {!collapsed && 'Collapse'}
        </button>
      )}
    </div>
  )
}

function GlobalSearch() {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const { data } = useSWR(q.trim().length >= 2 ? `/lookups/search?q=${encodeURIComponent(q.trim())}` : null)
  const results = data?.results || []
  return (
    <div className="relative hidden w-full max-w-md md:block">
      <label htmlFor="global-search" className="sr-only">
        Search
      </label>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        id="global-search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search employees, branches, departments, bookings..."
        className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm outline-none focus:border-primary focus:bg-card"
        autoComplete="off"
      />
      {open && q.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-12 z-40 max-h-80 overflow-y-auto rounded-lg border border-line bg-card p-1 shadow-lg">
          {results.length === 0 ? (
            <p className="px-3 py-4 text-sm text-muted">No matches for “{q}”</p>
          ) : (
            results.map((r) => (
              <button
                key={`${r.type}-${r.id}`}
                type="button"
                onMouseDown={() => {
                  navigate(r.href)
                  setQ('')
                }}
                className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left hover:bg-surface"
              >
                <span className="flex flex-col">
                  <span className="text-sm font-medium text-ink">{r.label}</span>
                  {r.sub && <span className="text-xs text-muted">{r.sub}</span>}
                </span>
                <span className="text-xs font-medium text-primary">{r.type}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

function Notifications() {
  const [open, setOpen] = useState(false)
  const { data, mutate } = useSWR('/dashboard/notifications', { refreshInterval: 60000 })
  const ref = useRef(null)
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  const unread = data?.unread || 0
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="relative flex size-10 items-center justify-center rounded-lg text-ink hover:bg-surface" aria-label={`Notifications, ${unread} unread`}>
        <Bell className="size-5" aria-hidden />
        {unread > 0 && <span className="absolute right-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-card">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-80 rounded-lg border border-line bg-card shadow-lg">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                className="text-xs font-semibold text-primary hover:underline"
                onClick={async () => {
                  await api('/dashboard/notifications/read-all', { method: 'POST' })
                  mutate()
                }}
              >
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {(data?.items || []).length === 0 && <li className="px-4 py-6 text-center text-sm text-muted">{"You're all caught up"}</li>}
            {(data?.items || []).map((n) => (
              <li key={n._id} className={cn('flex flex-col gap-0.5 border-b border-line px-4 py-3 last:border-0', !n.read && 'bg-primary-soft/50')}>
                <p className="text-sm font-medium text-ink">{n.title}</p>
                {n.message && <p className="text-xs leading-relaxed text-muted">{n.message}</p>}
                <p className="text-[11px] text-muted">{fmtDateTime(n.createdAt)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function UserMenu() {
  const { user, organization, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const name = `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.email
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-surface" aria-expanded={open}>
        <Avatar name={name} size="sm" />
        <span className="hidden flex-col text-left leading-tight lg:flex">
          <span className="text-sm font-semibold text-ink">{ROLE_LABELS[user?.role] || 'User'}</span>
          <span className="text-xs text-muted">{organization?.legalName}</span>
        </span>
        <ChevronDown className="size-4 text-muted" aria-hidden />
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-60 rounded-lg border border-line bg-card p-1 shadow-lg">
          <div className="border-b border-line px-3 py-2.5">
            <p className="text-sm font-semibold">{name}</p>
            <p className="truncate text-xs text-muted">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout()
              navigate('/login', { replace: true })
            }}
            className="mt-1 flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-danger hover:bg-danger-soft"
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}

export function AppShell() {
  const { pathname } = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const crumbs = CRUMBS[pathname] || (pathname.startsWith('/approvals/') ? ['Approvals', 'Request'] : ['Home'])
  return (
    <div className="flex min-h-screen bg-surface">
      <aside className={cn('sticky top-0 hidden h-screen shrink-0 lg:block', collapsed ? 'w-20' : 'w-64')}>
        <Sidebar collapsed={collapsed} onCollapse={() => setCollapsed((c) => !c)} />
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64">
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </div>
          <button type="button" aria-label="Close menu" className="flex-1 bg-ink/40" onClick={() => setMobileOpen(false)}>
            <X className="ml-3 mt-3 size-6 text-card" aria-hidden />
          </button>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-card px-4 sm:px-6">
          <button type="button" className="flex size-10 items-center justify-center rounded-lg hover:bg-surface lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="size-5" aria-hidden />
          </button>
          <nav aria-label="Breadcrumb" className="hidden items-center gap-2 text-sm sm:flex">
            <FileText className="size-4 text-muted" aria-hidden />
            {crumbs.map((c, i) => (
              <span key={c} className={cn(i === crumbs.length - 1 ? 'font-semibold text-ink' : 'text-muted')}>
                {i > 0 && <span className="mr-2 text-muted">/</span>}
                {c}
              </span>
            ))}
          </nav>
          <div className="flex flex-1 justify-end gap-2 md:justify-center">
            <GlobalSearch />
          </div>
          <Link to="/company-profile" className="hidden items-center gap-1.5 rounded-lg px-2 py-2 text-sm text-ink hover:bg-surface sm:flex">
            <CircleHelp className="size-5" aria-hidden /> Help
          </Link>
          <Notifications />
          <UserMenu />
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6">
          <Outlet />
        </main>
        <footer className="flex flex-col items-center justify-between gap-3 border-t border-line bg-card px-6 py-4 text-xs text-muted sm:flex-row">
          <span>© GoAhead Mobility {new Date().getFullYear()}. All rights reserved.</span>
          <FooterLinks />
          <span>v2.0.0</span>
        </footer>
      </div>
    </div>
  )
}

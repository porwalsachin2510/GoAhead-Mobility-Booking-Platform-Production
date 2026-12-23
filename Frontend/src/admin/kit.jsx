import { useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { Link } from 'react-router-dom'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react'
import { api, fetcher, qs } from '../lib/api'
import { Alert, Badge, Button, Card, Field, Modal, Spinner, Textarea, cn } from '../components/ui'
import { useAuth } from '../context/AuthContext'

export { qs }

export function useAdmin(path, params) {
  return useSWR(path ? `/admin${path}${params ? qs(params) : ''}` : null, fetcher, { keepPreviousData: true })
}

export function useAdminAction() {
  const { mutate } = useSWRConfig()
  const { notify } = useAuth()
  return async (path, { method = 'POST', body, success, revalidate = true } = {}) => {
    try {
      const data = await api(`/admin${path}`, { method, body })
      if (success) notify({ tone: 'success', title: success })
      if (revalidate) await mutate((k) => typeof k === 'string' && k.startsWith('/admin'))
      return data
    } catch (err) {
      notify({ tone: 'danger', title: 'Action failed', message: err.message })
      throw err
    }
  }
}

export const CHART = ['var(--color-primary)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-accent)', 'var(--color-danger)', 'var(--color-sky)']

export function money(v, currency = 'INR') {
  const n = Number(v || 0)
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n)
  } catch {
    return `${currency} ${n.toLocaleString('en-IN')}`
  }
}

export const num = (v) => Number(v || 0).toLocaleString('en-IN')
export const pct = (v, d = 1) => `${Number(v || 0).toFixed(d)}%`
export const dt = (v) => (v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–')
export const d = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '–')
export const label = (s) => String(s || '–').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
export function age(min) {
  if (min == null) return '–'
  if (min < 60) return `${Math.round(min)}m`
  if (min < 1440) return `${Math.floor(min / 60)}h ${Math.round(min % 60)}m`
  return `${Math.floor(min / 1440)}d`
}

const TONES = {
  success: ['active', 'healthy', 'verified', 'success', 'completed', 'confirmed', 'ticketed', 'paid', 'live', 'in_policy', 'delivered', 'published', 'matched', 'resolved', 'approved', 'closed', 'processed', 'compliant', 'settled', 'ok', 'up', 'enabled', 'low'],
  warning: ['pending', 'degraded', 'warning', 'retrying', 'pending_confirmation', 'approval_required', 'awaiting_approval', 'in_review', 'onboarding', 'expiring', 'in_progress', 'partially_paid', 'waiting_supplier', 'waiting_customer', 'medium', 'queued', 'sandbox', 'test', 'investigating', 'acknowledged', 'draft', 'half_open', 'triaged', 'submitted', 'verification', 'pending_review', 'pending_approval', 'monitoring', 'scheduled', 'unknown'],
  danger: ['failed', 'blocked', 'overdue', 'out_of_policy', 'suspended', 'critical', 'high', 'down', 'open', 'bounced', 'rejected', 'terminated', 'cancelled', 'breached', 'p1', 'escalated', 'on_hold', 'expired', 'disabled', 'locked', 'error'],
  info: ['running', 'processing', 'assigned', 'en_route', 'in_trip', 'upcoming', 'info', 'p2', 'unassigned', 'legal_review', 'integration_setup'],
  accent: ['exception', 'privileged', 'price_changed', 'ready_to_activate', 'p3'],
}
export function toneOf(s) {
  const k = String(s || '').toLowerCase()
  return Object.keys(TONES).find((t) => TONES[t].includes(k)) || 'neutral'
}

export function Pill({ value, children, tone }) {
  if (value == null && !children) return <span className="text-muted">–</span>
  return <Badge tone={tone || toneOf(value)}>{children || label(value)}</Badge>
}

export function PageHeader({ crumbs = [], title, sub, actions }) {
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
      <div className="flex flex-col gap-1">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <Link to="/admin" className="font-medium text-primary hover:underline">
            Admin Console
          </Link>
          {crumbs.map((c) => (
            <span key={c} className="flex items-center gap-1.5">
              <span aria-hidden>/</span>
              <span className="last:font-medium last:text-ink">{c}</span>
            </span>
          ))}
        </nav>
        <h1 className="text-balance text-2xl font-bold tracking-tight text-ink">{title}</h1>
        {sub && <p className="text-pretty text-sm leading-relaxed text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

const KPI_TONES = {
  info: 'bg-primary text-card',
  success: 'bg-success text-card',
  warning: 'bg-warning text-card',
  danger: 'bg-danger text-card',
  accent: 'bg-accent text-card',
  sky: 'bg-sky text-card',
}

export function Kpi({ icon: Icon, tone = 'info', label: l, value, delta, sub, invert }) {
  const up = Number(delta) > 0
  const good = invert ? !up : up
  return (
    <Card className="flex items-center gap-3 p-4">
      <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-full', KPI_TONES[tone])}>
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-xs font-medium text-muted">{l}</span>
        <span className="truncate text-xl font-bold tracking-tight text-ink">{value}</span>
        {delta != null && Number(delta) !== 0 ? (
          <span className={cn('flex items-center gap-1 text-xs font-medium', good ? 'text-success' : 'text-danger')}>
            {up ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
            {Math.abs(delta)} {sub || 'vs yesterday'}
          </span>
        ) : (
          sub && <span className="truncate text-xs text-muted">{sub}</span>
        )}
      </div>
    </Card>
  )
}

export function KpiGrid({ children, cols = 6 }) {
  const c = { 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-3 xl:grid-cols-6' }
  return <div className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2', c[cols])}>{children}</div>
}

export function Panel({ title, sub, action, children, className, bodyClass }) {
  return (
    <Card className={cn('flex flex-col', className)}>
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">
            {title} {sub && <span className="font-normal text-muted">{sub}</span>}
          </h2>
        </div>
        {action}
      </div>
      <div className={cn('flex-1 p-4', bodyClass)}>{children}</div>
    </Card>
  )
}

export function MiniTable({ columns, rows, empty = 'No records yet', onRowClick, selected, rowKey = (r) => r.id || r._id }) {
  if (!rows?.length) return <p className="py-6 text-center text-xs text-muted">{empty}</p>
  return (
    <div className="-mx-4 overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-xs">
        <thead>
          <tr className="border-b border-line text-muted">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cn('px-4 py-2 font-semibold', c.className)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={rowKey(r) || i}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={cn('border-b border-line last:border-0', onRowClick && 'cursor-pointer hover:bg-surface', selected && selected === rowKey(r) && 'bg-primary-soft/60')}
            >
              {columns.map((c) => (
                <td key={c.key} className={cn('px-4 py-2.5 align-middle text-ink', c.className)}>
                  {c.render ? c.render(r) : (r[c.key] ?? '–')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Donut({ data, center, sub, height = 160 }) {
  const rows = (data || []).filter((x) => x.value > 0)
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative shrink-0" style={{ width: height, height }}>
        {rows.length ? (
          <ResponsiveContainer>
            <PieChart>
              <Pie data={rows} dataKey="value" nameKey="name" innerRadius="68%" outerRadius="100%" paddingAngle={1} stroke="none">
                {rows.map((r, i) => (
                  <Cell key={r.name} fill={r.color || CHART[i % CHART.length]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        ) : (
          <div className="size-full rounded-full border-[14px] border-line" />
        )}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-lg font-bold text-ink">{center}</span>
          {sub && <span className="text-[11px] text-muted">{sub}</span>}
        </div>
      </div>
      <ul className="flex w-full flex-col gap-1.5 text-xs">
        {(data || []).map((r, i) => (
          <li key={r.name} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-ink">
              <span className="size-2.5 rounded-full" style={{ background: r.color || CHART[i % CHART.length] }} />
              {r.name}
            </span>
            <span className="font-medium text-muted">{r.display ?? num(r.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Bar({ value, tone }) {
  const t = tone || (value >= 85 ? 'bg-danger' : value >= 70 ? 'bg-warning' : 'bg-success')
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
      <div className={cn('h-full rounded-full', t)} style={{ width: `${Math.min(100, Math.max(0, value || 0))}%` }} />
    </div>
  )
}

export function Assurance({ children }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-primary/15 bg-primary-soft/60 px-4 py-3 text-xs text-muted md:flex-row md:items-center md:justify-between">
      <p className="flex items-start gap-2 leading-relaxed">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>{children}</span>
      </p>
      <span className="flex shrink-0 items-center gap-2">
        All times shown in local time
        <span className="size-2 rounded-full bg-success" aria-hidden /> System status: <span className="font-medium text-success">Operational</span>
      </span>
    </div>
  )
}

export function Loader({ data, error, children }) {
  if (error) return <Alert tone="danger" title="Could not load this view">{error.message}</Alert>
  if (!data) return <Spinner label="Loading data" />
  return children
}

export function Filters({ children, onReset }) {
  return (
    <Card className="flex flex-wrap items-end gap-3 p-4">
      {children}
      {onReset && (
        <Button variant="subtle" size="sm" onClick={onReset}>
          Reset
        </Button>
      )}
    </Card>
  )
}

export function FilterField({ label: l, children }) {
  return (
    <label className="flex min-w-36 flex-1 flex-col gap-1 text-xs font-medium text-muted">
      {l}
      {children}
    </label>
  )
}

export function ReasonModal({ open, title, description, confirmLabel = 'Confirm', danger, onClose, onConfirm }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await onConfirm(reason.trim())
      setReason('')
      onClose()
    } catch {
      /* toast already shown */
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="subtle" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={danger ? 'dangerSolid' : 'primary'} loading={busy} disabled={reason.trim().length < 5} onClick={submit}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {description && <p className="text-sm leading-relaxed text-muted">{description}</p>}
        <Field label="Reason (recorded in the audit log)" required hint="Minimum 5 characters.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this change needed?" />
        </Field>
      </div>
    </Modal>
  )
}

export function useReason() {
  const [state, setState] = useState(null)
  const ask = (opts) => setState(opts)
  const modal = <ReasonModal open={Boolean(state)} {...(state || {})} onClose={() => setState(null)} onConfirm={(r) => state.onConfirm(r)} />
  return [ask, modal]
}

export function Detail({ rows }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-xs sm:grid-cols-[140px_1fr]">
      {rows.filter(Boolean).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="font-medium text-ink">{v ?? '–'}</dd>
        </div>
      ))}
    </dl>
  )
}

export async function download(path, filename) {
  const res = await fetch(`/api/admin${path}`, { credentials: 'include' })
  if (!res.ok) throw new Error(`Export failed (${res.status})`)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

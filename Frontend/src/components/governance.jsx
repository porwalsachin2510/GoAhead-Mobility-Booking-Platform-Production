import { Badge, Card, cn } from './ui'

const KPI_TONES = {
  info: 'bg-primary-soft text-primary',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
}
const SUB_TONES = { success: 'text-success', warning: 'text-warning', danger: 'text-danger', muted: 'text-muted' }

export function Kpi({ icon: Icon, tone = 'info', label, value, sub, subTone = 'muted', children }) {
  return (
    <Card className="flex items-start gap-3 p-4">
      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', KPI_TONES[tone])}>
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-xs font-medium text-muted">{label}</span>
        <span className="truncate text-2xl font-bold tracking-tight text-ink">{value}</span>
        {sub && <span className={cn('text-xs', SUB_TONES[subTone])}>{sub}</span>}
      </div>
      {children}
    </Card>
  )
}

export const delta = (n, suffix = 'vs last month') => `${n > 0 ? '+' : ''}${n ?? 0} ${suffix}`
export const deltaTone = (n, invert = false) => (!n ? 'muted' : (n > 0) !== invert ? 'success' : 'danger')

const PRIORITY = { high: 'danger', medium: 'warning', low: 'success' }
export function PriorityBadge({ priority }) {
  if (!priority) return null
  return <Badge tone={PRIORITY[priority] || 'neutral'}>{priority[0].toUpperCase() + priority.slice(1)}</Badge>
}

const STATE = {
  pending: ['warning', 'Pending'],
  approved: ['success', 'Approved'],
  rejected: ['danger', 'Rejected'],
  changes_requested: ['warning', 'Changes Requested'],
  escalated: ['danger', 'Escalated'],
  cancelled: ['neutral', 'Cancelled'],
  active: ['success', 'Active'],
  scheduled: ['neutral', 'Scheduled'],
  expiring: ['warning', 'Expiring Soon'],
  paused: ['warning', 'Paused'],
  expired: ['neutral', 'Expired'],
  revoked: ['danger', 'Revoked'],
  draft: ['neutral', 'Draft'],
  pending_approval: ['warning', 'Pending Approval'],
  published: ['success', 'Published'],
  preferred: ['success', 'Preferred'],
  allowed: ['neutral', 'Allowed'],
  restricted: ['danger', 'Restricted'],
  compliant: ['success', 'Compliant'],
  out_of_policy: ['danger', 'Out of Policy'],
  exception: ['warning', 'Exception'],
  violation: ['danger', 'Violation'],
  required: ['danger', 'Required'],
}
export function StateBadge({ status }) {
  const [tone, label] = STATE[status] || ['neutral', status || '–']
  return <Badge tone={tone}>{label}</Badge>
}

export const toChecklist = (items = []) =>
  items.map((c) => ({ key: c.label, label: c.detail ? `${c.label} — ${c.detail}` : c.label, ok: c.status === 'pass', warn: c.status === 'warn' || c.status === 'idle' }))

export function SectionTitle({ n, children, aside }) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 pt-5">
      <h2 className="text-base font-semibold text-ink">
        {n ? `${n}. ` : ''}
        {children}
      </h2>
      {aside}
    </div>
  )
}

export function NumberCell({ value, onChange, label, disabled, step = 500 }) {
  return (
    <input
      type="number"
      min={0}
      step={step}
      aria-label={label}
      value={value ?? ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))}
      className="h-9 w-full min-w-24 rounded-md border border-line bg-card px-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:opacity-60"
    />
  )
}

export function apiErrorMessage(err) {
  if (err?.fields) {
    const first = Object.entries(err.fields)[0]
    if (first) return `${first[0]}: ${first[1]}`
  }
  return err?.message || 'Something went wrong'
}

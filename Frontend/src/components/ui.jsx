import { forwardRef, useEffect, useId, useState } from 'react'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Eye, EyeOff, Loader2, X, CheckCircle2, AlertTriangle, Info } from 'lucide-react'
import { STATUS_LABELS, initials } from '../lib/format'

export const cn = clsx

export function Button({ variant = 'primary', size = 'md', loading, className, children, icon: Icon, ...props }) {
  const variants = {
    primary: 'bg-primary text-card hover:bg-primary-dark',
    outline: 'border border-primary/40 bg-card text-primary hover:bg-primary-soft',
    ghost: 'text-primary hover:bg-primary-soft',
    subtle: 'border border-line bg-card text-ink hover:bg-surface',
    danger: 'border border-danger/40 bg-card text-danger hover:bg-danger-soft',
    dangerSolid: 'bg-danger text-card hover:bg-danger/90',
  }
  const sizes = { sm: 'h-8 px-3 text-xs gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-5 text-base gap-2' }
  return (
    <button
      type="button"
      className={cn('inline-flex items-center justify-center rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60', variants[variant], sizes[size], className)}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : Icon ? <Icon className="size-4" aria-hidden /> : null}
      {children}
    </button>
  )
}

export function Card({ className, children, ...props }) {
  return (
    <section className={cn('rounded-xl border border-line bg-card', className)} {...props}>
      {children}
    </section>
  )
}

export function CardHeader({ title, icon: Icon, action, sub, className }) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-5 pt-5', className)}>
      <div className="flex items-start gap-2.5">
        {Icon && (
          <span className="mt-0.5 flex size-7 items-center justify-center rounded-md bg-primary-soft text-primary">
            <Icon className="size-4" aria-hidden />
          </span>
        )}
        <div>
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          {sub && <p className="mt-0.5 text-xs leading-relaxed text-muted">{sub}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function Field({ label, required, error, hint, children, className, htmlFor }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
          {label} {required && <span className="text-danger">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  )
}

const inputBase =
  'h-10 w-full rounded-lg border bg-card px-3 text-sm text-ink placeholder:text-muted/70 transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:bg-surface disabled:text-muted'

export const Input = forwardRef(function Input({ icon: Icon, error, className, right, ...props }, ref) {
  return (
    <div className="relative">
      {Icon && <Icon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />}
      <input ref={ref} className={cn(inputBase, error ? 'border-danger' : 'border-line', Icon && 'pl-9', right && 'pr-24', className)} aria-invalid={Boolean(error)} {...props} />
      {right && <div className="absolute right-2 top-1/2 -translate-y-1/2">{right}</div>}
    </div>
  )
})

export function PasswordInput({ icon, error, ...props }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <Input type={show ? 'text' : 'password'} icon={icon} error={error} className="pr-10" {...props} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}

export function Select({ error, className, children, ...props }) {
  return (
    <select className={cn(inputBase, 'appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20width%3D%2716%27%20height%3D%2716%27%20fill%3D%27none%27%20stroke%3D%27%2364748b%27%20stroke-width%3D%272%27%3E%3Cpath%20d%3D%27M4%206l4%204%204-4%27/%3E%3C/svg%3E")] bg-[right_0.75rem_center] bg-no-repeat pr-9', error ? 'border-danger' : 'border-line', className)} aria-invalid={Boolean(error)} {...props}>
      {children}
    </select>
  )
}

export function Textarea({ error, className, ...props }) {
  return <textarea className={cn(inputBase, 'h-auto min-h-24 py-2', error ? 'border-danger' : 'border-line', className)} aria-invalid={Boolean(error)} {...props} />
}

export function Checkbox({ label, className, ...props }) {
  const id = useId()
  return (
    <div className={cn('flex items-start gap-2', className)}>
      <input id={id} type="checkbox" className="mt-0.5 size-4 shrink-0 rounded border-line accent-primary" {...props} />
      <label htmlFor={id} className="text-sm leading-relaxed text-ink">
        {label}
      </label>
    </div>
  )
}

const badgeTones = {
  success: 'bg-success-soft text-success border-success/20',
  warning: 'bg-warning-soft text-warning border-warning/20',
  danger: 'bg-danger-soft text-danger border-danger/20',
  info: 'bg-primary-soft text-primary border-primary/20',
  accent: 'bg-accent-soft text-accent border-accent/20',
  neutral: 'bg-surface text-muted border-line',
}

const statusTone = {
  active: 'success', verified: 'success', approved: 'success', confirmed: 'success', completed: 'success', within_policy: 'success', paid: 'success',
  pending_approval: 'warning', pending: 'warning', under_review: 'warning', awaiting_approval: 'warning', draft: 'neutral', pending_review: 'warning', in_progress: 'warning',
  inactive: 'neutral', not_verified: 'warning', cancelled: 'neutral',
  rejected: 'danger', out_of_policy: 'danger', overdue: 'danger', failed: 'danger',
  ticketed: 'info', supplier_confirmed: 'accent', request_received: 'info',
}

export function Badge({ tone = 'neutral', className, children }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium', badgeTones[tone], className)}>{children}</span>
}

export function StatusBadge({ status, className }) {
  return (
    <Badge tone={statusTone[status] || 'neutral'} className={className}>
      {STATUS_LABELS[status] || status}
    </Badge>
  )
}

export function Avatar({ name, size = 'md', className }) {
  const sizes = { xs: 'size-6 text-[10px]', sm: 'size-7 text-[10px]', md: 'size-9 text-xs', lg: 'size-12 text-sm' }
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-primary-soft font-semibold text-primary', sizes[size], className)}>
      {initials(name)}
    </span>
  )
}

export function Spinner({ className, label = 'Loading' }) {
  return (
    <div className={cn('flex items-center justify-center gap-2 py-10 text-sm text-muted', className)} role="status">
      <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
      {label}
    </div>
  )
}

export function Empty({ title = 'Nothing here yet', message, action }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <p className="text-sm font-semibold text-ink">{title}</p>
      {message && <p className="max-w-sm text-xs leading-relaxed text-muted">{message}</p>}
      {action}
    </div>
  )
}

export function Alert({ tone = 'info', title, children, className }) {
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertTriangle
  const tones = {
    info: 'border-primary/20 bg-primary-soft text-ink',
    success: 'border-success/25 bg-success-soft text-ink',
    warning: 'border-warning/30 bg-warning-soft text-ink',
    danger: 'border-danger/25 bg-danger-soft text-ink',
  }
  const iconTone = { info: 'text-primary', success: 'text-success', warning: 'text-warning', danger: 'text-danger' }
  return (
    <div className={cn('flex gap-3 rounded-lg border px-4 py-3 text-sm', tones[tone], className)} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', iconTone[tone])} aria-hidden />
      <div className="flex flex-col gap-0.5 leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-muted">{children}</div>}
      </div>
    </div>
  )
}

export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  const sizes = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cn('flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-card sm:rounded-2xl', sizes[size])}>
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-base font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-muted hover:bg-surface hover:text-ink" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Pagination({ page, total, limit, onChange, label = 'items' }) {
  const pages = Math.max(1, Math.ceil(total / limit))
  const from = total ? (page - 1) * limit + 1 : 0
  const to = Math.min(total, page * limit)
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs text-muted">
      <span>
        Showing {from} to {to} of {total} {label}
      </span>
      <div className="flex items-center gap-1">
        <button type="button" className="flex size-8 items-center justify-center rounded-md border border-line bg-card disabled:opacity-40" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page">
          <ChevronLeft className="size-4" />
        </button>
        {Array.from({ length: Math.min(pages, 5) }, (_, i) => {
          const start = Math.max(1, Math.min(page - 2, pages - 4))
          const p = start + i
          return (
            <button key={p} type="button" onClick={() => onChange(p)} aria-current={p === page ? 'page' : undefined} className={cn('flex size-8 items-center justify-center rounded-md text-xs font-medium', p === page ? 'border border-primary bg-primary-soft text-primary' : 'text-ink hover:bg-surface')}>
              {p}
            </button>
          )
        })}
        <button type="button" className="flex size-8 items-center justify-center rounded-md border border-line bg-card disabled:opacity-40" disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Next page">
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  )
}

export function StatCard({ icon: Icon, tone = 'info', label, value, sub, link, onClick }) {
  const tones = { info: 'bg-primary-soft text-primary', success: 'bg-success-soft text-success', accent: 'bg-accent-soft text-accent', warning: 'bg-warning-soft text-warning', sky: 'bg-sky/15 text-sky' }
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2.5">
        <span className={cn('flex size-9 items-center justify-center rounded-lg', tones[tone])}>
          <Icon className="size-4.5" aria-hidden />
        </span>
        <span className="text-sm font-medium text-ink">{label}</span>
      </div>
      <p className="text-2xl font-bold tracking-tight text-ink">{value}</p>
      {sub && <div className="text-xs text-muted">{sub}</div>}
      {link && typeof link === 'object' && (
        <Link to={link.to} className="self-start text-xs font-semibold text-primary hover:underline">
          {link.label}
        </Link>
      )}
      {link && typeof link !== 'object' && (
        <button type="button" onClick={onClick} className="self-start text-xs font-semibold text-primary hover:underline">
          {link}
        </button>
      )}
    </Card>
  )
}

export function Table({ columns, rows, rowKey = (r) => r._id, onRowClick, selectedKey, empty }) {
  if (!rows?.length) return <Empty title={empty || 'No records found'} />
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead>
          <tr className="border-y border-line bg-surface/70 text-xs font-semibold text-muted">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cn('px-4 py-2.5 font-semibold', c.className)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={cn('border-b border-line last:border-0', onRowClick && 'cursor-pointer hover:bg-surface/60', selectedKey && selectedKey === rowKey(r) && 'bg-primary-soft/60')}
            >
              {columns.map((c) => (
                <td key={c.key} className={cn('px-4 py-3 align-middle', c.className)}>
                  {c.render ? c.render(r) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div role="tablist" className={cn('flex gap-1 overflow-x-auto border-b border-line', className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn('flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors', value === t.value ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink')}
        >
          {t.icon && <t.icon className="size-4" aria-hidden />}
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function KeyValue({ label, value, className }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm font-medium text-ink">{value || '–'}</dd>
    </div>
  )
}

export function Progress({ value, tone = 'primary', className }) {
  const tones = { primary: 'bg-primary', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' }
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-line', className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full transition-all', tones[tone])} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  )
}

export function Ring({ value, size = 88, stroke = 9, tone = 'var(--color-primary)', children }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-line)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (c * Math.min(100, value)) / 100} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-center">{children}</div>
    </div>
  )
}

export function Toast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(onClose, 4000)
    return () => clearTimeout(t)
  }, [toast, onClose])
  if (!toast) return null
  return (
    <div className="fixed bottom-4 right-4 z-[60] max-w-sm" role="status" aria-live="polite">
      <Alert tone={toast.tone || 'success'} title={toast.title}>
        {toast.message}
      </Alert>
    </div>
  )
}

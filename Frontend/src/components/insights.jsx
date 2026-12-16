import { AlertTriangle, ArrowRight, CheckCircle2, RotateCcw, XCircle } from 'lucide-react'
import { Badge, Card, CardHeader, cn } from './ui'
import { fmtDateTime } from '../lib/format'

export function exportRows(filename, columns, rows) {
  const esc = (v) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(c.value(r))).join(','))].join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function Checklist({ title, items = [], onRerun, rerunLabel = 'Run Validation Again', loading, className }) {
  return (
    <Card className={cn('flex flex-col gap-4 pb-5', className)}>
      <CardHeader title={title} />
      <ul className="flex flex-col gap-3 px-5">
        {items.map((c) => {
          const tone = c.ok ? 'success' : c.warn ? 'warning' : 'danger'
          const Icon = c.ok ? CheckCircle2 : c.warn ? AlertTriangle : XCircle
          return (
            <li key={c.key} className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 text-ink">
                <Icon className={cn('size-4 shrink-0', `text-${tone}`)} aria-hidden />
                {c.label}
              </span>
              <Badge tone={tone}>{c.ok ? 'Passed' : c.warn ? 'Warning' : 'Failed'}</Badge>
            </li>
          )
        })}
      </ul>
      {onRerun && (
        <button type="button" onClick={onRerun} disabled={loading} className="mx-5 flex items-center gap-1.5 self-start text-sm font-semibold text-primary hover:underline disabled:opacity-50">
          {rerunLabel}
          <RotateCcw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden />
        </button>
      )}
    </Card>
  )
}

export function Timeline({ items = [], empty = 'No activity yet' }) {
  if (!items.length) return <p className="px-5 text-sm text-muted">{empty}</p>
  return (
    <ol className="flex flex-col gap-4 px-5">
      {items.map((a) => (
        <li key={a._id} className="flex gap-3">
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden />
          <div className="flex min-w-0 flex-col">
            <p className="text-sm font-medium text-ink">{a.message}</p>
            <p className="text-xs text-muted">
              {fmtDateTime(a.createdAt)} by {a.actorName || 'System'}
            </p>
          </div>
        </li>
      ))}
    </ol>
  )
}

export function HelpCards({ items }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {items.map((h) => (
        <div key={h.title} className="flex flex-col gap-2 rounded-lg border border-line bg-surface/60 p-4">
          <h.icon className="size-6 text-primary" aria-hidden />
          <p className="text-sm font-semibold text-ink">{h.title}</p>
          <p className="text-xs leading-relaxed text-muted">{h.body}</p>
          <a href={h.href} className="mt-auto flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            {h.cta} <ArrowRight className="size-3.5" aria-hidden />
          </a>
        </div>
      ))}
    </div>
  )
}

export function MultiPick({ id, options, value, onChange, placeholder = 'Select…' }) {
  const selected = options.filter((o) => value.includes(o.value))
  return (
    <div className="flex flex-col gap-2">
      <select
        id={id}
        value=""
        onChange={(e) => e.target.value && onChange([...value, e.target.value])}
        className="h-10 w-full rounded-lg border border-line bg-card px-3 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
      >
        <option value="">{placeholder}</option>
        {options
          .filter((o) => !value.includes(o.value))
          .map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
      </select>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((o) => (
            <span key={o.value} className="inline-flex items-center gap-1 rounded-md bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
              {o.label}
              <button type="button" onClick={() => onChange(value.filter((v) => v !== o.value))} aria-label={`Remove ${o.label}`} className="rounded hover:bg-primary/10">
                <XCircle className="size-3.5" aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

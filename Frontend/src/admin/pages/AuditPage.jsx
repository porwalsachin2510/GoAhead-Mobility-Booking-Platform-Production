import { useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, Download, FileOutput, Lock, ShieldAlert, ShieldCheck, UserX } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { Button, Input, Pagination, Select, Tabs } from '../../components/ui'
import { Assurance, CHART, Detail, Donut, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, dt, label, num, useAdmin, useAdminAction, useReason } from '../kit'

const CATEGORIES = ['user_management', 'booking', 'finance', 'security', 'supplier', 'integration', 'compliance', 'export', 'settings', 'monitoring', 'support', 'policy']

async function signedExport(body, notify) {
  try {
    const res = await fetch('/api/admin/audit/export', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `Export failed (${res.status})`)
    const blob = await res.blob()
    const id = res.headers.get('X-Export-Id') || 'audit-export'
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${id}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
    notify({ tone: 'success', title: `Signed export ${id} downloaded`, message: `SHA-256 HMAC: ${(res.headers.get('X-Signature-SHA256') || '').slice(0, 16)}…` })
  } catch (err) {
    notify({ tone: 'danger', title: 'Export failed', message: err.message })
  }
}

function EventDetail({ id }) {
  const [tab, setTab] = useState('overview')
  const { data, error } = useAdmin(`/audit/${id}`)
  const e = data?.event
  return (
    <Panel title="Selected event details" className="xl:sticky xl:top-4" action={e && <Pill value={e.outcome} />}>
      <Loader data={data} error={error}>
        {e && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="font-semibold text-ink">{label(e.action)}</span>
              <span className="text-xs text-muted">{dt(e.at)} • Correlation: <code>{e.correlationId || '–'}</code></span>
            </div>
            <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'changes', label: `Changes (${e.changes?.length || 0})` }, { value: 'linked', label: `Correlation trace (${data.linked.length})` }, { value: 'integrity', label: 'Integrity' }]} />
            {tab === 'overview' && (
              <Detail rows={[
                ['Actor', e.actor], ['Role', label(e.role)], ['Entity', `${e.entityType || '–'} ${e.entityName ? `• ${e.entityName}` : ''}`], ['Organisation', e.organisation || 'Platform'],
                ['Category', label(e.category)], ['Reason', e.reason || '–'], ['Message', e.message || '–'], ['Source IP', e.ip || '–'], ['User agent', <span key="ua" className="line-clamp-2 text-[11px]">{e.userAgent || '–'}</span>], ['Privileged', e.privileged ? 'Yes' : 'No'],
              ]} />
            )}
            {tab === 'changes' && (
              <MiniTable rows={(e.changes || []).map((c, i) => ({ ...c, id: i }))} empty="No field changes recorded" columns={[
                { key: 'field', label: 'Field', render: (r) => label(r.field) },
                { key: 'from', label: 'Before', render: (r) => String(r.from ?? '–') },
                { key: 'to', label: 'After', render: (r) => String(r.to ?? '–') },
              ]} />
            )}
            {tab === 'linked' && (
              <MiniTable rows={data.linked} empty="No other events share this correlation ID" columns={[
                { key: 'at', label: 'Time', render: (r) => dt(r.at) }, { key: 'actor', label: 'Actor' }, { key: 'action', label: 'Action', render: (r) => label(r.action) }, { key: 'outcome', label: 'Outcome', render: (r) => <Pill value={r.outcome} /> },
              ]} />
            )}
            {tab === 'integrity' && (
              <Detail rows={[['Event hash', <code key="h" className="break-all text-[11px]">{e.hash || 'Not chained'}</code>], ['Previous hash', <code key="p" className="break-all text-[11px]">{e.prevHash || '–'}</code>]]} />
            )}
            <p className="text-[11px] text-muted">Sensitive fields (passwords, tokens, cards, passport data, keys) are redacted. Only non-sensitive changes are shown.</p>
          </div>
        )}
      </Loader>
    </Panel>
  )
}

function Reviews({ ask }) {
  const act = useAdminAction()
  const { data } = useAdmin('/audit/reviews')
  const { data: integrity } = useAdmin('/audit/integrity')
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Panel title="Privileged actions review queue" sub="(four-eyes)">
        <MiniTable rows={(data?.privileged || []).map((r) => ({ ...r, id: r._id }))} empty="Nothing waiting for review" columns={[
          { key: 'title', label: 'Event' }, { key: 'actor', label: 'Actor' }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
          { key: 'act', label: '', render: (r) => r.status === 'pending' && (
            <span className="flex gap-1">
              <Button size="sm" variant="outline" onClick={() => ask({ title: `Approve: ${r.title}`, onConfirm: (reason) => act(`/audit/reviews/${r._id}/decision`, { body: { decision: 'approved', reason }, success: 'Approved' }) })}>Approve</Button>
              <Button size="sm" variant="subtle" onClick={() => ask({ title: `Reject: ${r.title}`, danger: true, onConfirm: (reason) => act(`/audit/reviews/${r._id}/decision`, { body: { decision: 'rejected', reason }, success: 'Rejected' }) })}>Reject</Button>
            </span>
          ) },
        ]} />
      </Panel>
      <Panel title="Data export & access history">
        <MiniTable rows={(data?.exports || []).map((r) => ({ ...r, id: r._id }))} empty="No exports yet" columns={[
          { key: 'exportType', label: 'Export' }, { key: 'requestedBy', label: 'By' }, { key: 'records', label: 'Records', render: (r) => num(r.records) },
          { key: 'format', label: 'Format', render: (r) => r.format?.toUpperCase() }, { key: 'createdAt', label: 'Time', render: (r) => dt(r.createdAt) }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
        ]} />
      </Panel>
      <Panel title="Audit log integrity" sub="(hash chain)">
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex items-center gap-3">
            {integrity?.intact ? <ShieldCheck className="size-8 text-success" aria-hidden /> : <AlertTriangle className="size-8 text-danger" aria-hidden />}
            <div className="flex flex-col">
              <span className="font-semibold text-ink">{integrity ? (integrity.intact ? 'Chain intact' : `${integrity.broken} broken links`) : 'Checking…'}</span>
              <span className="text-xs text-muted">{num(integrity?.checked)} most recent events verified</span>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-muted">Every audit event stores the hash of the previous event. Any edit or deletion breaks the chain and is detected here. Logs are append-only.</p>
        </div>
      </Panel>
    </div>
  )
}

export default function AuditPage() {
  const { notify } = useAuth()
  const [f, setF] = useState({ from: '', to: '', category: '', outcome: '', role: '', q: '', correlationId: '' })
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState(null)
  const [ask, modal] = useReason()
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPage(1) }
  const { data, error } = useAdmin('/audit', { ...f, page, limit: 10 })
  const items = data?.items || []
  const k = data?.kpis || {}
  const selected = sel || items[0]?.id
  return (
    <>
      <PageHeader crumbs={['Security', 'Audit Logs']} title="Audit Logs & Compliance Management" sub="Trace privileged actions, access events and platform changes across every organisation."
        actions={<Button icon={Download} onClick={() => signedExport({ from: f.from || undefined, to: f.to || undefined, category: f.category || undefined }, notify)}>Generate signed export</Button>} />
      <KpiGrid>
        <Kpi icon={FileOutput} label="Total events" value={num(k.total)} />
        <Kpi icon={ShieldAlert} tone="danger" label="Security alerts (7d)" value={num(k.security)} />
        <Kpi icon={Lock} tone="accent" label="Privileged actions (7d)" value={num(k.privileged)} />
        <Kpi icon={UserX} tone="warning" label="Failed sign-ins (7d)" value={num(k.failedSignins)} />
        <Kpi icon={Download} tone="sky" label="Exports (7d)" value={num(k.exports)} />
        <Kpi icon={ShieldCheck} tone="success" label="Retention policy" value={`${k.retentionDays || 180} days`} sub="Configured in server .env" />
      </KpiGrid>
      <Filters onReset={() => { setF({ from: '', to: '', category: '', outcome: '', role: '', q: '', correlationId: '' }); setPage(1) }}>
        <FilterField label="From"><Input type="date" value={f.from} onChange={set('from')} /></FilterField>
        <FilterField label="To"><Input type="date" value={f.to} onChange={set('to')} /></FilterField>
        <FilterField label="Category"><Select value={f.category} onChange={set('category')}><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></FilterField>
        <FilterField label="Outcome"><Select value={f.outcome} onChange={set('outcome')}><option value="">All outcomes</option>{['success', 'failed', 'blocked'].map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></FilterField>
        <FilterField label="Search"><Input value={f.q} onChange={set('q')} placeholder="Actor, action, entity" /></FilterField>
        <FilterField label="Correlation ID"><Input value={f.correlationId} onChange={set('correlationId')} placeholder="CORR-…" /></FilterField>
      </Filters>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_460px]">
        <Panel title="Audit events" sub={`(${num(data?.total)})`}>
          <Loader data={data} error={error}>
            <MiniTable rows={items} selected={selected} onRowClick={(r) => setSel(r.id)} empty="No audit events match these filters" columns={[
              { key: 'at', label: 'Timestamp', render: (r) => dt(r.at) },
              { key: 'actor', label: 'Actor' },
              { key: 'role', label: 'Role', render: (r) => label(r.role) },
              { key: 'action', label: 'Action', render: (r) => label(r.action) },
              { key: 'entityType', label: 'Entity', render: (r) => r.entityType || '–' },
              { key: 'organisation', label: 'Organisation', render: (r) => r.organisation || 'Platform' },
              { key: 'outcome', label: 'Outcome', render: (r) => <Pill value={r.outcome} /> },
              { key: 'ip', label: 'Source IP', render: (r) => r.ip || '–' },
            ]} />
            <Pagination page={page} total={data?.total || 0} limit={10} onChange={setPage} label="events" />
          </Loader>
        </Panel>
        {selected && <EventDetail key={selected} id={selected} />}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Login trend" sub="(last 7 days)">
          <div className="h-56">
            {data?.loginTrend?.length ? (
              <ResponsiveContainer>
                <LineChart data={data.loginTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={36} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="success" name="Successful logins" stroke={CHART[0]} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="failed" name="Failed logins" stroke={CHART[4]} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : <p className="py-10 text-center text-xs text-muted">No sign-in activity in the last 7 days</p>}
          </div>
        </Panel>
        <Panel title="Event categories" sub="(last 7 days)">
          <Donut center={num((data?.categories || []).reduce((s, c) => s + c.count, 0))} sub="Events" data={(data?.categories || []).map((c) => ({ name: label(c.category), value: c.count }))} />
        </Panel>
      </div>
      <Reviews ask={ask} />
      {modal}
      <Assurance>Audit logs are append-only and hash-chained. Sensitive data is redacted, exports are HMAC-signed and recorded, and nobody can review their own privileged action.</Assurance>
    </>
  )
}

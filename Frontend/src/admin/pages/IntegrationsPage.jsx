import { useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Activity, AlertOctagon, Gauge, KeyRound, Plug, RefreshCw, ShieldCheck, Timer } from 'lucide-react'
import { Button, Input, Modal, Select } from '../../components/ui'
import { Assurance, Bar, CHART, Detail, Donut, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, d, dt, label, num, pct, useAdmin, useAdminAction, useReason } from '../kit'

function ConfigModal({ p, open, onClose, capabilities }) {
  const act = useAdminAction()
  const [f, setF] = useState(() => ({
    environment: p.environment, status: p.status, capabilities: p.capabilities || [], rateLimitPerSec: p.rateLimitPerSec || 10, dailyQuota: p.dailyQuota || 10000,
    timeoutMs: p.timeoutMs || 30000, priority: p.priority || 10, retryAttempts: p.retry?.attempts ?? 2, failureThreshold: p.circuit?.failureThreshold ?? 5, resetTimeoutSec: p.circuit?.resetTimeoutSec ?? 60, reason: '',
  }))
  const n = (k) => (e) => setF({ ...f, [k]: Number(e.target.value) })
  const toggle = (c) => setF({ ...f, capabilities: f.capabilities.includes(c) ? f.capabilities.filter((x) => x !== c) : [...f.capabilities, c] })
  const submit = async () => {
    await act(`/suppliers/providers/${p.id}`, { method: 'PATCH', body: { ...f, reason: f.reason.trim() }, success: 'Provider configuration saved' })
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title={`Configure ${p.name}`} footer={<><Button variant="subtle" onClick={onClose}>Cancel</Button><Button disabled={f.reason.trim().length < 5} onClick={submit}>Save configuration</Button></>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Environment
          <Select value={f.environment} onChange={(e) => setF({ ...f, environment: e.target.value })}>{['sandbox', 'test', 'live'].map((v) => <option key={v} value={v} disabled={v === 'live' && !p.configured}>{label(v)}{v === 'live' && !p.configured ? ' (credentials missing)' : ''}</option>)}</Select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Status
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{['active', 'inactive', 'maintenance'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</Select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Requests / sec<Input type="number" min="1" value={f.rateLimitPerSec} onChange={n('rateLimitPerSec')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Daily quota<Input type="number" min="1" value={f.dailyQuota} onChange={n('dailyQuota')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Timeout (ms)<Input type="number" min="1000" step="1000" value={f.timeoutMs} onChange={n('timeoutMs')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Routing priority<Input type="number" min="1" value={f.priority} onChange={n('priority')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Retry attempts<Input type="number" min="0" max="5" value={f.retryAttempts} onChange={n('retryAttempts')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Circuit failure threshold<Input type="number" min="1" value={f.failureThreshold} onChange={n('failureThreshold')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Circuit reset (sec)<Input type="number" min="5" value={f.resetTimeoutSec} onChange={n('resetTimeoutSec')} /></label>
        <fieldset className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">
          <legend>Capabilities</legend>
          <div className="flex flex-wrap gap-3">
            {capabilities.map((c) => <label key={c} className="flex items-center gap-1.5 text-ink"><input type="checkbox" checked={f.capabilities.includes(c)} onChange={() => toggle(c)} />{label(c)}</label>)}
          </div>
        </fieldset>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">Reason (audited)<Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Minimum 5 characters" /></label>
      </div>
    </Modal>
  )
}

function ProviderDetail({ p, capabilities, ask }) {
  const act = useAdminAction()
  const [editing, setEditing] = useState(false)
  const circuitOpen = p.circuit?.state === 'open'
  return (
    <Panel title={`${p.name} (${p.code})`} className="xl:sticky xl:top-4" action={<span className="flex gap-1"><Pill value={p.environment} /><Pill value={p.health} /></span>}>
      <div className="flex flex-col gap-4">
        <Detail rows={[
          ['Vertical', label(p.vertical)], ['Status', <Pill key="s" value={p.status} />], ['Region', p.region || '–'], ['Contract review', d(p.contractReviewAt)],
          ['Calls (24h)', num(p.calls24h)], ['Success rate', p.successRate != null ? pct(p.successRate, 2) : '–'], ['Avg latency', p.latencyMs != null ? `${p.latencyMs} ms` : '–'],
        ]} />
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <span className="text-xs font-semibold text-ink">Capabilities</span>
          <div className="flex flex-wrap gap-1.5">
            {capabilities.map((c) => <Pill key={c} value={label(c)} tone={p.capabilities?.includes(c) ? 'success' : 'neutral'} />)}
          </div>
        </div>
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <span className="flex items-center justify-between text-xs font-semibold text-ink">Credentials & security <Pill value={p.configured ? 'configured' : 'not_configured'} tone={p.configured ? 'success' : 'warning'} /></span>
          <Detail rows={[['Secret reference', <code key="r" className="text-[11px]">{p.credentialRef}</code>], ['Last rotated', d(p.lastRotatedAt)], ['Next rotation due', d(p.nextRotationDue)]]} />
          <p className="text-[11px] text-muted">Secrets are read from the server <code>.env</code> / secret manager and are never returned by the API.</p>
        </div>
        <div className="grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-2">
          <Detail rows={[['Requests / sec', p.rateLimitPerSec], ['Daily quota', num(p.dailyQuota)], ['Quota used', pct(p.quotaPct || 0)], ['Timeout', `${(p.timeoutMs || 0) / 1000}s`]]} />
          <Detail rows={[['Circuit', <Pill key="c" value={p.circuit?.state || 'closed'} tone={circuitOpen ? 'danger' : 'success'} />], ['Failure threshold', p.circuit?.failureThreshold], ['Reset timeout', `${p.circuit?.resetTimeoutSec}s`], ['Last tripped', dt(p.circuit?.lastTrippedAt)], ['Retries', p.retry?.attempts]]} />
        </div>
        <Bar value={p.quotaPct || 0} tone={p.quotaPct > 80 ? 'bg-danger' : p.quotaPct > 60 ? 'bg-warning' : 'bg-success'} />
        <div className="flex flex-col gap-1 text-xs">
          <span className="text-muted">Currencies: <span className="text-ink">{(p.currencies || []).join(', ') || '–'}</span></span>
          <span className="text-muted">Markets: <span className="text-ink">{(p.markets || []).join(', ') || '–'}</span></span>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Button size="sm" variant="outline" icon={RefreshCw} onClick={() => act(`/suppliers/providers/${p.id}/health-check`, { success: 'Health check completed' })}>Health check</Button>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Configure</Button>
          <Button size="sm" variant="outline" icon={KeyRound} onClick={() => ask({ title: 'Record credential rotation', description: 'Confirm the key was rotated at the source and in the server .env. The next rotation will be due in 90 days.', onConfirm: (reason) => act(`/suppliers/providers/${p.id}/rotation`, { body: { reason }, success: 'Rotation recorded' }) })}>Rotate credentials</Button>
          <Button size="sm" variant={circuitOpen ? 'primary' : 'subtle'} onClick={() => ask({ title: circuitOpen ? 'Close circuit breaker' : 'Open circuit breaker', danger: !circuitOpen, description: circuitOpen ? 'Traffic will resume to this provider.' : 'All traffic to this provider will stop immediately.', onConfirm: (reason) => act(`/suppliers/providers/${p.id}/circuit`, { body: { state: circuitOpen ? 'closed' : 'open', reason }, success: 'Circuit updated' }) })}>{circuitOpen ? 'Close circuit' : 'Open circuit'}</Button>
        </div>
      </div>
      {editing && <ConfigModal p={p} open onClose={() => setEditing(false)} capabilities={capabilities} />}
    </Panel>
  )
}

function Logs({ code }) {
  const [q, setQ] = useState('')
  const { data } = useAdmin(`/suppliers/providers/${code}/logs`, { q, limit: 20 })
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Panel title="API requests & responses" sub={code === 'ALL' ? '(all providers)' : `(${code})`} action={<Input aria-label="Search correlation ID" className="h-8 w-48 text-xs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Correlation ID / operation" />}>
        <MiniTable rows={(data?.logs || []).map((l) => ({ ...l, id: l._id }))} empty="No API calls logged" columns={[
          { key: 'createdAt', label: 'Time', render: (r) => dt(r.createdAt) },
          { key: 'providerCode', label: 'Provider' },
          { key: 'correlationId', label: 'Correlation ID', render: (r) => <code className="text-[11px]">{r.correlationId?.slice(0, 13)}</code> },
          { key: 'operation', label: 'Operation', render: (r) => label(r.operation) },
          { key: 'durationMs', label: 'Duration', render: (r) => `${num(r.durationMs)} ms` },
          { key: 'httpStatus', label: 'Status', render: (r) => <Pill value={r.ok ? `${r.httpStatus || 200} OK` : label(r.errorType || 'error')} tone={r.ok ? 'success' : 'danger'} /> },
          { key: 'retries', label: 'Retries', className: 'text-right' },
        ]} />
      </Panel>
      <Panel title="Webhook events" sub="(last 20)">
        <MiniTable rows={(data?.webhooks || []).map((w) => ({ ...w, id: w._id }))} empty="No webhooks received" columns={[
          { key: 'createdAt', label: 'Time', render: (r) => dt(r.createdAt) },
          { key: 'providerCode', label: 'Provider' },
          { key: 'eventType', label: 'Event', render: (r) => label(r.eventType) },
          { key: 'providerRef', label: 'Provider ref' },
          { key: 'signatureValid', label: 'Signature', render: (r) => <Pill value={r.signatureValid ? 'valid' : 'invalid'} tone={r.signatureValid ? 'success' : 'danger'} /> },
          { key: 'duplicate', label: 'Dedup', render: (r) => (r.duplicate ? 'Duplicate' : 'New') },
          { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
        ]} />
      </Panel>
    </div>
  )
}

export default function IntegrationsPage() {
  const [environment, setEnvironment] = useState('')
  const [vertical, setVertical] = useState('')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const [ask, modal] = useReason()
  const { data, error } = useAdmin('/suppliers/providers', { environment, vertical, q })
  const items = data?.items || []
  const selected = items.find((p) => p.id === sel) || items[0]
  const k = data?.kpis || {}
  const capabilities = data?.capabilities || []
  return (
    <>
      <PageHeader crumbs={['Integrations']} title="Supplier Integration & API Monitoring" sub="Monitor provider health, API performance, webhooks, credentials and resilience settings across all travel verticals." />
      <KpiGrid>
        <Kpi icon={Plug} label="Active providers" value={num(k.active)} sub={`${items.length} configured`} />
        <Kpi icon={AlertOctagon} tone="warning" label="Degraded providers" value={num(k.degraded)} />
        <Kpi icon={ShieldCheck} tone="success" label="API success rate (24h)" value={k.successRate != null ? pct(k.successRate, 2) : '–'} />
        <Kpi icon={Timer} tone="accent" label="Avg latency (24h)" value={k.avgLatency != null ? `${k.avgLatency} ms` : '–'} />
        <Kpi icon={Gauge} tone="sky" label="Rate limit warnings" value={num(k.rateLimitWarnings)} />
        <Kpi icon={Activity} tone="danger" label="Unresolved exceptions" value={num(k.unresolved)} />
      </KpiGrid>
      <Filters onReset={() => { setEnvironment(''); setVertical(''); setQ('') }}>
        <FilterField label="Search"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Provider or code" /></FilterField>
        <FilterField label="Environment"><Select value={environment} onChange={(e) => setEnvironment(e.target.value)}><option value="">All</option>{['sandbox', 'test', 'live'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</Select></FilterField>
        <FilterField label="Vertical"><Select value={vertical} onChange={(e) => setVertical(e.target.value)}><option value="">All</option>{(data?.verticals || []).map((v) => <option key={v} value={v}>{label(v)}</option>)}</Select></FilterField>
      </Filters>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_440px]">
        <Panel title="Provider directory" sub={`(${items.length})`}>
          <Loader data={data} error={error}>
            <MiniTable rows={items} selected={selected?.id} onRowClick={(r) => setSel(r.id)} empty="No providers match these filters" columns={[
              { key: 'name', label: 'Provider', render: (r) => <span className="flex flex-col"><span className="font-medium">{r.name}</span><span className="text-[11px] text-muted">{r.code}</span></span> },
              { key: 'vertical', label: 'Vertical', render: (r) => label(r.vertical) },
              { key: 'environment', label: 'Environment', render: (r) => <Pill value={r.environment} /> },
              { key: 'capabilities', label: 'Capabilities', render: (r) => `${r.capabilities?.length || 0} / ${capabilities.length}` },
              { key: 'health', label: 'Health', render: (r) => <Pill value={r.health} /> },
              { key: 'latencyMs', label: 'Latency', render: (r) => (r.latencyMs != null ? `${r.latencyMs} ms` : '–') },
              { key: 'errorRate', label: 'Error rate', render: (r) => (r.errorRate != null ? <span className={r.errorRate > 1 ? 'text-danger' : ''}>{pct(r.errorRate, 2)}</span> : '–') },
              { key: 'quotaPct', label: 'Quota', render: (r) => <span className="flex w-24 items-center gap-2">{pct(r.quotaPct || 0)}<Bar value={r.quotaPct || 0} tone={r.quotaPct > 80 ? 'bg-danger' : 'bg-success'} /></span> },
              { key: 'configured', label: 'Credentials', render: (r) => <Pill value={r.configured ? 'configured' : 'missing'} tone={r.configured ? 'success' : 'warning'} /> },
              { key: 'lastSyncAt', label: 'Last sync', render: (r) => dt(r.lastSyncAt) },
            ]} />
          </Loader>
        </Panel>
        {selected && <ProviderDetail key={selected.id} p={selected} capabilities={capabilities} ask={ask} />}
      </div>
      <Logs code={selected?.code || 'ALL'} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Provider health trend" sub="(last 7 days)">
          <div className="h-56">
            {data?.trend?.length ? (
              <ResponsiveContainer>
                <LineChart data={data.trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis yAxisId="l" tick={{ fontSize: 11 }} domain={[0, 100]} width={36} />
                  <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11 }} width={44} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line yAxisId="l" type="monotone" dataKey="successRate" name="Success rate (%)" stroke={CHART[1]} strokeWidth={2} dot={false} />
                  <Line yAxisId="r" type="monotone" dataKey="avgMs" name="Avg latency (ms)" stroke={CHART[0]} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="py-10 text-center text-xs text-muted">No provider traffic in the last 7 days</p>
            )}
          </div>
        </Panel>
        <Panel title="Error distribution" sub="(last 7 days)">
          <Donut center={num((data?.errors || []).reduce((s, e) => s + e.count, 0))} sub="Total errors" data={(data?.errors || []).map((e) => ({ name: label(e.type), value: e.count }))} />
        </Panel>
      </div>
      {modal}
      <Assurance>All secrets, credentials, traveller information and payment data are masked and never logged. Switching a provider to live requires its credentials in the central server .env; every change is audited.</Assurance>
    </>
  )
}

import { useState } from 'react'
import { Bar as RBar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Activity, AlertTriangle, Database, Gauge, Layers, Play, RefreshCw, Timer } from 'lucide-react'
import { Button, Select } from '../../components/ui'
import { Assurance, CHART, Detail, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, dt, label, num, pct, useAdmin, useAdminAction } from '../kit'

const uptime = (s) => {
  if (!s) return '–'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`
}

function Jobs({ jobTypes }) {
  const act = useAdminAction()
  const [status, setStatus] = useState('')
  const { data } = useAdmin('/monitoring/jobs', { status, limit: 15 })
  return (
    <Panel title="Background jobs" action={
      <span className="flex items-center gap-2">
        <Select aria-label="Job status" className="h-8 text-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>{['queued', 'running', 'completed', 'retrying', 'failed', 'dead_letter'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </Select>
      </span>
    }>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          {jobTypes.map((j) => <Button key={j.key} size="sm" variant="outline" icon={Play} onClick={() => act(`/monitoring/jobs/${j.key}/run`, { success: `${j.label || label(j.key)} started` })}>{j.label || label(j.key)}</Button>)}
        </div>
        <MiniTable rows={(data?.items || []).map((j) => ({ ...j, id: j._id }))} empty="No jobs have run yet" columns={[
          { key: 'jobId', label: 'Job ID', render: (r) => <code className="text-[11px]">{r.jobId || r._id.slice(-8)}</code> },
          { key: 'type', label: 'Type', render: (r) => label(r.type) },
          { key: 'status', label: 'State', render: (r) => <Pill value={r.status} /> },
          { key: 'attempts', label: 'Attempts', render: (r) => `${r.attempts || 0}/${r.maxAttempts || 3}` },
          { key: 'createdAt', label: 'Run at', render: (r) => dt(r.startedAt || r.createdAt) },
          { key: 'discrepancies', label: 'Result', render: (r) => r.error ? <span className="text-danger">{r.error}</span> : r.summary || (r.discrepancies != null ? `${r.discrepancies} discrepancies` : '–') },
          { key: 'owner', label: 'Owner', render: (r) => r.owner || 'System' },
          { key: 'act', label: '', render: (r) => ['failed', 'dead_letter'].includes(r.status) && <Button size="sm" variant="outline" icon={RefreshCw} onClick={() => act(`/monitoring/jobs/${r._id}/retry`, { success: 'Retry started' })}>Retry</Button> },
        ]} />
      </div>
    </Panel>
  )
}

export default function MonitoringPage() {
  const act = useAdminAction()
  const { data, error, mutate } = useAdmin('/monitoring')
  const k = data?.kpis || {}
  const api = data?.api || []
  const last = api[api.length - 1] || {}
  const mail = data?.mail || {}
  const mailTotal = Object.values(mail).reduce((s, n) => s + n, 0)
  return (
    <>
      <PageHeader crumbs={['Platform', 'Monitoring']} title="Platform Monitoring & Background Jobs" sub="Live system health, API performance, job queues, webhooks, email delivery and database status."
        actions={<Button variant="outline" icon={RefreshCw} onClick={() => mutate()}>Refresh</Button>} />
      <Loader data={data} error={error}>
        <KpiGrid>
          <Kpi icon={Activity} tone="success" label="API process uptime" value={uptime(k.uptimeSec)} />
          <Kpi icon={AlertTriangle} tone="danger" label="Supplier 5xx rate (today)" value={pct(last.errorRate || 0, 2)} />
          <Kpi icon={Timer} tone="accent" label="P95 supplier latency" value={last.p95 ? `${num(last.p95)} ms` : '–'} />
          <Kpi icon={Layers} label="Job backlog" value={num(k.backlog)} />
          <Kpi icon={Gauge} tone="warning" label="Failed jobs (24h)" value={num(k.failed24)} />
          <Kpi icon={Database} tone={k.database === 'healthy' ? 'success' : 'danger'} label="Database" value={label(k.database)} sub={data?.db?.ok ? `${data.db.pingMs} ms ping` : 'Unreachable'} />
        </KpiGrid>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Panel title="Service health overview">
            <MiniTable rows={(data?.services || []).map((s) => ({ ...s, id: s.name }))} columns={[
              { key: 'name', label: 'Service' }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> }, { key: 'detail', label: 'Detail', render: (r) => r.detail || '–' },
            ]} />
            <p className="mt-3 text-[11px] text-muted">"Not configured" means the credentials for that service are missing from the central server <code>.env</code>.</p>
          </Panel>
          <Panel title="Supplier API performance" sub="(7 days)">
            <div className="h-56">
              {api.length ? (
                <ResponsiveContainer>
                  <LineChart data={api}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="l" tick={{ fontSize: 11 }} width={44} />
                    <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11 }} width={44} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line yAxisId="l" type="monotone" dataKey="p95" name="P95 latency (ms)" stroke={CHART[0]} strokeWidth={2} dot={false} />
                    <Line yAxisId="r" type="monotone" dataKey="requests" name="Requests" stroke={CHART[1]} strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              ) : <p className="py-10 text-center text-xs text-muted">No supplier API traffic yet</p>}
            </div>
          </Panel>
          <Panel title="Supplier 5xx error rate" sub="(7 days)">
            <div className="h-56">
              {api.length ? (
                <ResponsiveContainer>
                  <BarChart data={api}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} width={36} unit="%" />
                    <Tooltip />
                    <RBar dataKey="errorRate" name="Error rate (%)" fill={CHART[4]} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <p className="py-10 text-center text-xs text-muted">No errors recorded</p>}
            </div>
          </Panel>
        </div>
        <Panel title="Background job queues" sub="(7 days)">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {(data?.queues || []).length ? data.queues.map((q) => (
              <div key={q.queue} className="flex flex-col gap-2 rounded-lg border border-line p-3">
                <span className="text-xs font-semibold text-ink">{label(q.queue)}</span>
                <div className="grid grid-cols-2 gap-1 text-[11px] text-muted">
                  <span>Queued <b className="text-ink">{q.queued || 0}</b></span><span>Running <b className="text-ink">{q.running || 0}</b></span>
                  <span>Done <b className="text-success">{q.completed || 0}</b></span><span>Failed <b className="text-danger">{(q.failed || 0) + (q.dead_letter || 0)}</b></span>
                </div>
              </div>
            )) : <p className="text-xs text-muted">No jobs in the last 7 days</p>}
          </div>
        </Panel>
        <Jobs jobTypes={data?.jobTypes || []} />
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Panel title="Webhook processing" sub="(latest)">
            <MiniTable rows={(data?.webhooks || []).map((w) => ({ ...w, id: w._id }))} empty="No webhooks received" columns={[
              { key: 'providerCode', label: 'Provider' }, { key: 'eventType', label: 'Event', render: (r) => label(r.eventType) },
              { key: 'signatureValid', label: 'Signature', render: (r) => <Pill value={r.signatureValid ? 'valid' : 'invalid'} tone={r.signatureValid ? 'success' : 'danger'} /> },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> }, { key: 'createdAt', label: 'Received', render: (r) => dt(r.createdAt) },
            ]} />
          </Panel>
          <Panel title="Email delivery" sub="(24h)">
            <MiniTable rows={['sent', 'delivered', 'bounced', 'failed', 'queued'].map((s) => ({ id: s, s, n: mail[s] || 0 }))} columns={[
              { key: 's', label: 'Status', render: (r) => <Pill value={r.s} /> }, { key: 'n', label: 'Count', className: 'text-right', render: (r) => num(r.n) },
              { key: 'rate', label: 'Rate', className: 'text-right', render: (r) => (mailTotal ? pct((r.n / mailTotal) * 100) : '–') },
            ]} />
          </Panel>
          <Panel title="MongoDB Atlas health">
            <Detail rows={data?.db?.ok ? [['Status', <Pill key="s" value="healthy" />], ['Ping', `${data.db.pingMs} ms`], ['Storage', `${num(data.db.storageMb)} MB`], ['Data size', `${num(data.db.dataMb)} MB`], ['Collections', data.db.collections], ['Indexes', data.db.indexes], ['Documents', num(data.db.objects)]] : [['Status', <Pill key="s" value="down" />], ['Error', data?.db?.error || '–']]} />
          </Panel>
        </div>
        <Panel title="System alerts" sub="(open)">
          <MiniTable rows={(data?.alerts || []).map((a) => ({ ...a, id: a._id }))} empty="No open alerts" columns={[
            { key: 'severity', label: 'Severity', render: (r) => <Pill value={r.severity} /> }, { key: 'message', label: 'Alert' }, { key: 'service', label: 'Service', render: (r) => r.service || '–' },
            { key: 'createdAt', label: 'Detected', render: (r) => dt(r.createdAt) }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
            { key: 'act', label: '', render: (r) => (
              <Select aria-label="Update alert" className="h-8 text-xs" value="" onChange={(e) => e.target.value && act(`/monitoring/alerts/${r._id}`, { method: 'PATCH', body: { status: e.target.value }, success: 'Alert updated' })}>
                <option value="">Update…</option>{['acknowledged', 'investigating', 'monitoring', 'closed'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
              </Select>
            ) },
          ]} />
        </Panel>
      </Loader>
      <Assurance>Health figures are measured live from the API process, MongoDB and recorded supplier calls. Job runs, retries and alert changes are audited.</Assurance>
    </>
  )
}

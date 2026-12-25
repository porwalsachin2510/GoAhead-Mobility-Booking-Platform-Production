import { useState } from 'react'
import { Bar as RBar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CalendarClock, Download, Gauge, Receipt, ShieldCheck, ShoppingBag, Wallet } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { Button, Input, Select } from '../../components/ui'
import { Assurance, CHART, Donut, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, download, dt, label, money, num, pct, qs, useAdmin, useAdminAction } from '../kit'

const EMPTY = { from: '', to: '', organization: '', type: '', status: '' }

function Library({ filters }) {
  const { notify } = useAuth()
  const act = useAdminAction()
  const { data } = useAdmin('/reports/library')
  const defs = (data?.definitions || []).map((d) => ({ ...d, id: d._id }))
  const available = data?.available || []
  const rows = defs.length ? defs : available.map((k) => ({ id: k, key: k, name: label(k) }))
  const run = async (key) => {
    try {
      await download(`/reports/run/${key}${qs(filters)}`, `${key}.csv`)
      notify({ tone: 'success', title: `${label(key)} generated` })
    } catch (err) { notify({ tone: 'danger', title: 'Report failed', message: err.message }) }
  }
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.4fr_1fr]">
      <Panel title="Reports library">
        <MiniTable rows={rows} empty="No reports available" columns={[
          { key: 'name', label: 'Report', render: (r) => <span className="flex flex-col"><span className="font-medium text-ink">{r.name}</span><span className="text-[11px] text-muted">{r.description || ''}</span></span> },
          { key: 'lastGeneratedAt', label: 'Last generated', render: (r) => dt(r.lastGeneratedAt) },
          { key: 'schedule', label: 'Schedule', render: (r) => r._id ? (
            <Button size="sm" variant={r.scheduleEnabled ? 'subtle' : 'outline'} icon={CalendarClock} onClick={() => act(`/reports/library/${r._id}`, { method: 'PATCH', body: { scheduleEnabled: !r.scheduleEnabled }, success: r.scheduleEnabled ? 'Schedule paused' : 'Schedule enabled' })}>
              {r.scheduleEnabled ? r.schedule || 'Scheduled' : 'Off'}
            </Button>
          ) : '–' },
          { key: 'run', label: '', render: (r) => available.includes(r.key) && <Button size="sm" icon={Download} onClick={() => run(r.key)}>CSV</Button> },
        ]} />
      </Panel>
      <Panel title="Recent report generation">
        <MiniTable rows={(data?.runs || []).map((r) => ({ ...r, id: r._id }))} empty="No reports generated yet" columns={[
          { key: 'reportName', label: 'Report' }, { key: 'createdAt', label: 'Requested', render: (r) => dt(r.createdAt) }, { key: 'requestedBy', label: 'By' },
          { key: 'rows', label: 'Rows', render: (r) => num(r.rows) }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
        ]} />
      </Panel>
    </div>
  )
}

export default function ReportsPage() {
  const [draft, setDraft] = useState(EMPTY)
  const [f, setF] = useState(EMPTY)
  const { data: me } = useAdmin('/me')
  const { data, error } = useAdmin('/reports/analytics', f)
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value })
  const k = data?.kpis || {}
  const pol = data?.policy || {}
  return (
    <>
      <PageHeader crumbs={['Reports', 'Corporate Analytics']} title="Corporate Reports & Analytics" sub="Travel spend, booking activity, policy compliance and supplier performance across organisations." />
      <Filters onReset={() => { setDraft(EMPTY); setF(EMPTY) }}>
        <FilterField label="From"><Input type="date" value={draft.from} onChange={set('from')} /></FilterField>
        <FilterField label="To"><Input type="date" value={draft.to} onChange={set('to')} /></FilterField>
        <FilterField label="Organisation"><Select value={draft.organization} onChange={set('organization')}><option value="">All</option>{(me?.organisations || []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></FilterField>
        <FilterField label="Vertical"><Select value={draft.type} onChange={set('type')}><option value="">All</option>{['flight', 'hotel', 'ground'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select></FilterField>
        <FilterField label="Booking status"><Select value={draft.status} onChange={set('status')}><option value="">All live</option>{['confirmed', 'ticketed', 'awaiting_approval', 'cancelled', 'completed'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select></FilterField>
        <Button size="sm" onClick={() => setF(draft)}>Apply filters</Button>
      </Filters>
      <Loader data={data} error={error}>
        <KpiGrid>
          <Kpi icon={Wallet} label="Total travel spend" value={money(k.spend)} />
          <Kpi icon={ShoppingBag} tone="success" label="Total bookings" value={num(k.bookings)} />
          <Kpi icon={Gauge} tone="accent" label="Average booking value" value={money(k.average)} />
          <Kpi icon={ShieldCheck} tone="warning" label="Policy compliance" value={k.compliance == null ? '–' : pct(k.compliance)} />
          <Kpi icon={Receipt} tone="danger" label="Refunds pending" value={money(k.refundsPending)} />
        </KpiGrid>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Panel title="Travel spend trend" sub="(monthly)" className="xl:col-span-2">
            <div className="h-64">
              {data?.trend?.length ? (
                <ResponsiveContainer>
                  <LineChart data={data.trend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={60} />
                    <Tooltip formatter={(v) => money(v)} /><Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="flight" name="Flight" stroke={CHART[0]} strokeWidth={2} />
                    <Line type="monotone" dataKey="hotel" name="Hotel" stroke={CHART[1]} strokeWidth={2} />
                    <Line type="monotone" dataKey="ground" name="Ground transport" stroke={CHART[2]} strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              ) : <p className="py-12 text-center text-xs text-muted">No bookings in this range</p>}
            </div>
          </Panel>
          <Panel title="Bookings by vertical">
            <Donut center={num(k.bookings)} sub="Bookings" data={(data?.byVertical || []).map((v) => ({ name: label(v.vertical), value: v.count }))} />
          </Panel>
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Panel title="Organisation-wise spend" className="xl:col-span-2">
            <MiniTable rows={(data?.byOrganisation || []).map((o) => ({ ...o, id: o.organisation }))} empty="No data" columns={[
              { key: 'organisation', label: 'Organisation' }, { key: 'bookings', label: 'Bookings', className: 'text-right', render: (r) => num(r.bookings) },
              { key: 'spend', label: 'Total spend', className: 'text-right', render: (r) => money(r.spend) }, { key: 'average', label: 'Avg value', className: 'text-right', render: (r) => money(r.average) },
              { key: 'exceptions', label: 'Policy exceptions', className: 'text-right' },
            ]} />
          </Panel>
          <Panel title="Policy compliance overview">
            <Donut center={pol.total ? pct((pol.in / pol.total) * 100) : '–'} sub="In policy" data={[{ name: 'In policy', value: pol.in || 0 }, { name: 'Approval required', value: pol.approval || 0 }, { name: 'Out of policy', value: pol.out || 0 }]} />
          </Panel>
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Panel title="Spend by department" sub="(top 6)">
            <div className="h-60">
              {data?.byDepartment?.length ? (
                <ResponsiveContainer>
                  <BarChart data={data.byDepartment} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="department" tick={{ fontSize: 11 }} width={100} />
                    <Tooltip formatter={(v) => money(v)} />
                    <RBar dataKey="spend" fill={CHART[0]} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <p className="py-12 text-center text-xs text-muted">No department spend recorded</p>}
            </div>
          </Panel>
          <Panel title="Supplier performance">
            <MiniTable rows={(data?.suppliers || []).map((s) => ({ ...s, id: s.provider }))} empty="No supplier bookings" columns={[
              { key: 'provider', label: 'Supplier' }, { key: 'bookings', label: 'Bookings', className: 'text-right' },
              { key: 'confirmationRate', label: 'Confirmation', className: 'text-right', render: (r) => pct(r.confirmationRate) },
              { key: 'avgMs', label: 'Avg response', className: 'text-right', render: (r) => (r.avgMs ? `${num(r.avgMs)} ms` : '–') },
              { key: 'cancellationRate', label: 'Cancellation', className: 'text-right', render: (r) => pct(r.cancellationRate) },
              { key: 'sla', label: 'API success', className: 'text-right', render: (r) => (r.sla == null ? '–' : <Pill value={pct(r.sla)} tone={r.sla >= 95 ? 'success' : r.sla >= 85 ? 'warning' : 'danger'} />) },
            ]} />
          </Panel>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Panel title="Invoice ageing" sub="(outstanding)">
            <MiniTable rows={(data?.ageing || []).map((a) => ({ ...a, id: a.bucket }))} empty="No outstanding invoices" columns={[
              { key: 'bucket', label: 'Bucket' }, { key: 'invoices', label: 'Invoices', className: 'text-right' }, { key: 'amount', label: 'Amount', className: 'text-right', render: (r) => money(r.amount) },
            ]} />
          </Panel>
          <Panel title="Refunds & credit">
            <MiniTable rows={(data?.refunds || []).map((r) => ({ ...r, id: r.status }))} empty="No refunds" columns={[
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> }, { key: 'requested', label: 'Requested', className: 'text-right', render: (r) => money(r.requested) }, { key: 'processed', label: 'Processed', className: 'text-right', render: (r) => money(r.processed) },
            ]} />
          </Panel>
          <Panel title="Reconciliation variance">
            <MiniTable rows={(data?.reconciliation || []).map((r) => ({ ...r, id: r.type }))} empty="No open exceptions" columns={[
              { key: 'type', label: 'Type', render: (r) => label(r.type) }, { key: 'count', label: 'Exceptions', className: 'text-right' }, { key: 'variance', label: 'Variance', className: 'text-right', render: (r) => money(r.variance) },
            ]} />
          </Panel>
        </div>
      </Loader>
      <Library filters={f} />
      <Assurance>Reports are calculated live from bookings, invoices and supplier logs. Every generated report is recorded and audited, and exports respect the selected filters.</Assurance>
    </>
  )
}

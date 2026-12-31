import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { AlarmClock, AlertTriangle, Car, CircleHelp, Clock, FileClock, Hourglass, XCircle } from 'lucide-react'
import { Button, Field, Input, Modal, Select, Tabs } from '../../components/ui'
import { Assurance, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, dt, label, money, num, useAdmin, useAdminAction, useReason } from '../kit'

const DISPATCH_FLOW = ['unassigned', 'assigned', 'driver_accepted', 'en_route', 'arrived', 'in_trip', 'completed']

function DispatchModal({ booking, onClose }) {
  const act = useAdminAction()
  const next = DISPATCH_FLOW[Math.min(DISPATCH_FLOW.length - 1, DISPATCH_FLOW.indexOf(booking.dispatchStatus || 'unassigned') + 1)]
  const [f, setF] = useState({ status: next, driverName: booking.driverName || '', vehicle: booking.vehicle || '' })
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await act(`/bookings/${booking.id}/dispatch`, { body: { status: f.status, driverName: f.driverName || undefined, vehicle: f.vehicle || undefined }, success: `Dispatch ${label(f.status)}` })
      onClose()
    } catch { /* toast */ } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Dispatch ${booking.reference}`} footer={<><Button variant="subtle" onClick={onClose}>Cancel</Button><Button type="submit" form="dispatch" loading={busy}>Update dispatch</Button></>}>
      <form id="dispatch" onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Dispatch status" required className="sm:col-span-2">
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{[...DISPATCH_FLOW, 'cancelled'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
        </Field>
        <Field label="Driver name"><Input value={f.driverName} onChange={(e) => setF({ ...f, driverName: e.target.value })} placeholder="e.g. Ramesh Kumar" maxLength={80} /></Field>
        <Field label="Vehicle"><Input value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })} placeholder="e.g. Sedan – MH01AB1234" maxLength={80} /></Field>
      </form>
    </Modal>
  )
}

const base = [
  { key: 'reference', label: 'Reference', render: (r) => <span className="font-medium text-primary">{r.reference}</span> },
  { key: 'type', label: 'Type', render: (r) => label(r.type) },
  { key: 'organisation', label: 'Organisation' },
  { key: 'traveller', label: 'Traveller' },
  { key: 'route', label: 'Itinerary', render: (r) => r.route || '–' },
]

export default function OperationsPage() {
  const { me } = useOutletContext()
  const [org, setOrg] = useState('all')
  const [tab, setTab] = useState('dispatch')
  const [dispatching, setDispatching] = useState(null)
  const { data, error } = useAdmin('/operations', { organization: org })
  const act = useAdminAction()
  const [askReason, modal] = useReason()

  const actions = {
    dispatch: (r) => <Button size="sm" onClick={() => setDispatching(r)}>Dispatch</Button>,
    unknown: (r) => <Button size="sm" variant="subtle" onClick={() => act(`/bookings/${r.id}/reconcile`, { success: 'Reconciliation run' })}>Reconcile</Button>,
    pending: (r) => <Button size="sm" variant="subtle" onClick={() => act(`/bookings/${r.id}/reconcile`, { success: 'Supplier status checked' })}>Check supplier</Button>,
    approvals: (r) => <Button size="sm" onClick={() => askReason({ title: `Approve ${r.reference}`, confirmLabel: 'Approve & book', description: 'Overrides the corporate approval chain and sends the booking to the supplier.', onConfirm: (reason) => act(`/bookings/${r.id}/approve`, { body: { reason }, success: 'Approved and sent to supplier' }) })}>Approve</Button>,
    deadlines: (r) => <Button size="sm" variant="danger" onClick={() => askReason({ title: `Cancel ${r.reference}`, danger: true, confirmLabel: 'Cancel booking', onConfirm: (reason) => act(`/bookings/${r.id}/cancel`, { body: { reason }, success: 'Cancellation requested' }) })}>Cancel</Button>,
    failed: (r) => <Button size="sm" variant="danger" onClick={() => askReason({ title: `Close ${r.reference}`, danger: true, confirmLabel: 'Cancel booking', onConfirm: (reason) => act(`/bookings/${r.id}/cancel`, { body: { reason }, success: 'Booking closed' }) })}>Close</Button>,
  }
  const extra = {
    dispatch: [{ key: 'startDate', label: 'Pickup', render: (r) => dt(r.startDate) }, { key: 'dispatchStatus', label: 'Dispatch', render: (r) => <Pill value={r.dispatchStatus || 'unassigned'} /> }, { key: 'driverName', label: 'Driver / vehicle', render: (r) => [r.driverName, r.vehicle].filter(Boolean).join(' · ') || '–' }],
    deadlines: [{ key: 'ticketingDeadline', label: 'Deadline', render: (r) => <span className="font-medium text-danger">{dt(r.ticketingDeadline)}</span> }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> }],
  }
  const tabs = [
    { value: 'dispatch', label: 'Ground dispatch', n: data?.kpis.dispatch },
    { value: 'unknown', label: 'Unknown outcomes', n: data?.kpis.unknown },
    { value: 'pending', label: 'Awaiting supplier', n: data?.kpis.pending },
    { value: 'approvals', label: 'Awaiting approval', n: data?.kpis.approvals },
    { value: 'deadlines', label: 'Ticketing < 24h', n: data?.kpis.deadlines },
    { value: 'failed', label: 'Failed', n: data?.kpis.failed },
  ]

  return (
    <div className="flex flex-col gap-5">
      <PageHeader crumbs={['Operations']} title="Operations control centre" sub="Live exception queues, ground transport dispatch, approvals and ticketing deadlines across every organisation." />
      <KpiGrid cols={6}>
        <Kpi icon={Car} label="Open dispatches" value={num(data?.kpis.dispatch)} sub="ground transport" />
        <Kpi icon={CircleHelp} tone="danger" label="Unknown outcomes" value={num(data?.kpis.unknown)} sub="need reconciliation" />
        <Kpi icon={Hourglass} tone="warning" label="Awaiting supplier" value={num(data?.kpis.pending)} sub="booking pending" />
        <Kpi icon={Clock} tone="accent" label="Awaiting approval" value={num(data?.kpis.approvals)} sub="corporate approvers" />
        <Kpi icon={AlarmClock} tone="danger" label="Ticketing deadlines" value={num(data?.kpis.deadlines)} sub="next 24 hours" />
        <Kpi icon={XCircle} tone="danger" label="Failed bookings" value={num(data?.kpis.failed)} sub="need follow-up" />
      </KpiGrid>
      <Filters>
        <FilterField label="Organisation">
          <Select value={org} onChange={(e) => setOrg(e.target.value)}>
            <option value="all">All organisations</option>
            {me.organisations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </FilterField>
      </Filters>
      <Loader data={data} error={error}>
        {data && (
          <>
            <Panel title="Work queues">
              <Tabs value={tab} onChange={setTab} tabs={tabs.map((t) => ({ value: t.value, label: `${t.label} (${num(t.n)})` }))} />
              <div className="mt-3">
                <MiniTable
                  rows={data.queues[tab]}
                  empty="Nothing in this queue. All clear."
                  columns={[
                    ...base,
                    ...(extra[tab] || [{ key: 'status', label: 'Status', render: (r) => <Pill value={r.outcome === 'unknown' ? 'unknown' : r.status} /> }, { key: 'createdAt', label: 'Created', render: (r) => dt(r.createdAt) }]),
                    { key: 'amount', label: 'Amount', render: (r) => money(r.amount, r.currency) },
                    { key: 'act', label: '', render: actions[tab] },
                  ]}
                />
              </div>
            </Panel>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
              <Panel title="Trips starting in next 48 hours" className="xl:col-span-2">
                <MiniTable rows={data.upcoming} empty="No trips in the next 48 hours." columns={[...base, { key: 'startDate', label: 'Starts', render: (r) => dt(r.startDate) }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> }]} />
              </Panel>
              <Panel title="Pending change requests">
                <ul className="flex flex-col gap-2 text-xs">
                  {data.changeRequests.length ? data.changeRequests.map((c) => (
                    <li key={c.id} className="flex items-start gap-2 border-b border-line pb-2 last:border-0">
                      <FileClock className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
                      <span className="flex flex-col"><span className="font-medium text-ink">{c.summary || `${label(c.requestType)} – ${c.name}`}</span><span className="text-muted">{label(c.type)} · {c.by || 'Corporate admin'} · {dt(c.at)}</span></span>
                    </li>
                  )) : <li className="py-4 text-center text-muted">No pending change requests.</li>}
                </ul>
              </Panel>
            </div>
            <Panel title="Open support cases">
              <MiniTable rows={data.cases} empty="No open support cases." columns={[{ key: 'reference', label: 'Case' }, { key: 'subject', label: 'Subject', render: (r) => r.subject || '–' }, { key: 'priority', label: 'Priority', render: (r) => <Pill value={r.priority} /> }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> }, { key: 'at', label: 'Opened', render: (r) => dt(r.at) }]} />
            </Panel>
          </>
        )}
      </Loader>
      <p className="flex items-start gap-2 text-xs leading-relaxed text-muted"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />Never blindly retry an unknown booking outcome. Reconcile with the supplier first. Approve and cancel overrides require a reason and are written to the audit log.</p>
      <Assurance>All operational actions are permission-checked on the server and recorded in the tamper-evident audit log.</Assurance>
      {dispatching && <DispatchModal booking={dispatching} onClose={() => setDispatching(null)} />}
      {modal}
    </div>
  )
}

import { useState } from 'react'
import { AlertTriangle, ClipboardList, Download, Hourglass, XCircle } from 'lucide-react'
import { Button, Input, Pagination, Select } from '../../components/ui'
import { Assurance, Detail, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, d, download, dt, label, money, qs, useAdmin, useAdminAction, useReason } from '../kit'

const STATUSES = ['awaiting_approval', 'booking_pending', 'confirmed', 'supplier_confirmed', 'ticketed', 'completed', 'cancelled', 'failed']
const EMPTY = { q: '', type: '', status: '', attention: '' }

function BookingDetail({ id }) {
  const { data, error } = useAdmin(`/bookings/${id}`)
  const act = useAdminAction()
  const [ask, modal] = useReason()
  const b = data?.booking
  return (
    <Panel title="Selected booking" className="xl:sticky xl:top-4">
      <Loader data={data} error={error}>
        {b && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold text-ink">{b.reference}</span>
              <Pill value={b.status} />
              <Pill value={b.policyStatus} />
              {b.outcome === 'unknown' && <Pill tone="danger">Unknown outcome</Pill>}
            </div>
            <Detail
              rows={[
                ['Organisation', b.organisation],
                ['Traveller', b.traveller],
                ['Product', label(b.type)],
                [b.type === 'hotel' ? 'Hotel' : 'Route', b.hotelName || `${b.origin || '–'} → ${b.destination || '–'}`],
                ['Dates', `${d(b.startDate)}${b.endDate ? ` – ${d(b.endDate)}` : ''}`],
                ['Amount', money(b.amount, b.currency)],
                ['Supplier', `${b.supplier || b.providerCode || '–'}${b.providerRef ? ` · ${b.providerRef}` : ''}`],
                b.pnr && ['PNR', b.pnr],
                b.ticketingDeadline && ['Ticketing deadline', dt(b.ticketingDeadline)],
                b.type === 'ground' && ['Dispatch', `${label(b.dispatchStatus)}${b.driverName ? ` · ${b.driverName}` : ''}`],
                ['Booked by', b.bookedByName],
                b.purpose && ['Purpose', b.purpose],
              ]}
            />
            <div className="flex flex-wrap gap-2">
              {b.status === 'awaiting_approval' && (
                <Button size="sm" onClick={() => ask({ title: 'Approve booking (platform override)', description: 'This bypasses the organisation approver and is recorded as a privileged action.', confirmLabel: 'Approve & send to supplier', onConfirm: (reason) => act(`/bookings/${id}/approve`, { body: { reason }, success: 'Booking approved' }) })}>
                  Approve override
                </Button>
              )}
              {(b.outcome === 'unknown' || b.status === 'booking_pending') && (
                <Button size="sm" variant="outline" onClick={() => act(`/bookings/${id}/reconcile`, { success: 'Reconciliation completed' })}>
                  Reconcile with supplier
                </Button>
              )}
              {!['cancelled', 'completed'].includes(b.status) && (
                <Button size="sm" variant="danger" onClick={() => ask({ title: 'Cancel booking', danger: true, description: 'Supplier cancellation rules and penalties apply.', confirmLabel: 'Cancel booking', onConfirm: (reason) => act(`/bookings/${id}/cancel`, { body: { reason }, success: 'Cancellation requested' }) })}>
                  Cancel
                </Button>
              )}
              {b.type === 'ground' && !['completed', 'cancelled'].includes(b.status) && (
                <Select
                  aria-label="Update dispatch status"
                  className="h-8 w-auto text-xs"
                  value=""
                  onChange={(e) => e.target.value && act(`/bookings/${id}/dispatch`, { body: { status: e.target.value }, success: 'Dispatch updated' })}
                >
                  <option value="">Update dispatch…</option>
                  {['assigned', 'driver_accepted', 'en_route', 'arrived', 'in_trip', 'completed'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
                </Select>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-ink">Activity timeline</h3>
              <ol className="flex flex-col gap-2 border-l border-line pl-3">
                {[...(b.events || [])].reverse().map((e, i) => (
                  <li key={i} className="flex flex-col text-xs">
                    <span className="font-medium text-ink">{label(e.type)}</span>
                    <span className="text-muted">{e.message}</span>
                    <span className="text-[11px] text-muted">{dt(e.at || e.createdAt)} · {e.actor || 'System'}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </Loader>
      {modal}
    </Panel>
  )
}

export default function BookingsPage() {
  const [draft, setDraft] = useState(EMPTY)
  const [applied, setApplied] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState(null)
  const params = Object.fromEntries(Object.entries({ ...applied, page, limit: 15 }).filter(([, v]) => v !== ''))
  const { data, error } = useAdmin('/bookings', params)
  const { data: attention } = useAdmin('/bookings', { attention: 'true', limit: 1 })
  const { data: approvals } = useAdmin('/bookings', { status: 'awaiting_approval', limit: 1 })
  const { data: failed } = useAdmin('/bookings', { status: 'failed', limit: 1 })
  const selected = sel || data?.items?.[0]?.id

  return (
    <>
      <PageHeader
        crumbs={['Bookings']}
        title="Booking Management"
        sub="All flight, hotel and ground bookings across organisations, with supplier state, policy result and reconciliation."
        actions={<Button variant="subtle" icon={Download} onClick={() => download(`/bookings/export${qs(Object.fromEntries(Object.entries(applied).filter(([, v]) => v)))}`, 'bookings.csv')}>Export</Button>}
      />
      <KpiGrid cols={4}>
        <Kpi icon={ClipboardList} label="Total bookings" value={data?.total ?? '–'} sub="matching current filters" />
        <Kpi icon={AlertTriangle} tone="warning" label="Requiring attention" value={attention?.total ?? '–'} sub="pending, failed or unknown" />
        <Kpi icon={Hourglass} tone="accent" label="Awaiting approval" value={approvals?.total ?? '–'} sub="policy approvals" />
        <Kpi icon={XCircle} tone="danger" label="Failed" value={failed?.total ?? '–'} sub="supplier rejected" />
      </KpiGrid>
      <Filters onReset={() => { setDraft(EMPTY); setApplied(EMPTY); setPage(1) }}>
        <FilterField label="Search"><Input value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} placeholder="Reference, PNR, supplier ref…" /></FilterField>
        <FilterField label="Product">
          <Select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
            <option value="">All</option>
            {['flight', 'hotel', 'ground'].map((t) => <option key={t} value={t}>{label(t)}</option>)}
          </Select>
        </FilterField>
        <FilterField label="Status">
          <Select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </Select>
        </FilterField>
        <FilterField label="Attention">
          <Select value={draft.attention} onChange={(e) => setDraft({ ...draft, attention: e.target.value })}>
            <option value="">All bookings</option>
            <option value="true">Requires attention</option>
          </Select>
        </FilterField>
        <Button size="sm" onClick={() => { setApplied(draft); setPage(1); setSel(null) }}>Apply filters</Button>
      </Filters>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_400px]">
        <Panel title="Bookings" sub={data ? `(${data.total})` : ''}>
          <Loader data={data} error={error}>
            <MiniTable
              rows={data?.items}
              selected={selected}
              onRowClick={(r) => setSel(r.id)}
              empty="No bookings match these filters"
              columns={[
                { key: 'reference', label: 'Reference', render: (r) => <span className="font-medium text-primary">{r.reference}</span> },
                { key: 'type', label: 'Product', render: (r) => label(r.type) },
                { key: 'organisation', label: 'Organisation' },
                { key: 'traveller', label: 'Traveller' },
                { key: 'route', label: 'Route / Hotel', render: (r) => r.hotelName || `${r.origin || '–'} → ${r.destination || '–'}` },
                { key: 'startDate', label: 'Travel', render: (r) => d(r.startDate) },
                { key: 'status', label: 'Status', render: (r) => <Pill value={r.outcome === 'unknown' ? 'unknown' : r.status} /> },
                { key: 'policyStatus', label: 'Policy', render: (r) => <Pill value={r.policyStatus} /> },
                { key: 'amount', label: 'Amount', className: 'text-right', render: (r) => money(r.amount, r.currency) },
              ]}
            />
            {data && <div className="mt-3"><Pagination page={data.page} total={data.total} limit={data.limit} onChange={setPage} label="bookings" /></div>}
          </Loader>
        </Panel>
        {selected && <BookingDetail key={selected} id={selected} />}
      </div>
      <Assurance>Booking and payment states remain separate. Unknown outcomes are reconciled against supplier records before any retry. All overrides are audited.</Assurance>
    </>
  )
}

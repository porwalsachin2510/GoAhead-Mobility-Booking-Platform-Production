import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import useSWR from 'swr'
import { CalendarClock, CheckCircle2, ClipboardList, Download, Hourglass, Plus, XCircle } from 'lucide-react'
import { qs } from '../../lib/api'
import { fmtDate, fmtDateTime } from '../../lib/format'
import { money, SERVICE_LABELS, REFUND_STATUS } from '../../lib/booking'
import { Badge, Button, Card, Field, Input, KeyValue, Pagination, Select, Table, Tabs } from '../../components/ui'
import { Kpi } from '../../components/governance'
import { PageHeader, Loading, useOptions } from '../../components/panels'
import { exportRows } from '../../components/insights'
import { BookingStatusBadge, PolicyBadge, SERVICE_ICON } from '../../components/booking'

const TABS = [
  ['all', 'All Bookings'],
  ['flight', 'Flights'],
  ['hotel', 'Hotels'],
  ['ground', 'Ground Transport'],
  ['pending', 'Pending Approval'],
  ['upcoming', 'Upcoming'],
  ['past', 'Past'],
  ['cancelled', 'Cancelled'],
]
const EMPTY = { q: '', department: '', status: '', policy: '', from: '', to: '' }

function routeOf(b) {
  if (b.type === 'flight') return `${b.origin} → ${b.destination}`
  if (b.type === 'hotel') return b.hotelName || b.destination
  return `${b.origin || ''} → ${b.destination || ''}`
}

export default function BookingsPage() {
  const navigate = useNavigate()
  const { departments } = useOptions()
  const [tab, setTab] = useState('all')
  const [page, setPage] = useState(1)
  const [draft, setDraft] = useState(EMPTY)
  const [filters, setFilters] = useState(EMPTY)
  const [selected, setSelected] = useState(null)
  const { data, isLoading } = useSWR(`/bookings${qs({ tab, page, limit: 10, ...filters })}`)
  const { data: detail } = useSWR(selected ? `/bookings/${selected}` : null)
  const stats = data?.stats || {}
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }))

  const columns = [
    { key: 'reference', label: 'Booking Ref.', render: (b) => <span className="font-semibold text-primary">{b.reference}</span> },
    {
      key: 'traveller',
      label: 'Traveller',
      render: (b) => (
        <div className="flex flex-col">
          <span className="font-medium text-ink">{b.traveller?.name || '–'}</span>
          <span className="text-xs text-muted">{b.traveller?.code}</span>
        </div>
      ),
    },
    {
      key: 'type',
      label: 'Module',
      render: (b) => {
        const Icon = SERVICE_ICON[b.type]
        return (
          <span className="flex items-center gap-1.5 text-ink">
            {Icon && <Icon className="size-4 text-primary" aria-hidden />}
            {SERVICE_LABELS[b.type]}
          </span>
        )
      },
    },
    {
      key: 'route',
      label: 'Route / Property',
      render: (b) => (
        <div className="flex flex-col">
          <span className="text-ink">{routeOf(b)}</span>
          <span className="text-xs text-muted">{b.flightNumber || b.vehicleClass || ''}</span>
        </div>
      ),
    },
    { key: 'dates', label: 'Travel Dates', render: (b) => <span className="whitespace-nowrap text-ink">{fmtDate(b.startDate)}</span> },
    {
      key: 'dept',
      label: 'Dept / Cost Centre',
      render: (b) => (
        <div className="flex flex-col">
          <span className="text-ink">{b.department || '–'}</span>
          <span className="text-xs text-muted">{b.costCentre}</span>
        </div>
      ),
    },
    { key: 'amount', label: 'Amount', className: 'text-right', render: (b) => <span className="font-semibold text-ink">{money(b.amount, b.currency)}</span> },
    { key: 'policy', label: 'Policy', render: (b) => <PolicyBadge status={b.policyStatus} /> },
    { key: 'status', label: 'Booking Status', render: (b) => <BookingStatusBadge status={b.status} /> },
    { key: 'refund', label: 'Refund', render: (b) => (b.refund ? <BookingStatusBadge status={b.refund} map={REFUND_STATUS} /> : <span className="text-xs text-muted">–</span>) },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Corporate Booking Dashboard & Booking Management"
        sub="View, manage and track all corporate travel bookings across flights, hotels and ground transport."
        actions={
          <>
            <Button variant="subtle" icon={Download} onClick={() => exportRows('bookings', columns.slice(0, 7).map((c) => ({ key: c.key, label: c.label })), (data?.items || []).map((b) => ({ ...b, traveller: b.traveller?.name, type: SERVICE_LABELS[b.type], route: routeOf(b), dates: fmtDate(b.startDate), dept: b.department })))}>
              Export Report
            </Button>
            <Button icon={Plus} onClick={() => navigate('/bookings/new')}>
              Create Booking
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Kpi icon={ClipboardList} label="Total Bookings" value={stats.total ?? '–'} sub={`${stats.byType?.flight || 0} flights · ${stats.byType?.hotel || 0} hotels`} />
        <Kpi icon={CalendarClock} tone="success" label="Upcoming Trips" value={stats.upcoming ?? '–'} sub="Next 30 days" />
        <Kpi icon={Hourglass} tone="warning" label="Pending Approval" value={stats.pending ?? '–'} sub="Approval required" subTone="warning" />
        <Kpi icon={CheckCircle2} tone="info" label="Confirmed" value={stats.confirmed ?? '–'} sub={stats.total ? `${Math.round(((stats.confirmed || 0) / stats.total) * 100)}% of total` : ''} />
        <Kpi icon={XCircle} tone="danger" label="Cancelled / Rejected" value={stats.cancelled ?? '–'} sub={stats.total ? `${Math.round(((stats.cancelled || 0) / stats.total) * 100)}% of total` : ''} />
      </div>

      <Card>
        <Tabs
          className="px-3"
          value={tab}
          onChange={(v) => {
            setTab(v)
            setPage(1)
            setSelected(null)
          }}
          tabs={TABS.map(([value, label]) => ({ value, label: value === 'pending' && stats.pending ? `${label} (${stats.pending})` : label }))}
        />
        <form
          className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-6"
          onSubmit={(e) => {
            e.preventDefault()
            setFilters(draft)
            setPage(1)
          }}
        >
          <Field label="Search" htmlFor="bq" className="lg:col-span-2">
            <Input id="bq" placeholder="Booking ref, traveller, PNR, city" value={draft.q} onChange={set('q')} />
          </Field>
          <Field label="Department" htmlFor="bd">
            <Select id="bd" value={draft.department} onChange={set('department')}>
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Policy" htmlFor="bp">
            <Select id="bp" value={draft.policy} onChange={set('policy')}>
              <option value="">All</option>
              <option value="within_policy">Within policy</option>
              <option value="out_of_policy">Out of policy</option>
            </Select>
          </Field>
          <Field label="From" htmlFor="bf">
            <Input id="bf" type="date" value={draft.from} onChange={set('from')} />
          </Field>
          <Field label="To" htmlFor="bt">
            <Input id="bt" type="date" value={draft.to} onChange={set('to')} />
          </Field>
          <div className="flex items-end gap-2 lg:col-span-6">
            <Button type="submit">Apply Filters</Button>
            <Button
              variant="subtle"
              onClick={() => {
                setDraft(EMPTY)
                setFilters(EMPTY)
                setPage(1)
              }}
            >
              Clear All
            </Button>
          </div>
        </form>
        {isLoading ? (
          <Loading />
        ) : (
          <>
            <Table columns={columns} rows={data?.items || []} rowKey={(b) => b.id} selectedKey={selected} onRowClick={(b) => setSelected(b.id)} empty="No bookings match these filters" />
            <Pagination page={page} total={data?.total || 0} limit={10} onChange={setPage} label="bookings" />
          </>
        )}
      </Card>

      {selected && detail && <SelectedBooking data={detail} onClose={() => setSelected(null)} />}

      <p className="rounded-lg border border-line bg-primary-soft/50 px-4 py-3 text-xs leading-relaxed text-ink">
        Booking, payment, invoice and refund statuses are independent. A confirmed booking does not imply payment or invoicing.
      </p>
    </div>
  )
}

function SelectedBooking({ data, onClose }) {
  const b = data.booking
  const a = data.approval
  return (
    <Card className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-ink">Selected Booking: {b.reference}</h2>
          <BookingStatusBadge status={b.status} />
          <PolicyBadge status={b.policyStatus} />
        </div>
        <div className="flex gap-2">
          <Button variant="subtle" size="sm" onClick={onClose}>
            Close
          </Button>
          <Link to={`/bookings/${b.id}`} className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-semibold text-card hover:bg-primary-dark">
            View Full Details
          </Link>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KeyValue label="Traveller" value={b.traveller?.name} />
        <KeyValue label="Requested by" value={b.bookedByName} />
        <KeyValue label="Itinerary" value={routeOf(b)} />
        <KeyValue label="Travel date" value={fmtDateTime(b.startDate)} />
        <KeyValue label="Amount" value={money(b.amount, b.currency)} />
        <KeyValue label="Supplier" value={b.supplier} />
        <KeyValue label="PNR / Supplier ref" value={b.pnr || b.providerRef} />
        <KeyValue label="Purpose" value={b.purpose} />
      </dl>
      {a && (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <h3 className="text-sm font-semibold text-ink">Approval Chain · {a.reference}</h3>
          <ol className="flex flex-col gap-2">
            {a.steps.map((s, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
                <span className="text-ink">
                  <span className="font-semibold">{s.delegateName || s.approverName}</span> <span className="text-muted">· {s.role}</span>
                </span>
                <Badge tone={s.status === 'approved' ? 'success' : s.status === 'rejected' ? 'danger' : s.status === 'pending' ? 'warning' : 'neutral'}>{s.status}</Badge>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  )
}

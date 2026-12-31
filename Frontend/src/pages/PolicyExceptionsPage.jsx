import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useSWR from 'swr'
import { AlertOctagon, CheckCircle2, Hourglass, ShieldAlert } from 'lucide-react'
import { qs } from '../lib/api'
import { fmtDate, fmtDateTime } from '../lib/format'
import { money, SERVICE_LABELS } from '../lib/booking'
import { Badge, Button, Card, Field, Input, Pagination, Select, Table, Tabs } from '../components/ui'
import { Kpi, PriorityBadge } from '../components/governance'
import { Loading, PageHeader, useOptions } from '../components/panels'
import { SERVICE_ICON } from '../components/booking'

const TABS = [
  ['open', 'Open Exceptions', { status: 'pending' }],
  ['urgent', 'Urgent', { status: 'pending', priority: 'high' }],
  ['overdue', 'Past SLA', { status: 'overdue' }],
  ['resolved', 'Resolved', { tab: 'history' }],
]
const EMPTY = { type: '', department: '', q: '', from: '', to: '' }
const count = (params) => `/approvals${qs({ policy: 'out_of_policy', limit: 1, ...params })}`

export default function PolicyExceptionsPage() {
  const navigate = useNavigate()
  const { departments } = useOptions()
  const [tab, setTab] = useState('open')
  const [page, setPage] = useState(1)
  const [draft, setDraft] = useState(EMPTY)
  const [filters, setFilters] = useState(EMPTY)
  const tabParams = TABS.find((t) => t[0] === tab)[2]
  const { data, isLoading } = useSWR(`/approvals${qs({ policy: 'out_of_policy', page, limit: 10, ...tabParams, ...filters })}`)
  const { data: open } = useSWR(count({ status: 'pending' }))
  const { data: urgent } = useSWR(count({ status: 'pending', priority: 'high' }))
  const { data: overdue } = useSWR(count({ status: 'overdue' }))
  const { data: resolved } = useSWR(count({ tab: 'history' }))
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }))

  const columns = [
    { key: 'reference', label: 'Request ID', render: (a) => <span className="font-semibold text-primary">{a.reference}</span> },
    {
      key: 'traveller',
      label: 'Traveller',
      render: (a) => (
        <div className="flex flex-col">
          <span className="font-medium text-ink">{a.traveller?.name || '–'}</span>
          <span className="text-xs text-muted">{a.traveller?.designation}</span>
        </div>
      ),
    },
    {
      key: 'type',
      label: 'Travel Type',
      render: (a) => {
        const Icon = SERVICE_ICON[a.requestType]
        return (
          <span className="flex items-center gap-1.5 text-ink">
            {Icon && <Icon className="size-4 text-primary" aria-hidden />}
            {SERVICE_LABELS[a.requestType] || a.requestType}
          </span>
        )
      },
    },
    {
      key: 'summary',
      label: 'Trip',
      render: (a) => (
        <div className="flex flex-col">
          <span className="text-ink">{a.summary}</span>
          <span className="text-xs text-muted">{fmtDate(a.travelDate)}</span>
        </div>
      ),
    },
    { key: 'amount', label: 'Estimated Cost', className: 'text-right', render: (a) => <span className="font-semibold text-ink">{money(a.amount)}</span> },
    { key: 'priority', label: 'Priority', render: (a) => <PriorityBadge priority={a.priority} /> },
    { key: 'requestedAt', label: 'Submitted', render: (a) => <span className="whitespace-nowrap text-ink">{fmtDateTime(a.requestedAt)}</span> },
    {
      key: 'approver',
      label: 'Current Approver',
      render: (a) =>
        a.currentApprover ? (
          <div className="flex flex-col">
            <span className="text-ink">{a.currentApprover.name}</span>
            <span className="text-xs text-muted">{a.currentApprover.role}</span>
          </div>
        ) : (
          <span className="text-muted">–</span>
        ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (a) =>
        a.overdue ? (
          <Badge tone="danger">Past SLA</Badge>
        ) : (
          <Badge tone={a.status === 'approved' ? 'success' : a.status === 'rejected' ? 'danger' : a.status === 'pending' ? 'warning' : 'neutral'}>{a.status === 'pending' ? 'Awaiting Decision' : a.status.replace('_', ' ')}</Badge>
        ),
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Policy Exception & Urgent Booking Requests" sub="Review, evaluate and decide out-of-policy and urgent booking requests with full visibility of policy, budget and risk." />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi icon={ShieldAlert} tone="warning" label="Open Exceptions" value={open?.total ?? '–'} sub="Requires action" />
        <Kpi icon={AlertOctagon} tone="danger" label="Urgent Requests" value={urgent?.total ?? '–'} sub="High priority" />
        <Kpi icon={Hourglass} tone="info" label="Past SLA" value={overdue?.total ?? '–'} sub="Awaiting decision" subTone="warning" />
        <Kpi icon={CheckCircle2} tone="success" label="Resolved" value={resolved?.total ?? '–'} sub="Approved or rejected" />
      </div>
      <Card>
        <Tabs
          className="px-3"
          value={tab}
          onChange={(v) => {
            setTab(v)
            setPage(1)
          }}
          tabs={TABS.map(([value, label]) => ({ value, label }))}
        />
        <form
          className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(e) => {
            e.preventDefault()
            setFilters(draft)
            setPage(1)
          }}
        >
          <Field label="Module" htmlFor="pm">
            <Select id="pm" value={draft.type} onChange={set('type')}>
              <option value="">All modules</option>
              {Object.entries(SERVICE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Department" htmlFor="pd">
            <Select id="pd" value={draft.department} onChange={set('department')}>
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From" htmlFor="pf">
            <Input id="pf" type="date" value={draft.from} onChange={set('from')} />
          </Field>
          <Field label="To" htmlFor="pt">
            <Input id="pt" type="date" value={draft.to} onChange={set('to')} />
          </Field>
          <Field label="Search" htmlFor="pq">
            <Input id="pq" placeholder="Request ID, traveller, city" value={draft.q} onChange={set('q')} />
          </Field>
          <div className="flex gap-2 lg:col-span-5">
            <Button type="submit">Apply Filters</Button>
            <Button
              variant="subtle"
              onClick={() => {
                setDraft(EMPTY)
                setFilters(EMPTY)
              }}
            >
              Clear Filters
            </Button>
          </div>
        </form>
        {isLoading ? (
          <Loading />
        ) : (
          <>
            <Table columns={columns} rows={data?.items || []} rowKey={(a) => a._id} onRowClick={(a) => navigate(`/approvals/${a._id}`)} empty="No policy exceptions in this view" />
            <Pagination page={page} total={data?.total || 0} limit={10} onChange={setPage} label="exceptions" />
          </>
        )}
      </Card>
      <p className="rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-xs leading-relaxed text-ink">
        Out-of-policy requests must not be confirmed until the required approval is completed. Open a request to see the policy rule versus requested value, budget impact and to approve, reject or request more information.
      </p>
    </div>
  )
}

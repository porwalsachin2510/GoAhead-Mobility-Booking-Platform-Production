import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useSWR from 'swr'
import { CheckCircle2, ClipboardList, Download, MessageSquareMore, XCircle } from 'lucide-react'
import { qs } from '../lib/api'
import { fmtDateTime } from '../lib/format'
import { money, SERVICE_LABELS } from '../lib/booking'
import { Badge, Button, Card, Field, Input, Pagination, Select, Table, Tabs } from '../components/ui'
import { Kpi } from '../components/governance'
import { Loading, PageHeader, useOptions } from '../components/panels'
import { exportRows } from '../components/insights'
import { PolicyBadge, SERVICE_ICON } from '../components/booking'

const TABS = [
  ['all', 'All Decisions', {}],
  ['approved', 'Approved', { status: 'approved' }],
  ['rejected', 'Rejected', { status: 'rejected' }],
  ['changes_requested', 'More Info Requested', { status: 'changes_requested' }],
  ['cancelled', 'Withdrawn / Expired', { status: 'cancelled' }],
]
const EMPTY = { type: '', department: '', policy: '', q: '', from: '', to: '' }
const TONE = { approved: 'success', rejected: 'danger', changes_requested: 'info', cancelled: 'neutral' }
const pct = (n, t) => (t ? `${((n / t) * 100).toFixed(1)}% of total` : '')

export default function ApprovalHistoryPage() {
  const navigate = useNavigate()
  const { departments } = useOptions()
  const [tab, setTab] = useState('all')
  const [page, setPage] = useState(1)
  const [draft, setDraft] = useState(EMPTY)
  const [filters, setFilters] = useState(EMPTY)
  const params = { tab: 'history', ...TABS.find((t) => t[0] === tab)[2], ...filters }
  const { data, isLoading } = useSWR(`/approvals${qs({ ...params, page, limit: 10 })}`)
  const k = (status) => `/approvals${qs({ tab: 'history', status, limit: 1 })}`
  const { data: all } = useSWR(k())
  const { data: approved } = useSWR(k('approved'))
  const { data: rejected } = useSWR(k('rejected'))
  const { data: info } = useSWR(k('changes_requested'))
  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }))

  const columns = [
    { key: 'reference', label: 'Request ID', render: (a) => <span className="font-semibold text-primary">{a.reference}</span> },
    { key: 'bookingRef', label: 'Booking Ref', render: (a) => a.bookingRef || '–' },
    { key: 'traveller', label: 'Traveller', render: (a) => a.traveller?.name || '–' },
    {
      key: 'module',
      label: 'Module',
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
    { key: 'summary', label: 'Trip' },
    { key: 'status', label: 'Decision', render: (a) => <Badge tone={TONE[a.status] || 'neutral'}>{a.status === 'changes_requested' ? 'More info' : a.status}</Badge> },
    { key: 'requestedAt', label: 'Requested', render: (a) => <span className="whitespace-nowrap">{fmtDateTime(a.requestedAt)}</span> },
    { key: 'policy', label: 'Policy Result', render: (a) => <PolicyBadge status={a.policyStatus} /> },
    { key: 'amount', label: 'Amount', className: 'text-right', render: (a) => <span className="font-semibold text-ink">{money(a.amount)}</span> },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Approval History & Audit Trail"
        sub="Immutable record of approval actions, delegations, escalations and workflow events. Decisions do not indicate booking, payment or invoice status."
        actions={
          <Button variant="subtle" icon={Download} onClick={() => exportRows('approval-history', columns.map((c) => ({ key: c.key, label: c.label })), (data?.items || []).map((a) => ({ ...a, traveller: a.traveller?.name, module: SERVICE_LABELS[a.requestType], requestedAt: fmtDateTime(a.requestedAt), policy: a.policyStatus })))}>
            Export Report
          </Button>
        }
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi icon={ClipboardList} label="Total Decisions" value={all?.total ?? '–'} sub="All time" />
        <Kpi icon={CheckCircle2} tone="success" label="Approved" value={approved?.total ?? '–'} sub={pct(approved?.total || 0, all?.total)} />
        <Kpi icon={XCircle} tone="danger" label="Rejected" value={rejected?.total ?? '–'} sub={pct(rejected?.total || 0, all?.total)} />
        <Kpi icon={MessageSquareMore} tone="warning" label="More Info Requested" value={info?.total ?? '–'} sub={pct(info?.total || 0, all?.total)} />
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
          className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3 lg:grid-cols-6"
          onSubmit={(e) => {
            e.preventDefault()
            setFilters(draft)
            setPage(1)
          }}
        >
          <Field label="Module" htmlFor="hm">
            <Select id="hm" value={draft.type} onChange={set('type')}>
              <option value="">All modules</option>
              {Object.entries(SERVICE_LABELS).map(([key, v]) => (
                <option key={key} value={key}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Department" htmlFor="hd">
            <Select id="hd" value={draft.department} onChange={set('department')}>
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Policy result" htmlFor="hp">
            <Select id="hp" value={draft.policy} onChange={set('policy')}>
              <option value="">All</option>
              <option value="within_policy">Within policy</option>
              <option value="out_of_policy">Out of policy</option>
            </Select>
          </Field>
          <Field label="From" htmlFor="hf">
            <Input id="hf" type="date" value={draft.from} onChange={set('from')} />
          </Field>
          <Field label="To" htmlFor="ht">
            <Input id="ht" type="date" value={draft.to} onChange={set('to')} />
          </Field>
          <Field label="Request ID" htmlFor="hq">
            <Input id="hq" placeholder="Search request ID" value={draft.q} onChange={set('q')} />
          </Field>
          <div className="flex gap-2 lg:col-span-6">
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
            <Table columns={columns} rows={data?.items || []} rowKey={(a) => a._id} onRowClick={(a) => navigate(`/approvals/${a._id}`)} empty="No decisions in this view yet" />
            <Pagination page={page} total={data?.total || 0} limit={10} onChange={setPage} label="decisions" />
          </>
        )}
      </Card>
      <p className="rounded-lg border border-line bg-primary-soft/50 px-4 py-3 text-xs leading-relaxed text-ink">
        Open any record for the full approval chain, comments and the immutable event timeline. Audit data is retained per corporate policy; traveller PII is masked based on your role.
      </p>
    </div>
  )
}

import { useState } from 'react'
import { Link } from 'react-router-dom'
import useSWR from 'swr'
import { BedDouble, Car, CheckCircle2, ClipboardCheck, FileWarning, Pencil, Plane, Plus, Search, ShieldCheck, Users } from 'lucide-react'
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts'
import { api, qs } from '../lib/api'
import { fmtDate, inr, personName } from '../lib/format'
import { CABINS, POLICY_CATEGORIES } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Avatar, Badge, Button, Card, CardHeader, Input, KeyValue, Pagination, StatCard, StatusBadge, Table, Tabs } from '../components/ui'
import { PageHeader } from '../components/panels'
import { AuditTable } from '../components/SectionForm'

const CATEGORY_TONE = { global: 'success', domestic: 'info', international: 'primary', executive: 'warning', project: 'warning' }
const EX_TONE = { approved: 'success', pending: 'warning', rejected: 'danger' }

function RuleList({ title, icon: Icon, rows }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <Icon className="size-4 text-primary" aria-hidden />
        {title}
      </h4>
      <dl className="flex flex-col gap-1.5 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right font-medium text-ink">{v ?? '–'}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function PolicyDetail({ id, canManage, onChanged }) {
  const { notify } = useAuth()
  const [tab, setTab] = useState('overview')
  const { data: p, mutate } = useSWR(id ? `/travel-policies/${id}` : null)
  if (!p) return null
  const s = p.scopeSummary
  const levels = [...(p.approvalLevels || [])].sort((a, b) => a.level - b.level)
  const limit = (l) => (l.maxAmount == null ? `Above ${inr(l.minAmount)}` : `Up to ${inr(l.maxAmount)}`)

  async function setStatus(status) {
    try {
      await api(`/travel-policies/${p._id}/status`, { method: 'POST', body: { status } })
      notify({ tone: 'success', message: `Policy marked ${status}` })
      mutate()
      onChanged()
    } catch (e) {
      notify({ tone: 'danger', message: e.message })
    }
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-bold text-ink">{p.name}</h2>
          <StatusBadge status={p.status} />
          <Badge tone="neutral">{p.version}</Badge>
        </div>
        {canManage && (
          <div className="flex gap-2">
            {p.status === 'active' && (
              <Button variant="outline" onClick={() => setStatus('inactive')}>
                Deactivate
              </Button>
            )}
            {p.status === 'inactive' && (
              <Button variant="outline" onClick={() => setStatus('active')}>
                Reactivate
              </Button>
            )}
            <Link to={`/travel-policies/${p._id}/edit`}>
              <Button icon={Pencil}>Edit Policy</Button>
            </Link>
          </div>
        )}
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'rules', label: 'Rules' },
          { value: 'approvals', label: 'Approvals' },
          { value: 'history', label: 'Version History' },
        ]}
      />
      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="flex flex-col gap-3 lg:col-span-1">
            {p.description && <p className="text-sm leading-relaxed text-muted">{p.description}</p>}
            <dl className="grid grid-cols-2 gap-3">
              <div className="col-span-2 flex items-center gap-2">
                <Avatar name={personName(p.owner)} size="sm" />
                <KeyValue label="Policy Owner" value={p.owner ? personName(p.owner) : 'Unassigned'} />
              </div>
              <KeyValue label="Policy Code" value={p.code} />
              <KeyValue label="Policy Type" value={p.policyType} />
              <KeyValue label="Effective From" value={fmtDate(p.effectiveFrom)} />
              <KeyValue label="Effective To" value={fmtDate(p.effectiveTo)} />
              <KeyValue label="Last Updated" value={`${fmtDate(p.updatedAt)}${p.updatedBy ? ` by ${p.updatedBy}` : ''}`} />
              <KeyValue label="Currency" value={p.currency} />
            </dl>
          </div>
          <div className="flex flex-col gap-2 rounded-lg border border-line p-4">
            <h3 className="text-sm font-semibold text-ink">Policy Assignment Scope</h3>
            {[
              ['Departments', p.scope?.companyWide ? `All departments (${s.departments})` : `${s.departments} of ${p.totals.departments}`],
              ['Branches', p.scope?.companyWide ? `All branches (${s.branches})` : `${s.branches} of ${p.totals.branches}`],
              ['Business Units', p.scope?.companyWide ? `All business units (${s.businessUnits})` : `${s.businessUnits} of ${p.totals.businessUnits}`],
              ['Employee Grades', s.grades.join(', ')],
              ['Trip Types', (s.tripTypes || []).join(' & ')],
            ].map(([k, v]) => (
              <p key={k} className="flex justify-between gap-3 text-sm">
                <span className="text-muted">{k}</span>
                <span className="text-right font-medium capitalize text-ink">{v}</span>
              </p>
            ))}
            <p className="mt-2 flex justify-between border-t border-line pt-2 text-sm">
              <span className="font-semibold text-ink">Total Assigned Users</span>
              <span className="font-bold text-primary">{p.assignedUsers}</span>
            </p>
          </div>
          <div className="flex flex-col gap-2 rounded-lg border border-line p-4">
            <h3 className="text-sm font-semibold text-ink">Setup Checklist</h3>
            {p.checklist.map((c) => (
              <p key={c.key} className="flex items-center justify-between gap-2 text-sm">
                <span className="text-muted">{c.label}</span>
                {c.done ? <CheckCircle2 className="size-4 text-success" aria-label="Done" /> : <Badge tone={c.warn ? 'warning' : 'danger'}>{c.warn ? 'Optional' : 'Missing'}</Badge>}
              </p>
            ))}
          </div>
        </div>
      )}
      {tab === 'rules' && (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          <RuleList
            title="Flight Rules"
            icon={Plane}
            rows={[
              ['Class (Domestic)', CABINS[p.flight?.domestic?.cabin]],
              ['Class (International)', CABINS[p.flight?.international?.cabin]],
              ['Max fare (Domestic)', inr(p.flight?.domestic?.maxFare)],
              ['Max fare (International)', inr(p.flight?.international?.maxFare)],
              ['Advance booking', `${p.flight?.domestic?.advanceDays ?? 0} days`],
              ['Preferred airlines', (p.flight?.domestic?.airlines || []).join(', ') || '–'],
            ]}
          />
          <RuleList
            title="Hotel Rules"
            icon={BedDouble}
            rows={[
              ['Max per night (Domestic)', inr(p.hotel?.maxPerNight)],
              ['Max per night (International)', inr(p.hotel?.maxPerNightIntl)],
              ['Star category', p.hotel?.category],
              ['Room type', p.hotel?.roomType],
              ['Maximum nights', p.hotel?.maxNights],
              ['Breakfast', p.hotel?.breakfast],
            ]}
          />
          <RuleList
            title="Ground Transport Rules"
            icon={Car}
            rows={[
              ['Vehicles', (p.ground?.vehicles || []).join(', ') || '–'],
              ['Airport transfer', p.ground?.airportTransfer],
              ['Local travel', p.ground?.localTravel],
              ['SUV needs approval', p.ground?.suvRequiresApproval ? 'Yes' : 'No'],
              ['Outstation approval beyond', `${p.ground?.outstationKmApproval ?? 0} km`],
            ]}
          />
          <RuleList
            title="Other Key Rules"
            icon={ShieldCheck}
            rows={[
              ['Cost centre mandatory', p.controls?.mandatoryCostCentre ? 'Yes' : 'No'],
              ['Project code mandatory', p.controls?.mandatoryProjectCode ? 'Yes' : 'No'],
              ['Travel purpose mandatory', p.controls?.purposeMandatory ? 'Yes' : 'No'],
              ['Weekend travel', p.controls?.weekendTravel ? 'Allowed' : 'Needs approval'],
              ['Out-of-policy handling', p.controls?.outOfPolicyHandling],
            ]}
          />
        </div>
      )}
      {tab === 'approvals' && (
        <Table
          rowKey={(r) => r.level}
          columns={[
            { key: 'level', label: 'Level' },
            { key: 'approverRole', label: 'Approver Role' },
            { key: 'approver', label: 'Approver', render: (r) => r.approver || '–' },
            { key: 'limit', label: 'Approval Limit (per trip)', render: limit },
            { key: 'delegateAllowed', label: 'Delegation', render: (r) => (r.delegateAllowed ? 'Allowed' : 'Not allowed') },
            { key: 'escalationHours', label: 'Escalation', render: (r) => `${r.escalationHours} h` },
          ]}
          rows={levels}
          empty="No approval levels configured"
        />
      )}
      {tab === 'history' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Table
            rowKey={(r) => r.version}
            columns={[
              { key: 'version', label: 'Version' },
              { key: 'effectiveFrom', label: 'Effective From', render: (r) => fmtDate(r.effectiveFrom) },
              { key: 'updatedBy', label: 'Updated By' },
              { key: 'summary', label: 'Summary' },
            ]}
            rows={p.versions || []}
            empty="Not published yet"
          />
          <AuditTable items={p.history} />
        </div>
      )}
    </Card>
  )
}

function Exceptions({ canDecide }) {
  const { notify } = useAuth()
  const { data, mutate } = useSWR('/travel-policies/exceptions')
  async function decide(id, decision) {
    try {
      await api(`/travel-policies/exceptions/${id}/decide`, { method: 'POST', body: { decision } })
      notify({ tone: 'success', message: `Exception ${decision}` })
      mutate()
    } catch (e) {
      notify({ tone: 'danger', message: e.message })
    }
  }
  return (
    <Card className="flex flex-col">
      <CardHeader title="Policy Exceptions" sub="Latest out-of-policy requests" />
      <Table
        columns={[
          { key: 'employee', label: 'Employee', render: (r) => personName(r.employee) },
          { key: 'bookingType', label: 'Booking Type', render: (r) => <span className="capitalize">{r.bookingType || '–'}</span> },
          { key: 'reason', label: 'Reason' },
          { key: 'amount', label: 'Amount', render: (r) => inr(r.amount) },
          { key: 'approverName', label: 'Approver', render: (r) => r.approverName || '–' },
          { key: 'status', label: 'Status', render: (r) => <Badge tone={EX_TONE[r.status]}>{r.status}</Badge> },
          {
            key: 'actions',
            label: 'Action',
            render: (r) =>
              canDecide && r.status === 'pending' ? (
                <span className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => decide(r._id, 'approved')}>
                    Approve
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => decide(r._id, 'rejected')}>
                    Reject
                  </Button>
                </span>
              ) : (
                ''
              ),
          },
        ]}
        rows={data?.items || []}
        empty="No policy exceptions raised"
      />
    </Card>
  )
}

export default function TravelPoliciesPage() {
  const { isAdmin, user } = useAuth()
  const canManage = isAdmin || user?.role === 'travel_manager'
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const { data: stats, mutate: mutateStats } = useSWR('/travel-policies/stats')
  const { data: list, mutate } = useSWR(`/travel-policies${qs({ search, page, limit: 10 })}`)
  const activeId = selected || list?.items?.[0]?._id
  const c = stats?.compliance
  const pie = c
    ? [
        { name: 'Compliant', value: c.compliant, color: 'var(--color-success)' },
        { name: 'Non-compliant', value: c.nonCompliant, color: 'var(--color-warning)' },
        { name: 'Partially compliant', value: c.partial, color: 'var(--color-primary)' },
      ]
    : []
  const delta = (n, unit) => (n ? `${n > 0 ? '+' : ''}${n} ${unit}` : `No change ${unit}`)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Travel Policy Management"
        sub="Create, manage and assign travel policies to control spend and ensure compliance."
        actions={
          canManage && (
            <Link to="/travel-policies/new">
              <Button icon={Plus}>Create Policy</Button>
            </Link>
          )
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard icon={ClipboardCheck} tone="success" label="Active Policies" value={stats?.active ?? '–'} sub={stats && delta(stats.activeDelta, 'vs last month')} />
        <StatCard icon={Users} label="Assigned Employees" value={stats?.assignedEmployees ?? '–'} sub="Covered by an active policy" />
        <StatCard icon={FileWarning} tone="warning" label="Pending Approvals" value={stats?.pendingApprovals ?? '–'} sub="Exceptions awaiting decision" />
        <StatCard icon={FileWarning} tone="danger" label="Policy Exceptions" value={stats?.exceptions ?? '–'} sub={stats && delta(stats.exceptionsDelta, 'vs prior 30 days')} />
        <StatCard icon={ShieldCheck} tone="primary" label="Compliance Rate" value={c ? `${c.rate}%` : '–'} sub="Last 30 days" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col lg:col-span-2">
          <CardHeader
            title="Policy Directory"
            action={
              <Input
                aria-label="Search policies"
                icon={Search}
                placeholder="Search policies"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
              />
            }
          />
          <Table
            columns={[
              { key: 'name', label: 'Policy Name', render: (r) => <span className="font-medium text-primary">{r.name}</span> },
              { key: 'category', label: 'Scope', render: (r) => <Badge tone={CATEGORY_TONE[r.category]}>{POLICY_CATEGORIES[r.category]}</Badge> },
              {
                key: 'modules',
                label: 'Modules',
                render: (r) => (
                  <span className="flex gap-1.5 text-muted">
                    {r.modules.flight && <Plane className="size-4" aria-label="Flight" />}
                    {r.modules.hotel && <BedDouble className="size-4" aria-label="Hotel" />}
                    {r.modules.ground && <Car className="size-4" aria-label="Ground transport" />}
                  </span>
                ),
              },
              { key: 'effectiveFrom', label: 'Effective Date', render: (r) => fmtDate(r.effectiveFrom) },
              { key: 'assignedUsers', label: 'Assigned Users' },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            rows={list?.items || []}
            onRowClick={(r) => setSelected(r._id)}
            selectedKey={activeId}
            empty="No travel policies yet. Create your first policy."
          />
          <Pagination page={page} total={list?.total || 0} limit={10} onChange={setPage} label="policies" />
        </Card>
        <Card className="flex flex-col gap-3 p-4">
          <h3 className="text-sm font-semibold text-ink">Policy Compliance (Last 30 Days)</h3>
          {c && c.reviewed ? (
            <div className="flex items-center gap-4">
              <div className="relative size-36 shrink-0">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={pie} dataKey="value" innerRadius={46} outerRadius={64} stroke="none">
                      {pie.map((s) => (
                        <Cell key={s.name} fill={s.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-lg font-bold text-ink">{c.rate}%</span>
                  <span className="text-xs text-muted">Compliant</span>
                </div>
              </div>
              <ul className="flex flex-col gap-2 text-xs">
                {pie.map((s) => (
                  <li key={s.name} className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ background: s.color }} aria-hidden />
                    <span className="text-muted">{s.name}</span>
                    <span className="font-semibold text-ink">{s.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-muted">No bookings reviewed in the last 30 days.</p>
          )}
          {c && <p className="flex justify-between border-t border-line pt-2 text-sm text-muted">Total bookings reviewed <span className="font-semibold text-ink">{c.reviewed}</span></p>}
        </Card>
      </div>
      {activeId && (
        <PolicyDetail
          id={activeId}
          canManage={canManage}
          onChanged={() => {
            mutate()
            mutateStats()
          }}
        />
      )}
      <Exceptions canDecide={canManage || user?.role === 'approver'} />
    </div>
  )
}

import { useState } from 'react'
import useSWR from 'swr'
import { AlertTriangle, BedDouble, Car, CheckCircle2, FolderKanban, Info, IndianRupee, Pencil, Plane, Plus, RotateCcw, Search, Send } from 'lucide-react'
import { Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { qs } from '../lib/api'
import { compactInr, fmtDate, inr, personName } from '../lib/format'
import { PROJECT_STATUS, currentFiscalYear, fiscalYearOptions, refId, toDateInput } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Field, Input, KeyValue, Pagination, Select, StatCard, StatusBadge, Table, Tabs } from '../components/ui'
import { ChangeRequestsPanel, PageHeader, useOptions } from '../components/panels'
import { AuditTable, SectionForm } from '../components/SectionForm'

const MONTHS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const EMPTY = { search: '', status: '', businessUnit: '', department: '', costCentre: '' }
const TYPE_META = { flight: ['Flights', Plane], hotel: ['Hotels', BedDouble], ground: ['Ground Transport', Car] }
const CODING_TONE = { coded: 'success', partial: 'warning', none: 'neutral' }
const ALERT_ICON = { danger: AlertTriangle, warning: AlertTriangle, info: Info, success: CheckCircle2 }

function projectFields(opts, creating) {
  const pick = (list, label = (x) => x.name) => list.map((x) => [x._id, label(x)])
  const centres = pick(opts.costCentres, (c) => `${c.code} – ${c.name}`)
  return [
    ...(creating ? [{ key: 'code', label: 'Project Code', required: true, upper: true, placeholder: 'PRJ-1001' }] : []),
    { key: 'name', label: 'Project Name', required: true },
    { key: 'businessUnit', label: 'Business Unit', type: 'select', options: pick(opts.businessUnits) },
    { key: 'department', label: 'Department', type: 'select', options: pick(opts.departments) },
    { key: 'owner', label: 'Project Owner', type: 'select', options: pick(opts.employees, (e) => personName(e)) },
    { key: 'costCentre', label: 'Primary Cost Centre', type: 'select', options: centres },
    { key: 'secondaryCostCentre', label: 'Secondary Cost Centre', type: 'select', options: centres },
    { key: 'status', label: 'Status', type: 'select', options: PROJECT_STATUS, required: true },
    { key: 'startDate', label: 'Start Date', type: 'date' },
    { key: 'endDate', label: 'End Date', type: 'date' },
    ...(creating ? [{ key: 'budget', label: 'Total Budget (INR)', type: 'number', required: true }] : []),
    { key: 'description', label: 'Description', type: 'textarea' },
  ]
}

const REQUEST_FIELDS = {
  project_budget_increase: [{ key: 'amount', label: 'Increase Amount (INR)', type: 'number', required: true }],
  change_project_owner: [{ key: 'owner', label: 'New Owner', type: 'select', required: true, options: [] }],
  extend_project_timeline: [{ key: 'endDate', label: 'New End Date', type: 'date', required: true }],
}

function ProjectDetail({ id, canManage, onChanged }) {
  const { notify } = useAuth()
  const opts = useOptions()
  const [tab, setTab] = useState('overview')
  const [editing, setEditing] = useState(false)
  const [requestType, setRequestType] = useState('')
  const { data: p, mutate } = useSWR(id ? `/projects/${id}` : null)
  if (!p) return null
  const refresh = () => {
    mutate()
    onChanged()
  }
  const pie = [
    { name: 'Utilised', value: p.utilised, color: 'var(--color-warning)' },
    { name: 'Available', value: p.available, color: 'var(--color-success)' },
  ]
  const pct = (v) => (p.budget ? ((v / p.budget) * 100).toFixed(1) : '0.0')
  const deptTotal = p.departments.reduce((a, d) => ({ employees: a.employees + d.employees, budget: a.budget + d.budget, utilised: a.utilised + d.utilised }), { employees: 0, budget: 0, utilised: 0 })
  const typeTotal = p.bookingsByType.reduce((a, t) => ({ bookings: a.bookings + t.bookings, amount: a.amount + t.amount }), { bookings: 0, amount: 0 })
  const reqFields = requestType
    ? [
        ...REQUEST_FIELDS[requestType].map((f) => (f.key === 'owner' ? { ...f, options: opts.employees.map((e) => [e._id, personName(e)]) } : f)),
        { key: 'reason', label: 'Justification', type: 'textarea', required: true },
      ]
    : []

  return (
    <Card className="flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <FolderKanban className="size-5" aria-hidden />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-ink">{p.code}</h2>
              <StatusBadge status={p.status} />
            </div>
            <p className="text-sm text-muted">{p.name}</p>
          </div>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Select aria-label="Raise change request" className="w-52" value="" onChange={(e) => setRequestType(e.target.value)}>
              <option value="">Raise change request</option>
              <option value="project_budget_increase">Budget increase</option>
              <option value="change_project_owner">Change project owner</option>
              <option value="extend_project_timeline">Extend timeline</option>
            </Select>
            <Button icon={Pencil} onClick={() => setEditing(true)}>
              Edit Project
            </Button>
          </div>
        )}
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'assignments', label: 'Assignments' },
          { value: 'bookings', label: 'Bookings' },
          { value: 'history', label: 'History' },
        ]}
      />
      {tab === 'overview' && (
        <>
          <dl className="grid gap-4 rounded-lg border border-line p-4 sm:grid-cols-3 lg:grid-cols-6">
            <div className="flex items-center gap-2">
              <Avatar name={personName(p.owner)} size="sm" />
              <KeyValue label="Project Owner" value={p.owner ? personName(p.owner) : 'Unassigned'} />
            </div>
            <KeyValue label="Business Unit" value={p.businessUnit?.name} />
            <KeyValue label="Department" value={p.department?.name} />
            <KeyValue label="Cost Centre" value={p.costCentre?.code} />
            <KeyValue label="Project Dates" value={p.startDate ? `${fmtDate(p.startDate)} – ${fmtDate(p.endDate)}` : '–'} />
            <KeyValue label="Status" value={PROJECT_STATUS[p.status]} />
          </dl>
          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="flex flex-col gap-3 p-4 lg:col-span-2">
              <h3 className="text-sm font-semibold text-ink">Project Budget Overview</h3>
              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <div className="relative size-40 shrink-0">
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={pie} dataKey="value" innerRadius={52} outerRadius={72} stroke="none">
                        {pie.map((s) => (
                          <Cell key={s.name} fill={s.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-sm font-bold text-ink">{compactInr(p.budget)}</span>
                    <span className="text-xs text-muted">Total Budget</span>
                  </div>
                </div>
                <ul className="flex flex-col gap-3 text-sm">
                  <li className="flex flex-col">
                    <span className="text-muted">Allocated</span>
                    <span className="font-semibold text-ink">{inr(p.budget)}</span>
                  </li>
                  {pie.map((s) => (
                    <li key={s.name} className="flex items-start gap-2">
                      <span className="mt-1.5 size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
                      <span className="flex flex-col">
                        <span className="text-muted">{s.name}</span>
                        <span className="font-semibold text-ink">
                          {inr(s.value)} <span className="text-xs font-normal text-muted">({pct(s.value)}%)</span>
                        </span>
                      </span>
                    </li>
                  ))}
                  {p.committed > 0 && <li className="text-xs text-muted">{inr(p.committed)} awaiting confirmation</li>}
                </ul>
              </div>
            </Card>
            <Card className="flex flex-col gap-3 p-4 lg:col-span-3">
              <h3 className="text-sm font-semibold text-ink">Monthly Spend Trend</h3>
              <div className="h-56">
                <ResponsiveContainer>
                  <ComposedChart data={p.monthly.map((m) => ({ ...m, label: MONTHS[m.month] }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tickFormatter={compactInr} tick={{ fontSize: 11 }} width={56} />
                    <Tooltip formatter={(v) => inr(v)} />
                    <Bar dataKey="budget" name="Budget" fill="var(--color-primary)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="spent" name="Actual Spend" fill="var(--color-warning)" radius={[3, 3, 0, 0]} />
                    <Line dataKey="available" name="Available" stroke="var(--color-success)" strokeWidth={2} dot={{ r: 2 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        </>
      )}
      {(tab === 'overview' || tab === 'assignments' || tab === 'bookings') && (
        <div className="grid gap-4 lg:grid-cols-3">
          {tab !== 'bookings' && (
            <Card className="flex flex-col lg:col-span-1">
              <CardHeader title="Department & Employee Allocation" />
              <Table
                columns={[
                  { key: 'name', label: 'Department' },
                  { key: 'employees', label: 'Employees' },
                  { key: 'budget', label: 'Allocated', render: (r) => inr(r.budget) },
                  { key: 'utilised', label: 'Utilised', render: (r) => inr(r.utilised) },
                ]}
                rows={p.departments.length ? [...p.departments, { _id: 'total', name: 'Total', ...deptTotal }] : []}
                empty="No departments allocated yet"
              />
            </Card>
          )}
          {tab !== 'bookings' && (
            <Card className="flex flex-col gap-3 p-4">
              <h3 className="text-sm font-semibold text-ink">Linked Cost Centre</h3>
              {p.costCentre ? (
                <dl className="flex flex-col gap-3 text-sm">
                  <div className="flex items-center justify-between">
                    <KeyValue label="Primary Cost Centre" value={`${p.costCentre.code} – ${p.costCentre.name}`} />
                    <StatusBadge status={p.costCentre.status} />
                  </div>
                  {p.secondaryCostCentre && (
                    <div className="flex items-center justify-between">
                      <KeyValue label="Secondary Cost Centre" value={`${p.secondaryCostCentre.code} – ${p.secondaryCostCentre.name}`} />
                      <StatusBadge status={p.secondaryCostCentre.status} />
                    </div>
                  )}
                  <KeyValue label="Budget Allocated" value={inr(p.budget)} />
                  <KeyValue label="Utilised" value={inr(p.utilised)} />
                  <KeyValue label="Cost Centre Owner" value={p.costCentre.owner ? personName(p.costCentre.owner) : '–'} />
                </dl>
              ) : (
                <Alert tone="warning">No cost centre linked. Bookings for this project cannot be coded.</Alert>
              )}
            </Card>
          )}
          <Card className={tab === 'bookings' ? 'flex flex-col lg:col-span-3' : 'flex flex-col'}>
            <CardHeader title="Travel Booking Allocation" />
            <Table
              rowKey={(r) => r.type}
              columns={[
                {
                  key: 'type',
                  label: 'Travel Type',
                  render: (r) => {
                    if (r.type === 'total') return <span className="font-semibold">Total</span>
                    const [label, Icon] = TYPE_META[r.type]
                    return (
                      <span className="flex items-center gap-2">
                        <Icon className="size-4 text-muted" aria-hidden />
                        {label}
                      </span>
                    )
                  },
                },
                { key: 'bookings', label: 'Bookings' },
                { key: 'amount', label: 'Amount', render: (r) => inr(r.amount) },
                { key: 'coding', label: 'Coding Status', render: (r) => (r.coding ? <Badge tone={CODING_TONE[r.coding]}>{r.coding === 'none' ? 'No bookings' : r.coding}</Badge> : '') },
              ]}
              rows={[...p.bookingsByType, { type: 'total', ...typeTotal }]}
            />
          </Card>
        </div>
      )}
      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="flex flex-col gap-3 p-4">
            <h3 className="text-sm font-semibold text-ink">Budget Threshold Alerts</h3>
            {p.alerts.map((a) => {
              const Icon = ALERT_ICON[a.tone]
              return (
                <div key={a.title} className="flex items-start gap-3 rounded-lg border border-line p-3">
                  <Icon className={`mt-0.5 size-4 shrink-0 text-${a.tone === 'info' ? 'primary' : a.tone}`} aria-hidden />
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium text-ink">{a.title}</span>
                    <span className="text-xs text-muted">{a.message}</span>
                  </div>
                </div>
              )
            })}
          </Card>
          <ChangeRequestsPanel entityType="project" entity={p._id} title="Pending Project Change Approvals" onDecided={refresh} />
        </div>
      )}
      {tab === 'history' && <AuditTable items={p.history} />}
      {editing && (
        <SectionForm
          title={`Edit ${p.code}`}
          path={`/projects/${p._id}`}
          fields={projectFields(opts, false)}
          initial={{
            ...p,
            businessUnit: refId(p.businessUnit),
            department: refId(p.department),
            owner: refId(p.owner),
            costCentre: refId(p.costCentre),
            secondaryCostCentre: refId(p.secondaryCostCentre),
            startDate: toDateInput(p.startDate),
            endDate: toDateInput(p.endDate),
          }}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            notify({ tone: 'success', message: 'Project updated' })
            refresh()
          }}
        />
      )}
      {requestType && (
        <SectionForm
          key={requestType}
          title="Raise project change request"
          method="POST"
          path={`/projects/${p._id}/requests`}
          submitLabel="Submit for Approval"
          note="The change applies only after an approver accepts it."
          fields={[{ key: 'requestType', label: 'Request Type', type: 'select', required: true, options: { [requestType]: requestType.replace(/_/g, ' ') } }, ...reqFields]}
          initial={{ requestType }}
          onClose={() => setRequestType('')}
          onSaved={() => {
            setRequestType('')
            notify({ tone: 'success', message: 'Change request submitted' })
            refresh()
          }}
        />
      )}
    </Card>
  )
}

export default function ProjectsPage() {
  const opts = useOptions()
  const { isAdmin, user, notify } = useAuth()
  const canManage = isAdmin || user?.role === 'finance_manager'
  const [fy, setFy] = useState(currentFiscalYear())
  const [filters, setFilters] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(10)
  const [selected, setSelected] = useState(null)
  const [creating, setCreating] = useState(false)
  const { data: stats, mutate: mutateStats } = useSWR(`/projects/stats${qs({ fiscalYear: fy })}`)
  const { data: list, mutate } = useSWR(`/projects${qs({ ...filters, page, limit })}`)
  const set = (k) => (e) => {
    setFilters({ ...filters, [k]: e.target.value })
    setPage(1)
  }
  const refresh = () => {
    mutate()
    mutateStats()
  }
  const selects = [
    ['businessUnit', 'Business Unit', opts.businessUnits, (x) => x.name],
    ['department', 'Department', opts.departments, (x) => x.name],
    ['costCentre', 'Cost Centre', opts.costCentres, (x) => x.code],
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Project Management"
        sub="Create, manage and monitor corporate projects, budgets, allocations and travel spend."
        actions={
          canManage && (
            <Button icon={Plus} onClick={() => setCreating(true)}>
              Create Project
            </Button>
          )
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={FolderKanban} label="Total Projects" value={stats?.total ?? '–'} sub="All corporate projects" />
        <StatCard icon={CheckCircle2} tone="success" label="Active Projects" value={stats?.active ?? '–'} sub={`${stats?.activePct ?? 0}% of total`} />
        <StatCard icon={IndianRupee} tone="primary" label="Total Budget" value={stats ? compactInr(stats.budget) : '–'} sub={fy} />
        <StatCard icon={AlertTriangle} tone="warning" label="Uncoded Bookings" value={stats?.uncoded ?? '–'} sub="Requires cost centre / project" />
      </div>
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Field label="Search" htmlFor="pr-search" className="min-w-56 flex-1">
          <Input id="pr-search" icon={Search} placeholder="Search by project code or name" value={filters.search} onChange={set('search')} />
        </Field>
        <Field label="Status" htmlFor="pr-status">
          <Select id="pr-status" value={filters.status} onChange={set('status')}>
            <option value="">All</option>
            {Object.entries(PROJECT_STATUS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        {selects.map(([key, label, list, text]) => (
          <Field key={key} label={label} htmlFor={`pr-${key}`}>
            <Select id={`pr-${key}`} value={filters[key]} onChange={set(key)}>
              <option value="">All</option>
              {list.map((x) => (
                <option key={x._id} value={x._id}>
                  {text(x)}
                </option>
              ))}
            </Select>
          </Field>
        ))}
        <Field label="Fiscal Year" htmlFor="pr-fy">
          <Select id="pr-fy" value={fy} onChange={(e) => setFy(e.target.value)}>
            {fiscalYearOptions().map((f) => (
              <option key={f}>{f}</option>
            ))}
          </Select>
        </Field>
        <Button variant="ghost" icon={RotateCcw} onClick={() => setFilters(EMPTY)}>
          Reset
        </Button>
      </Card>
      <Card className="flex flex-col">
        <CardHeader title={`Projects Directory (${list?.total ?? 0})`} />
        <Table
          columns={[
            { key: 'code', label: 'Project Code', render: (r) => <span className="font-medium text-primary">{r.code}</span> },
            { key: 'name', label: 'Project Name' },
            { key: 'bu', label: 'Business Unit', render: (r) => r.businessUnit?.name || '–' },
            { key: 'dept', label: 'Department', render: (r) => r.department?.name || '–' },
            { key: 'owner', label: 'Project Owner', render: (r) => (r.owner ? personName(r.owner) : '–') },
            { key: 'cc', label: 'Cost Centre', render: (r) => r.costCentre?.code || <Badge tone="warning">Uncoded</Badge> },
            { key: 'budget', label: 'Budget', render: (r) => inr(r.budget) },
            { key: 'utilised', label: 'Utilised', render: (r) => inr(r.utilised) },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ]}
          rows={list?.items || []}
          onRowClick={(r) => setSelected(r._id)}
          selectedKey={selected}
          empty="No projects yet. Create a project to start tracking project travel spend."
        />
        <Pagination page={page} total={list?.total || 0} limit={limit} onChange={setPage} label="projects" />
        <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-2 text-xs text-muted">
          <label htmlFor="pr-rows">Rows per page</label>
          <Select id="pr-rows" className="w-20" value={limit} onChange={(e) => (setLimit(Number(e.target.value)), setPage(1))}>
            {[5, 10, 25, 50].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </Select>
        </div>
      </Card>
      {selected && <ProjectDetail id={selected} canManage={canManage} onChanged={refresh} />}
      {creating && (
        <SectionForm
          title="Create Project"
          method="POST"
          path="/projects"
          submitLabel="Create Project"
          fields={projectFields(opts, true)}
          initial={{ status: 'active' }}
          onClose={() => setCreating(false)}
          onSaved={(p) => {
            setCreating(false)
            notify({ tone: 'success', message: `Project ${p.code} created` })
            refresh()
            setSelected(p._id)
          }}
        />
      )}
    </div>
  )
}

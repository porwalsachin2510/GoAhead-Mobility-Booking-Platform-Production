import { useState } from 'react'
import useSWR from 'swr'
import { AlertTriangle, CheckCircle2, Download, IndianRupee, Landmark, Pencil, Plus, Power, RotateCcw, Search, ShieldCheck } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, ComposedChart } from 'recharts'
import { api, qs } from '../lib/api'
import { compactInr, fmtDate, inr, personName } from '../lib/format'
import { CC_CATEGORIES, currentFiscalYear, downloadCsv, fiscalYearOptions, refId } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Avatar, Badge, Button, Card, CardHeader, Field, Input, KeyValue, Pagination, Progress, Select, StatCard, StatusBadge, Table, Tabs } from '../components/ui'
import { ChangeRequestsPanel, PageHeader, useOptions } from '../components/panels'
import { AuditTable, SectionForm } from '../components/SectionForm'

const MONTHS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const EMPTY = { search: '', status: '', businessUnit: '', department: '' }

function ccFields(opts, creating) {
  const pick = (list, label = (x) => x.name) => list.map((x) => [x._id, label(x)])
  return [
    ...(creating ? [{ key: 'code', label: 'Code', required: true, upper: true, placeholder: 'CC-1001' }] : []),
    { key: 'name', label: 'Cost Centre Name', required: true },
    { key: 'businessUnit', label: 'Business Unit', type: 'select', options: pick(opts.businessUnits) },
    { key: 'department', label: 'Department', type: 'select', options: pick(opts.departments) },
    { key: 'owner', label: 'Owner', type: 'select', options: pick(opts.employees, (e) => personName(e)) },
    { key: 'category', label: 'Cost Centre Type', type: 'select', options: CC_CATEGORIES, required: true },
    { key: 'fiscalYear', label: 'Fiscal Year', type: 'select', options: fiscalYearOptions().map((f) => [f, f]) },
    ...(creating ? [{ key: 'budget', label: 'Annual Budget (INR)', type: 'number', required: true }] : []),
    { key: 'description', label: 'Description', type: 'textarea' },
  ]
}

function BudgetRequestForm({ cc, centres, onClose, onSaved }) {
  return (
    <SectionForm
      title={`Request budget change – ${cc.code}`}
      method="POST"
      path={`/cost-centres/${cc._id}/budget-requests`}
      submitLabel="Submit for Approval"
      note="Budget changes go to an approver before they take effect."
      initial={{ changeType: 'increase' }}
      fields={[
        { key: 'changeType', label: 'Change Type', type: 'select', required: true, options: { increase: 'Increase budget', decrease: 'Decrease budget', transfer: 'Transfer to another cost centre' } },
        { key: 'amount', label: 'Amount (INR)', type: 'number', required: true },
        { key: 'targetCostCentre', label: 'Transfer To (for transfers)', type: 'select', skipEmpty: true, options: centres.filter((c) => c._id !== cc._id).map((c) => [c._id, `${c.code} – ${c.name}`]) },
        { key: 'reason', label: 'Justification', type: 'textarea', required: true },
      ]}
      onClose={onClose}
      onSaved={onSaved}
    />
  )
}

function CostCentreDetail({ id, canManage, onChanged }) {
  const { notify } = useAuth()
  const opts = useOptions()
  const [tab, setTab] = useState('overview')
  const [editing, setEditing] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const { data: cc, mutate } = useSWR(id ? `/cost-centres/${id}` : null)
  if (!cc) return null
  const refresh = () => {
    mutate()
    onChanged()
  }
  const pie = [
    { name: 'Utilised', value: cc.utilised, color: 'var(--color-primary)' },
    { name: 'Committed', value: cc.committed, color: 'var(--color-warning)' },
    { name: 'Available', value: cc.available, color: 'var(--color-success)' },
  ]
  const pct = (v) => (cc.budget ? ((v / cc.budget) * 100).toFixed(1) : '0.0')

  async function toggleStatus() {
    try {
      const status = cc.status === 'active' ? 'inactive' : 'active'
      await api(`/cost-centres/${cc._id}/status`, { method: 'PATCH', body: { status } })
      notify({ tone: 'success', message: `Cost centre ${status === 'active' ? 'activated' : 'deactivated'}` })
      refresh()
    } catch (e) {
      notify({ tone: 'danger', message: e.message })
    }
  }

  return (
    <Card className="flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Landmark className="size-5" aria-hidden />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-ink">{cc.code}</h2>
              <StatusBadge status={cc.status} />
            </div>
            <p className="text-sm text-muted">{cc.name}</p>
          </div>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" icon={IndianRupee} onClick={() => setRequesting(true)}>
              Budget Change
            </Button>
            <Button variant="outline" icon={Power} onClick={toggleStatus}>
              {cc.status === 'active' ? 'Deactivate' : 'Activate'}
            </Button>
            <Button icon={Pencil} onClick={() => setEditing(true)}>
              Edit Cost Centre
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
          { value: 'history', label: 'History' },
        ]}
      />
      {tab === 'overview' && (
        <>
          <dl className="grid gap-4 rounded-lg border border-line p-4 sm:grid-cols-3 lg:grid-cols-5">
            <div className="flex items-center gap-2">
              <Avatar name={personName(cc.owner)} size="sm" />
              <KeyValue label="Owner" value={cc.owner ? personName(cc.owner) : 'Unassigned'} />
            </div>
            <KeyValue label="Business Unit" value={cc.businessUnit?.name} />
            <KeyValue label="Department" value={cc.department?.name} />
            <KeyValue label="Fiscal Year" value={cc.fiscalYear} />
            <KeyValue label="Cost Centre Type" value={CC_CATEGORIES[cc.category]} />
          </dl>
          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="flex flex-col gap-3 p-4 lg:col-span-2">
              <h3 className="text-sm font-semibold text-ink">Budget Overview ({cc.fiscalYear})</h3>
              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <div className="relative size-40 shrink-0">
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={pie} dataKey="value" innerRadius={52} outerRadius={72} stroke="none">
                        {pie.map((p) => (
                          <Cell key={p.name} fill={p.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-sm font-bold text-ink">{compactInr(cc.budget)}</span>
                    <span className="text-xs text-muted">Annual Budget</span>
                  </div>
                </div>
                <ul className="flex flex-col gap-3 text-sm">
                  {pie.map((p) => (
                    <li key={p.name} className="flex items-start gap-2">
                      <span className="mt-1.5 size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
                      <span className="flex flex-col">
                        <span className="text-muted">{p.name}</span>
                        <span className="font-semibold text-ink">
                          {inr(p.value)} <span className="text-xs font-normal text-muted">({pct(p.value)}%)</span>
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
            <Card className="flex flex-col gap-3 p-4 lg:col-span-3">
              <h3 className="text-sm font-semibold text-ink">Monthly Allocation vs Spend</h3>
              <div className="h-56">
                <ResponsiveContainer>
                  <ComposedChart data={cc.monthly.map((m) => ({ ...m, label: MONTHS[m.month] }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tickFormatter={compactInr} tick={{ fontSize: 11 }} width={56} />
                    <Tooltip formatter={(v) => inr(v)} />
                    <Bar dataKey="allocated" name="Allocated" fill="var(--color-primary)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="committed" name="Spent" fill="var(--color-warning)" radius={[3, 3, 0, 0]} />
                    <Line dataKey="available" name="Available" stroke="var(--color-success)" strokeWidth={2} dot={{ r: 2 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        </>
      )}
      {(tab === 'overview' || tab === 'assignments') && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="flex flex-col">
            <CardHeader title={`Department & Employee Mapping (${cc.departments.length})`} />
            <Table
              columns={[
                { key: 'name', label: 'Department' },
                { key: 'employees', label: 'Employees' },
                { key: 'lead', label: 'Lead / Manager', render: (r) => r.lead || '–' },
              ]}
              rows={cc.departments}
              empty="No employees are mapped to this cost centre yet"
            />
          </Card>
          <Card className="flex flex-col">
            <CardHeader title={`Project Associations (${cc.projects.length})`} />
            <Table
              columns={[
                { key: 'code', label: 'Project Code' },
                { key: 'name', label: 'Project Name' },
                { key: 'budget', label: 'Budget', render: (r) => inr(r.budget) },
                {
                  key: 'utilisation',
                  label: 'Utilisation',
                  render: (r) => (
                    <div className="flex min-w-24 items-center gap-2">
                      <span className="w-9 text-xs">{r.utilisation}%</span>
                      <Progress value={r.utilisation} tone={r.utilisation > 90 ? 'danger' : 'success'} />
                    </div>
                  ),
                },
              ]}
              rows={cc.projects}
              empty="No projects linked"
            />
          </Card>
        </div>
      )}
      {tab === 'overview' && <ChangeRequestsPanel entityType="costCentre" entity={cc._id} title="Pending Budget Change Approvals" onDecided={refresh} />}
      {tab === 'history' && <AuditTable items={cc.history} />}
      {editing && (
        <SectionForm
          title={`Edit ${cc.code}`}
          path={`/cost-centres/${cc._id}`}
          fields={ccFields(opts, false)}
          initial={{ ...cc, businessUnit: refId(cc.businessUnit), department: refId(cc.department), owner: refId(cc.owner) }}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            notify({ tone: 'success', message: 'Cost centre updated' })
            refresh()
          }}
        />
      )}
      {requesting && (
        <BudgetRequestForm
          cc={cc}
          centres={opts.costCentres}
          onClose={() => setRequesting(false)}
          onSaved={() => {
            setRequesting(false)
            notify({ tone: 'success', message: 'Budget change submitted for approval' })
            refresh()
          }}
        />
      )}
    </Card>
  )
}

export default function CostCentresPage() {
  const opts = useOptions()
  const { isAdmin, user, notify } = useAuth()
  const canManage = isAdmin || user?.role === 'finance_manager'
  const [fy, setFy] = useState(currentFiscalYear())
  const [filters, setFilters] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(10)
  const [selected, setSelected] = useState(null)
  const [creating, setCreating] = useState(false)
  const { data: stats, mutate: mutateStats } = useSWR(`/cost-centres/stats${qs({ fiscalYear: fy })}`)
  const { data: list, mutate } = useSWR(`/cost-centres${qs({ ...filters, fiscalYear: fy, page, limit })}`)
  const set = (k) => (e) => {
    setFilters({ ...filters, [k]: e.target.value })
    setPage(1)
  }
  const refresh = () => {
    mutate()
    mutateStats()
  }
  const coding = stats?.coding

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Cost Centre Management"
        sub="Create, manage and monitor cost centres, budgets and financial coding for your organisation."
        actions={
          <>
            <Button variant="outline" icon={Download} onClick={() => downloadCsv(`/cost-centres/export${qs({ fiscalYear: fy })}`, 'cost-centres.csv').catch((e) => notify({ tone: 'danger', message: e.message }))}>
              Export
            </Button>
            {canManage && (
              <Button icon={Plus} onClick={() => setCreating(true)}>
                Create Cost Centre
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Landmark} label="Total Cost Centres" value={stats?.total ?? '–'} sub="All cost centres" />
        <StatCard icon={CheckCircle2} tone="success" label="Active Cost Centres" value={stats?.active ?? '–'} sub={`${stats?.activePct ?? 0}% of total`} />
        <StatCard icon={IndianRupee} tone="primary" label="Budget Allocated" value={stats ? compactInr(stats.budget) : '–'} sub={fy} />
        <StatCard icon={AlertTriangle} tone="warning" label="Unmapped Bookings" value={coding?.unmapped ?? '–'} sub="Requires attention" />
      </div>
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Field label="Search" htmlFor="cc-search" className="min-w-56 flex-1">
          <Input id="cc-search" icon={Search} placeholder="Search by code or cost centre name" value={filters.search} onChange={set('search')} />
        </Field>
        <Field label="Status" htmlFor="cc-status">
          <Select id="cc-status" value={filters.status} onChange={set('status')}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </Field>
        <Field label="Business Unit" htmlFor="cc-bu">
          <Select id="cc-bu" value={filters.businessUnit} onChange={set('businessUnit')}>
            <option value="">All</option>
            {opts.businessUnits.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Department" htmlFor="cc-dept">
          <Select id="cc-dept" value={filters.department} onChange={set('department')}>
            <option value="">All</option>
            {opts.departments.map((d) => (
              <option key={d._id} value={d._id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Fiscal Year" htmlFor="cc-fy">
          <Select id="cc-fy" value={fy} onChange={(e) => setFy(e.target.value)}>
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
        <CardHeader title={`Cost Centres Directory (${list?.total ?? 0})`} />
        <Table
          columns={[
            { key: 'code', label: 'Code', render: (r) => <span className="font-medium text-primary">{r.code}</span> },
            { key: 'name', label: 'Cost Centre' },
            { key: 'bu', label: 'Business Unit', render: (r) => r.businessUnit?.name || '–' },
            { key: 'dept', label: 'Department', render: (r) => r.department?.name || '–' },
            {
              key: 'owner',
              label: 'Owner',
              render: (r) =>
                r.owner ? (
                  <span className="flex items-center gap-2">
                    <Avatar name={personName(r.owner)} size="xs" />
                    {personName(r.owner)}
                  </span>
                ) : (
                  '–'
                ),
            },
            { key: 'budget', label: 'Annual Budget', render: (r) => inr(r.budget) },
            { key: 'available', label: 'Available', render: (r) => inr(r.available) },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ]}
          rows={list?.items || []}
          onRowClick={(r) => setSelected(r._id)}
          selectedKey={selected}
          empty="No cost centres yet. Create your first cost centre to start coding bookings."
        />
        <Pagination page={page} total={list?.total || 0} limit={limit} onChange={setPage} label="cost centres" />
        <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-2 text-xs text-muted">
          <label htmlFor="cc-rows">Rows per page</label>
          <Select id="cc-rows" className="w-20" value={limit} onChange={(e) => (setLimit(Number(e.target.value)), setPage(1))}>
            {[5, 10, 25, 50].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </Select>
        </div>
      </Card>
      {selected && <CostCentreDetail id={selected} canManage={canManage} onChanged={refresh} />}
      {coding && (
        <Card className="flex flex-col gap-4 p-5">
          <CardHeader title="Financial Coding Validation" icon={ShieldCheck} className="p-0" />
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="grid grid-cols-3 gap-3 lg:col-span-1">
              <div className="flex flex-col gap-1 rounded-lg bg-success/10 p-3">
                <span className="text-xs text-muted">Mapped</span>
                <span className="text-xl font-bold text-ink">{coding.mapped}</span>
                <span className="text-xs text-success">{coding.mappedPct}%</span>
              </div>
              <div className="flex flex-col gap-1 rounded-lg bg-warning/10 p-3">
                <span className="text-xs text-muted">Unmapped</span>
                <span className="text-xl font-bold text-ink">{coding.unmapped}</span>
                <span className="text-xs text-warning">{coding.unmappedPct}%</span>
              </div>
              <div className="flex flex-col gap-1 rounded-lg bg-danger/10 p-3">
                <span className="text-xs text-muted">Exceptions</span>
                <span className="text-xl font-bold text-ink">{coding.exceptions}</span>
              </div>
            </div>
            <div className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
              <h4 className="font-semibold text-ink">Coding Rules</h4>
              {['Cost centre code is mandatory at booking stage', 'Cost centre validated against employee profile', 'Cost centre required at invoice stage', 'Exceptions require admin approval'].map((r) => (
                <p key={r} className="flex items-center justify-between gap-2 text-muted">
                  {r}
                  <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
                </p>
              ))}
            </div>
            <div className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
              <h4 className="font-semibold text-ink">Exceptions Requiring Attention</h4>
              {coding.breakdown.map((b) => (
                <p key={b.label} className="flex items-center justify-between text-muted">
                  {b.label}
                  <Badge tone={b.count ? 'warning' : 'neutral'}>{b.count}</Badge>
                </p>
              ))}
            </div>
          </div>
        </Card>
      )}
      {creating && (
        <SectionForm
          title="Create Cost Centre"
          method="POST"
          path="/cost-centres"
          submitLabel="Create Cost Centre"
          fields={ccFields(opts, true)}
          initial={{ category: 'operational', fiscalYear: fy }}
          onClose={() => setCreating(false)}
          onSaved={(cc) => {
            setCreating(false)
            notify({ tone: 'success', message: `Cost centre ${cc.code} created` })
            refresh()
            setSelected(cc._id)
          }}
        />
      )}
    </div>
  )
}

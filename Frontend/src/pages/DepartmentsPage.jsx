import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { CheckCircle2, Clock, Layers, Mail, Pencil, Plus, Search, Users } from 'lucide-react'
import { api, qs } from '../lib/api'
import { fmtDateTime, inr, personName } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Field, Input, KeyValue, Modal, Pagination, Progress, Select, StatCard, StatusBadge, Table, Tabs, Textarea } from '../components/ui'
import { ActivityPanel, ChangeRequestsPanel, DocumentsPanel, Loading, PageHeader, useOptions } from '../components/panels'

const COLORS = ['var(--color-primary)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-accent)', 'var(--color-sky)']
const EMPTY = { name: '', code: '', branch: '', businessUnit: '', head: '', assistantManager: '', backupApprover: '', travelPolicy: '', description: '', budgetAllocated: '' }

function DeptForm({ initial, onClose, onSaved }) {
  const opts = useOptions()
  const editing = Boolean(initial?._id)
  const [form, setForm] = useState(() => (initial ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, initial[k]?._id || initial[k] || EMPTY[k]])) : EMPTY))
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const people = (k, label, required) => (
    <Field label={label} required={required} htmlFor={`d-${k}`} error={errors[k]}>
      <Select id={`d-${k}`} value={form[k]} error={errors[k]} onChange={set(k)}>
        <option value="">Select</option>
        {opts.employees.map((e) => (
          <option key={e._id} value={e._id}>
            {personName(e)} — {e.designation}
          </option>
        ))}
      </Select>
    </Field>
  )

  async function save() {
    setBusy(true)
    setError('')
    setErrors({})
    try {
      const res = await api(editing ? `/departments/${initial._id}` : '/departments', { method: editing ? 'PUT' : 'POST', body: { ...form, budgetAllocated: form.budgetAllocated || 0 } })
      onSaved(res, editing)
    } catch (e) {
      setError(e.message)
      setErrors(e.fields || {})
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={editing ? `Edit ${initial.name}` : 'Add Department'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Save Department
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{error}</Alert>}
        {editing && <Alert tone="info">Changes to department head require approval.</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Department name" required htmlFor="d-name" error={errors.name}>
            <Input id="d-name" value={form.name} error={errors.name} onChange={set('name')} />
          </Field>
          <Field label="Department code" required htmlFor="d-code" error={errors.code}>
            <Input id="d-code" value={form.code} error={errors.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
          </Field>
          <Field label="Branch" required htmlFor="d-branch" error={errors.branch}>
            <Select id="d-branch" value={form.branch} error={errors.branch} onChange={set('branch')}>
              <option value="">Select branch</option>
              {opts.branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Business unit" htmlFor="d-bu">
            <Select id="d-bu" value={form.businessUnit} onChange={set('businessUnit')}>
              <option value="">None</option>
              {opts.businessUnits.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          {people('head', 'Department head')}
          {people('assistantManager', 'Assistant manager')}
          {people('backupApprover', 'Backup approver (optional)')}
          <Field label="Travel policy" htmlFor="d-policy">
            <Select id="d-policy" value={form.travelPolicy} onChange={set('travelPolicy')}>
              <option value="">None</option>
              {opts.policies.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name} v{p.version}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Allocated budget (INR)" htmlFor="d-budget" error={errors.budgetAllocated}>
            <Input id="d-budget" type="number" min="0" value={form.budgetAllocated} onChange={set('budgetAllocated')} />
          </Field>
          <Field label="Description" htmlFor="d-desc" className="sm:col-span-2">
            <Textarea id="d-desc" rows={3} value={form.description} onChange={set('description')} />
          </Field>
        </div>
      </div>
    </Modal>
  )
}

function CostCentreModal({ dept, onClose, onDone }) {
  const [form, setForm] = useState({ code: '', name: '', type: 'secondary' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    setError('')
    try {
      const res = await api(`/departments/${dept._id}/cost-centres`, { method: 'POST', body: form })
      onDone(res)
    } catch (e) {
      setError(e.message)
      setErrors(e.fields || {})
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Add cost centre"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Submit
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Code" required htmlFor="cc-code" error={errors.code}>
          <Input id="cc-code" placeholder="CC-ENG-03" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Name" required htmlFor="cc-name" error={errors.name}>
          <Input id="cc-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Type" htmlFor="cc-type">
          <Select id="cc-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option value="primary">Primary</option>
            <option value="secondary">Secondary</option>
          </Select>
        </Field>
        <Alert tone="info">New cost centres require approval before they become active.</Alert>
      </div>
    </Modal>
  )
}

function StatusModal({ dept, onClose, onDone }) {
  const next = dept.status === 'active' ? 'inactive' : 'active'
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function go() {
    setBusy(true)
    try {
      await api(`/departments/${dept._id}/status`, { method: 'POST', body: { status: next, reason } })
      onDone(next)
    } catch (e) {
      setError(e.fields?.reason || e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`${next === 'inactive' ? 'Deactivate' : 'Activate'} ${dept.name}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={next === 'inactive' ? 'danger' : 'primary'} loading={busy} onClick={go}>
            Confirm
          </Button>
        </>
      }
    >
      <Field label="Reason" required htmlFor="ds-reason" error={error}>
        <Textarea id="ds-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  )
}

export default function DepartmentsPage() {
  const { isAdmin, notify } = useAuth()
  const opts = useOptions()
  const [filters, setFilters] = useState({ search: '', branch: '', status: '', head: '', page: 1 })
  const [search, setSearch] = useState('')
  const { data: list, mutate: mutateList } = useSWR(`/departments${qs({ ...filters, limit: 10 })}`)
  const { data: stats, mutate: mutateStats } = useSWR('/departments/stats')
  const [selectedId, setSelectedId] = useState(null)
  const { data: dept, mutate: mutateDept } = useSWR(selectedId ? `/departments/${selectedId}` : null)
  const [tab, setTab] = useState('overview')
  const [modal, setModal] = useState(null)

  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => ({ ...f, search, page: 1 })), 300)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => {
    if (!selectedId && list?.items?.length) setSelectedId(list.items[0]._id)
  }, [list, selectedId])

  const refresh = () => {
    mutateList()
    mutateStats()
    mutateDept()
  }
  const budgetPct = dept?.budgetAllocated ? Math.min(100, (dept.summary.ytdSpend / dept.budgetAllocated) * 100) : 0

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Departments"
        sub="Manage departments, department heads, employees, cost centres and travel policy association."
        actions={
          isAdmin && (
            <Button icon={Plus} onClick={() => setModal({ type: 'form' })}>
              Add Department
            </Button>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Layers} label="Total Departments" value={stats?.total ?? '–'} sub={`Across ${stats?.branches ?? 0} branches`} />
        <StatCard icon={CheckCircle2} tone="success" label="Active Departments" value={stats?.active ?? '–'} sub={stats?.total ? `${Math.round((stats.active / stats.total) * 100)}% of total` : ''} />
        <StatCard icon={Users} tone="accent" label="Total Employees" value={stats?.employees ?? '–'} sub="Across all departments" />
        <StatCard icon={Clock} tone="warning" label="Pending Changes" value={stats?.pending ?? '–'} sub="Awaiting your approval" />
      </div>

      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Input aria-label="Search department" icon={Search} placeholder="Search department name or code..." value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-56 flex-1" />
        <Field label="Branch" htmlFor="df-branch">
          <Select id="df-branch" value={filters.branch} onChange={(e) => setFilters({ ...filters, branch: e.target.value, page: 1 })}>
            <option value="">All Branches</option>
            {opts.branches.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status" htmlFor="df-status">
          <Select id="df-status" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}>
            <option value="">All Status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </Field>
        <Field label="Department Head" htmlFor="df-head">
          <Select id="df-head" value={filters.head} onChange={(e) => setFilters({ ...filters, head: e.target.value, page: 1 })}>
            <option value="">All Managers</option>
            {opts.employees.map((e) => (
              <option key={e._id} value={e._id}>
                {personName(e)}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      <Card>
        <CardHeader title={`Department Directory (${list?.total ?? 0})`} />
        {!list ? (
          <Loading />
        ) : (
          <>
            <Table
              rows={list.items}
              selectedKey={selectedId}
              onRowClick={(d) => {
                setSelectedId(d._id)
                setTab('overview')
              }}
              empty="No departments match your filters"
              columns={[
                { key: 'name', label: 'Department', render: (d) => <span className="font-medium">{d.name}</span> },
                { key: 'code', label: 'Department Code' },
                { key: 'branch', label: 'Branch', render: (d) => d.branch?.name || '–' },
                { key: 'head', label: 'Department Head', render: (d) => (d.head ? <span className="flex items-center gap-2"><Avatar name={personName(d.head)} size="sm" />{personName(d.head)}</span> : '–') },
                { key: 'employees', label: 'Employees' },
                { key: 'primaryCostCentre', label: 'Cost Centre', render: (d) => d.primaryCostCentre || '–' },
                { key: 'policy', label: 'Travel Policy', render: (d) => d.travelPolicy?.name || '–' },
                { key: 'status', label: 'Status', render: (d) => <StatusBadge status={d.status} /> },
              ]}
            />
            <Pagination page={filters.page} total={list.total} limit={10} onChange={(page) => setFilters({ ...filters, page })} label="departments" />
          </>
        )}
      </Card>

      {dept && (
        <Card className="flex flex-col gap-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="flex items-center gap-2 text-xl font-bold">
                {dept.name} <StatusBadge status={dept.status} />
              </h2>
              <p className="text-sm text-muted">
                {dept.code} · {dept.branch?.name} {dept.businessUnit && `· ${dept.businessUnit.name}`}
              </p>
            </div>
            {isAdmin && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" icon={Pencil} onClick={() => setModal({ type: 'form', dept })}>
                  Edit Department
                </Button>
                <Button size="sm" variant="outline" onClick={() => setModal({ type: 'cc' })}>
                  Add Cost Centre
                </Button>
                <Button size="sm" variant={dept.status === 'active' ? 'danger' : 'primary'} onClick={() => setModal({ type: 'status' })}>
                  {dept.status === 'active' ? 'Deactivate' : 'Activate'}
                </Button>
              </div>
            )}
          </div>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'overview', label: 'Overview' },
              { value: 'employees', label: `Employees (${dept.summary.employees})` },
              { value: 'costCentres', label: `Cost Centres (${dept.summary.costCentres})` },
              { value: 'documents', label: 'Documents' },
              { value: 'activity', label: 'Activity' },
            ]}
          />
          {tab === 'overview' && (
            <div className="grid gap-5 lg:grid-cols-3">
              <Card className="flex flex-col gap-3 p-4">
                <p className="font-semibold">Department Head</p>
                {dept.head ? (
                  <div className="flex items-center gap-3">
                    <Avatar name={personName(dept.head)} size="lg" />
                    <div className="flex flex-col text-sm">
                      <span className="flex items-center gap-2 font-semibold">
                        {personName(dept.head)} <Badge tone="success">Department Head</Badge>
                      </span>
                      <span className="text-xs text-muted">{dept.head.designation}</span>
                      <a href={`mailto:${dept.head.email}`} className="flex items-center gap-1 text-xs text-primary">
                        <Mail className="size-3" aria-hidden /> {dept.head.email}
                      </a>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-muted">No head assigned.</p>
                )}
                <KeyValue label="Assistant manager" value={personName(dept.assistantManager)} />
                <KeyValue label="Backup approver" value={personName(dept.backupApprover)} />
                <KeyValue label="Description" value={dept.description} />
              </Card>
              <Card className="flex flex-col gap-3 p-4">
                <p className="font-semibold">Department Summary</p>
                <KeyValue label="Branch" value={dept.branch?.name} />
                <KeyValue label="Employees" value={dept.summary.employees} />
                <KeyValue label="Cost Centres" value={dept.summary.costCentres} />
                <KeyValue label="Active Bookings (This Month)" value={dept.summary.activeBookings} />
                <KeyValue label="Travel Policy" value={dept.travelPolicy ? `${dept.travelPolicy.name} v${dept.travelPolicy.version}` : '–'} />
              </Card>
              <Card className="flex flex-col gap-3 p-4">
                <p className="font-semibold">Budget Reference</p>
                <p className="text-xs text-muted">Reference only — financial commitments are managed by Finance.</p>
                <KeyValue label="Allocated Budget" value={inr(dept.budgetAllocated || 0)} />
                <KeyValue label="Utilised (YTD)" value={`${inr(dept.summary.ytdSpend)} (${budgetPct.toFixed(1)}%)`} />
                <Progress value={budgetPct} />
                {dept.gradeBreakdown.length > 0 && (
                  <div className="flex items-center gap-3">
                    <div className="size-24">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={dept.gradeBreakdown} dataKey="count" nameKey="grade" innerRadius={26} outerRadius={42}>
                            {dept.gradeBreakdown.map((g, i) => (
                              <Cell key={g.grade || i} fill={COLORS[i % COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <ul className="flex flex-col gap-1 text-xs">
                      {dept.gradeBreakdown.map((g, i) => (
                        <li key={g.grade || i} className="flex items-center gap-1.5">
                          <span className="size-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} aria-hidden />
                          {g.grade || 'Ungraded'}: {g.count}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Card>
            </div>
          )}
          {tab === 'employees' && (
            <Table
              rows={dept.employeesList}
              empty="No employees in this department"
              columns={[
                { key: 'name', label: 'Employee', render: (e) => <span className="flex items-center gap-2"><Avatar name={personName(e)} size="sm" />{personName(e)}</span> },
                { key: 'designation', label: 'Designation' },
                { key: 'grade', label: 'Grade' },
                { key: 'branch', label: 'Branch', render: (e) => e.branch?.name || '–' },
                { key: 'email', label: 'Email' },
              ]}
            />
          )}
          {tab === 'costCentres' && (
            <Table
              rows={dept.costCentresList}
              empty="No cost centres mapped"
              columns={[
                { key: 'code', label: 'Cost Centre Code' },
                { key: 'name', label: 'Cost Centre Name' },
                { key: 'type', label: 'Type', render: (c) => <span className="capitalize">{c.type}</span> },
                { key: 'status', label: 'Status', render: (c) => <StatusBadge status={c.status} /> },
              ]}
            />
          )}
          {tab === 'documents' && <DocumentsPanel entityType="department" entity={dept._id} title="Department Documents" compact />}
          {tab === 'activity' && <ActivityPanel path={`/departments/${dept._id}/activity`} title="Department Activity / Audit Log" />}
          <p className="text-xs text-muted">Last updated {fmtDateTime(dept.updatedAt)} {dept.updatedBy && `by ${dept.updatedBy}`}</p>
        </Card>
      )}

      <ChangeRequestsPanel entityType="department" title="Pending Department Change Approvals" onDecided={refresh} />

      {modal?.type === 'form' && (
        <DeptForm
          initial={modal.dept}
          onClose={() => setModal(null)}
          onSaved={(res, editing) => {
            setModal(null)
            if (!editing) setSelectedId(res._id)
            notify({ title: editing ? (res.changeRequest ? 'Change submitted for approval' : 'Department updated') : 'Department created' })
            refresh()
          }}
        />
      )}
      {modal?.type === 'cc' && dept && (
        <CostCentreModal
          dept={dept}
          onClose={() => setModal(null)}
          onDone={() => {
            setModal(null)
            notify({ title: 'Cost centre submitted', message: 'It will become active once approved.' })
            refresh()
          }}
        />
      )}
      {modal?.type === 'status' && dept && (
        <StatusModal
          dept={dept}
          onClose={() => setModal(null)}
          onDone={(s) => {
            setModal(null)
            notify({ title: s === 'active' ? 'Department activated' : 'Department deactivated' })
            refresh()
          }}
        />
      )}
    </div>
  )
}

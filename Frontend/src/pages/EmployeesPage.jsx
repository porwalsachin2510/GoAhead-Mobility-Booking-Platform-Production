import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import useSWR from 'swr'
import { CheckCircle2, Download, Mail, RotateCcw, Search, UserPlus, UserRoundCheck, Users } from 'lucide-react'
import { api, qs } from '../lib/api'
import { ROLE_LABELS, fmtDate, fmtDateTime } from '../lib/format'
import { downloadCsv, readinessTone } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Avatar, Badge, Button, Card, CardHeader, Field, Input, KeyValue, Pagination, Progress, Ring, Select, StatCard, StatusBadge, Table } from '../components/ui'
import { ActivityPanel, PageHeader, useOptions } from '../components/panels'
import { SectionForm } from '../components/SectionForm'

const EMPTY_FILTERS = { search: '', department: '', branch: '', businessUnit: '', costCentre: '', role: '', status: '', profile: '' }

function EmployeeSnapshot({ id }) {
  const { data: e } = useSWR(id ? `/employees/${id}` : null)
  if (!e) return null
  const r = e.readiness || {}
  return (
    <Card className="flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Avatar name={e.name} size="lg" />
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="info">{e.employeeCode}</Badge>
              <StatusBadge status={e.status} />
            </div>
            <h2 className="text-xl font-bold text-ink">{e.name}</h2>
            <p className="text-sm text-muted">{e.designation || ROLE_LABELS[e.role] || e.roleName}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/employees/${e._id}`}>
            <Button variant="outline">Open Profile</Button>
          </Link>
          <Link to={`/employees/${e._id}/traveller`}>
            <Button variant="outline">Traveller Profile</Button>
          </Link>
          <Link to={`/employees/${e._id}/access`}>
            <Button>Access & Roles</Button>
          </Link>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col gap-3 p-4">
          <h3 className="text-sm font-semibold text-ink">Personal & Employment</h3>
          <dl className="grid grid-cols-2 gap-3">
            <KeyValue label="Corporate Email" value={e.email} />
            <KeyValue label="Phone" value={e.phone ? `${e.phoneCountryCode} ${e.phone}` : ''} />
            <KeyValue label="Date of Joining" value={fmtDate(e.joinedAt)} />
            <KeyValue label="Employment Type" value={e.employmentType} />
            <KeyValue label="Department" value={e.department?.name} />
            <KeyValue label="Branch" value={e.branch?.name} />
            <KeyValue label="Business Unit" value={e.businessUnit?.name} />
            <KeyValue label="Cost Centre" value={e.costCentre ? `${e.costCentre.code} – ${e.costCentre.name}` : ''} />
            <KeyValue label="Manager" value={e.manager?.name} />
            <KeyValue label="Primary Project" value={e.project ? `${e.project.code} – ${e.project.name}` : ''} />
          </dl>
        </Card>
        <Card className="flex flex-col gap-3 p-4">
          <h3 className="text-sm font-semibold text-ink">Role & Access Summary</h3>
          <dl className="grid grid-cols-2 gap-3">
            <KeyValue label="Role" value={e.roleName || ROLE_LABELS[e.role]} />
            <KeyValue label="Can Book Travel" value={e.permissions?.bookSelf ? 'Yes' : 'No'} />
            <KeyValue label="Can Approve" value={e.permissions?.canApprove ? 'Yes' : 'No'} />
            <KeyValue label="Approval Limit" value={e.approvalLimit ? `₹${Number(e.approvalLimit).toLocaleString('en-IN')} / trip` : '–'} />
            <KeyValue label="Approver" value={e.approver?.name} />
            <KeyValue label="Backup Approver" value={e.backupApprover?.name} />
          </dl>
        </Card>
        <Card className="flex flex-col gap-3 p-4">
          <h3 className="text-sm font-semibold text-ink">Traveller Profile Readiness</h3>
          <div className="flex items-center gap-4">
            <Ring value={r.percent || 0} tone={`var(--color-${readinessTone(r.percent || 0)})`}>
              <span className="text-lg font-bold text-ink">{r.percent || 0}%</span>
            </Ring>
            <ul className="flex flex-1 flex-col gap-1.5 text-xs">
              {(r.checks || []).map((it) => (
                <li key={it.key} className="flex items-center justify-between gap-2">
                  <span className="text-muted">{it.label}</span>
                  <span className={it.done ? 'text-success' : it.optional ? 'text-muted' : 'text-warning'}>{it.done ? 'Completed' : it.optional ? 'Optional' : 'Missing'}</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-3 p-4">
          <h3 className="text-sm font-semibold text-ink">Invitation & Account Status</h3>
          <dl className="grid grid-cols-2 gap-3">
            <KeyValue label="Invitation Email" value={e.invitation?.email || e.email} />
            <KeyValue label="Invited On" value={fmtDateTime(e.invitation?.createdAt)} />
            <KeyValue label="Invitation Status" value={e.invitation?.status || (e.account?.exists ? 'accepted' : 'not invited')} />
            <KeyValue label="Account Status" value={e.account?.exists ? e.account.status : 'No account'} />
            <KeyValue label="Last Login" value={fmtDateTime(e.account?.lastLoginAt)} />
          </dl>
        </Card>
        <ActivityPanel path={`/employees/${e._id}/activity?limit=5`} title="Recent Employee Activity" />
      </div>
    </Card>
  )
}

export default function EmployeesPage() {
  const opts = useOptions()
  const navigate = useNavigate()
  const { isAdmin, notify } = useAuth()
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(10)
  const [selected, setSelected] = useState(null)
  const [adding, setAdding] = useState(false)
  const { data: stats, mutate: mutateStats } = useSWR('/employees/stats')
  const { data: list, mutate } = useSWR(`/employees${qs({ ...filters, page, limit })}`)
  const { data: roles } = useSWR('/roles?limit=50')
  const set = (k) => (e) => {
    setFilters({ ...filters, [k]: e.target.value })
    setPage(1)
  }
  const selectedId = selected || list?.items?.[0]?._id

  const roleOptions = roles?.items?.length ? roles.items.filter((r) => r.status === 'active').map((r) => [r.systemKey || r.code, r.name]) : Object.entries(ROLE_LABELS)
  const filterSelect = (k, label, items) => (
    <Field label={label} htmlFor={`f-${k}`}>
      <Select id={`f-${k}`} value={filters[k]} onChange={set(k)}>
        <option value="">All</option>
        {items.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </Select>
    </Field>
  )

  const columns = [
    { key: 'employeeCode', label: 'Emp. ID', className: 'whitespace-nowrap text-xs text-muted' },
    {
      key: 'name',
      label: 'Employee',
      render: (r) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={r.name} size="sm" />
          <span className="font-medium text-ink">{r.name}</span>
        </div>
      ),
    },
    { key: 'email', label: 'Email', className: 'text-muted' },
    { key: 'department', label: 'Department', render: (r) => r.department?.name || '–' },
    { key: 'branch', label: 'Branch', render: (r) => r.branch?.name || '–' },
    { key: 'role', label: 'Role', render: (r) => r.designation || ROLE_LABELS[r.role] || r.role },
    { key: 'manager', label: 'Manager', render: (r) => r.manager?.name || '–' },
    { key: 'costCentre', label: 'Cost Centre', render: (r) => r.costCentre?.code || '–' },
    { key: 'status', label: 'Account', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'readiness',
      label: 'Traveller Profile',
      render: (r) => (
        <div className="flex w-28 items-center gap-2">
          <span className="w-9 text-xs font-medium text-ink">{r.readiness}%</span>
          <Progress value={r.readiness} tone={readinessTone(r.readiness)} />
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Employee & Traveller Directory"
        sub="Manage employees, access and traveller readiness across your organisation."
        actions={
          <>
            <Button variant="outline" icon={Download} onClick={() => downloadCsv(`/employees/export${qs(filters)}`, 'employees.csv').catch((e) => notify({ tone: 'danger', message: e.message }))}>
              Export
            </Button>
            {isAdmin && (
              <>
                <Button variant="outline" icon={UserPlus} onClick={() => setAdding(true)}>
                  Add Employee
                </Button>
                <Button icon={Mail} onClick={() => navigate('/employees/invitations')}>
                  Invite Employee
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Users} label="Total Employees" value={stats?.total ?? '–'} sub="All employees" />
        <StatCard icon={UserRoundCheck} tone="success" label="Active Employees" value={stats?.active ?? '–'} sub={`${stats?.activePercent ?? 0}% of total`} />
        <StatCard icon={Mail} tone="warning" label="Invitations Pending" value={stats?.invitationsPending ?? '–'} sub="Awaiting acceptance" link={{ to: '/employees/invitations', label: 'View invitations' }} />
        <StatCard
          icon={CheckCircle2}
          tone="accent"
          label="Traveller Profiles Incomplete"
          value={stats?.profilesIncomplete ?? '–'}
          sub="Require attention"
          link="Show incomplete"
          onClick={() => {
            setFilters({ ...EMPTY_FILTERS, profile: 'incomplete' })
            setPage(1)
          }}
        />
      </div>

      <Card className="flex flex-col gap-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search" htmlFor="f-search" className="lg:col-span-2">
            <Input id="f-search" icon={Search} placeholder="Search by name, ID, email or phone" value={filters.search} onChange={set('search')} />
          </Field>
          {filterSelect('department', 'Department', opts.departments.map((d) => [d._id, d.name]))}
          {filterSelect('branch', 'Branch', opts.branches.map((b) => [b._id, b.name]))}
          {filterSelect('businessUnit', 'Business Unit', opts.businessUnits.map((b) => [b._id, b.name]))}
          {filterSelect('costCentre', 'Cost Centre', opts.costCentres.map((c) => [c._id, `${c.code} – ${c.name}`]))}
          {filterSelect('role', 'Role', roleOptions)}
          {filterSelect('status', 'Account Status', [
            ['active', 'Active'],
            ['invited', 'Invited'],
            ['suspended', 'Suspended'],
            ['inactive', 'Inactive'],
          ])}
          {filterSelect('profile', 'Traveller Profile', [
            ['complete', 'Complete'],
            ['incomplete', 'Incomplete'],
          ])}
        </div>
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            icon={RotateCcw}
            onClick={() => {
              setFilters(EMPTY_FILTERS)
              setPage(1)
            }}
          >
            Clear Filters
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader title={`Employees Directory (${list?.total ?? 0})`} />
        <Table columns={columns} rows={list?.items} selectedKey={selectedId} onRowClick={(r) => setSelected(r._id)} empty="No employees match these filters" />
        <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <Pagination page={page} total={list?.total || 0} limit={limit} onChange={setPage} label="employees" />
          <label className="flex items-center gap-2 text-xs text-muted">
            Rows per page
            <Select
              aria-label="Rows per page"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value))
                setPage(1)
              }}
              className="w-20"
            >
              {[10, 25, 50].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </label>
        </div>
      </Card>

      {selectedId && <EmployeeSnapshot id={selectedId} />}

      {adding && (
        <SectionForm
          title="Add Employee"
          path="/employees"
          method="POST"
          submitLabel="Create Employee"
          note="This adds the employee to your directory. Send an invitation separately so they can sign in."
          fields={[
            { key: 'firstName', label: 'First name', required: true },
            { key: 'lastName', label: 'Last name', required: true },
            { key: 'email', label: 'Corporate email', type: 'email', required: true },
            { key: 'phone', label: 'Phone' },
            { key: 'designation', label: 'Job title' },
            { key: 'role', label: 'Role', type: 'select', options: roleOptions, required: true },
            { key: 'department', label: 'Department', type: 'select', options: opts.departments.map((d) => [d._id, d.name]) },
            { key: 'branch', label: 'Branch', type: 'select', options: opts.branches.map((b) => [b._id, b.name]) },
            { key: 'businessUnit', label: 'Business unit', type: 'select', options: opts.businessUnits.map((b) => [b._id, b.name]) },
            { key: 'costCentre', label: 'Cost centre', type: 'select', options: opts.costCentres.map((c) => [c._id, `${c.code} – ${c.name}`]) },
            { key: 'manager', label: 'Reporting manager', type: 'select', options: opts.employees.map((e) => [e._id, `${e.firstName} ${e.lastName}`]) },
            { key: 'joinedAt', label: 'Date of joining', type: 'date', skipEmpty: true },
          ]}
          initial={{ role: 'employee' }}
          onClose={() => setAdding(false)}
          onSaved={(res) => {
            setAdding(false)
            mutate()
            mutateStats()
            notify({ tone: 'success', message: `Employee ${res.employeeCode} created` })
            setSelected(res._id)
          }}
        />
      )}
    </div>
  )
}

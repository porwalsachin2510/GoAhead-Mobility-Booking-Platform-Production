import { useDeferredValue, useState } from 'react'
import useSWR from 'swr'
import { BookOpen, Download, FileCheck2, Headphones, Info, PlayCircle, Plus, Search, ShieldCheck, UserCog, UserMinus, Users } from 'lucide-react'
import { api, qs } from '../lib/api'
import { fmtDate, fmtDateTime, personName } from '../lib/format'
import { GRADES } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Field, Input, Modal, Pagination, Select, StatCard, StatusBadge, Table, Tabs, Textarea, cn } from '../components/ui'
import { PageHeader, useOptions } from '../components/panels'
import { Checklist, HelpCards, MultiPick, Timeline, exportRows } from '../components/insights'

const PRIORITIES = { 1: 'Company Level', 2: 'Department Level', 3: 'Business Unit Level', 4: 'Project / Special', 5: 'Executive Override' }
const ADMIN = ['company_owner', 'corporate_admin']
const MANAGE = [...ADMIN, 'travel_manager']
const EMPTY_FILTERS = { policy: '', department: '', branch: '', businessUnit: '', grade: '', status: '', from: '', to: '' }
const today = () => new Date().toISOString().slice(0, 10)
const blankForm = () => ({ policy: '', applyTo: 'group', departments: [], branches: [], businessUnits: [], grades: [], employees: [], effectiveFrom: today(), effectiveTo: '', noEnd: false, priority: 2, notes: '' })

function toPayload(f) {
  const { noEnd, ...rest } = f
  return { ...rest, effectiveTo: noEnd || !f.effectiveTo ? null : f.effectiveTo, priority: Number(f.priority) }
}

function Directory({ filters, canManage, isAdmin, userId, onChanged }) {
  const { notify } = useAuth()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const q = useDeferredValue(search)
  const { data, mutate } = useSWR(`/policy-assignments${qs({ ...filters, search: q, page, limit: 8 })}`)

  async function act(path, body, msg) {
    try {
      await api(path, { method: 'POST', body })
      notify({ tone: 'success', message: msg })
      mutate()
      onChanged()
    } catch (e) {
      notify({ tone: 'danger', message: e.message })
    }
  }

  return (
    <Card className="flex flex-col gap-3">
      <CardHeader
        title="Policy Assignment Directory"
        action={<Input icon={Search} aria-label="Search policies" placeholder="Search policies…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} className="w-52" />}
      />
      <Table
        empty="No assignments match these filters"
        columns={[
          { key: 'name', label: 'Policy', render: (a) => (<div className="flex flex-col"><span className="font-medium text-ink">{a.policy?.name}</span><span className="text-xs text-muted">{a.policy?.code}</span></div>) },
          { key: 'type', label: 'Scope Type', render: (a) => a.type },
          { key: 'target', label: 'Scope Target', render: (a) => <span className="text-xs">{a.target}</span> },
          { key: 'emp', label: 'Employees', className: 'text-right', render: (a) => a.assignedEmployees.toLocaleString('en-IN') },
          { key: 'from', label: 'Effective', render: (a) => <span className="whitespace-nowrap text-xs">{fmtDate(a.effectiveFrom)}{a.effectiveTo ? ` – ${fmtDate(a.effectiveTo)}` : ''}</span> },
          { key: 'pri', label: 'Priority', render: (a) => <span className="text-xs">{a.priority} · {a.priorityLabel}</span> },
          { key: 'status', label: 'Status', render: (a) => <StatusBadge status={a.status} /> },
          {
            key: 'act',
            label: <span className="sr-only">Actions</span>,
            render: (a) => (
              <div className="flex justify-end gap-1.5">
                {canManage && a.status === 'draft' && <Button size="sm" variant="outline" onClick={() => act(`/policy-assignments/${a._id}/submit`, {}, 'Assignment submitted')}>Submit</Button>}
                {isAdmin && a.status === 'pending_approval' && String(a.createdByUser) !== String(userId) && (
                  <>
                    <Button size="sm" variant="danger" onClick={() => act(`/policy-assignments/${a._id}/decide`, { decision: 'rejected' }, 'Assignment rejected')}>Reject</Button>
                    <Button size="sm" onClick={() => act(`/policy-assignments/${a._id}/decide`, { decision: 'approved' }, 'Assignment approved')}>Approve</Button>
                  </>
                )}
                {canManage && ['active', 'draft'].includes(a.status) && <Button size="sm" variant="ghost" onClick={() => act(`/policy-assignments/${a._id}/status`, { status: 'inactive' }, 'Assignment removed')}>Remove</Button>}
              </div>
            ),
          },
        ]}
        rows={data?.items || []}
      />
      {data && <Pagination page={page} total={data.total} limit={data.limit} onChange={setPage} label="assignments" />}
    </Card>
  )
}

function Filters({ filters, setFilters, opts }) {
  const set = (k, v) => setFilters({ ...filters, [k]: v })
  const sel = (key, label, list, all) => (
    <Field label={label} htmlFor={`f-${key}`}>
      <Select id={`f-${key}`} value={filters[key]} onChange={(e) => set(key, e.target.value)}>
        <option value="">{all}</option>
        {list.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
      </Select>
    </Field>
  )
  return (
    <Card className="flex flex-col gap-4 pb-5">
      <CardHeader title="Filters" action={<Button size="sm" variant="ghost" onClick={() => setFilters(EMPTY_FILTERS)}>Clear Filters</Button>} />
      <div className="grid gap-3 px-5 sm:grid-cols-2 lg:grid-cols-4">
        {sel('policy', 'Policy', opts.policies.map((p) => [p._id, p.name]), 'All Policies')}
        {sel('department', 'Department', opts.departments.map((d) => [d._id, d.name]), 'All Departments')}
        {sel('branch', 'Branch', opts.branches.map((d) => [d._id, d.name]), 'All Branches')}
        {sel('businessUnit', 'Business Unit', opts.businessUnits.map((d) => [d._id, d.name]), 'All Business Units')}
        {sel('grade', 'Employee Grade', Object.entries(GRADES), 'All Grades')}
        {sel('status', 'Status', [['active', 'Active'], ['pending_approval', 'Pending Approval'], ['draft', 'Draft'], ['inactive', 'Inactive'], ['rejected', 'Rejected']], 'All Status')}
        <Field label="Effective From" htmlFor="f-from"><Input id="f-from" type="date" value={filters.from} onChange={(e) => set('from', e.target.value)} /></Field>
        <Field label="Effective To" htmlFor="f-to"><Input id="f-to" type="date" value={filters.to} onChange={(e) => set('to', e.target.value)} /></Field>
      </div>
    </Card>
  )
}

function EmployeeMapping({ filters, total }) {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const q = useDeferredValue(search)
  const scope = { department: filters.department, branch: filters.branch, businessUnit: filters.businessUnit, grade: filters.grade }
  const { data } = useSWR(`/policy-assignments/employees${qs({ ...scope, search: q, page, limit: 6 })}`)

  async function exportAll() {
    const res = await api(`/policy-assignments/employees${qs({ ...scope, search: q, limit: 100 })}`)
    exportRows('employee-policy-mapping.csv', [
      { label: 'Employee', value: (e) => personName(e) },
      { label: 'Email', value: (e) => e.email },
      { label: 'Department', value: (e) => e.department?.name },
      { label: 'Grade', value: (e) => GRADES[e.grade] },
      { label: 'Policy', value: (e) => e.policy?.name || 'Unassigned' },
      { label: 'Source', value: (e) => e.source },
      { label: 'Effective From', value: (e) => fmtDate(e.since) },
    ], res.items)
  }

  return (
    <Card className="flex flex-col gap-3">
      <CardHeader
        title={`Employee Mapping (${(total ?? 0).toLocaleString('en-IN')})`}
        sub="Effective policy per employee after precedence rules"
        action={
          <div className="flex gap-2">
            <Input icon={Search} aria-label="Search employee" placeholder="Search employee…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} className="w-48" />
            <Button variant="outline" size="md" icon={Download} onClick={exportAll}>Export</Button>
          </div>
        }
      />
      <Table
        empty="No employees found"
        columns={[
          { key: 'emp', label: 'Employee', render: (e) => (<div className="flex items-center gap-2.5"><Avatar name={personName(e)} size="sm" /><div className="flex flex-col"><span className="font-medium text-ink">{personName(e)}</span><span className="text-xs text-muted">{e.email}</span></div></div>) },
          { key: 'dept', label: 'Department', render: (e) => e.department?.name || '–' },
          { key: 'grade', label: 'Grade', render: (e) => <span className="text-xs">{GRADES[e.grade]}{e.designation ? ` · ${e.designation}` : ''}</span> },
          { key: 'pol', label: 'Assigned Policy', render: (e) => (e.policy ? (<div className="flex flex-col"><span className="text-ink">{e.policy.name}</span><span className="text-xs text-primary">{e.policy.code}</span></div>) : <span className="text-muted">–</span>) },
          { key: 'src', label: 'Assignment Source', render: (e) => <span className="text-xs">{e.source}</span> },
          { key: 'since', label: 'Effective From', render: (e) => <span className="whitespace-nowrap text-xs">{fmtDate(e.since)}</span> },
          { key: 'st', label: 'Status', render: (e) => (e.conflict ? <Badge tone="warning">Conflict</Badge> : e.policy ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Unassigned</Badge>) },
        ]}
        rows={data?.items || []}
      />
      {data && <Pagination page={page} total={data.total} limit={data.limit} onChange={setPage} label="employees" />}
    </Card>
  )
}

function CreateAssignment({ form, setForm, opts, canManage, onSaved, validation }) {
  const { notify } = useAuth()
  const [saving, setSaving] = useState('')
  const [errors, setErrors] = useState({})
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const toOpt = (list, label = (x) => x.name) => list.map((x) => ({ value: x._id, label: label(x) }))

  async function save(submit) {
    setSaving(submit ? 'submit' : 'draft')
    setErrors({})
    try {
      const res = await api(`/policy-assignments${submit ? '?submit=true' : ''}`, { method: 'POST', body: toPayload(form) })
      notify({ tone: 'success', message: res.status === 'active' ? 'Assignment is now active' : res.status === 'pending_approval' ? 'Assignment sent for approval' : 'Draft saved' })
      setForm(blankForm())
      onSaved()
    } catch (e) {
      setErrors(e.fields || {})
      notify({ tone: 'danger', message: e.message })
    } finally {
      setSaving('')
    }
  }

  if (!canManage) {
    return (
      <Card className="flex flex-col gap-3 pb-5">
        <CardHeader title="Create Assignment" />
        <p className="px-5 text-sm text-muted">Only corporate admins and travel managers can create assignments.</p>
      </Card>
    )
  }

  return (
    <Card id="create-assignment" className="flex flex-col gap-4 pb-5">
      <CardHeader title="Create Assignment" sub={validation ? `Matches ${validation.matched.toLocaleString('en-IN')} active employees` : undefined} />
      <form className="flex flex-col gap-4 px-5" onSubmit={(e) => { e.preventDefault(); save(true) }} noValidate>
        <Field label="Select Policy" required error={errors.policy} htmlFor="a-policy">
          <Select id="a-policy" value={form.policy} error={errors.policy} onChange={(e) => set('policy', e.target.value)}>
            <option value="">Select policy</option>
            {opts.policies.map((p) => (<option key={p._id} value={p._id}>{p.name}{p.code ? ` (${p.code})` : ''}</option>))}
          </Select>
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-ink">Apply To <span className="text-danger">*</span></legend>
          {[
            ['company', 'Company Wide', 'Every active employee'],
            ['group', 'Organisational Group', 'Departments, branches, business units, grades'],
            ['employees', 'Selected Employees', 'Choose specific employees'],
          ].map(([v, l, d]) => (
            <label key={v} className={cn('flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5', form.applyTo === v ? 'border-primary bg-primary-soft/50' : 'border-line')}>
              <input type="radio" name="applyTo" value={v} checked={form.applyTo === v} onChange={() => set('applyTo', v)} className="mt-1 accent-primary" />
              <span className="flex flex-col"><span className="text-sm font-medium text-ink">{l}</span><span className="text-xs text-muted">{d}</span></span>
            </label>
          ))}
        </fieldset>
        {form.applyTo === 'group' && (
          <>
            <Field label="Departments" error={errors.departments} htmlFor="a-dept"><MultiPick id="a-dept" placeholder="Select departments" value={form.departments} onChange={(v) => set('departments', v)} options={toOpt(opts.departments)} /></Field>
            <Field label="Branches" htmlFor="a-branch"><MultiPick id="a-branch" placeholder="Select branches" value={form.branches} onChange={(v) => set('branches', v)} options={toOpt(opts.branches)} /></Field>
            <Field label="Business Units" htmlFor="a-bu"><MultiPick id="a-bu" placeholder="Select business units" value={form.businessUnits} onChange={(v) => set('businessUnits', v)} options={toOpt(opts.businessUnits)} /></Field>
            <Field label="Employee Grades" htmlFor="a-grade" hint="Dimensions combine: employees must match every dimension you fill."><MultiPick id="a-grade" placeholder="Select grades" value={form.grades} onChange={(v) => set('grades', v)} options={Object.entries(GRADES).map(([value, label]) => ({ value, label }))} /></Field>
          </>
        )}
        {form.applyTo === 'employees' && (
          <Field label="Employees" required error={errors.employees} htmlFor="a-emp"><MultiPick id="a-emp" placeholder="Select employees" value={form.employees} onChange={(v) => set('employees', v)} options={toOpt(opts.employees, personName)} /></Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Effective From" required error={errors.effectiveFrom} htmlFor="a-from"><Input id="a-from" type="date" value={form.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} /></Field>
          <Field label="Effective To" error={errors.effectiveTo} htmlFor="a-to"><Input id="a-to" type="date" disabled={form.noEnd} value={form.effectiveTo} onChange={(e) => set('effectiveTo', e.target.value)} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" className="size-4 accent-primary" checked={form.noEnd} onChange={(e) => set('noEnd', e.target.checked)} />No end date</label>
        <Field label="Priority / Precedence" required htmlFor="a-pri" hint="Higher number wins when policies overlap.">
          <Select id="a-pri" value={form.priority} onChange={(e) => set('priority', e.target.value)}>
            {Object.entries(PRIORITIES).map(([k, v]) => (<option key={k} value={k}>{k} – {v}</option>))}
          </Select>
        </Field>
        <Field label="Notes (optional)" htmlFor="a-notes" hint={`${form.notes.length}/250`}><Textarea id="a-notes" maxLength={250} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        {validation?.conflicts?.length > 0 && (
          <Alert tone="warning" title="Conflict at the same precedence">
            {validation.conflicts.map((c) => `${c.policy} (${c.employees} employees)`).join(', ')}. Raise the priority or narrow the scope.
          </Alert>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Button variant="outline" loading={saving === 'draft'} onClick={() => save(false)} disabled={!form.policy}>Save Draft</Button>
          <Button type="submit" loading={saving === 'submit'}>Submit Assignment</Button>
        </div>
      </form>
    </Card>
  )
}

function OverrideModal({ open, onClose, opts, onSaved }) {
  const { notify } = useAuth()
  const [form, setForm] = useState({ employee: '', requestedPolicy: '', reason: '', effectiveTo: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  async function submit() {
    setSaving(true)
    try {
      await api('/policy-assignments/overrides', { method: 'POST', body: { ...form, effectiveTo: form.effectiveTo || null } })
      notify({ tone: 'success', message: 'Override request submitted' })
      onSaved()
      onClose()
    } catch (e) {
      setErrors(e.fields || {})
      notify({ tone: 'danger', message: e.message })
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Request Employee Override" footer={<><Button variant="subtle" onClick={onClose}>Cancel</Button><Button loading={saving} onClick={submit}>Submit Request</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Employee" required error={errors.employee} htmlFor="o-emp">
          <Select id="o-emp" value={form.employee} onChange={(e) => setForm({ ...form, employee: e.target.value })}>
            <option value="">Select employee</option>
            {opts.employees.map((e) => (<option key={e._id} value={e._id}>{personName(e)}</option>))}
          </Select>
        </Field>
        <Field label="Requested Policy" required error={errors.requestedPolicy} htmlFor="o-pol">
          <Select id="o-pol" value={form.requestedPolicy} onChange={(e) => setForm({ ...form, requestedPolicy: e.target.value })}>
            <option value="">Select policy</option>
            {opts.policies.map((p) => (<option key={p._id} value={p._id}>{p.name}</option>))}
          </Select>
        </Field>
        <Field label="Valid Until (optional)" htmlFor="o-to"><Input id="o-to" type="date" value={form.effectiveTo} onChange={(e) => setForm({ ...form, effectiveTo: e.target.value })} /></Field>
        <Field label="Reason" required error={errors.reason} htmlFor="o-reason"><Textarea id="o-reason" maxLength={200} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

function Overrides({ canManage, userId, onChanged, onNew }) {
  const { notify } = useAuth()
  const { data, mutate } = useSWR('/policy-assignments/overrides?limit=6')
  async function decide(id, decision) {
    try {
      await api(`/policy-assignments/overrides/${id}/decide`, { method: 'POST', body: { decision } })
      notify({ tone: 'success', message: `Override ${decision}` })
      mutate()
      onChanged()
    } catch (e) {
      notify({ tone: 'danger', message: e.message })
    }
  }
  return (
    <Card className="flex flex-col gap-3 pb-2">
      <CardHeader title="Employee Level Override Requests" action={canManage && <Button size="sm" variant="outline" icon={Plus} onClick={onNew}>New Override</Button>} />
      <Table
        empty="No override requests"
        columns={[
          { key: 'emp', label: 'Employee', render: (o) => personName(o.employee) },
          { key: 'base', label: 'Base Policy', render: (o) => <span className="text-xs">{o.basePolicy?.code || o.basePolicy?.name || 'Unassigned'}</span> },
          { key: 'req', label: 'Requested Override', render: (o) => (<div className="flex flex-col"><span className="text-ink">{o.requestedPolicy?.name}</span><span className="text-xs text-primary">{o.requestedPolicy?.code}</span></div>) },
          { key: 'reason', label: 'Reason', render: (o) => <span className="line-clamp-2 text-xs">{o.reason}</span> },
          { key: 'appr', label: 'Approver', render: (o) => <span className="text-xs">{o.approverName}</span> },
          { key: 'st', label: 'Status', render: (o) => <StatusBadge status={o.status} /> },
          {
            key: 'act',
            label: <span className="sr-only">Review</span>,
            render: (o) =>
              canManage && o.status === 'pending' && String(o.requestedBy) !== String(userId) ? (
                <div className="flex justify-end gap-1.5">
                  <Button size="sm" variant="danger" onClick={() => decide(o._id, 'rejected')}>Reject</Button>
                  <Button size="sm" onClick={() => decide(o._id, 'approved')}>Approve</Button>
                </div>
              ) : null,
          },
        ]}
        rows={data?.items || []}
      />
    </Card>
  )
}

function Coverage({ coverage }) {
  const [tab, setTab] = useState('department')
  const list = coverage?.[tab] || []
  return (
    <Card className="flex flex-col gap-3 pb-5">
      <CardHeader title="Assignment Coverage" />
      <Tabs className="px-5" value={tab} onChange={setTab} tabs={[{ value: 'department', label: 'By Department' }, { value: 'branch', label: 'By Branch' }, { value: 'businessUnit', label: 'By Business Unit' }]} />
      <ul className="flex flex-col gap-3 px-5">
        {list.slice(0, 8).map((c) => (
          <li key={c._id} className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-ink">{c.name}</span>
              <span className="text-muted">{c.covered}/{c.total} covered · {c.assignments} assignments</span>
            </div>
            <div className="flex h-2 overflow-hidden rounded-full bg-line" role="img" aria-label={`${c.covered} of ${c.total} covered`}>
              <div className="bg-primary" style={{ width: `${(c.covered / c.total) * 100}%` }} />
            </div>
          </li>
        ))}
        {!list.length && <li className="text-sm text-muted">No employees in this view yet</li>}
      </ul>
    </Card>
  )
}

export default function PolicyAssignmentsPage() {
  const { user, isAdmin } = useAuth()
  const opts = useOptions()
  const canManage = MANAGE.includes(user?.role)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [form, setForm] = useState(blankForm)
  const [overrideOpen, setOverrideOpen] = useState(false)
  const [tick, setTick] = useState(0)
  const { data: ov, mutate } = useSWR('/policy-assignments/overview')
  const { data: activity, mutate: mutateActivity } = useSWR('/policy-assignments/activity')
  const payload = toPayload(form)
  const { data: validation, mutate: revalidate, isValidating } = useSWR(canManage ? ['assign-validate', JSON.stringify(payload)] : null, () => api('/policy-assignments/validate', { method: 'POST', body: payload }), { keepPreviousData: true })

  const refresh = () => {
    mutate()
    mutateActivity()
    revalidate()
    setTick((t) => t + 1)
  }
  const k = ov?.kpis
  const delta = (n, good = 'up') => {
    if (n === undefined) return null
    const positive = good === 'up' ? n >= 0 : n <= 0
    return <span className={positive ? 'text-success' : 'text-danger'}>{n >= 0 ? '+' : ''}{n} vs last month</span>
  }

  async function exportDirectory() {
    const res = await api(`/policy-assignments${qs({ ...filters, limit: 100 })}`)
    exportRows('policy-assignments.csv', [
      { label: 'Policy', value: (a) => a.policy?.name },
      { label: 'Code', value: (a) => a.policy?.code },
      { label: 'Scope Type', value: (a) => a.type },
      { label: 'Scope Target', value: (a) => a.target },
      { label: 'Employees', value: (a) => a.assignedEmployees },
      { label: 'Effective From', value: (a) => fmtDate(a.effectiveFrom) },
      { label: 'Effective To', value: (a) => (a.effectiveTo ? fmtDate(a.effectiveTo) : 'No end') },
      { label: 'Priority', value: (a) => `${a.priority} ${a.priorityLabel}` },
      { label: 'Status', value: (a) => a.status },
      { label: 'Owner', value: (a) => a.createdBy },
    ], res.items)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Policy Assignments"
        sub="Assign travel policies to departments, branches, business units, grades or employees and manage overrides."
        actions={
          <>
            <Button variant="outline" icon={Download} onClick={exportDirectory}>Export</Button>
            {canManage && <Button icon={Plus} onClick={() => document.getElementById('create-assignment')?.scrollIntoView({ behavior: 'smooth' })}>Create Assignment</Button>}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={FileCheck2} label="Active Assignments" value={k?.active ?? '–'} sub={delta(k?.activeDelta)} />
        <StatCard icon={Users} tone="success" label="Employees Covered" value={k ? k.covered.toLocaleString('en-IN') : '–'} sub={delta(k?.coveredDelta)} />
        <StatCard icon={UserCog} tone="warning" label="Pending Changes" value={k?.pending ?? '–'} sub="Require approval" />
        <StatCard icon={UserMinus} tone="accent" label="Unassigned Employees" value={k?.unassigned ?? '–'} sub={delta(k?.unassignedDelta, 'down')} />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <Directory key={`d${tick}`} filters={filters} canManage={canManage} isAdmin={isAdmin} userId={user?._id} onChanged={refresh} />
          <Filters filters={filters} setFilters={setFilters} opts={opts} />
          <EmployeeMapping key={`m${tick}`} filters={filters} total={k?.totalEmployees} />
        </div>
        <CreateAssignment form={form} setForm={setForm} opts={opts} canManage={canManage} onSaved={refresh} validation={validation} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="flex flex-col gap-4 p-5 lg:col-span-2">
          <h2 className="text-base font-semibold text-ink">Policy Precedence & Conflict Resolution</h2>
          <p className="text-xs text-muted">When multiple policies apply, the system resolves them in this order:</p>
          <ol className="flex flex-col gap-3">
            {[
              ['Approved employee override', 'An approved override always wins until it expires.'],
              ['Explicit priority (higher number)', 'The assignment with the highest priority value applies.'],
              ['Most specific scope', 'Employee › Department › Business Unit › Branch › Grade › Company.'],
              ['Effective dates', 'Only assignments active today are considered; the newest wins a tie.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{i + 1}</span>
                <div><p className="text-sm font-medium text-ink">{t}</p><p className="text-xs text-muted">{d}</p></div>
              </li>
            ))}
          </ol>
          {ov?.conflicts?.employees > 0 ? (
            <Alert tone="warning" title="Potential conflict detected">
              {ov.conflicts.policies} policies overlap for {ov.conflicts.employees} employees{ov.conflicts.departments.length ? ` in ${ov.conflicts.departments.join(', ')}` : ''}. Change one assignment&apos;s priority to resolve.
            </Alert>
          ) : (
            <Alert tone="success" title="No conflicts">Every employee resolves to exactly one policy.</Alert>
          )}
        </Card>
        <div className="min-w-0 lg:col-span-3">
          <Overrides canManage={canManage} userId={user?._id} onChanged={refresh} onNew={() => setOverrideOpen(true)} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Coverage coverage={ov?.coverage} />
        <Card className="flex flex-col gap-3 pb-5">
          <CardHeader title="Pending Approvals" />
          <ul className="flex flex-col gap-3 px-5">
            {(ov?.pending || []).map((p) => (
              <li key={p._id} className="flex flex-col gap-1 rounded-lg border border-line p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-accent">{p.label}</span>
                  <Badge tone={p.priority === 'high' ? 'danger' : p.priority === 'medium' ? 'warning' : 'success'}>{p.priority[0].toUpperCase() + p.priority.slice(1)}</Badge>
                </div>
                <p className="text-sm font-medium text-ink">{p.title}</p>
                <p className="text-xs text-muted">{p.sub}</p>
                <p className="text-xs text-muted">Requested by {p.requestedBy} · {fmtDateTime(p.at)}</p>
              </li>
            ))}
            {!ov?.pending?.length && <li className="text-sm text-muted">Nothing awaiting approval</li>}
          </ul>
        </Card>
        <Card className="flex flex-col gap-4 pb-5">
          <CardHeader title="Recent Assignment Activity" />
          <Timeline items={activity?.items || []} />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {canManage ? (
          <Checklist title="Assignment Validation Checklist" items={validation?.checklist || []} onRerun={() => revalidate()} loading={isValidating} rerunLabel="Run Full Validation" />
        ) : (
          <Card className="p-5 text-sm text-muted">Validation is available to policy managers.</Card>
        )}
        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-base font-semibold text-ink">Important Information</h2>
          <ul className="flex flex-col gap-3">
            {[
              'All assignments are tenant scoped and data is isolated.',
              'Policy changes do not affect existing bookings.',
              'Out-of-policy bookings require reason capture and approval.',
              'The final policy applied is stored with each booking for audit.',
              'Assignments by travel managers need admin approval before they apply.',
            ].map((t) => (
              <li key={t} className="flex gap-2 text-sm text-ink"><Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />{t}</li>
            ))}
          </ul>
        </Card>
        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-base font-semibold text-ink">Need Help?</h2>
          <HelpCards
            items={[
              { icon: BookOpen, title: 'How Assignment Works', body: 'How policies are applied and resolved.', cta: 'View Guide', href: '/support' },
              { icon: Headphones, title: 'Configuration Help', body: 'Scopes, precedence and approvals.', cta: 'Contact Support', href: '/support' },
              { icon: PlayCircle, title: 'Training', body: 'Videos and best practices.', cta: 'View Trainings', href: '/support' },
            ]}
          />
        </Card>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-primary/20 bg-primary-soft px-4 py-3 sm:flex-row sm:items-center">
        <ShieldCheck className="size-5 shrink-0 text-primary" aria-hidden />
        <p className="text-sm text-ink"><span className="font-semibold">Security & Compliance.</span> All changes are logged and auditable. Access is role-based and restricted.</p>
      </div>

      {overrideOpen && <OverrideModal open onClose={() => setOverrideOpen(false)} opts={opts} onSaved={refresh} />}
    </div>
  )
}

import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import useSWR from 'swr'
import { BadgeIndianRupee, Briefcase, ShieldCheck, UserCog } from 'lucide-react'
import { api } from '../lib/api'
import { fmtDate, fmtDateTime, inr } from '../lib/format'
import { ACCESS_PERMS, APPROVAL_SCOPES, BOOKING_SCOPES, toDateInput, refId } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Checkbox, Field, Input, Select, StatCard, StatusBadge, Table } from '../components/ui'
import { ChangeRequestsPanel, Loading, PageHeader, useOptions } from '../components/panels'

const ORG_KEYS = ['department', 'branch', 'businessUnit', 'costCentre', 'project', 'manager', 'approver', 'backupApprover']

function fromEmployee(e) {
  return {
    ...Object.fromEntries(ORG_KEYS.map((k) => [k, refId(e[k]) || ''])),
    role: e.role,
    bookingScope: e.bookingScope || 'self',
    approvalLimit: e.approvalLimit ?? 0,
    dailyApprovalLimit: e.dailyApprovalLimit ?? 0,
    approvalScope: e.approvalScope || 'none',
    currency: e.currency || 'INR',
    delegationEnabled: Boolean(e.delegationEnabled),
    roleReviewDueOn: toDateInput(e.roleReviewDueOn),
    permissions: { ...e.permissions },
  }
}

function PersonCard({ label, person }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-muted">{label}</span>
      {person ? (
        <div className="flex items-center gap-3 rounded-lg border border-line p-3">
          <Avatar name={person.name} />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold text-ink">{person.name}</span>
            <span className="truncate text-xs text-muted">{person.designation || person.email}</span>
          </div>
          <Badge tone="success" className="ml-auto">
            Active
          </Badge>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-line p-3 text-sm text-muted">Not assigned</p>
      )}
    </div>
  )
}

export default function EmployeeAccessPage() {
  const { id } = useParams()
  const { notify } = useAuth()
  const opts = useOptions()
  const { data: emp, mutate } = useSWR(`/employees/${id}`)
  const { data: roles } = useSWR('/roles?limit=50')
  const { data: activity, mutate: reloadActivity } = useSWR(`/employees/${id}/activity?limit=8`)
  const [form, setForm] = useState(null)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState('')
  const [crKey, setCrKey] = useState(0)

  useEffect(() => {
    if (emp) setForm(fromEmployee(emp))
  }, [emp])

  if (!emp || !form) return <Loading />
  const original = fromEmployee(emp)
  const bind = (k, num) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: num ? Number(e.target.value) : e.target.value }) })
  const changed = Object.keys(form).filter((k) => JSON.stringify(form[k]) !== JSON.stringify(original[k]))
  const roleOptions = (roles?.items || []).filter((r) => r.status === 'active' && r.systemKey !== 'company_owner').map((r) => [r.systemKey || r.code, r.name])
  const selectedRole = (roles?.items || []).find((r) => (r.systemKey || r.code) === form.role)

  function payload() {
    const body = {}
    for (const k of changed) body[k] = ORG_KEYS.includes(k) && form[k] === '' ? null : k === 'roleReviewDueOn' && !form[k] ? null : form[k]
    return body
  }

  async function save() {
    setBusy('save')
    setErrors({})
    try {
      const body = payload()
      const orgBody = Object.fromEntries(Object.entries(body).filter(([k]) => ORG_KEYS.includes(k)))
      const accessBody = Object.fromEntries(Object.entries(body).filter(([k]) => !ORG_KEYS.includes(k)))
      if (Object.keys(orgBody).length) await api(`/employees/${id}/organisation`, { method: 'PATCH', body: orgBody })
      if (Object.keys(accessBody).length) await api(`/employees/${id}/access`, { method: 'PATCH', body: accessBody })
      notify({ tone: 'success', message: 'Access configuration saved' })
      mutate()
      reloadActivity()
    } catch (e) {
      setErrors(e.fields || { _: e.message })
    } finally {
      setBusy('')
    }
  }

  async function requestApproval() {
    setBusy('request')
    setErrors({})
    try {
      await api(`/employees/${id}/access-requests`, { method: 'POST', body: { ...payload(), reason } })
      notify({ tone: 'success', message: 'Change submitted for approval' })
      setForm(original)
      setReason('')
      setCrKey((k) => k + 1)
      reloadActivity()
    } catch (e) {
      setErrors(e.fields || { _: e.message })
    } finally {
      setBusy('')
    }
  }

  const select = (k, label, list, text = (x) => x.name, required) => (
    <Field label={label} required={required} error={errors[k]}>
      <Select {...bind(k)}>
        <option value="">{required ? `Select ${label.toLowerCase()}` : 'None'}</option>
        {list.map((x) => (
          <option key={x._id} value={x._id}>
            {text(x)}
          </option>
        ))}
      </Select>
    </Field>
  )
  const people = opts.employees.filter((p) => p._id !== emp._id)
  const pname = (p) => [p.firstName, p.lastName].filter(Boolean).join(' ')

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Employee Roles, Organisational Assignment & Access Configuration"
        sub="Manage roles, permissions, organisational assignments and access control for this employee."
        actions={
          <>
            <Button variant="subtle" disabled={!changed.length} onClick={() => setForm(original)}>
              Discard
            </Button>
            <Button variant="outline" disabled={!changed.length} loading={busy === 'request'} onClick={requestApproval}>
              Request Approval
            </Button>
            <Button disabled={!changed.length} loading={busy === 'save'} onClick={save}>
              Save Changes{changed.length ? ` (${changed.length})` : ''}
            </Button>
          </>
        }
      />
      {errors._ && <Alert tone="danger">{errors._}</Alert>}

      <Card className="flex flex-wrap items-center gap-4 p-5">
        <Avatar name={emp.name} size="lg" />
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <Link to={`/employees/${id}`} className="text-lg font-semibold text-ink hover:text-primary">
              {emp.name}
            </Link>
            <StatusBadge status={emp.status} />
          </div>
          <span className="text-sm text-muted">
            {emp.designation || emp.roleName} · {emp.employeeCode}
          </span>
        </div>
        <dl className="ml-auto grid grid-cols-2 gap-x-8 gap-y-1 text-sm sm:grid-cols-4">
          {[
            ['Department', emp.department?.name],
            ['Branch', emp.branch?.name],
            ['Business Unit', emp.businessUnit?.name],
            ['Cost Centre', emp.costCentre ? `${emp.costCentre.code} – ${emp.costCentre.name}` : null],
          ].map(([l, v]) => (
            <div key={l} className="flex flex-col">
              <dt className="text-xs text-muted">{l}</dt>
              <dd className="font-medium text-ink">{v || '–'}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={ShieldCheck} label="Assigned Role" value={<span className="text-lg">{emp.roleName}</span>} />
        <StatCard icon={UserCog} tone="success" label="Booking Scope" value={<span className="text-lg">{BOOKING_SCOPES[emp.bookingScope]}</span>} />
        <StatCard icon={Briefcase} tone="accent" label="Approval Scope" value={<span className="text-lg">{APPROVAL_SCOPES[emp.approvalScope]}</span>} />
        <StatCard icon={BadgeIndianRupee} tone="warning" label="Approval Authority" value={<span className="text-lg">{emp.approvalLimit ? `${inr(emp.approvalLimit)} / trip` : 'None'}</span>} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="1. Organisational Assignment" />
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
            {select('department', 'Department', opts.departments, undefined, true)}
            {select('branch', 'Branch', opts.branches, undefined, true)}
            {select('businessUnit', 'Business Unit', opts.businessUnits)}
            {select('costCentre', 'Cost Centre', opts.costCentres, (c) => `${c.code} – ${c.name}`)}
            {select('project', 'Project (Primary)', opts.projects || [], (p) => `${p.code} – ${p.name}`)}
            {select('manager', 'Reporting Manager', people, pname, true)}
            {select('approver', 'Primary Approver', people, pname)}
            {select('backupApprover', 'Backup Approver', people, pname)}
          </div>
        </Card>
        <Card>
          <CardHeader title="2. Role Assignment" />
          <div className="flex flex-col gap-4 px-5 pb-5">
            <Field label="Corporate Role" required error={errors.role}>
              <Select {...bind('role')}>
                {roleOptions.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="rounded-lg bg-surface p-4 text-sm leading-relaxed">
              <p className="font-semibold text-ink">Role scope & description</p>
              <p className="text-muted">{selectedRole?.description || emp.roleDescription || 'No description provided for this role.'}</p>
            </div>
            <Field label="Role Review Due On" error={errors.roleReviewDueOn}>
              <Input type="date" {...bind('roleReviewDueOn')} />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="3. Booking Permissions" sub="Enforced server-side at booking time." />
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
            {ACCESS_PERMS.map(([k, l]) => (
              <Checkbox key={k} label={l} checked={Boolean(form.permissions[k])} onChange={(e) => setForm({ ...form, permissions: { ...form.permissions, [k]: e.target.checked } })} />
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="4. Booking Authority & Approval Limits" />
          <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
            <Field label="Booking Scope" className="sm:col-span-2">
              <Select {...bind('bookingScope')}>
                {Object.entries(BOOKING_SCOPES).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Per Trip Approval Limit" error={errors.approvalLimit} hint="Maximum amount per booking this user can approve.">
              <Input type="number" min="0" {...bind('approvalLimit', true)} />
            </Field>
            <Field label="Daily Approval Limit" error={errors.dailyApprovalLimit}>
              <Input type="number" min="0" {...bind('dailyApprovalLimit', true)} />
            </Field>
            <Field label="Approval Scope">
              <Select {...bind('approvalScope')}>
                {Object.entries(APPROVAL_SCOPES).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Currency">
              <Select {...bind('currency')}>
                {['INR', 'USD', 'EUR', 'AED', 'GBP', 'SGD'].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Checkbox label="Allow delegation of approvals within limits" checked={form.delegationEnabled} onChange={(e) => setForm({ ...form, delegationEnabled: e.target.checked })} className="sm:col-span-2" />
          </div>
        </Card>

        <Card>
          <CardHeader title="5. Approval Chain" />
          <div className="flex flex-col gap-4 px-5 pb-5">
            <PersonCard label="Reporting Manager (Primary Approver)" person={emp.approver || emp.manager} />
            <PersonCard label="Backup Approver" person={emp.backupApprover} />
          </div>
        </Card>
        <Card>
          <CardHeader title="6. Submit for Approval" sub="Use when policy requires a second administrator to approve access changes." />
          <div className="flex flex-col gap-3 px-5 pb-5">
            <Field label="Reason for change" hint={`${changed.length} pending field change(s)`}>
              <Input value={reason} maxLength={240} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Promoted to department head" />
            </Field>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-muted">Account status</dt>
              <dd className="font-medium capitalize text-ink">{emp.status}</dd>
              <dt className="text-muted">Role review due</dt>
              <dd className="font-medium text-ink">{fmtDate(emp.roleReviewDueOn) || '–'}</dd>
            </dl>
          </div>
        </Card>
      </div>

      <ChangeRequestsPanel key={crKey} entityType="employee" entity={id} title="8. Pending Access Changes" onDecided={mutate} />

      <Card>
        <CardHeader title="9. Access & Permission Audit History" />
        <Table
          rows={activity?.items}
          empty="No changes recorded yet"
          columns={[
            { key: 'createdAt', label: 'Date & Time', render: (r) => fmtDateTime(r.createdAt) },
            { key: 'actorName', label: 'Actor', render: (r) => r.actorName || 'System' },
            { key: 'message', label: 'Action' },
            {
              key: 'changes',
              label: 'Before → After',
              render: (r) =>
                r.meta?.changes?.length ? (
                  <ul className="flex flex-col gap-0.5 text-xs">
                    {r.meta.changes.slice(0, 3).map((c) => (
                      <li key={c.field}>
                        <span className="text-muted">{c.label}:</span> {String(c.from ?? '–')} → {String(c.to ?? '–')}
                      </li>
                    ))}
                  </ul>
                ) : (
                  '–'
                ),
            },
          ]}
        />
      </Card>
      <Alert tone="warning">Permissions are strictly enforced on the server. Any changes to roles, limits or access are logged and audited.</Alert>
    </div>
  )
}

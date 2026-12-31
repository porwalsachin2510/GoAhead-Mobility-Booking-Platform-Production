import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { Check, ClipboardCheck, Layers, Plus, Search, ShieldCheck, UserCheck, Users, X } from 'lucide-react'
import { api, qs } from '../lib/api'
import { fmtDate, fmtDateTime, inr } from '../lib/format'
import { BOOKING_SCOPES, PERMISSION_GROUP_INFO, ROLE_SCOPES } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Field, Input, Modal, Pagination, Select, StatCard, StatusBadge, Table, Tabs, Textarea } from '../components/ui'
import { PageHeader } from '../components/panels'

const GROUPS = Object.keys(PERMISSION_GROUP_INFO)
const ACTIONS = ['view', 'create', 'edit', 'approve', 'export']
const blankPerms = () => Object.fromEntries(GROUPS.map((g) => [g, Object.fromEntries(ACTIONS.map((a) => [a, false]))]))
const NEW_ROLE = { name: '', code: 'ROLE_', description: '', scope: 'self', status: 'active', bookingScope: 'self', perTripLimit: 0, dailyLimit: 0, permissions: blankPerms() }
const ROLE_LABEL = (r) => r.label || String(r.requestType || '').replace(/_/g, ' ')

function PermissionMatrix({ value, onChange, disabled }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-y border-line bg-surface/70 text-xs text-muted">
            <th scope="col" className="px-4 py-2.5 text-left font-semibold">
              Permission Group
            </th>
            {ACTIONS.map((a) => (
              <th key={a} scope="col" className="px-2 py-2.5 text-center font-semibold capitalize">
                {a}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {GROUPS.map((g) => (
            <tr key={g} className="border-b border-line last:border-0">
              <th scope="row" className="px-4 py-3 text-left font-normal">
                <span className="block font-medium text-ink">{PERMISSION_GROUP_INFO[g][0]}</span>
                <span className="text-xs text-muted">{PERMISSION_GROUP_INFO[g][1]}</span>
              </th>
              {ACTIONS.map((a) => {
                const on = Boolean(value?.[g]?.[a])
                return (
                  <td key={a} className="px-2 py-3 text-center">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={`${PERMISSION_GROUP_INFO[g][0]} ${a}`}
                      disabled={disabled}
                      onClick={() => onChange({ ...value, [g]: { ...value[g], [a]: !on } })}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${on ? 'bg-primary' : 'bg-line'}`}
                    >
                      <span className={`inline-block size-4 rounded-full bg-card shadow transition-transform ${on ? 'translate-x-4' : 'translate-x-0.5'}`} />
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function RoleForm({ role, onClose, onSaved }) {
  const { notify } = useAuth()
  const creating = !role
  const [form, setForm] = useState(() => (role ? { ...NEW_ROLE, ...role, permissions: { ...blankPerms(), ...role.permissions } } : NEW_ROLE))
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const bind = (k, num) => ({ value: form[k] ?? '', onChange: (e) => setForm({ ...form, [k]: num ? Number(e.target.value) : e.target.value }) })
  const locked = role?.type === 'system'

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      const { name, code, description, scope, status, bookingScope, perTripLimit, dailyLimit, permissions } = form
      if (creating) await api('/roles', { method: 'POST', body: { name, code, description, scope, status, bookingScope, perTripLimit, dailyLimit, permissions } })
      else await api(`/roles/${role._id}`, { method: 'PATCH', body: { ...(!locked && { name, status }), description, scope, bookingScope, perTripLimit, dailyLimit, permissions } })
      notify({ tone: 'success', message: creating ? 'Role submitted for approval' : 'Changes saved. Permission and limit changes await approval.' })
      onSaved()
      onClose()
    } catch (err) {
      setErrors(err.fields || { _: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={creating ? 'Create Custom Role' : `Edit Role – ${role.name}`}
      footer={
        <>
          <Button variant="subtle" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="role-form" loading={busy}>
            {creating ? 'Submit Role' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {errors._ && <Alert tone="danger">{errors._}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Role Name" required error={errors.name}>
            <Input {...bind('name')} disabled={locked} placeholder="Regional Travel Manager" />
          </Field>
          <Field label="Role Code" required error={errors.code} hint="Format: ROLE_NAME">
            <Input {...bind('code')} disabled={!creating} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} />
          </Field>
          <Field label="Description" className="sm:col-span-2" error={errors.description}>
            <Textarea {...bind('description')} maxLength={300} />
          </Field>
          <Field label="Access Scope">
            <Select {...bind('scope')}>
              {Object.entries(ROLE_SCOPES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Booking Scope">
            <Select {...bind('bookingScope')}>
              {Object.entries(BOOKING_SCOPES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Per Trip Approval Limit (INR)" error={errors.perTripLimit}>
            <Input type="number" min="0" {...bind('perTripLimit', true)} />
          </Field>
          <Field label="Daily Booking Limit (INR)" error={errors.dailyLimit}>
            <Input type="number" min="0" {...bind('dailyLimit', true)} />
          </Field>
          {!locked && (
            <Field label="Status">
              <Select {...bind('status')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </Field>
          )}
        </div>
        <PermissionMatrix value={form.permissions} onChange={(permissions) => setForm({ ...form, permissions })} />
        <p className="text-xs text-muted">New roles and permission or limit changes go to a second administrator for approval before taking effect.</p>
      </form>
    </Modal>
  )
}

function RoleDetail({ id, onEdit }) {
  const { data } = useSWR(id ? `/roles/${id}` : null)
  const [tab, setTab] = useState('overview')
  useEffect(() => setTab('overview'), [id])
  if (!data) return <Card className="p-8 text-center text-sm text-muted">Select a role to see its details.</Card>
  return (
    <Card>
      <CardHeader
        title={`Selected Role: ${data.name}`}
        action={
          <div className="flex items-center gap-2">
            <StatusBadge status={data.status} />
            {data.systemKey !== 'company_owner' && (
              <Button size="sm" variant="outline" onClick={() => onEdit(data)}>
                Edit
              </Button>
            )}
          </div>
        }
      />
      <Tabs
        className="px-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'users', label: `Users (${data.assignedUsers})` },
          { value: 'scope', label: 'Access Scope' },
          { value: 'history', label: 'History' },
        ]}
      />
      <div className="p-5">
        {tab === 'overview' && (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="flex flex-col gap-0.5 sm:col-span-2">
              <dt className="text-xs text-muted">Description</dt>
              <dd className="leading-relaxed text-ink">{data.description || '–'}</dd>
            </div>
            {[
              ['Role Type', data.type === 'system' ? 'System Role' : 'Custom Role'],
              ['Role ID', data.code],
              ['Created On', fmtDate(data.createdAt)],
              ['Last Updated', `${fmtDate(data.updatedAt)}${data.updatedBy ? ` by ${data.updatedBy}` : ''}`],
              ['Booking Scope', BOOKING_SCOPES[data.bookingScope]],
              ['Per Trip Limit', inr(data.perTripLimit)],
              ['Daily Limit', inr(data.dailyLimit)],
              ['Permissions Enabled', `${data.permissionCount} of ${GROUPS.length * ACTIONS.length}`],
            ].map(([l, v]) => (
              <div key={l} className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted">{l}</dt>
                <dd className="font-medium text-ink">{v || '–'}</dd>
              </div>
            ))}
          </dl>
        )}
        {tab === 'users' &&
          (data.users.length ? (
            <ul className="flex flex-col gap-3">
              {data.users.map((u) => (
                <li key={u._id} className="flex items-center gap-3">
                  <Avatar name={`${u.firstName} ${u.lastName || ''}`} size="sm" />
                  <span className="text-sm font-medium text-ink">
                    {u.firstName} {u.lastName}
                  </span>
                  <span className="text-xs text-muted">{u.designation}</span>
                </li>
              ))}
              {data.assignedUsers > data.users.length && <li className="text-xs text-muted">+{data.assignedUsers - data.users.length} more</li>}
            </ul>
          ) : (
            <p className="text-sm text-muted">No users have this role.</p>
          ))}
        {tab === 'scope' && (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted">Tenant Access</dt>
              <dd className="font-medium text-ink">{ROLE_SCOPES[data.scope]}</dd>
            </div>
            {Object.entries(data.accessScope || {}).map(([k, v]) => (
              <div key={k} className="flex flex-col gap-0.5">
                <dt className="text-xs capitalize text-muted">{k.replace(/([A-Z])/g, ' $1')}</dt>
                <dd className="font-medium text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {tab === 'history' &&
          (data.history.length ? (
            <ol className="flex flex-col gap-3 text-sm">
              {data.history.map((h) => (
                <li key={h._id} className="flex flex-col">
                  <span className="text-ink">{h.message}</span>
                  <span className="text-xs text-muted">
                    {h.actorName || 'System'} · {fmtDateTime(h.createdAt)}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">No history yet.</p>
          ))}
      </div>
    </Card>
  )
}

function RequestsPanel({ onDecided }) {
  const { notify, user } = useAuth()
  const { data, mutate } = useSWR('/roles/requests')
  const [busy, setBusy] = useState('')
  async function decide(cr, decision) {
    setBusy(cr._id + decision)
    try {
      await api(`/roles/requests/${cr._id}/decide`, { method: 'POST', body: { decision } })
      notify({ tone: 'success', message: `Request ${decision}` })
      mutate()
      onDecided()
    } catch (e) {
      notify({ tone: 'danger', message: e.message })
    } finally {
      setBusy('')
    }
  }
  const items = data?.items || []
  return (
    <Card>
      <CardHeader title={`Pending Role / Permission Change Approvals (${items.filter((i) => i.status === 'pending').length})`} />
      <Table
        rows={items}
        empty="No change requests"
        columns={[
          { key: 'requestType', label: 'Change Type', render: (r) => <span className="capitalize">{ROLE_LABEL(r)}</span> },
          { key: 'entityName', label: 'Role / User' },
          { key: 'requestedByName', label: 'Requested By', render: (r) => r.requestedByName || '–' },
          { key: 'createdAt', label: 'Requested On', render: (r) => fmtDateTime(r.createdAt) },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          {
            key: 'act',
            label: <span className="sr-only">Actions</span>,
            render: (r) =>
              r.status === 'pending' && String(r.requestedBy) !== String(user?._id) ? (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" icon={Check} aria-label="Approve" loading={busy === r._id + 'approved'} onClick={() => decide(r, 'approved')} />
                  <Button size="sm" variant="danger" icon={X} aria-label="Reject" loading={busy === r._id + 'rejected'} onClick={() => decide(r, 'rejected')} />
                </div>
              ) : r.status === 'pending' ? (
                <span className="text-xs text-muted">Awaiting another admin</span>
              ) : null,
          },
        ]}
      />
    </Card>
  )
}

export default function RolesPage() {
  const { isAdmin } = useAuth()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const [editing, setEditing] = useState(undefined)
  const [auditPage, setAuditPage] = useState(1)
  const [auditSearch, setAuditSearch] = useState('')
  const { data: stats, mutate: reloadStats } = useSWR('/roles/stats')
  const { data, mutate } = useSWR(`/roles${qs({ search, page, limit: 10 })}`)
  const { data: audit, mutate: reloadAudit } = useSWR(`/roles/audit${qs({ search: auditSearch, page: auditPage, limit: 8 })}`)
  const items = data?.items || []
  useEffect(() => {
    if (!selected && items[0]) setSelected(items[0]._id)
  }, [items, selected])
  const reload = () => {
    mutate()
    reloadStats()
    reloadAudit()
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Corporate Roles & Permission Management"
        sub="Define corporate roles, assign permissions, set access scope and manage approval authorities."
        actions={
          isAdmin && (
            <Button icon={Plus} onClick={() => setEditing(null)}>
              Create Role
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard icon={Users} label="Total Roles" value={stats?.total ?? '–'} sub="All roles in tenant" />
        <StatCard icon={UserCheck} tone="success" label="Active Users" value={stats?.activeUsers ?? '–'} sub="Across all roles" />
        <StatCard icon={Layers} tone="accent" label="Custom Roles" value={stats?.custom ?? '–'} sub={`Out of ${stats?.total ?? 0} roles`} />
        <StatCard icon={ClipboardCheck} tone="warning" label="Pending Reviews" value={stats?.pending ?? '–'} sub="Require approval" />
        <StatCard icon={ShieldCheck} tone="sky" label="Inactive / Deprecated" value={stats?.inactive ?? '–'} sub="Not in use" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <Card className="min-w-0">
          <CardHeader
            title={`Roles Directory (${data?.total ?? 0})`}
            action={
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <Input aria-label="Search roles" className="pl-8" placeholder="Search roles" value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} />
              </div>
            }
          />
          <Table
            rows={items}
            onRowClick={(r) => setSelected(r._id)}
            selectedKey={selected}
            columns={[
              { key: 'name', label: 'Role Name', render: (r) => <span className="font-medium text-ink">{r.name}</span> },
              { key: 'type', label: 'Type', render: (r) => <Badge tone={r.type === 'system' ? 'info' : 'neutral'}>{r.type === 'system' ? 'System' : 'Custom'}</Badge> },
              { key: 'assignedUsers', label: 'Assigned Users' },
              { key: 'scope', label: 'Scope', render: (r) => ROLE_SCOPES[r.scope] },
              { key: 'updatedAt', label: 'Last Updated', render: (r) => fmtDate(r.updatedAt) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
          {data && <Pagination page={page} total={data.total} limit={10} onChange={setPage} label="roles" />}
        </Card>
        <RoleDetail id={selected} onEdit={(r) => setEditing(r)} />
      </div>

      <RoleMatrixCard id={selected} />
      <RequestsPanel onDecided={reload} />

      <Card>
        <CardHeader
          title="Role Assignment Activity & Audit Log"
          action={<Input aria-label="Search audit log" placeholder="Search in logs" value={auditSearch} onChange={(e) => (setAuditSearch(e.target.value), setAuditPage(1))} />}
        />
        <Table
          rows={audit?.items}
          empty="No role activity yet"
          columns={[
            { key: 'createdAt', label: 'Date & Time', render: (r) => fmtDateTime(r.createdAt) },
            { key: 'action', label: 'Change Type', render: (r) => <span className="capitalize">{r.action.split('.').pop().replace(/_/g, ' ')}</span> },
            { key: 'entityName', label: 'Role / User' },
            { key: 'actorName', label: 'Changed By', render: (r) => r.actorName || 'System' },
            { key: 'message', label: 'Details' },
          ]}
        />
        {audit && <Pagination page={auditPage} total={audit.total} limit={8} onChange={setAuditPage} label="entries" />}
      </Card>
      <Alert tone="success" title="Security & Compliance Notice">
        All role assignments, permission checks and access validations are enforced on the server. Changes require approval by a different administrator and are fully audited.
      </Alert>
      {editing !== undefined && <RoleForm role={editing} onClose={() => setEditing(undefined)} onSaved={reload} />}
    </div>
  )
}

function RoleMatrixCard({ id }) {
  const { data } = useSWR(id ? `/roles/${id}` : null)
  if (!data) return null
  return (
    <Card>
      <CardHeader title={`Permission Matrix – ${data.name}`} sub="Read-only view. Use Edit to propose changes." />
      <PermissionMatrix value={{ ...blankPerms(), ...data.permissions }} onChange={() => {}} disabled />
    </Card>
  )
}

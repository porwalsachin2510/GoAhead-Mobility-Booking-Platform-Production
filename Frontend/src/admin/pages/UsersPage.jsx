import { useState } from 'react'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { ClipboardCheck, Mail, ShieldCheck, ShieldPlus, UserPlus, Users } from 'lucide-react'
import { Alert, Button, Field, Input, Modal, Pagination, Select, Tabs } from '../../components/ui'
import { Assurance, Bar, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, d, dt, label, num, useAdmin, useAdminAction, useReason } from '../kit'

const EMPTY = { q: '', role: 'all', organization: 'all', status: 'all', mfa: 'all', scope: 'all' }
const PERM_TONE = { write: 'success', read: 'info', none: 'neutral' }

function InviteModal({ roles, orgs, onClose }) {
  const act = useAdminAction()
  const [f, setF] = useState({ firstName: '', lastName: '', email: '', role: 'employee', organization: orgs[0]?.id || '' })
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const platform = roles.find((r) => r.key === f.role)?.platform
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const body = { ...f }
      if (platform) delete body.organization
      setResult(await act('/users/invite', { body, success: 'Invitation sent' }))
    } catch { /* toast */ } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Invite user" footer={result ? <Button onClick={onClose}>Done</Button> : <><Button variant="subtle" onClick={onClose}>Cancel</Button><Button type="submit" form="invite" loading={busy}>Send invitation</Button></>}>
      {result ? (
        <Alert tone={result.invitation.delivered ? 'success' : 'warning'} title={result.invitation.delivered ? 'Invitation emailed' : 'Invitation created, email not delivered'}>
          {result.devInviteUrl ? <span className="break-all">Activation link: {result.devInviteUrl}</span> : 'The user will receive a secure activation link valid for 7 days.'}
        </Alert>
      ) : (
        <form id="invite" onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="First name" required><Input value={f.firstName} onChange={set('firstName')} required /></Field>
          <Field label="Last name" required><Input value={f.lastName} onChange={set('lastName')} required /></Field>
          <Field label="Email" required className="sm:col-span-2"><Input type="email" value={f.email} onChange={set('email')} required /></Field>
          <Field label="Role" required>
            <Select value={f.role} onChange={set('role')}>
              <optgroup label="Platform roles">{roles.filter((r) => r.platform).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</optgroup>
              <optgroup label="Corporate roles">{roles.filter((r) => !r.platform).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</optgroup>
            </Select>
          </Field>
          {!platform && (
            <Field label="Organisation" required>
              <Select value={f.organization} onChange={set('organization')}>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
            </Field>
          )}
        </form>
      )}
    </Modal>
  )
}

function UserActions({ user, roles }) {
  const act = useAdminAction()
  const [askReason, modal] = useReason()
  const sameScope = roles.filter((r) => r.platform === roles.find((x) => x.key === user.role)?.platform)
  const change = (body, title) => askReason({ title, confirmLabel: 'Apply', danger: body.status && body.status !== 'active', onConfirm: (reason) => act(`/users/${user.id}`, { method: 'PATCH', body: { ...body, reason }, success: 'User updated' }) })
  return (
    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <Select aria-label={`Role for ${user.name}`} className="h-8 w-40 text-xs" value={user.role} onChange={(e) => change({ role: e.target.value }, `Change role for ${user.name}`)}>
        {sameScope.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
      </Select>
      {user.status === 'active' ? (
        <Button size="sm" variant="subtle" onClick={() => change({ status: 'disabled' }, `Disable ${user.name}`)}>Disable</Button>
      ) : (
        <Button size="sm" variant="subtle" onClick={() => change({ status: 'active' }, `Reactivate ${user.name}`)}>Activate</Button>
      )}
      {modal}
    </div>
  )
}

function RolesTab({ roles }) {
  const modules = roles.modules
  const platform = roles.roles.filter((r) => r.platform)
  const [sel, setSel] = useState(platform[0]?.key)
  const role = roles.roles.find((r) => r.key === sel)
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_340px]">
        <Panel title="Roles directory" sub={`(${roles.roles.length})`}>
          <MiniTable
            rows={roles.roles.map((r) => ({ id: r.key, ...r }))}
            selected={sel}
            onRowClick={(r) => setSel(r.key)}
            columns={[
              { key: 'label', label: 'Role', render: (r) => <span className="font-medium text-primary">{r.label}</span> },
              { key: 'description', label: 'Description' },
              { key: 'scope', label: 'Default scope' },
              { key: 'mfa', label: 'MFA', render: (r) => <Pill tone={r.mfa === 'required' ? 'success' : 'info'}>{label(r.mfa || 'recommended')}</Pill> },
              { key: 'users', label: 'Users', render: (r) => num(r.users) },
              { key: 'protected', label: 'Status', render: (r) => (r.protected ? <Pill tone="accent">Protected</Pill> : <Pill value="active" />) },
            ]}
          />
        </Panel>
        {role && (
          <Panel title="Selected role">
            <div className="flex flex-col gap-3 text-sm">
              <p className="text-base font-semibold text-ink">{role.label}</p>
              <p className="text-xs leading-relaxed text-muted">{role.description}</p>
              {role.protected && <Alert tone="warning" title="Protected system role">Super Admin cannot be deleted or downgraded while it is the last active Super Admin.</Alert>}
              {role.platform ? (
                <ul className="flex flex-col gap-1.5 text-xs">
                  {modules.map((m) => (
                    <li key={m} className="flex items-center justify-between"><span className="text-ink">{label(m)}</span><Pill tone={PERM_TONE[role.permissions[m] || 'none']}>{label(role.permissions[m] || 'none')}</Pill></li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted">Corporate roles are scoped to their own organisation and governed in the corporate portal.</p>
              )}
              {role.key === 'platform_super_admin' && (
                <div className="flex flex-col gap-2 border-t border-line pt-3">
                  <p className="text-xs font-semibold text-muted">Assigned members ({roles.superAdmins.length})</p>
                  {roles.superAdmins.map((m) => <p key={m.id} className="flex items-center justify-between text-xs"><span><span className="font-medium text-ink">{m.name}</span> · {m.email}</span><Pill value={m.status} /></p>)}
                </div>
              )}
            </div>
          </Panel>
        )}
      </div>
      <Panel title="Permission matrix" sub="(module access by platform role)">
        <MiniTable
          rows={platform.map((r) => ({ id: r.key, ...r }))}
          columns={[
            { key: 'label', label: 'Role', render: (r) => <span className="font-medium">{r.label}</span> },
            ...modules.map((m) => ({ key: m, label: label(m), render: (r) => <Pill tone={PERM_TONE[r.permissions[m] || 'none']}>{r.permissions[m] === 'write' ? 'Allow' : r.permissions[m] === 'read' ? 'Read' : '–'}</Pill> })),
          ]}
        />
        <p className="mt-3 text-xs text-muted">Permissions are enforced server-side on every request. Least privilege applies by default.</p>
      </Panel>
    </div>
  )
}

function GovernanceTab() {
  const { data, error } = useAdmin('/users/governance')
  const act = useAdminAction()
  const [due, setDue] = useState('')
  const [scope, setScope] = useState('All users')
  return (
    <Loader data={data} error={error}>
      {data && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <Panel title="Access reviews" sub={`(${data.reviews.length})`} className="xl:col-span-2">
            <form className="mb-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act('/users/reviews', { body: { scope, dueAt: due }, success: 'Access review scheduled' }) }}>
              <FilterField label="Scope"><Input value={scope} onChange={(e) => setScope(e.target.value)} /></FilterField>
              <FilterField label="Due date"><Input type="date" required value={due} onChange={(e) => setDue(e.target.value)} /></FilterField>
              <Button size="sm" type="submit">Schedule review</Button>
            </form>
            <MiniTable
              rows={data.reviews.map((r) => ({ id: r._id, ...r }))}
              empty="No access reviews scheduled."
              columns={[
                { key: 'actor', label: 'Review owner' },
                { key: 'org', label: 'Organisation', render: (r) => r.organization?.legalName || 'All' },
                { key: 'title', label: 'Scope' },
                { key: 'dueAt', label: 'Due', render: (r) => d(r.dueAt) },
                { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
                { key: 'progress', label: 'Progress', render: (r) => <span className="flex w-28 items-center gap-2"><Bar value={r.progress || 0} tone="bg-primary" /><span>{r.progress || 0}%</span></span> },
                { key: 'act', label: '', render: (r) => (r.status !== 'completed' ? <Button size="sm" variant="subtle" onClick={() => act(`/users/reviews/${r._id}`, { method: 'PATCH', body: { progress: Math.min(100, (r.progress || 0) + 25) }, success: 'Progress updated' })}>+25%</Button> : null) },
              ]}
            />
          </Panel>
          <Panel title="Role change requests">
            <MiniTable rows={data.roleChanges.map((r) => ({ id: r._id, ...r }))} empty="No role changes yet." columns={[{ key: 'actor', label: 'By' }, { key: 'title', label: 'User' }, { key: 'to', label: 'To', render: (r) => label(r.payload?.to) }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> }]} />
          </Panel>
          <Panel title="Permission & user audit history" className="xl:col-span-3">
            <MiniTable rows={data.history.map((h, i) => ({ id: i, ...h }))} columns={[{ key: 'actor', label: 'Actor' }, { key: 'at', label: 'Time', render: (r) => dt(r.at) }, { key: 'action', label: 'Change', render: (r) => label(r.action) }, { key: 'reason', label: 'Reason', render: (r) => r.reason || r.message || '–' }, { key: 'outcome', label: 'Outcome', render: (r) => <Pill value={r.outcome} /> }]} />
          </Panel>
        </div>
      )}
    </Loader>
  )
}

export default function UsersPage() {
  const { me } = useOutletContext()
  const [params] = useSearchParams()
  const [tab, setTab] = useState('users')
  const [draft, setDraft] = useState({ ...EMPTY, q: params.get('q') || '' })
  const [applied, setApplied] = useState(draft)
  const [page, setPage] = useState(1)
  const [inviting, setInviting] = useState(false)
  const { data, error } = useAdmin('/users', { ...applied, page, limit: 10 })
  const { data: roles } = useAdmin('/users/roles')
  const canWrite = me.permissions.users === 'write'
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value })

  return (
    <>
      <PageHeader
        crumbs={['Administration', 'Users & Roles']}
        title="Users & role permissions"
        sub="Manage platform users, roles, permissions and access governance across GoAhead Mobility."
        actions={canWrite && roles && <Button icon={UserPlus} onClick={() => setInviting(true)}>Invite user</Button>}
      />
      <Loader data={data} error={error}>
        {data && (
          <KpiGrid cols={4}>
            <Kpi icon={Users} label="Active users" value={num(data.kpis.active)} />
            <Kpi icon={ShieldCheck} tone="success" label="Configured roles" value={num(data.kpis.roles)} />
            <Kpi icon={Mail} tone="warning" label="Pending invitations" value={num(data.kpis.pendingInvites)} />
            <Kpi icon={ClipboardCheck} tone="accent" label="Access reviews due" value={num(data.kpis.reviewsDue)} />
          </KpiGrid>
        )}
      </Loader>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'users', label: 'All users' }, { value: 'roles', label: 'Roles & permission matrix' }, { value: 'governance', label: 'Access reviews & changes' }]} />
      {tab === 'users' && data && (
        <>
          <Filters onReset={() => { setDraft(EMPTY); setApplied(EMPTY) }}>
            <FilterField label="Search"><Input value={draft.q} onChange={set('q')} placeholder="Name or email" /></FilterField>
            <FilterField label="Role"><Select value={draft.role} onChange={set('role')}><option value="all">All roles</option>{roles?.roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</Select></FilterField>
            <FilterField label="Organisation"><Select value={draft.organization} onChange={set('organization')}><option value="all">All organisations</option>{me.organisations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></FilterField>
            <FilterField label="Account status"><Select value={draft.status} onChange={set('status')}>{['all', 'active', 'invited', 'locked', 'disabled'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></FilterField>
            <FilterField label="MFA"><Select value={draft.mfa} onChange={set('mfa')}><option value="all">All</option><option value="on">Enabled</option><option value="off">Not enabled</option></Select></FilterField>
            <FilterField label="Scope"><Select value={draft.scope} onChange={set('scope')}><option value="all">All</option><option value="platform">Platform</option><option value="corporate">Corporate</option></Select></FilterField>
            <Button size="sm" onClick={() => { setApplied(draft); setPage(1) }}>Apply filters</Button>
          </Filters>
          <Panel title="Users directory" sub={`(${num(data.total)})`}>
            <MiniTable
              rows={data.items}
              columns={[
                { key: 'name', label: 'User / Name', render: (r) => <span className="flex flex-col"><span className="font-semibold">{r.name}</span><span className="text-muted">{r.email}</span></span> },
                { key: 'role', label: 'Assigned role', render: (r) => <Pill tone="info">{roles?.roles.find((x) => x.key === r.role)?.label || label(r.role)}</Pill> },
                { key: 'organisation', label: 'Organisation / Team', render: (r) => [r.organisation, r.department].filter(Boolean).join(' / ') || '–' },
                { key: 'mfa', label: 'MFA', render: (r) => (r.mfaEnabled ? <ShieldPlus className="size-4 text-success" aria-label="MFA enabled" /> : <span className="text-muted">Off</span>) },
                { key: 'lastLoginAt', label: 'Last sign-in', render: (r) => dt(r.lastLoginAt) },
                { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
                ...(canWrite && roles ? [{ key: 'actions', label: 'Actions', render: (r) => (r.id === me.user.id ? <span className="text-muted">You</span> : <UserActions user={r} roles={roles.roles} />) }] : []),
              ]}
            />
            <div className="mt-3"><Pagination page={data.page} total={data.total} limit={data.limit} onChange={setPage} label="users" /></div>
          </Panel>
        </>
      )}
      {tab === 'roles' && (roles ? <RolesTab roles={roles} /> : null)}
      {tab === 'governance' && <GovernanceTab />}
      <Assurance>All authorisation is enforced on the server. Privilege escalation is blocked and every role or status change is audited with a reason.</Assurance>
      {inviting && roles && <InviteModal roles={roles.roles} orgs={me.organisations} onClose={() => setInviting(false)} />}
    </>
  )
}

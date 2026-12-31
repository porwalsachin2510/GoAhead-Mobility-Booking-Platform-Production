import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { ClipboardList, Lock, Mail, ShieldCheck, UserCheck, UserPlus, Users } from 'lucide-react'
import { Button, Input, Pagination, Select, Tabs } from '../../components/ui'
import { Assurance, Bar, Detail, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, d, dt, label, num, useAdmin, useAdminAction, useReason } from '../kit'

const EMPTY = { q: '', organization: 'all', department: 'all', costCentre: 'all', role: 'all', status: 'all', completeness: 'all' }

function Completeness({ value }) {
  const tone = value >= 90 ? 'bg-success' : value >= 60 ? 'bg-warning' : 'bg-danger'
  return (
    <span className="flex w-24 items-center gap-2">
      <Bar value={value} tone={tone} />
      <span className="text-xs font-medium text-ink">{value}%</span>
    </span>
  )
}

function ProfilePanel({ id }) {
  const { data, error } = useAdmin(id ? `/travellers/${id}` : null)
  const [tab, setTab] = useState('overview')
  const act = useAdminAction()
  const [askReason, modal] = useReason()
  if (!id) return <Panel title="Traveller profile"><p className="py-10 text-center text-xs text-muted">Select an employee to view their profile.</p></Panel>
  return (
    <Panel title="Traveller profile">
      <Loader data={data} error={error}>
        {data && (() => {
          const e = data.employee
          const setStatus = (status, verb) => askReason({
            title: `${verb} ${e.name}`, confirmLabel: verb, danger: status !== 'active',
            description: status === 'active' ? 'The employee regains login and booking access.' : 'The employee loses login and booking access immediately.',
            onConfirm: (reason) => act(`/travellers/${e.id}/status`, { method: 'PATCH', body: { status, reason }, success: `Employee ${status}` }),
          })
          return (
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-card">{e.name.split(' ').map((p) => p[0]).join('').slice(0, 2)}</span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-2 font-semibold text-ink">{e.name} <Pill value={e.status} /></span>
                  <span className="truncate text-xs text-muted">{e.employeeCode || '–'} · {e.organisation}</span>
                </div>
              </div>
              <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'travel', label: 'Traveller details' }, { value: 'access', label: 'Access & security' }, { value: 'activity', label: 'Activity' }]} />
              {tab === 'overview' && (
                <Detail rows={[
                  ['Email', e.email], ['Phone', e.phone], ['Employee ID', e.employeeCode], ['Job title', e.designation],
                  ['Department / CC', [e.department, e.costCentre].filter(Boolean).join(' / ') || '–'], ['Role', label(e.role)], ['Grade', label(e.grade)],
                  ['Manager', e.manager], ['Approver', e.approver], ['Language', e.preferredLanguage], ['Profile completeness', `${e.completeness}%`],
                ]} />
              )}
              {tab === 'travel' && (
                <div className="flex flex-col gap-3">
                  <p className="flex items-center gap-2 text-xs font-semibold text-ink"><Lock className="size-3.5 text-primary" aria-hidden /> Travel identity (restricted)</p>
                  <Detail rows={[
                    ['Legal name', e.identity.legalName], ['Date of birth', d(e.identity.dateOfBirth)], ['Nationality', e.identity.nationality],
                    ['Passport number', e.identity.passportNumber], ['Passport expiry', d(e.identity.passportExpiry)], ['Passport verified', e.identity.passportVerified ? 'Yes' : 'No'],
                    ['Visas', e.identity.visas.length ? e.identity.visas.map((v) => `${v.country} (${v.type || 'visa'})`).join(', ') : 'None'],
                    ['Seat / meal', [e.preferences.seat, e.preferences.meal].filter(Boolean).join(' / ') || '–'], ['Emergency contact', e.emergencyContact ? `${e.emergencyContact.name} (${e.emergencyContact.relationship || 'contact'})` : '–'],
                  ]} />
                  <p className="rounded-lg bg-primary-soft/60 p-3 text-xs leading-relaxed text-muted">Sensitive traveller data is masked. Every profile view is recorded in the audit log.</p>
                </div>
              )}
              {tab === 'access' && (
                <div className="flex flex-col gap-3">
                  <Detail rows={[
                    ['Login account', e.account ? <Pill value={e.account.status} /> : 'Not activated'], ['MFA', e.account?.mfaEnabled ? 'Enabled' : 'Not enabled'],
                    ['Last login', dt(e.account?.lastLoginAt)], ['Booking scope', label(e.bookingScope)], ['Approval limit', e.approvalLimit ? `${e.currency} ${num(e.approvalLimit)}` : 'None'],
                    ['Can book for others', e.permissions?.bookOthers ? 'Yes' : 'No'], ['Can approve', e.permissions?.canApprove ? 'Yes' : 'No'],
                  ]} />
                  <div className="flex flex-wrap gap-2">
                    {e.status === 'active'
                      ? <Button size="sm" variant="danger" onClick={() => setStatus('suspended', 'Suspend')}>Suspend access</Button>
                      : <Button size="sm" onClick={() => setStatus('active', 'Activate')}>Activate access</Button>}
                  </div>
                </div>
              )}
              {tab === 'activity' && (
                <ul className="flex flex-col gap-2 text-xs">
                  {data.activity.length ? data.activity.map((a) => (
                    <li key={a.id} className="flex flex-col gap-0.5 border-b border-line pb-2 last:border-0">
                      <span className="font-medium text-ink">{label(a.action)}</span>
                      <span className="text-muted">{a.actor || 'System'} · {dt(a.at)}</span>
                    </li>
                  )) : <li className="py-4 text-center text-muted">No activity recorded yet.</li>}
                </ul>
              )}
            </div>
          )
        })()}
      </Loader>
      {modal}
    </Panel>
  )
}

export default function TravellersPage() {
  const { me } = useOutletContext()
  const [f, setF] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPage(1) }
  const { data, error } = useAdmin('/travellers', { ...f, page, limit: 10 })
  const { data: s } = useAdmin('/travellers/summary', { organization: f.organization })

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={['People', 'Traveller Profiles']}
        title="Traveller & Employee Management"
        sub="Manage corporate employees, traveller profiles, access and travel information across all organisations."
        actions={<Link to="/admin/users"><Button><UserPlus className="size-4" aria-hidden /> Invite user</Button></Link>}
      />
      <KpiGrid cols={4}>
        <Kpi icon={Users} label="Total employees" value={num(s?.kpis.total)} delta={s?.kpis.newThisMonth} sub="this month" />
        <Kpi icon={UserCheck} tone="success" label="Active travellers" value={num(s?.kpis.active)} delta={s?.kpis.activeNew} sub="this month" />
        <Kpi icon={Mail} tone="warning" label="Pending invitations" value={num(s?.kpis.pendingInvitations)} sub={`${s?.kpis.pendingInvitationsWeek ?? 0} this week`} />
        <Kpi icon={ClipboardList} tone="accent" label="Profiles needing review" value={num(s?.kpis.needsReview)} sub="under 70% complete" />
      </KpiGrid>

      <Filters onReset={() => { setF(EMPTY); setPage(1) }}>
        <FilterField label="Organisation">
          <Select value={f.organization} onChange={(e) => { setF({ ...f, organization: e.target.value, department: 'all', costCentre: 'all' }); setPage(1) }}>
            <option value="all">All organisations</option>
            {me.organisations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </FilterField>
        <FilterField label="Department">
          <Select value={f.department} onChange={set('department')}><option value="all">All departments</option>{s?.filters.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        </FilterField>
        <FilterField label="Cost centre">
          <Select value={f.costCentre} onChange={set('costCentre')}><option value="all">All cost centres</option>{s?.filters.costCentres.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        </FilterField>
        <FilterField label="Account status">
          <Select value={f.status} onChange={set('status')}>{['all', 'active', 'invited', 'suspended', 'inactive'].map((v) => <option key={v} value={v}>{v === 'all' ? 'All statuses' : label(v)}</option>)}</Select>
        </FilterField>
        <FilterField label="Profile completeness">
          <Select value={f.completeness} onChange={set('completeness')}>
            <option value="all">All</option><option value="complete">90% and above</option><option value="partial">60–89%</option><option value="low">Below 60%</option>
          </Select>
        </FilterField>
        <FilterField label="Search"><Input value={f.q} onChange={set('q')} placeholder="Name, email or employee ID" /></FilterField>
      </Filters>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_380px]">
        <Panel title="Employees" sub={data ? `(${num(data.total)})` : ''}>
          <Loader data={data} error={error}>
            {data && (
              <>
                <MiniTable
                  rows={data.items}
                  selected={selected}
                  onRowClick={(r) => setSelected(r.id)}
                  empty="No employees match these filters."
                  columns={[
                    { key: 'name', label: 'Employee', render: (r) => <span className="flex flex-col"><span className="font-medium">{r.name}</span><span className="text-muted">{r.email}</span></span> },
                    { key: 'employeeCode', label: 'Employee ID', render: (r) => r.employeeCode || '–' },
                    { key: 'organisation', label: 'Organisation' },
                    { key: 'department', label: 'Dept / CC', render: (r) => [r.department, r.costCentre].filter(Boolean).join(' / ') || '–' },
                    { key: 'role', label: 'Role', render: (r) => <Pill tone="info">{label(r.role)}</Pill> },
                    { key: 'manager', label: 'Manager', render: (r) => r.manager || '–' },
                    { key: 'completeness', label: 'Profile', render: (r) => <Completeness value={r.completeness} /> },
                    { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
                    { key: 'lastActive', label: 'Last active', render: (r) => (r.lastActive ? dt(r.lastActive) : 'Never logged in') },
                  ]}
                />
                <div className="mt-3"><Pagination page={data.page} total={data.total} limit={data.limit} onChange={setPage} label="employees" /></div>
              </>
            )}
          </Loader>
        </Panel>
        <ProfilePanel id={selected} />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Organisation structure" sub="(by department)">
          <MiniTable rows={s?.structure || []} empty="Select an organisation to see its departments." columns={[{ key: 'name', label: 'Department' }, { key: 'employees', label: 'Employees', render: (r) => num(r.employees) }]} />
        </Panel>
        <Panel title="Invitations & onboarding">
          {s && (
            <ul className="flex flex-col gap-3 text-xs">
              {[['Invited', s.invitations.invited], ['Email verified', s.invitations.emailVerified], ['Activated', s.invitations.accepted], ['Expired / revoked', s.invitations.expired + s.invitations.revoked]].map(([k, v]) => (
                <li key={k} className="flex flex-col gap-1">
                  <span className="flex justify-between"><span className="text-ink">{k}</span><span className="font-medium text-muted">{num(v)}</span></span>
                  <Bar value={s.invitations.invited ? (v / s.invitations.invited) * 100 : 0} tone="bg-primary" />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Access & security">
          {s && (
            <Detail rows={[
              ['Login accounts', num(s.access.accounts)],
              ['MFA enabled', `${num(s.access.mfa)} (${s.access.accounts ? Math.round((s.access.mfa / s.access.accounts) * 100) : 0}%)`],
              ['Active this week', num(s.access.activeThisWeek)],
              ['Locked / disabled', num(s.access.locked)],
            ]} />
          )}
        </Panel>
        <Panel title="Recent employee activity">
          <ul className="flex flex-col gap-2 text-xs">
            {s?.activity.length ? s.activity.map((a) => (
              <li key={a.id} className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
                <span className="flex flex-col"><span className="text-ink">{label(a.action)}{a.entity ? ` – ${a.entity}` : ''}</span><span className="text-muted">{a.actor || 'System'} · {dt(a.at)}</span></span>
              </li>
            )) : <li className="py-4 text-center text-muted">No recent activity.</li>}
          </ul>
        </Panel>
      </div>
      <Assurance>Sensitive traveller data is encrypted, masked by default and accessed on a need-to-know basis. Every access is role-restricted and audited.</Assurance>
    </div>
  )
}

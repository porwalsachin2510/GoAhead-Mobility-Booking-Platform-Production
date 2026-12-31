import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BadgeCheck, Building2, CalendarClock, CheckCircle2, Circle, Download, Hourglass, PauseCircle, Plus } from 'lucide-react'
import { Button, Checkbox, Field, Input, Modal, Pagination, Select, Tabs } from '../../components/ui'
import {
  Assurance, Detail, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, d, download, dt, label, money, num, useAdmin, useAdminAction, useReason,
} from '../kit'

const EMPTY = { q: '', status: 'all', verification: 'all', contract: 'all', region: 'all', product: 'all' }

function CreateOrgModal({ open, onClose }) {
  const act = useAdminAction()
  const [f, setF] = useState({ legalName: '', tradingName: '', industry: '', country: 'India', domain: '', ownerName: '', ownerEmail: '', creditLimit: 0, currency: 'INR', products: { hotel: true, flight: true, ground: true } })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await act('/organisations', { body: { ...f, creditLimit: Number(f.creditLimit) }, success: 'Organisation created' })
      onClose()
    } catch { /* toast shown */ } finally { setBusy(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title="Create organisation" footer={<><Button variant="subtle" onClick={onClose}>Cancel</Button><Button type="submit" form="create-org" loading={busy}>Create organisation</Button></>}>
      <form id="create-org" onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Legal entity name" required><Input value={f.legalName} onChange={set('legalName')} required minLength={2} /></Field>
        <Field label="Trading name"><Input value={f.tradingName} onChange={set('tradingName')} /></Field>
        <Field label="Industry"><Input value={f.industry} onChange={set('industry')} /></Field>
        <Field label="Country" required><Input value={f.country} onChange={set('country')} required /></Field>
        <Field label="Corporate domain" hint="e.g. acmeglobal.com"><Input value={f.domain} onChange={set('domain')} /></Field>
        <Field label="Account currency"><Select value={f.currency} onChange={set('currency')}>{['INR', 'USD', 'SGD', 'AED', 'EUR', 'GBP', 'KWD'].map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Owner full name" required><Input value={f.ownerName} onChange={set('ownerName')} required /></Field>
        <Field label="Owner email" required><Input type="email" value={f.ownerEmail} onChange={set('ownerEmail')} required /></Field>
        <Field label="Credit limit"><Input type="number" min={0} value={f.creditLimit} onChange={set('creditLimit')} /></Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-ink">Enabled products</legend>
          {['hotel', 'flight', 'ground'].map((p) => (
            <Checkbox key={p} label={label(p)} checked={f.products[p]} onChange={(e) => setF({ ...f, products: { ...f.products, [p]: e.target.checked } })} />
          ))}
        </fieldset>
      </form>
    </Modal>
  )
}

function EditOrgModal({ org, onClose }) {
  const act = useAdminAction()
  const [askReason, reasonModal] = useReason()
  const [f, setF] = useState(() => ({
    tradingName: org.name || '', industry: org.industry || '', status: org.status, accountStatus: org.commercial?.accountStatus || 'pending_review',
    creditLimit: org.commercial?.creditLimit || 0, creditTermsDays: org.commercial?.creditTermsDays || 30, contractStatus: org.contract?.status || 'draft',
    contractStart: org.contract?.startDate?.slice(0, 10) || '', contractEnd: org.contract?.endDate?.slice(0, 10) || '', domainStatus: org.domainStatus || 'not_verified',
    products: { hotel: Boolean(org.products?.hotel), flight: Boolean(org.products?.flight), ground: Boolean(org.products?.ground) },
  }))
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = (reason) => {
    const body = { ...f, creditLimit: Number(f.creditLimit), creditTermsDays: Number(f.creditTermsDays), reason }
    if (!body.contractStart) delete body.contractStart
    if (!body.contractEnd) delete body.contractEnd
    return act(`/organisations/${org.id}`, { method: 'PATCH', body, success: 'Organisation updated' }).then(onClose)
  }
  const submit = (e) => {
    e.preventDefault()
    askReason({ title: 'Confirm organisation change', description: 'Status, credit and account changes are privileged and require a reason.', confirmLabel: 'Save changes', onConfirm: save })
  }
  return (
    <Modal open onClose={onClose} title={`Edit ${org.name}`} footer={<><Button variant="subtle" onClick={onClose}>Cancel</Button><Button type="submit" form="edit-org">Save</Button></>}>
      <form id="edit-org" onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Trading name"><Input value={f.tradingName} onChange={set('tradingName')} /></Field>
        <Field label="Industry"><Input value={f.industry} onChange={set('industry')} /></Field>
        <Field label="Tenant status"><Select value={f.status} onChange={set('status')}>{['onboarding', 'active', 'suspended'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></Field>
        <Field label="Account status"><Select value={f.accountStatus} onChange={set('accountStatus')}>{['pending_review', 'pending_approval', 'active', 'suspended'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></Field>
        <Field label="Credit limit"><Input type="number" min={0} value={f.creditLimit} onChange={set('creditLimit')} /></Field>
        <Field label="Payment terms (days)"><Input type="number" min={0} max={120} value={f.creditTermsDays} onChange={set('creditTermsDays')} /></Field>
        <Field label="Contract status"><Select value={f.contractStatus} onChange={set('contractStatus')}>{['draft', 'pending', 'active', 'expiring', 'expired', 'on_hold'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></Field>
        <Field label="Domain verification"><Select value={f.domainStatus} onChange={set('domainStatus')}>{['not_verified', 'pending', 'verified'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></Field>
        <Field label="Contract start"><Input type="date" value={f.contractStart} onChange={set('contractStart')} /></Field>
        <Field label="Contract end"><Input type="date" value={f.contractEnd} onChange={set('contractEnd')} /></Field>
        <fieldset className="flex flex-wrap gap-4 sm:col-span-2">
          <legend className="mb-1 text-sm font-medium text-ink">Enabled products</legend>
          {['hotel', 'flight', 'ground'].map((p) => (
            <Checkbox key={p} label={label(p)} checked={f.products[p]} onChange={(e) => setF({ ...f, products: { ...f.products, [p]: e.target.checked } })} />
          ))}
        </fieldset>
      </form>
      {reasonModal}
    </Modal>
  )
}

function OrgDetail({ id }) {
  const { data, error } = useAdmin(`/organisations/${id}`)
  const [tab, setTab] = useState('overview')
  const [editing, setEditing] = useState(false)
  const act = useAdminAction()
  const [askReason, reasonModal] = useReason()
  const review = (o, decision) => askReason({
    title: decision === 'approve' ? `Approve onboarding for ${o.name}` : `Reject onboarding for ${o.name}`,
    description: decision === 'approve'
      ? 'Marks every verification section as verified and activates the company account so its users can start booking.'
      : 'Sends the application back to the company. Their owner can correct the details and resubmit.',
    confirmLabel: decision === 'approve' ? 'Approve & activate' : 'Reject application',
    danger: decision === 'reject',
    onConfirm: (reason) => act(`/organisations/${o.id}/onboarding-review`, { body: { decision, reason }, success: decision === 'approve' ? 'Onboarding approved, company activated' : 'Onboarding rejected' }),
  })
  return (
    <Loader data={data} error={error}>
      {reasonModal}
      {data && (() => {
        const o = data.organisation
        const cur = o.commercial?.currencies?.[0] || 'INR'
        const awaitingReview = ['submitted', 'under_review'].includes(o.onboardingStatus)
        return (
          <div className="flex flex-col gap-5">
            {awaitingReview && (
              <div className="flex flex-col gap-3 rounded-xl border border-warning bg-warning-soft p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2">
                  <Hourglass className="mt-0.5 size-4 text-warning" aria-hidden />
                  <div>
                    <p className="text-sm font-semibold text-ink">Onboarding submitted for GoAhead review</p>
                    <p className="text-xs leading-relaxed text-muted">Check the company, legal, tax, billing and document details, then approve to activate the account.</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="danger" onClick={() => review(o, 'reject')}>Reject</Button>
                  <Button size="sm" onClick={() => review(o, 'approve')}><BadgeCheck className="size-4" aria-hidden />Approve & activate</Button>
                </div>
              </div>
            )}
            <Panel
              title={<span className="flex flex-wrap items-center gap-2 text-base">{o.name} <Pill value={o.status} /> {o.domainStatus === 'verified' && <Pill tone="success">Domain verified</Pill>}</span>}
              sub={o.tenantId}
              action={<Button size="sm" variant="subtle" onClick={() => setEditing(true)}>Edit</Button>}
            >
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Company profile</h3>
                  <Detail rows={[['Legal entity', o.legalName], ['Country', o.country], ['Industry', o.industry], ['Domain', o.domain], ['Owner', o.owner?.fullName], ['Owner email', o.owner?.email]]} />
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Legal & billing</h3>
                  <Detail rows={[['Tax / GST ID', o.legal?.taxId || '–'], ['Billing email', o.billing?.email], ['Currencies', o.commercial?.currencies?.join(', ')], ['Payment terms', o.commercial?.creditTermsDays ? `Net ${o.commercial.creditTermsDays}` : '–'], ['Account status', label(o.commercial?.accountStatus)]]} />
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Commercial setup</h3>
                  <Detail rows={[['Credit limit', money(data.credit.limit, cur)], ['Available credit', <span key="a" className="text-success">{money(data.credit.available, cur)}</span>], ['Utilised', <span key="u" className="text-danger">{money(data.credit.used, cur)}</span>], ['Contract', label(o.contract?.status)], ['Contract end', d(o.contract?.endDate)], ['Auto renew', o.contract?.autoRenew ? 'Yes' : 'No']]} />
                </div>
              </div>
              {o.hold?.reason && <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger">On hold: {o.hold.reason} ({o.hold.by}, {dt(o.hold.at)})</p>}
            </Panel>
            <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'structure', label: 'Departments & Branches' }, { value: 'policies', label: 'Travel Policies' }, { value: 'activity', label: 'Activity' }]} />
            {tab === 'overview' && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Panel title="Onboarding & compliance">
                  <ul className="flex flex-col gap-2.5">
                    {data.checklist.map((c) => (
                      <li key={c.label} className="flex items-start gap-2 text-sm">
                        {c.done ? <CheckCircle2 className="mt-0.5 size-4 text-success" aria-hidden /> : <Circle className="mt-0.5 size-4 text-muted" aria-hidden />}
                        <span className="flex flex-col"><span className="text-ink">{c.label}</span>{c.note && <span className="text-xs text-primary">{c.note}</span>}</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
                <Panel title="Organisation summary">
                  <div className="grid grid-cols-2 gap-3">
                    {[['Active users', data.stats.users], ['Pending invitations', data.stats.invites], ['Departments', data.stats.departments], ['Cost centres', data.stats.costCentres], ['Bookings', data.stats.bookings]].map(([k, v]) => (
                      <div key={k} className="rounded-lg border border-line p-3"><p className="text-xs text-muted">{k}</p><p className="text-lg font-bold text-ink">{num(v)}</p></div>
                    ))}
                  </div>
                </Panel>
              </div>
            )}
            {tab === 'structure' && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Panel title="Branches"><MiniTable rows={data.hierarchy.branches} columns={[{ key: 'name', label: 'Branch' }, { key: 'city', label: 'City' }, { key: 'country', label: 'Country' }]} /></Panel>
                <Panel title="Departments"><MiniTable rows={data.hierarchy.departments} columns={[{ key: 'name', label: 'Department' }, { key: 'users', label: 'Users', render: (r) => num(r.users) }]} /></Panel>
              </div>
            )}
            {tab === 'policies' && (
              <Panel title="Travel policies">
                <MiniTable rows={data.policies} columns={[{ key: 'name', label: 'Policy' }, { key: 'category', label: 'Category', render: (r) => label(r.category) }, { key: 'version', label: 'Version' }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> }]} />
              </Panel>
            )}
            {tab === 'activity' && (
              <Panel title="Recent activity">
                <MiniTable rows={data.activity.map((a, i) => ({ id: i, ...a }))} columns={[{ key: 'at', label: 'When', render: (r) => dt(r.at) }, { key: 'action', label: 'Action', render: (r) => label(r.action) }, { key: 'message', label: 'Detail' }, { key: 'by', label: 'By' }]} />
              </Panel>
            )}
            {editing && <EditOrgModal org={o} onClose={() => setEditing(false)} />}
          </div>
        )
      })()}
    </Loader>
  )
}

export default function OrganisationsPage() {
  const [params, setParams] = useSearchParams()
  const [draft, setDraft] = useState(EMPTY)
  const [applied, setApplied] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const { data, error } = useAdmin('/organisations', { ...applied, page, limit: 10 })
  const selected = params.get('id') || data?.items?.[0]?.id
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value })
  const apply = () => { setApplied(draft); setPage(1) }

  return (
    <>
      <PageHeader
        crumbs={['Organisations']}
        title="Organisation & Tenant Management"
        sub="Manage corporate accounts, onboarding, legal entities, organisation structure, access and commercial settings."
        actions={
          <>
            <Button variant="subtle" icon={Download} onClick={() => download(`/organisations/export?${new URLSearchParams(applied)}`, 'organisations.csv')}>Export</Button>
            <Button icon={Plus} onClick={() => setCreating(true)}>Create organisation</Button>
          </>
        }
      />
      <Loader data={data} error={error}>
        {data && (
          <>
            <KpiGrid cols={5}>
              <Kpi icon={Building2} label="Active organisations" value={num(data.kpis.active)} delta={data.kpis.newThisMonth} sub="this month" />
              <Kpi icon={Hourglass} tone="warning" label="Pending onboarding" value={num(data.kpis.onboarding)} />
              <Kpi icon={BadgeCheck} tone="success" label="Domain verification" value={num(data.kpis.verified)} sub={`${data.kpis.verifiedPct}% verified`} />
              <Kpi icon={PauseCircle} tone="accent" label="Accounts on hold" value={num(data.kpis.hold)} />
              <Kpi icon={CalendarClock} tone="danger" label="Contracts expiring soon" value={num(data.kpis.expiring)} sub="Within 90 days" />
            </KpiGrid>
            <Filters onReset={() => { setDraft(EMPTY); setApplied(EMPTY) }}>
              <FilterField label="Search"><Input value={draft.q} onChange={set('q')} placeholder="Name, domain, owner email" /></FilterField>
              <FilterField label="Account status"><Select value={draft.status} onChange={set('status')}>{['all', 'active', 'onboarding', 'suspended'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></FilterField>
              <FilterField label="Verification"><Select value={draft.verification} onChange={set('verification')}>{['all', 'verified', 'pending', 'not_verified'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></FilterField>
              <FilterField label="Region"><Select value={draft.region} onChange={set('region')}><option value="all">All</option>{data.regions.map((r) => <option key={r}>{r}</option>)}</Select></FilterField>
              <FilterField label="Enabled product"><Select value={draft.product} onChange={set('product')}>{['all', 'hotel', 'flight', 'ground'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></FilterField>
              <FilterField label="Contract"><Select value={draft.contract} onChange={set('contract')}>{['all', 'draft', 'pending', 'active', 'expiring', 'expired', 'on_hold'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></FilterField>
              <Button size="sm" onClick={apply}>Apply filters</Button>
            </Filters>
            <Panel title="Organisations" sub={`(${num(data.total)})`}>
              <MiniTable
                rows={data.items}
                selected={selected}
                onRowClick={(r) => setParams({ id: r.id })}
                empty="No organisations match these filters."
                columns={[
                  { key: 'name', label: 'Organisation / Tenant', render: (r) => <span className="flex flex-col"><span className="font-semibold">{r.name}</span><span className="text-muted">{r.tenantId}</span></span> },
                  { key: 'legalName', label: 'Legal entity' },
                  { key: 'country', label: 'Region' },
                  { key: 'domain', label: 'Domain', render: (r) => <span className="flex flex-col">{r.domain || '–'}{r.domainStatus && <Pill value={r.domainStatus} />}</span> },
                  { key: 'products', label: 'Products', render: (r) => Object.entries(r.products || {}).filter(([, v]) => v).map(([k]) => label(k)).join(', ') || '–' },
                  { key: 'status', label: 'Account', render: (r) => <Pill value={r.status} /> },
                  { key: 'contract', label: 'Contract', render: (r) => <Pill value={r.contract?.status} /> },
                  { key: 'owner', label: 'Owner', render: (r) => r.owner?.fullName || '–' },
                ]}
              />
              <div className="mt-3"><Pagination page={data.page} total={data.total} limit={data.limit} onChange={setPage} label="organisations" /></div>
            </Panel>
            {selected && <OrgDetail id={selected} />}
          </>
        )}
      </Loader>
      <Assurance>Tenant data is isolated per organisation. Credit, status and pricing changes require a reason and are audited.</Assurance>
      {creating && <CreateOrgModal open onClose={() => setCreating(false)} />}
    </>
  )
}

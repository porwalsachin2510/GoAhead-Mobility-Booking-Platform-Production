import { useState } from 'react'
import { AlertTriangle, BadgeCheck, CalendarClock, ClipboardCheck, FileSignature, Globe2, Hourglass, Play, Plug, Plus, ShieldAlert, Timer, UserCheck } from 'lucide-react'
import { Button, Input, Modal, Pagination, Select, Tabs } from '../../components/ui'
import { Assurance, Bar, Detail, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, d, dt, label, money, num, pct, useAdmin, useAdminAction, useReason } from '../kit'

const VERTICALS = ['hotel', 'flight', 'ground', 'ancillary']
const CONTRACT_STATUS = ['draft', 'legal_review', 'finance_review', 'ops_approval', 'active', 'expiring', 'expired', 'terminated', 'suspended']
const APPROVAL_FLOW = ['draft', 'legal_review', 'finance_review', 'ops_approval', 'active']
const ONBOARD_FLOW = ['submitted', 'verification', 'legal_review', 'integration_setup', 'approved', 'active']
const CHECK_STATUS = ['pending', 'verified', 'needs_clarification', 'not_required', 'rejected']

function Stepper({ steps, current }) {
  const idx = steps.indexOf(current)
  return (
    <ol className="flex flex-wrap items-center gap-2 text-[11px]">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span className={`flex size-6 items-center justify-center rounded-full border text-[10px] font-semibold ${i < idx ? 'border-success bg-success text-card' : i === idx ? 'border-primary bg-primary text-card' : 'border-line text-muted'}`}>{i + 1}</span>
          <span className={i <= idx ? 'font-medium text-ink' : 'text-muted'}>{label(s)}</span>
          {i < steps.length - 1 && <span className="h-px w-4 bg-line" aria-hidden />}
        </li>
      ))}
    </ol>
  )
}

// ---------------- Contracts ----------------
function NewContract({ open, onClose }) {
  const act = useAdminAction()
  const [f, setF] = useState({ supplierName: '', legalEntity: '', supplierCountry: '', providerCode: '', verticals: ['hotel'], contractType: 'standard', markets: '', currency: 'USD', effectiveDate: '', expiryDate: '', owner: '', markupPercent: '', serviceFee: '', creditDays: '15' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const toggle = (v) => setF({ ...f, verticals: f.verticals.includes(v) ? f.verticals.filter((x) => x !== v) : [...f.verticals, v] })
  const valid = f.supplierName.trim().length >= 2 && f.verticals.length && f.effectiveDate && f.expiryDate && f.expiryDate > f.effectiveDate && f.currency.length === 3
  const submit = async () => {
    const commercial = Object.fromEntries([['markupPercent', f.markupPercent], ['serviceFee', f.serviceFee], ['creditDays', f.creditDays]].filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]))
    await act('/suppliers/contracts', {
      body: {
        supplierName: f.supplierName.trim(), legalEntity: f.legalEntity || undefined, supplierCountry: f.supplierCountry || undefined, providerCode: f.providerCode || undefined,
        verticals: f.verticals, contractType: f.contractType, markets: f.markets.split(',').map((m) => m.trim()).filter(Boolean), currency: f.currency.toUpperCase(),
        effectiveDate: f.effectiveDate, expiryDate: f.expiryDate, owner: f.owner || undefined, commercial,
      },
      success: 'Contract drafted',
    })
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title="Add supplier contract" footer={<><Button variant="subtle" onClick={onClose}>Cancel</Button><Button disabled={!valid} onClick={submit}>Create draft</Button></>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Supplier name<Input value={f.supplierName} onChange={set('supplierName')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Legal entity<Input value={f.legalEntity} onChange={set('legalEntity')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Country<Input value={f.supplierCountry} onChange={set('supplierCountry')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Linked provider code<Input value={f.providerCode} onChange={set('providerCode')} placeholder="e.g. AMA (optional)" /></label>
        <fieldset className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">
          <legend>Service verticals</legend>
          <div className="flex flex-wrap gap-3">
            {VERTICALS.map((v) => (
              <label key={v} className="flex items-center gap-1.5 text-ink"><input type="checkbox" checked={f.verticals.includes(v)} onChange={() => toggle(v)} />{label(v)}</label>
            ))}
          </div>
        </fieldset>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Contract type<Select value={f.contractType} onChange={set('contractType')}>{['preferred', 'standard', 'strategic'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Currency<Input maxLength={3} value={f.currency} onChange={set('currency')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Effective date<Input type="date" value={f.effectiveDate} onChange={set('effectiveDate')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Expiry date<Input type="date" value={f.expiryDate} onChange={set('expiryDate')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">Markets (comma separated)<Input value={f.markets} onChange={set('markets')} placeholder="Singapore, UAE, India" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Markup %<Input type="number" min="0" max="50" value={f.markupPercent} onChange={set('markupPercent')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Service fee<Input type="number" min="0" value={f.serviceFee} onChange={set('serviceFee')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Credit days<Input type="number" min="0" max="120" value={f.creditDays} onChange={set('creditDays')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Account owner<Input value={f.owner} onChange={set('owner')} /></label>
      </div>
    </Modal>
  )
}

function ContractDetail({ c, ask }) {
  const act = useAdminAction()
  const [tab, setTab] = useState('overview')
  const com = c.commercial || {}
  const sla = c.sla || {}
  const sample = 200
  const markup = (sample * (com.markupPercent || 0)) / 100
  return (
    <Panel title={c.supplierName} sub={c.contractId} className="xl:sticky xl:top-4" action={<Pill value={c.status} />}>
      <div className="flex flex-col gap-4">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'commercials', label: 'Commercials' }, { value: 'sla', label: 'SLA' }, { value: 'audit', label: `History (${c.history?.length || 0})` }]} />
        {tab === 'overview' && (
          <Detail rows={[
            ['Legal entity', c.legalEntity], ['Country', c.supplierCountry], ['Contract type', label(c.contractType)], ['Verticals', (c.verticals || []).map(label).join(', ')],
            ['Markets', (c.markets || []).join(', ') || '–'], ['Effective', d(c.effectiveDate)], ['Expiry', `${d(c.expiryDate)}${c.daysLeft != null ? ` (${c.daysLeft} days)` : ''}`],
            ['Auto renew', c.autoRenew ? 'Yes' : 'No'], ['Notice period', `${c.noticeDays} days`], ['Owner', c.owner], ['Approved by', c.approvedBy ? `${c.approvedBy} · ${d(c.approvedAt)}` : '–'],
          ]} />
        )}
        {tab === 'commercials' && (
          <div className="flex flex-col gap-3">
            <Detail rows={[
              ['Supplier currency', c.currency], ['Model', com.model], ['Markup', pct(com.markupPercent, 2)], ['Service fee', money(com.serviceFee, c.currency)], ['Commission', pct(com.commissionPercent, 2)],
              ['Tax treatment', com.taxTreatment], ['Payment model', com.paymentModel], ['Settlement', com.settlementCycle], ['Credit period', `${com.creditDays} days`], ['Deposit', money(com.deposit, c.currency)],
            ]} />
            <div className="rounded-lg border border-line p-3 text-xs">
              <p className="mb-2 font-semibold text-ink">Pricing example</p>
              <Detail rows={[['Supplier amount', money(sample, c.currency)], ['Markup', money(markup, c.currency)], ['Service fee', money(com.serviceFee, c.currency)], ['Customer total (pre-tax)', money(sample + markup + (com.serviceFee || 0), c.currency)]]} />
            </div>
          </div>
        )}
        {tab === 'sla' && <Detail rows={[['API response (P95)', `≤ ${sla.apiP95Ms} ms`], ['Booking confirmation', `≤ ${sla.confirmationSec} sec`], ['Availability', `≥ ${sla.availabilityPct}%`], ['Refund handling', `Within ${sla.refundDays} days`], ['Escalation path', sla.escalationPath]]} />}
        {tab === 'audit' && (
          <ul className="flex flex-col gap-2 text-xs">
            {[...(c.approvals || []).map((a) => ({ k: `a${a.stage}${a.at}`, m: `${label(a.stage)} ${a.status}`, by: a.by, at: a.at })), ...(c.history || []).map((h, i) => ({ k: `h${i}`, m: `${h.field}: ${JSON.stringify(h.from)} → ${JSON.stringify(h.to)}`, by: h.by, at: h.at }))]
              .sort((a, b) => new Date(b.at) - new Date(a.at))
              .map((e) => <li key={e.k} className="flex flex-col"><span className="text-ink">{e.m}</span><span className="text-[11px] text-muted">{dt(e.at)} · {e.by}</span></li>)}
          </ul>
        )}
        <div className="flex flex-col gap-3 border-t border-line pt-3">
          <span className="text-xs font-semibold text-ink">Approval workflow</span>
          <Stepper steps={APPROVAL_FLOW} current={APPROVAL_FLOW.includes(c.status) ? c.status : 'active'} />
          <div className="flex flex-wrap gap-2">
            {APPROVAL_FLOW.slice(0, -1).includes(c.status) && (
              <Button size="sm" onClick={() => ask({ title: `Approve ${label(c.status)}`, description: `Advance ${c.contractId} to the next approval stage.`, confirmLabel: 'Approve', onConfirm: (reason) => act(`/suppliers/contracts/${c.id}/advance`, { body: { reason }, success: 'Contract advanced' }) })}>Approve stage</Button>
            )}
            {['active', 'expiring'].includes(c.status) && (
              <>
                <Button size="sm" variant="outline" onClick={() => ask({ title: c.autoRenew ? 'Disable auto renewal' : 'Enable auto renewal', onConfirm: (reason) => act(`/suppliers/contracts/${c.id}`, { method: 'PATCH', body: { autoRenew: !c.autoRenew, reason }, success: 'Renewal updated' }) })}>{c.autoRenew ? 'Disable auto renew' : 'Enable auto renew'}</Button>
                <Button size="sm" variant="outline" onClick={() => ask({ title: 'Suspend contract', danger: true, description: 'Suspended suppliers are excluded from search until reinstated.', onConfirm: (reason) => act(`/suppliers/contracts/${c.id}`, { method: 'PATCH', body: { status: 'suspended', reason }, success: 'Contract suspended' }) })}>Suspend</Button>
                <Button size="sm" variant="subtle" onClick={() => ask({ title: 'Terminate contract', danger: true, onConfirm: (reason) => act(`/suppliers/contracts/${c.id}`, { method: 'PATCH', body: { status: 'terminated', reason }, success: 'Contract terminated' }) })}>Terminate</Button>
              </>
            )}
            {c.status === 'suspended' && <Button size="sm" onClick={() => ask({ title: 'Reinstate contract', onConfirm: (reason) => act(`/suppliers/contracts/${c.id}`, { method: 'PATCH', body: { status: 'active', reason }, success: 'Contract reinstated' }) })}>Reinstate</Button>}
          </div>
        </div>
      </div>
    </Panel>
  )
}

const C_EMPTY = { q: '', vertical: '', status: '', currency: '', renewalDays: '' }

export function SupplierContractsPage() {
  const [draft, setDraft] = useState(C_EMPTY)
  const [applied, setApplied] = useState(C_EMPTY)
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState(null)
  const [creating, setCreating] = useState(false)
  const [ask, modal] = useReason()
  const { data, error } = useAdmin('/suppliers/contracts', { ...applied, page, limit: 10 })
  const items = data?.items || []
  const selected = items.find((c) => c.id === sel) || items[0]
  const k = data?.kpis || {}
  return (
    <>
      <PageHeader crumbs={['Suppliers', 'Contracts & Commercials']} title="Supplier Contract, Capability & Commercial Management" sub="Govern agreements, service coverage, commercial terms, capabilities and renewal obligations." actions={<Button icon={Plus} onClick={() => setCreating(true)}>Add supplier contract</Button>} />
      <KpiGrid cols={4}>
        <Kpi icon={FileSignature} label="Active contracts" value={num(k.active)} />
        <Kpi icon={CalendarClock} tone="success" label="Renewals due" value={num(k.renewals)} sub="Next 90 days" />
        <Kpi icon={Hourglass} tone="warning" label="Pending approvals" value={num(k.pending)} sub="Requires action" />
        <Kpi icon={Globe2} tone="accent" label="Contracted markets" value={num(k.markets)} />
      </KpiGrid>
      <Filters onReset={() => { setDraft(C_EMPTY); setApplied(C_EMPTY); setPage(1) }}>
        <FilterField label="Search"><Input value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} placeholder="Supplier, contract ID, owner" /></FilterField>
        <FilterField label="Service vertical"><Select value={draft.vertical} onChange={(e) => setDraft({ ...draft, vertical: e.target.value })}><option value="">All verticals</option>{VERTICALS.map((v) => <option key={v} value={v}>{label(v)}</option>)}</Select></FilterField>
        <FilterField label="Contract status"><Select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}><option value="">All</option>{CONTRACT_STATUS.map((v) => <option key={v} value={v}>{label(v)}</option>)}</Select></FilterField>
        <FilterField label="Currency"><Input maxLength={3} value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value.toUpperCase() })} placeholder="All" /></FilterField>
        <FilterField label="Renewal window"><Select value={draft.renewalDays} onChange={(e) => setDraft({ ...draft, renewalDays: e.target.value })}><option value="">Any</option>{[30, 90, 180, 365].map((v) => <option key={v} value={v}>Next {v} days</option>)}</Select></FilterField>
        <Button size="sm" onClick={() => { setApplied(draft); setPage(1); setSel(null) }}>Apply filters</Button>
      </Filters>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_440px]">
        <Panel title="Supplier contract directory" sub={data ? `(${data.total})` : ''}>
          <Loader data={data} error={error}>
            <MiniTable rows={items} selected={selected?.id} onRowClick={(r) => setSel(r.id)} empty="No contracts match these filters" columns={[
              { key: 'supplierName', label: 'Supplier', render: (r) => <span className="flex flex-col"><span className="font-medium">{r.supplierName}</span><span className="text-[11px] text-muted">{r.supplierCountry}</span></span> },
              { key: 'contractId', label: 'Contract ID', render: (r) => <span className="text-primary">{r.contractId}</span> },
              { key: 'verticals', label: 'Verticals', render: (r) => (r.verticals || []).map(label).join(', ') },
              { key: 'contractType', label: 'Type', render: (r) => label(r.contractType) },
              { key: 'markets', label: 'Markets', render: (r) => r.markets?.length || 0 },
              { key: 'currency', label: 'Currency' },
              { key: 'expiryDate', label: 'Expiry / renewal', render: (r) => <span className="flex flex-col"><span>{d(r.expiryDate)}</span>{r.daysLeft != null && <span className={`text-[11px] ${r.daysLeft < 30 ? 'text-danger' : r.daysLeft < 90 ? 'text-warning' : 'text-success'}`}>{r.daysLeft < 0 ? 'Expired' : `${r.daysLeft} days left`}</span>}</span> },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
              { key: 'owner', label: 'Owner' },
            ]} />
            {data && <div className="mt-3"><Pagination page={data.page} total={data.total} limit={data.limit} onChange={setPage} label="contracts" /></div>}
          </Loader>
        </Panel>
        {selected && <ContractDetail key={selected.id} c={selected} ask={ask} />}
      </div>
      <Panel title="Upcoming renewals">
        <MiniTable rows={data?.upcoming || []} empty="No upcoming expiries" columns={[
          { key: 'contractId', label: 'Contract ID' }, { key: 'supplierName', label: 'Supplier' }, { key: 'expiryDate', label: 'Expiry date', render: (r) => d(r.expiryDate) },
          { key: 'daysLeft', label: 'Days left', className: 'text-right', render: (r) => <span className={r.daysLeft < 30 ? 'text-danger' : 'text-ink'}>{r.daysLeft}</span> },
        ]} />
      </Panel>
      <NewContract open={creating} onClose={() => setCreating(false)} />
      {modal}
      <Assurance>Contract documents, commercial terms and credentials are role-restricted. Secrets are never stored in contract records; all approvals and changes are audited.</Assurance>
    </>
  )
}

// ---------------- Onboarding ----------------
function ApplicationDetail({ a, ask }) {
  const act = useAdminAction()
  const [tab, setTab] = useState('overview')
  const decide = (action, title, danger) => ask({ title, danger, onConfirm: (reason) => act(`/suppliers/applications/${a._id}/decision`, { body: { action, reason }, success: 'Application updated' }) })
  const done = ['rejected', 'active'].includes(a.stage)
  const pendingChecks = (a.checklist || []).filter((c) => ['pending', 'needs_clarification', 'rejected'].includes(c.status)).length
  return (
    <Panel title={a.companyName} sub={a.applicationId} className="xl:sticky xl:top-4" action={<Pill value={a.stage} />}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2 text-xs text-muted">
          <span>{label(a.partnerType)} partner</span>·<span>Submitted {d(a.submittedAt)}</span>·<span>Risk <Pill value={a.risk} /></span>
        </div>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'verification', label: `Verification (${pendingChecks} open)` }, { value: 'integration', label: 'Integration' }, { value: 'activity', label: 'Activity' }]} />
        {tab === 'overview' && (
          <div className="flex flex-col gap-3">
            <Detail rows={[['Registration no.', a.registrationNumber], ['Tax / VAT', a.taxId ? `${a.taxId.slice(0, 4)}****` : '–'], ['Address', a.address], ['Website', a.website], ['Contact', `${a.contactName || '–'} · ${a.contactEmail}`], ['Phone', a.contactPhone], ['Reviewer', a.reviewer], ['Countries', (a.coverage?.countries || []).join(', ') || '–'], ['Verticals', (a.verticals || []).map(label).join(', ') || '–']]} />
            {a.riskFlags?.length > 0 && (
              <div className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-ink">Risk flags</span>
                {a.riskFlags.map((r) => <span key={r.label} className="flex justify-between"><span className="text-muted">{r.label}</span><span className={r.value === 'Yes' ? 'text-warning' : 'text-ink'}>{r.value}</span></span>)}
              </div>
            )}
          </div>
        )}
        {tab === 'verification' && (
          <ul className="flex flex-col gap-2 text-xs">
            {(a.checklist || []).map((c) => (
              <li key={c.key} className="flex items-center justify-between gap-2">
                <span className="text-ink">{c.label}</span>
                <Select aria-label={`${c.label} status`} disabled={done} className="h-8 w-40 text-xs" value={c.status} onChange={(e) => act(`/suppliers/applications/${a._id}/checklist`, { method: 'PATCH', body: { key: c.key, status: e.target.value }, success: 'Checklist updated' })}>
                  {CHECK_STATUS.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                </Select>
              </li>
            ))}
            {!a.checklist?.length && <li className="text-muted">No checklist items</li>}
          </ul>
        )}
        {tab === 'integration' && (
          <div className="flex flex-col gap-3">
            <Detail rows={[['Environment', label(a.integration?.environment)], ['API base URL', a.integration?.baseUrl], ['Callback URL', a.integration?.callbackUrl], ['Connectivity', <Pill key="c" value={a.integration?.connectivity || 'pending'} />], ['Last tested', dt(a.integration?.testedAt)]]} />
            <MiniTable rows={(a.capabilities || []).map((c) => ({ ...c, id: c.operation }))} empty="No capabilities submitted" columns={[{ key: 'operation', label: 'Operation', render: (r) => label(r.operation) }, { key: 'submitted', label: 'Submitted', render: (r) => (r.submitted ? 'Yes' : 'No') }, { key: 'validated', label: 'Validated', render: (r) => <Pill value={r.validated ? 'validated' : 'not_supported'} tone={r.validated ? 'success' : 'neutral'} /> }]} />
            {!done && <Button size="sm" variant="outline" icon={Plug} onClick={() => act(`/suppliers/applications/${a._id}/connectivity`, { success: 'Connectivity test completed' })}>Run connectivity test</Button>}
          </div>
        )}
        {tab === 'activity' && (
          <ol className="flex flex-col gap-2 border-l border-line pl-3 text-xs">
            {[...(a.activity || [])].reverse().map((e, i) => <li key={i} className="flex flex-col"><span className="text-ink">{e.message}</span><span className="text-[11px] text-muted">{dt(e.at)} · {e.by}</span></li>)}
          </ol>
        )}
        <div className="flex flex-col gap-3 border-t border-line pt-3">
          <span className="text-xs font-semibold text-ink">Onboarding workflow</span>
          <Stepper steps={ONBOARD_FLOW} current={ONBOARD_FLOW.includes(a.stage) ? a.stage : 'submitted'} />
          {a.decisionReason && <p className="text-[11px] text-muted">Last decision: {a.decisionReason}</p>}
          {!done && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => decide('request_info', 'Request information')}>Request info</Button>
              <Button size="sm" variant="outline" onClick={() => decide('return', 'Return for correction')}>Return for correction</Button>
              <Button size="sm" variant="subtle" onClick={() => decide('reject', 'Reject application', true)}>Reject</Button>
              <Button size="sm" onClick={() => decide('advance', a.stage === 'approved' ? 'Activate supplier' : 'Approve and advance')}>{a.stage === 'approved' ? 'Activate supplier' : 'Approve & advance'}</Button>
            </div>
          )}
          {a.stage === 'active' && <Button size="sm" variant="subtle" onClick={() => decide('suspend', 'Suspend supplier', true)}>Suspend</Button>}
        </div>
      </div>
    </Panel>
  )
}

const O_EMPTY = { q: '', type: '', stage: '', risk: '' }

export function SupplierOnboardingPage() {
  const [draft, setDraft] = useState(O_EMPTY)
  const [applied, setApplied] = useState(O_EMPTY)
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState(null)
  const [ask, modal] = useReason()
  const { data, error } = useAdmin('/suppliers/applications', { ...applied, page, limit: 10 })
  const items = data?.items || []
  const selected = items.find((a) => a._id === sel) || items[0]
  const s = data?.byStage || {}
  return (
    <>
      <PageHeader crumbs={['Suppliers', 'Onboarding']} title="Supplier Onboarding & Partner Portal" sub="Review partner applications, verify business credentials and activate approved supplier access." />
      <KpiGrid>
        <Kpi icon={ClipboardCheck} label="Applications received" value={num(data?.total)} />
        <Kpi icon={Timer} tone="warning" label="Awaiting verification" value={num((s.submitted || 0) + (s.verification || 0))} />
        <Kpi icon={FileSignature} tone="accent" label="Legal review" value={num(s.legal_review)} />
        <Kpi icon={Plug} tone="sky" label="Integration setup" value={num(s.integration_setup)} />
        <Kpi icon={UserCheck} tone="success" label="Ready for activation" value={num(s.approved)} />
        <Kpi icon={ShieldAlert} tone="danger" label="Suspended / rejected" value={num((s.suspended || 0) + (s.rejected || 0))} />
      </KpiGrid>
      <Filters onReset={() => { setDraft(O_EMPTY); setApplied(O_EMPTY); setPage(1) }}>
        <FilterField label="Search"><Input value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} placeholder="Name, ID, email" /></FilterField>
        <FilterField label="Supplier type"><Select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}><option value="">All types</option>{['hotel', 'airline', 'transport', 'multi', 'tech'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</Select></FilterField>
        <FilterField label="Onboarding stage"><Select value={draft.stage} onChange={(e) => setDraft({ ...draft, stage: e.target.value })}><option value="">All stages</option>{(data?.stages || ONBOARD_FLOW).map((v) => <option key={v} value={v}>{label(v)}</option>)}</Select></FilterField>
        <FilterField label="Risk"><Select value={draft.risk} onChange={(e) => setDraft({ ...draft, risk: e.target.value })}><option value="">All risk levels</option>{['low', 'medium', 'high'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</Select></FilterField>
        <Button size="sm" onClick={() => { setApplied(draft); setPage(1); setSel(null) }}>Apply filters</Button>
      </Filters>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_480px]">
        <Panel title="Supplier application directory" sub={data ? `(${data.total})` : ''}>
          <Loader data={data} error={error}>
            <MiniTable rows={items} rowKey={(r) => r._id} selected={selected?._id} onRowClick={(r) => setSel(r._id)} empty="No applications" columns={[
              { key: 'companyName', label: 'Supplier', render: (r) => <span className="flex flex-col"><span className="font-medium">{r.companyName}</span><span className="text-[11px] text-muted">{r.contactEmail}</span></span> },
              { key: 'applicationId', label: 'Supplier ID', render: (r) => <span className="text-primary">{r.applicationId}</span> },
              { key: 'partnerType', label: 'Partner type', render: (r) => label(r.partnerType) },
              { key: 'country', label: 'Country' },
              { key: 'submittedAt', label: 'Submitted', render: (r) => d(r.submittedAt) },
              { key: 'reviewer', label: 'Reviewer' },
              { key: 'stage', label: 'Stage', render: (r) => <Pill value={r.stage} /> },
              { key: 'risk', label: 'Risk', render: (r) => <Pill value={r.risk} /> },
            ]} />
            {data && <div className="mt-3"><Pagination page={data.page} total={data.total} limit={data.limit} onChange={setPage} label="applications" /></div>}
          </Loader>
        </Panel>
        {selected && <ApplicationDetail key={selected._id} a={selected} ask={ask} />}
      </div>
      {modal}
      <Assurance>Sensitive documents and credentials are access-restricted; secrets are stored in the server secret store, not supplier records. Activation requires all verification checks and a passing sandbox connectivity test.</Assurance>
    </>
  )
}

// ---------------- Performance & reconciliation ----------------
function ExceptionPanel({ e, ask }) {
  const act = useAdminAction()
  const [assignee, setAssignee] = useState('')
  const internal = e.internalState || {}
  const provider = e.providerState || {}
  return (
    <Panel title="Exception investigation" sub={e.caseId} action={<Pill value={e.status} />}>
      <div className="flex flex-col gap-4">
        <Detail rows={[['Booking ref', e.bookingRef], ['Provider', `${e.providerCode || '–'}${e.providerRef ? ` · ${e.providerRef}` : ''}`], ['Type', label(e.type)], ['Assigned to', e.assignedTo || 'Unassigned'], ['Created', dt(e.createdAt)]]} />
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-[360px] text-left text-xs">
            <thead><tr className="border-b border-line text-muted"><th scope="col" className="px-4 py-2">Field</th><th scope="col" className="px-4 py-2">Internal (GoAhead)</th><th scope="col" className="px-4 py-2">Provider</th></tr></thead>
            <tbody>
              {Array.from(new Set([...Object.keys(internal), ...Object.keys(provider)])).filter((k) => typeof (internal[k] ?? provider[k]) !== 'object').map((k) => (
                <tr key={k} className="border-b border-line last:border-0">
                  <td className="px-4 py-2 text-muted">{label(k)}</td>
                  <td className="px-4 py-2 text-ink">{String(internal[k] ?? '–')}</td>
                  <td className={`px-4 py-2 ${String(internal[k]) !== String(provider[k]) ? 'font-medium text-warning' : 'text-ink'}`}>{String(provider[k] ?? '–')}</td>
                </tr>
              ))}
              {e.amountInternal != null && (
                <tr><td className="px-4 py-2 text-muted">Amount</td><td className="px-4 py-2">{money(e.amountInternal, e.currency)}</td><td className="px-4 py-2">{money(e.amountProvider, e.currency)}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <ol className="flex flex-col gap-1.5 border-l border-line pl-3 text-xs">
          {[...(e.timeline || [])].reverse().slice(0, 6).map((t, i) => <li key={i} className="flex flex-col"><span className="text-ink">{t.message}</span><span className="text-[11px] text-muted">{dt(t.at)}</span></li>)}
        </ol>
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <div className="flex gap-2">
            <Input aria-label="Assign owner" value={assignee} onChange={(ev) => setAssignee(ev.target.value)} placeholder="Owner name" />
            <Button size="sm" variant="outline" disabled={assignee.trim().length < 2} onClick={() => act(`/suppliers/exceptions/${e._id}/assign`, { method: 'PATCH', body: { assignedTo: assignee.trim() }, success: 'Owner assigned' })}>Assign</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={!e.booking} onClick={() => act(`/suppliers/exceptions/${e._id}/retry-read`, { success: 'Supplier record retrieved' })}>Retry safe read</Button>
            <Button size="sm" onClick={() => ask({ title: 'Resolve exception', description: 'Record how the discrepancy was reconciled.', confirmLabel: 'Resolve', onConfirm: (reason) => act(`/suppliers/exceptions/${e._id}/resolve`, { body: { reason }, success: 'Exception resolved' }) })}>Resolve with reason</Button>
          </div>
          <p className="text-[11px] text-muted">A safe read only retrieves the supplier record. Booking requests are never resent for unknown outcomes.</p>
        </div>
      </div>
    </Panel>
  )
}

export function SupplierPerformancePage() {
  const [vertical, setVertical] = useState('')
  const [days, setDays] = useState('7')
  const [sel, setSel] = useState(null)
  const [ask, modal] = useReason()
  const act = useAdminAction()
  const { data, error } = useAdmin('/suppliers/performance', { vertical, days })
  const k = data?.kpis || {}
  const items = data?.items || []
  const exceptions = data?.exceptions || []
  const selected = exceptions.find((e) => e._id === sel) || exceptions[0]
  const withData = items.filter((i) => i.confirmationRate != null)
  const avgConfirm = withData.length ? withData.reduce((s, i) => s + i.confirmationRate, 0) / withData.length : null
  const withMs = items.filter((i) => i.avgMs != null)
  const avgMs = withMs.length ? Math.round(withMs.reduce((s, i) => s + i.avgMs, 0) / withMs.length) : null
  return (
    <>
      <PageHeader
        crumbs={['Suppliers', 'Performance & Reconciliation']}
        title="Supplier Performance & Reconciliation"
        sub="Monitor provider outcomes, investigate discrepancies and reconcile bookings and payments."
        actions={<Button icon={Play} onClick={() => act('/suppliers/reconciliation/run', { success: 'Reconciliation job started' })}>Run reconciliation</Button>}
      />
      <KpiGrid>
        <Kpi icon={BadgeCheck} label="Supplier availability" value={k.availability != null ? pct(k.availability, 2) : '–'} />
        <Kpi icon={ClipboardCheck} tone="success" label="Booking confirmation rate" value={avgConfirm != null ? pct(avgConfirm, 2) : '–'} />
        <Kpi icon={Timer} tone="warning" label="API response (avg)" value={avgMs != null ? `${avgMs} ms` : '–'} />
        <Kpi icon={AlertTriangle} tone="accent" label="Open exceptions" value={num(k.openExceptions)} />
        <Kpi icon={Globe2} tone="sky" label="Live / sandbox" value={`${num(k.live)} / ${num(k.sandbox)}`} />
        <Kpi icon={ShieldAlert} tone="danger" label="Down / maintenance" value={`${num(k.down)} / ${num(k.maintenance)}`} />
      </KpiGrid>
      <Filters onReset={() => { setVertical(''); setDays('7') }}>
        <FilterField label="Service vertical"><Select value={vertical} onChange={(e) => setVertical(e.target.value)}><option value="">All verticals</option>{['hotel', 'flight', 'ground'].map((v) => <option key={v} value={v}>{label(v)}</option>)}</Select></FilterField>
        <FilterField label="Period"><Select value={days} onChange={(e) => setDays(e.target.value)}>{[['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></FilterField>
      </Filters>
      <Panel title="Supplier performance overview" sub={`(${items.length})`}>
        <Loader data={data} error={error}>
          <MiniTable rows={items.map((i) => ({ ...i, id: i.code }))} empty="No providers configured" columns={[
            { key: 'name', label: 'Supplier', render: (r) => <span className="flex flex-col"><span className="font-medium">{r.name}</span><span className="text-[11px] text-muted">{r.code}</span></span> },
            { key: 'vertical', label: 'Vertical', render: (r) => label(r.vertical) },
            { key: 'environment', label: 'Environment', render: (r) => <Pill value={r.environment} /> },
            { key: 'searchSuccess', label: 'API success', render: (r) => (r.searchSuccess != null ? pct(r.searchSuccess, 2) : '–') },
            { key: 'confirmationRate', label: 'Confirmations', render: (r) => (r.confirmationRate != null ? pct(r.confirmationRate, 2) : '–') },
            { key: 'bookings', label: 'Bookings', className: 'text-right', render: (r) => num(r.bookings) },
            { key: 'avgMs', label: 'Avg response', render: (r) => (r.avgMs != null ? `${r.avgMs} ms` : '–') },
            { key: 'errorRate', label: 'Error rate', render: (r) => (r.errorRate != null ? pct(r.errorRate, 2) : '–') },
            { key: 'sla', label: 'SLA', render: (r) => (r.sla != null ? <span className="flex w-24 items-center gap-2">{pct(r.sla)}<Bar value={r.sla} tone={r.sla >= 95 ? 'bg-success' : r.sla >= 90 ? 'bg-warning' : 'bg-danger'} /></span> : '–') },
            { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
          ]} />
        </Loader>
      </Panel>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Panel title="Reconciliation job queue" sub="(latest 10)">
            <MiniTable rows={(data?.jobs || []).map((j) => ({ ...j, id: j._id }))} empty="No reconciliation jobs yet" columns={[
              { key: 'batchId', label: 'Batch ID' },
              { key: 'type', label: 'Type', render: (r) => label(r.type) },
              { key: 'bookingsQueried', label: 'Queried', className: 'text-right', render: (r) => num(r.bookingsQueried) },
              { key: 'discrepancies', label: 'Discrepancies', className: 'text-right', render: (r) => <span className={r.discrepancies ? 'text-danger' : ''}>{num(r.discrepancies)}</span> },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
              { key: 'owner', label: 'Owner' },
              { key: 'finishedAt', label: 'Last run', render: (r) => dt(r.finishedAt || r.startedAt || r.createdAt) },
            ]} />
          </Panel>
          <Panel title="Open exceptions" sub={`(${exceptions.length})`}>
            <MiniTable rows={exceptions.map((e) => ({ ...e, id: e._id }))} selected={selected?._id} onRowClick={(r) => setSel(r.id)} empty="No open exceptions" columns={[
              { key: 'caseId', label: 'Case', render: (r) => <span className="text-primary">{r.caseId}</span> },
              { key: 'bookingRef', label: 'Booking ref' },
              { key: 'type', label: 'Type', render: (r) => label(r.type) },
              { key: 'providerCode', label: 'Provider' },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
              { key: 'createdAt', label: 'Created', render: (r) => dt(r.createdAt) },
            ]} />
          </Panel>
        </div>
        {selected ? <ExceptionPanel key={selected._id} e={selected} ask={ask} /> : <Panel title="Exception investigation"><p className="py-6 text-center text-xs text-muted">No open exceptions to investigate</p></Panel>}
      </div>
      {modal}
      <Assurance>Booking and payment states remain separate. Unknown outcomes are reconciled against provider records, webhooks and the internal ledger before any retry.</Assurance>
    </>
  )
}

import { useState } from 'react'
import { AlertOctagon, CalendarClock, ShieldCheck, Users } from 'lucide-react'
import { Button, Input, Pagination, Select } from '../../components/ui'
import { Assurance, Detail, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, d, dt, label, money, useAdmin, useAdminAction, useReason } from '../kit'

const EMPTY = { q: '', status: '' }

function PolicyEditor({ policy, onSave }) {
  const [form, setForm] = useState({
    domesticCabin: policy.flight?.domestic?.cabin || 'economy',
    intlCabin: policy.flight?.international?.cabin || 'economy',
    domesticFare: policy.flight?.domestic?.maxFare ?? '',
    intlFare: policy.flight?.international?.maxFare ?? '',
    domesticDays: policy.flight?.domestic?.advanceDays ?? '',
    intlDays: policy.flight?.international?.advanceDays ?? '',
    hotelNight: policy.hotel?.maxPerNight ?? '',
    hotelNightIntl: policy.hotel?.maxPerNightIntl ?? '',
    approvalAbove: policy.rules?.approvalRequiredAbove ?? '',
    status: policy.status || 'active',
  })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const n = (v) => (v === '' ? undefined : Number(v))
  const body = {
    status: form.status,
    flight: {
      domestic: { cabin: form.domesticCabin, maxFare: n(form.domesticFare), advanceDays: n(form.domesticDays) },
      international: { cabin: form.intlCabin, maxFare: n(form.intlFare), advanceDays: n(form.intlDays) },
    },
    hotel: { maxPerNight: n(form.hotelNight), maxPerNightIntl: n(form.hotelNightIntl) },
    rules: { approvalRequiredAbove: n(form.approvalAbove) },
  }
  const field = (l, k, type = 'number') => (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted">
      {l}
      <Input type={type} min="0" value={form[k]} onChange={set(k)} />
    </label>
  )
  const cabin = (l, k) => (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted">
      {l}
      <Select value={form[k]} onChange={set(k)}>
        {['economy', 'premium_economy', 'business', 'first'].map((c) => <option key={c} value={c}>{label(c)}</option>)}
      </Select>
    </label>
  )
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {cabin('Domestic cabin', 'domesticCabin')}
        {cabin('International cabin', 'intlCabin')}
        {field(`Domestic max fare (${policy.currency || 'USD'})`, 'domesticFare')}
        {field(`International max fare (${policy.currency || 'USD'})`, 'intlFare')}
        {field('Domestic lead time (days)', 'domesticDays')}
        {field('International lead time (days)', 'intlDays')}
        {field('Hotel nightly cap', 'hotelNight')}
        {field('Hotel nightly cap (international)', 'hotelNightIntl')}
        {field('Approval required above', 'approvalAbove')}
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Status
          <Select value={form.status} onChange={set('status')}>
            {['draft', 'active', 'archived'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </Select>
        </label>
      </div>
      <div className="flex justify-end">
        <Button size="sm" onClick={() => onSave(body)}>Save as new version</Button>
      </div>
    </div>
  )
}

function Simulator({ id }) {
  const act = useAdminAction()
  const [form, setForm] = useState({ vertical: 'hotel', amount: 300, nights: 1, refundable: true, international: false })
  const [result, setResult] = useState(null)
  const run = async () => {
    const r = await act(`/policies/${id}/simulate`, { body: { ...form, amount: Number(form.amount), nights: Number(form.nights) }, revalidate: false })
    setResult(r)
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Select aria-label="Vertical" value={form.vertical} onChange={(e) => setForm({ ...form, vertical: e.target.value })}>
          <option value="hotel">Hotel</option>
          <option value="flight">Flight</option>
        </Select>
        <Input aria-label="Total amount" type="number" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        {form.vertical === 'hotel' && <Input aria-label="Nights" type="number" min="1" value={form.nights} onChange={(e) => setForm({ ...form, nights: e.target.value })} />}
        <Select aria-label="Scope" value={form.international ? 'intl' : 'dom'} onChange={(e) => setForm({ ...form, international: e.target.value === 'intl' })}>
          <option value="dom">Domestic</option>
          <option value="intl">International</option>
        </Select>
        {form.vertical === 'hotel' && (
          <Select aria-label="Refundable" value={form.refundable ? 'y' : 'n'} onChange={(e) => setForm({ ...form, refundable: e.target.value === 'y' })}>
            <option value="y">Refundable</option>
            <option value="n">Non-refundable</option>
          </Select>
        )}
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" variant="outline" onClick={run}>Run simulation</Button>
        {result && <Pill value={result.result} />}
      </div>
      {result?.reasons?.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs text-muted">
          {result.reasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
    </div>
  )
}

function PolicyDetail({ id }) {
  const { data, error } = useAdmin(`/policies/${id}`)
  const act = useAdminAction()
  const [ask, modal] = useReason()
  const p = data?.policy
  return (
    <Panel title="Selected policy" className="xl:sticky xl:top-4">
      <Loader data={data} error={error}>
        {p && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold text-ink">{p.name}</span>
              <Pill value={p.status || 'active'} />
              <span className="text-xs text-muted">{p.version || 'v1.0'}</span>
            </div>
            <Detail
              rows={[
                ['Organisation', p.organization?.legalName],
                ['Code', p.code],
                ['Effective from', d(p.effectiveFrom)],
                ['Last applied by', p.appliedBy],
                ['Updated', dt(p.updatedAt)],
              ]}
            />
            <PolicyEditor
              key={p.version}
              policy={p}
              onSave={(body) => ask({ title: 'Publish policy change', description: 'A new version is created. Existing bookings keep their original policy evaluation.', confirmLabel: 'Publish version', onConfirm: (reason) => act(`/policies/${id}`, { method: 'PATCH', body: { ...body, reason }, success: 'Policy updated' }) })}
            />
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <h3 className="text-xs font-semibold text-ink">Policy simulation</h3>
              <Simulator id={id} />
            </div>
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <h3 className="text-xs font-semibold text-ink">Version history</h3>
              <MiniTable
                rows={data.history.map((h, i) => ({ ...h, id: i }))}
                empty="No changes recorded"
                columns={[
                  { key: 'at', label: 'When', render: (r) => dt(r.at) },
                  { key: 'actor', label: 'User' },
                  { key: 'changes', label: 'Changes', render: (r) => (r.changes || []).map((c) => c.field).join(', ') || label(r.action) },
                  { key: 'reason', label: 'Reason' },
                ]}
              />
            </div>
          </div>
        )}
      </Loader>
      {modal}
    </Panel>
  )
}

export default function PoliciesPage() {
  const [draft, setDraft] = useState(EMPTY)
  const [applied, setApplied] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState(null)
  const { data, error } = useAdmin('/policies', { ...applied, page, limit: 10 })
  const { data: queue } = useAdmin('/policies/queue')
  const items = (data?.items || []).map((p) => ({ ...p, id: p._id }))
  const selected = sel || items[0]?.id
  const k = data?.kpis || {}

  return (
    <>
      <PageHeader crumbs={['Travel Policies']} title="Corporate Travel Policy & Approval Management" sub="Configure travel rules, approval workflows, budgets and policy exceptions across corporate tenants." />
      <KpiGrid cols={4}>
        <Kpi icon={ShieldCheck} label="Active policies" value={k.active ?? '–'} />
        <Kpi icon={Users} tone="warning" label="Approvals awaiting action" value={k.awaiting ?? '–'} />
        <Kpi icon={AlertOctagon} tone="accent" label="Policy exceptions (30d)" value={k.exceptions ?? '–'} />
        <Kpi icon={CalendarClock} tone="success" label="Changes scheduled" value={k.scheduled ?? '–'} />
      </KpiGrid>
      <Filters onReset={() => { setDraft(EMPTY); setApplied(EMPTY); setPage(1) }}>
        <FilterField label="Search"><Input value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} placeholder="Policy name or code" /></FilterField>
        <FilterField label="Status">
          <Select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
            <option value="">All</option>
            {['draft', 'active', 'archived'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </Select>
        </FilterField>
        <Button size="sm" onClick={() => { setApplied(draft); setPage(1); setSel(null) }}>Apply filters</Button>
      </Filters>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_440px]">
        <div className="flex flex-col gap-4">
          <Panel title="Policy library" sub={data ? `(${data.total})` : ''}>
            <Loader data={data} error={error}>
              <MiniTable
                rows={items}
                selected={selected}
                onRowClick={(r) => setSel(r.id)}
                empty="No policies found"
                columns={[
                  { key: 'name', label: 'Policy name', render: (r) => <span className="font-medium text-ink">{r.name}</span> },
                  { key: 'org', label: 'Organisation', render: (r) => r.organization?.legalName || '–' },
                  { key: 'version', label: 'Version', render: (r) => r.version || 'v1.0' },
                  { key: 'effectiveFrom', label: 'Effective from', render: (r) => d(r.effectiveFrom) },
                  { key: 'status', label: 'Status', render: (r) => <Pill value={r.status || 'active'} /> },
                ]}
              />
              {data && <div className="mt-3"><Pagination page={data.page} total={data.total} limit={data.limit} onChange={setPage} label="policies" /></div>}
            </Loader>
          </Panel>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_280px]">
            <Panel title="Approval queue" sub={queue ? `(${queue.items.length})` : ''}>
              <Loader data={queue}>
                <MiniTable
                  rows={queue?.items}
                  empty="No bookings awaiting approval"
                  columns={[
                    { key: 'reference', label: 'Trip reference', render: (r) => <span className="font-medium text-primary">{r.reference}</span> },
                    { key: 'traveller', label: 'Traveller' },
                    { key: 'organisation', label: 'Organisation' },
                    { key: 'type', label: 'Product', render: (r) => label(r.type) },
                    { key: 'amount', label: 'Amount', render: (r) => money(r.amount, r.currency) },
                    { key: 'policyStatus', label: 'Policy result', render: (r) => <Pill value={r.policyStatus} /> },
                    { key: 'waitingHours', label: 'Waiting', render: (r) => `${r.waitingHours}h` },
                  ]}
                />
              </Loader>
            </Panel>
            <Panel title="Top exception reasons" sub="(90 days)">
              <Loader data={queue}>
                {queue?.reasons?.length ? (
                  <ul className="flex flex-col gap-2 text-xs">
                    {queue.reasons.map((r) => (
                      <li key={r.reason} className="flex justify-between gap-3">
                        <span className="text-ink">{r.reason}</span>
                        <span className="font-medium text-muted">{r.count}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-4 text-center text-xs text-muted">No exceptions recorded</p>
                )}
              </Loader>
            </Panel>
          </div>
        </div>
        {selected && <PolicyDetail key={selected} id={selected} />}
      </div>
      <Assurance>Policy changes do not alter historical booking or approval evidence. Supplier price, inventory and rules are revalidated at booking time. All approvals and exceptions are auditable.</Assurance>
    </>
  )
}

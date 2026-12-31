import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { ArrowDown, ArrowUp, BookOpen, Building2, Car, CheckCircle2, Clock, Eye, FileText, Headphones, Info, Pencil, Plane, Plus, Send, ShieldAlert, Trash2, BarChart3 } from 'lucide-react'
import { api } from '../lib/api'
import { fmtDate, fmtDateTime, inr } from '../lib/format'
import { GRADES, toDateInput } from '../lib/corporate'
import { Alert, Button, Card, Checkbox, Field, Input, Modal, Select, Spinner, Table, Tabs, Toast, cn } from '../components/ui'
import { PageHeader } from '../components/panels'
import { Checklist, HelpCards, MultiPick } from '../components/insights'
import { Kpi, PriorityBadge, SectionTitle, StateBadge, apiErrorMessage, delta, deltaTone, toChecklist } from '../components/governance'

const TABS = [
  { value: 'airline', label: 'Airlines', icon: Plane },
  { value: 'hotel', label: 'Hotels', icon: Building2 },
  { value: 'ground', label: 'Ground Transport', icon: Car },
]
const TITLES = { airline: 'Preferred Airlines', hotel: 'Preferred Hotels', ground: 'Ground Transport Providers' }
const ADD = { airline: 'Add Airline', hotel: 'Add Hotel Chain', ground: 'Add Transport Provider' }
const CAT_LABEL = { airline: 'Airline', hotel: 'Hotel', ground: 'Transport' }
const APPROVER_LEVELS = ['Reporting Manager', 'Department Head', 'Travel Desk', 'Finance Head', 'Corporate Admin']
const blank = (category) => ({ category, name: '', code: '', status: 'preferred', coverage: '', eligibility: '', restrictions: '', policies: [], rating: '', maxNightly: '', cancellationPolicy: '', vehicleTypes: '', bookingConditions: '', restrictedReason: '', effectiveFrom: '' })

export default function SuppliersPage() {
  const { data, mutate, isLoading } = useSWR('/suppliers')
  const [tab, setTab] = useState('airline')
  const [edit, setEdit] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState(null)
  const [settings, setSettings] = useState(null)
  const [ordering, setOrdering] = useState(null)
  const [remove, setRemove] = useState(null)

  useEffect(() => {
    if (data?.settings) setSettings({ exceptionEligibility: data.settings.exceptionEligibility, eligibleGrades: data.settings.eligibleGrades || [], exceptionApprovalRequired: data.settings.exceptionApprovalRequired, defaultApproverLevel: data.settings.defaultApproverLevel })
  }, [data?.settings])

  async function call(kind, fn, okMsg) {
    setBusy(kind)
    try {
      const res = await fn()
      await mutate()
      setToast({ tone: 'success', title: res?.applied === false ? 'Sent for approval' : okMsg, message: res?.applied === false ? 'An administrator must approve this change before it applies.' : undefined })
      return true
    } catch (err) {
      setErrors(err.fields || {})
      setToast({ tone: 'danger', title: 'Action failed', message: apiErrorMessage(err) })
      return false
    } finally {
      setBusy('')
    }
  }

  if (isLoading || !data || !settings) return <Spinner label="Loading suppliers" />
  const { stats } = data
  const list = data.suppliers.filter((s) => s.category === tab && s.status !== 'restricted')
  const policyOpts = data.policies.map((p) => ({ value: p._id, label: p.code ? `${p.name} (${p.code})` : p.name }))

  const saveSupplier = async () => {
    const body = { ...edit, maxNightly: edit.maxNightly === '' ? null : Number(edit.maxNightly), vehicleTypes: String(edit.vehicleTypes || '').split(',').map((v) => v.trim()).filter(Boolean), effectiveFrom: edit.effectiveFrom || null }
    delete body._id
    const ok = await call('save', () => api(edit._id ? `/suppliers/${edit._id}` : '/suppliers', { method: edit._id ? 'PUT' : 'POST', body }), edit._id ? 'Supplier updated' : 'Supplier added')
    if (ok) setEdit(null)
  }
  const openEdit = (s) => {
    setErrors({})
    setEdit({ ...blank(s.category), ...s, policies: (s.policies || []).map((p) => p._id || p), vehicleTypes: (s.vehicleTypes || []).join(', '), maxNightly: s.maxNightly ?? '', effectiveFrom: toDateInput(s.effectiveFrom) })
  }
  const move = (i, dir) => {
    const next = [...ordering.ids]
    ;[next[i], next[i + dir]] = [next[i + dir], next[i]]
    setOrdering({ ...ordering, ids: next })
  }
  const nameOf = (id) => data.suppliers.find((s) => s._id === id)?.name

  const policyCell = (s) =>
    s.policies?.length ? (
      <span className="text-xs text-ink">{s.policies.map((p) => p.name).join(', ')}</span>
    ) : (
      <span className="text-xs text-warning">Not mapped</span>
    )
  const actions = (s) => (
    <div className="flex gap-1">
      <button type="button" aria-label={`Edit ${s.name}`} onClick={() => openEdit(s)} className="rounded p-1.5 text-muted hover:bg-primary-soft hover:text-primary">
        <Pencil className="size-4" aria-hidden />
      </button>
      <button type="button" aria-label={`Remove ${s.name}`} onClick={() => setRemove(s)} className="rounded p-1.5 text-muted hover:bg-danger-soft hover:text-danger">
        <Trash2 className="size-4" aria-hidden />
      </button>
    </div>
  )
  const columns = {
    airline: [
      { key: 'priority', label: 'Priority' },
      { key: 'name', label: 'Airline', render: (s) => <span className="font-medium text-ink">{s.name}</span> },
      { key: 'coverage', label: 'Route Coverage' },
      { key: 'eligibility', label: 'Cabin / Fare Eligibility' },
      { key: 'status', label: 'Preferred Status', render: (s) => <StateBadge status={s.status} /> },
      { key: 'restrictions', label: 'Restrictions', render: (s) => s.restrictions || 'No restrictions' },
      { key: 'policies', label: 'Policy Assignment', render: policyCell },
      { key: 'a', label: <span className="sr-only">Actions</span>, render: actions },
    ],
    hotel: [
      { key: 'priority', label: 'Priority' },
      { key: 'name', label: 'Hotel Chain', render: (s) => <span className="font-medium text-ink">{s.name}</span> },
      { key: 'coverage', label: 'City / Region Coverage' },
      { key: 'rating', label: 'Allowed Category / Rating' },
      { key: 'maxNightly', label: 'Max Nightly Limit', render: (s) => (s.maxNightly ? inr(s.maxNightly) : '–') },
      { key: 'cancellationPolicy', label: 'Cancellation Policy' },
      { key: 'status', label: 'Status', render: (s) => <StateBadge status={s.status} /> },
      { key: 'policies', label: 'Policy Assignment', render: policyCell },
      { key: 'a', label: <span className="sr-only">Actions</span>, render: actions },
    ],
    ground: [
      { key: 'priority', label: 'Priority' },
      { key: 'name', label: 'Provider', render: (s) => <span className="font-medium text-ink">{s.name}</span> },
      { key: 'vehicleTypes', label: 'Vehicle Types', render: (s) => s.vehicleTypes?.join(', ') || '–' },
      { key: 'coverage', label: 'Service Areas' },
      { key: 'status', label: 'Approved Status', render: (s) => <StateBadge status={s.status} /> },
      { key: 'bookingConditions', label: 'Booking Conditions' },
      { key: 'policies', label: 'Policy Assignment', render: policyCell },
      { key: 'a', label: <span className="sr-only">Actions</span>, render: actions },
    ],
  }

  const policyState = data.settings.status

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Preferred Suppliers & Travel Restrictions" sub="Configure preferred, allowed and restricted suppliers with priority, rules and assignment." />

      <Alert tone="info">Supplier availability depends on GoAhead&apos;s contracted integrations and your company agreements. Selecting a supplier here does not guarantee availability for all routes or locations.</Alert>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={Plane} label="Preferred Suppliers" value={stats.preferred} sub={delta(stats.preferredDelta)} subTone={deltaTone(stats.preferredDelta)} />
        <Kpi icon={ShieldAlert} tone="danger" label="Restricted Suppliers" value={stats.restricted} sub={delta(stats.restrictedDelta)} subTone={deltaTone(stats.restrictedDelta, true)} />
        <Kpi icon={FileText} label="Mapped Policies" value={stats.mappedPolicies} sub={`of ${data.policies.length} policies`} />
        <Kpi icon={Clock} tone="warning" label="Pending Approvals" value={stats.pendingApprovals} sub={`${stats.highPriority} high priority`} subTone={stats.highPriority ? 'warning' : 'muted'} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="flex flex-col gap-4 pb-5 xl:col-span-2">
          <Tabs tabs={TABS} value={tab} onChange={setTab} className="px-5" />
          <SectionTitle aside={<Button size="sm" variant="outline" onClick={() => setOrdering({ category: tab, ids: list.map((s) => s._id).concat(data.suppliers.filter((s) => s.category === tab && s.status === 'restricted').map((s) => s._id)) })}>Manage Priority Order</Button>}>
            {TITLES[tab]}
          </SectionTitle>
          <Table rows={list} columns={columns[tab]} empty={`No ${CAT_LABEL[tab].toLowerCase()} suppliers yet`} />
          <div className="px-5">
            <Button variant="ghost" size="sm" icon={Plus} onClick={() => { setErrors({}); setEdit(blank(tab)) }}>
              {ADD[tab]}
            </Button>
          </div>
        </Card>

        <div className="flex flex-col gap-6">
          <Card className="flex flex-col gap-3 p-5">
            <h2 className="text-base font-semibold text-ink">Supplier Priority & Selection Rules</h2>
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm leading-relaxed text-muted">
              <li>Preferred suppliers are shown first to employees.</li>
              <li>If preferred is unavailable, allowed suppliers are shown.</li>
              <li>Restricted suppliers are hidden and cannot be booked.</li>
              <li>Employees can request exceptions (subject to approval).</li>
            </ol>
          </Card>

          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-base font-semibold text-ink">Employee Eligibility & Exceptions</h2>
            <div role="radiogroup" aria-label="Who can request supplier exceptions" className="flex flex-col gap-2">
              {[['all', 'All Employees'], ['travel_managers', 'Only Travel Managers'], ['grades', 'Specific Employee Grades']].map(([v, l]) => (
                <label key={v} className="flex items-center gap-2 text-sm text-ink">
                  <input type="radio" name="elig" checked={settings.exceptionEligibility === v} onChange={() => setSettings({ ...settings, exceptionEligibility: v })} className="accent-[var(--color-primary)]" />
                  {l}
                </label>
              ))}
            </div>
            {settings.exceptionEligibility === 'grades' && (
              <Field label="Eligible Grades" htmlFor="sp-grades" error={errors.eligibleGrades}>
                <MultiPick id="sp-grades" options={Object.entries(GRADES).map(([value, label]) => ({ value, label }))} value={settings.eligibleGrades} onChange={(v) => setSettings({ ...settings, eligibleGrades: v })} />
              </Field>
            )}
            <Checkbox label="Exception approval required" checked={settings.exceptionApprovalRequired} onChange={(e) => setSettings({ ...settings, exceptionApprovalRequired: e.target.checked })} />
            <Field label="Default Approver Level" htmlFor="sp-level">
              <Select id="sp-level" value={settings.defaultApproverLevel} onChange={(e) => setSettings({ ...settings, defaultApproverLevel: e.target.value })}>
                {APPROVER_LEVELS.map((l) => <option key={l}>{l}</option>)}
              </Select>
            </Field>
            <Button variant="outline" loading={busy === 'settings'} onClick={() => call('settings', () => api('/suppliers/settings', { method: 'PUT', body: settings }), 'Exception workflow saved')}>
              Save Exception Workflow
            </Button>
          </Card>

          <Card className="flex flex-col gap-3 pb-5">
            <SectionTitle>Restricted Suppliers</SectionTitle>
            {data.restricted.length ? (
              <ul className="flex flex-col divide-y divide-line px-5">
                {data.restricted.map((s) => (
                  <li key={s._id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="flex flex-col">
                      <span className="font-medium text-ink">{s.name}</span>
                      <span className="text-xs text-muted">{CAT_LABEL[s.category]} · {s.restrictedReason} · from {fmtDate(s.effectiveFrom || s.updatedAt)}</span>
                    </div>
                    <button type="button" aria-label={`View ${s.name}`} onClick={() => openEdit(s)} className="rounded p-1.5 text-primary hover:bg-primary-soft">
                      <Eye className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 text-sm text-muted">No restricted suppliers</p>
            )}
            <div className="px-5">
              <Button variant="ghost" size="sm" icon={Plus} onClick={() => { setErrors({}); setEdit({ ...blank(tab), status: 'restricted' }) }}>
                Add Restricted Supplier
              </Button>
            </div>
          </Card>

          <Card className="flex flex-col gap-3 pb-5">
            <SectionTitle>Policy Assignment Mapping</SectionTitle>
            <Table
              rows={data.mapping}
              empty="No policies yet"
              columns={[
                { key: 'name', label: 'Policy Name' },
                { key: 'categories', label: 'Supplier Category' },
                { key: 'mapped', label: 'Mapped' },
              ]}
            />
          </Card>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-3 pb-5">
          <SectionTitle n={4}>Pending Supplier Changes</SectionTitle>
          {data.pending.length ? (
            <ul className="flex flex-col divide-y divide-line px-5">
              {data.pending.map((c) => (
                <li key={c._id} className="flex flex-col gap-2 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-ink">{c.changeType}: {c.targetName}</span>
                    <PriorityBadge priority={c.priority} />
                  </div>
                  <span className="text-xs text-muted">{c.section} · by {c.requestedByName} · {fmtDateTime(c.createdAt)}</span>
                  {data.canPublish && (
                    <div className="flex gap-2">
                      <Button size="sm" loading={busy === c._id + 'a'} onClick={() => call(c._id + 'a', () => api(`/suppliers/changes/${c._id}/decide`, { method: 'POST', body: { decision: 'approved' } }), 'Change approved')}>Approve</Button>
                      <Button size="sm" variant="danger" loading={busy === c._id + 'r'} onClick={() => call(c._id + 'r', () => api(`/suppliers/changes/${c._id}/decide`, { method: 'POST', body: { decision: 'rejected' } }), 'Change rejected')}>Reject</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 text-sm text-muted">No pending changes</p>
          )}
        </Card>
        <Card className="flex flex-col gap-3 pb-5">
          <SectionTitle n={5}>Recent Activity / Audit Trail</SectionTitle>
          {data.history.length ? (
            <ul className="flex flex-col divide-y divide-line px-5">
              {data.history.map((h) => (
                <li key={h._id} className="flex flex-col py-2.5 text-sm">
                  <span className="text-ink">{h.message}</span>
                  <span className="text-xs text-muted">{fmtDateTime(h.createdAt)} · {h.actorName || 'System'}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 text-sm text-muted">No activity yet</p>
          )}
        </Card>
        <Checklist title="6. Validation Checklist" items={toChecklist(data.checklist)} onRerun={() => mutate()} rerunLabel="Run Full Validation" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-base font-semibold text-ink">Supplier Status Guide</h2>
          {[['bg-success', 'Preferred', 'Recommended suppliers shown first to employees.'], ['bg-primary', 'Allowed', 'Available when preferred is unavailable.'], ['bg-danger', 'Restricted', 'Hidden from employees and cannot be booked.'], ['bg-line', 'Not Configured', 'No rule applied yet.']].map(([c, t, d]) => (
            <p key={t} className="flex items-start gap-2 text-sm text-muted">
              <span className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', c)} aria-hidden />
              <span><span className="font-medium text-ink">{t}</span> — {d}</span>
            </p>
          ))}
        </Card>
        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-base font-semibold text-ink">Notes</h2>
          <ul className="flex flex-col gap-2 text-sm leading-relaxed text-muted">
            {['Employees will only see suppliers allowed by the applied policy.', 'Out-of-policy supplier selection requires approval.', 'Rules are evaluated at the time of search and booking.', 'Changes by travel managers require administrator approval.'].map((n) => (
              <li key={n} className="flex gap-2"><Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />{n}</li>
            ))}
          </ul>
        </Card>
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-base font-semibold text-ink">Help & Support</h2>
          <HelpCards items={[{ icon: BookOpen, title: 'Configuration Guide', body: 'Configure suppliers and restrictions.', cta: 'View', href: '/travel-policies' }, { icon: BarChart3, title: 'Best Practices', body: 'Supplier priority & employee experience.', cta: 'View', href: '/travel-policies/budget-rules' }, { icon: Headphones, title: 'Contact Support', body: 'Get help from GoAhead.', cta: 'Contact', href: 'mailto:support@goaheadmobility.com' }]} />
        </Card>
      </div>

      <Card className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2 text-sm text-muted">
          Supplier policy status: <StateBadge status={policyState} />
          {data.settings.publishedAt && <span>· last published {fmtDateTime(data.settings.publishedAt)}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" icon={Send} disabled={policyState === 'pending_approval'} loading={busy === 'submit'} onClick={() => call('submit', () => api('/suppliers/submit', { method: 'POST' }), 'Submitted for approval')}>
            Submit for Approval
          </Button>
          {data.canPublish && (
            <Button className="bg-success hover:bg-success/90" icon={CheckCircle2} loading={busy === 'publish'} onClick={() => call('publish', () => api('/suppliers/publish', { method: 'POST' }), 'Supplier policy published')}>
              Publish Policy
            </Button>
          )}
        </div>
      </Card>

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        size="lg"
        title={edit?._id ? `Edit ${edit.name}` : `Add ${CAT_LABEL[edit?.category] || ''} Supplier`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
            <Button loading={busy === 'save'} onClick={saveSupplier}>Save Supplier</Button>
          </>
        }
      >
        {edit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Supplier Name" required htmlFor="s-name" error={errors.name}>
              <Input id="s-name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label="Status" required htmlFor="s-status">
              <Select id="s-status" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                <option value="preferred">Preferred</option>
                <option value="allowed">Allowed</option>
                <option value="restricted">Restricted</option>
              </Select>
            </Field>
            {!edit._id && (
              <Field label="Category" htmlFor="s-cat">
                <Select id="s-cat" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                  {TABS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </Select>
              </Field>
            )}
            <Field label={edit.category === 'ground' ? 'Service Areas' : edit.category === 'hotel' ? 'City / Region Coverage' : 'Route Coverage'} htmlFor="s-cov">
              <Input id="s-cov" value={edit.coverage} onChange={(e) => setEdit({ ...edit, coverage: e.target.value })} />
            </Field>
            {edit.category === 'airline' && (
              <>
                <Field label="Cabin / Fare Eligibility" htmlFor="s-elig">
                  <Input id="s-elig" value={edit.eligibility} onChange={(e) => setEdit({ ...edit, eligibility: e.target.value })} />
                </Field>
                <Field label="Restrictions" htmlFor="s-restr">
                  <Input id="s-restr" value={edit.restrictions} onChange={(e) => setEdit({ ...edit, restrictions: e.target.value })} />
                </Field>
              </>
            )}
            {edit.category === 'hotel' && (
              <>
                <Field label="Allowed Category / Rating" htmlFor="s-rating">
                  <Input id="s-rating" value={edit.rating} onChange={(e) => setEdit({ ...edit, rating: e.target.value })} />
                </Field>
                <Field label="Max Nightly Limit (INR)" htmlFor="s-max">
                  <Input id="s-max" type="number" min={0} value={edit.maxNightly} onChange={(e) => setEdit({ ...edit, maxNightly: e.target.value })} />
                </Field>
                <Field label="Cancellation Policy" htmlFor="s-cancel">
                  <Input id="s-cancel" value={edit.cancellationPolicy} onChange={(e) => setEdit({ ...edit, cancellationPolicy: e.target.value })} />
                </Field>
              </>
            )}
            {edit.category === 'ground' && (
              <>
                <Field label="Vehicle Types (comma separated)" htmlFor="s-veh">
                  <Input id="s-veh" value={edit.vehicleTypes} onChange={(e) => setEdit({ ...edit, vehicleTypes: e.target.value })} />
                </Field>
                <Field label="Booking Conditions" htmlFor="s-cond">
                  <Input id="s-cond" value={edit.bookingConditions} onChange={(e) => setEdit({ ...edit, bookingConditions: e.target.value })} />
                </Field>
              </>
            )}
            {edit.status === 'restricted' && (
              <>
                <Field label="Restriction Reason" required htmlFor="s-reason" error={errors.restrictedReason}>
                  <Input id="s-reason" value={edit.restrictedReason} onChange={(e) => setEdit({ ...edit, restrictedReason: e.target.value })} />
                </Field>
                <Field label="Effective From" htmlFor="s-from">
                  <Input id="s-from" type="date" value={edit.effectiveFrom} onChange={(e) => setEdit({ ...edit, effectiveFrom: e.target.value })} />
                </Field>
              </>
            )}
            <Field label="Policy Assignment" htmlFor="s-pol" className="sm:col-span-2" error={errors.policies}>
              <MultiPick id="s-pol" options={policyOpts} value={edit.policies} onChange={(v) => setEdit({ ...edit, policies: v })} placeholder="Assign to policy…" />
            </Field>
          </div>
        )}
      </Modal>

      <Modal
        open={!!ordering}
        onClose={() => setOrdering(null)}
        title={`Priority Order — ${CAT_LABEL[ordering?.category] || ''}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOrdering(null)}>Cancel</Button>
            <Button loading={busy === 'order'} onClick={async () => (await call('order', () => api('/suppliers/reorder', { method: 'POST', body: ordering }), 'Priority order saved')) && setOrdering(null)}>Save Order</Button>
          </>
        }
      >
        <ol className="flex flex-col gap-2">
          {ordering?.ids.map((id, i) => (
            <li key={id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm">
              <span className="text-ink">{i + 1}. {nameOf(id)}</span>
              <span className="flex gap-1">
                <button type="button" aria-label={`Move ${nameOf(id)} up`} disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-muted hover:text-primary disabled:opacity-30"><ArrowUp className="size-4" aria-hidden /></button>
                <button type="button" aria-label={`Move ${nameOf(id)} down`} disabled={i === ordering.ids.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-muted hover:text-primary disabled:opacity-30"><ArrowDown className="size-4" aria-hidden /></button>
              </span>
            </li>
          ))}
        </ol>
      </Modal>

      <Modal
        open={!!remove}
        onClose={() => setRemove(null)}
        title={`Remove ${remove?.name || ''}?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemove(null)}>Cancel</Button>
            <Button variant="dangerSolid" loading={busy === 'remove'} onClick={async () => (await call('remove', () => api(`/suppliers/${remove._id}`, { method: 'DELETE' }), 'Supplier removed')) && setRemove(null)}>Remove</Button>
          </>
        }
      >
        <p className="text-sm text-muted">Employees will no longer see this supplier. Existing bookings are not affected.</p>
      </Modal>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}

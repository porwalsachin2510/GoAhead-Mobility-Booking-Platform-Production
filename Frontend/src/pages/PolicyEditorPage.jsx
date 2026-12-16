import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import useSWR from 'swr'
import { CheckCircle2, Plus, Save, Send, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { personName } from '../lib/format'
import { CABINS, GRADES, POLICY_CATEGORIES, toDateInput, refId } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Alert, Button, Card, Checkbox, Field, Input, Select, Textarea } from '../components/ui'
import { Loading, PageHeader, useOptions } from '../components/panels'

const leg = (maxFare, advanceDays) => ({ cabin: 'economy', maxFare, advanceDays, airlines: [], restriction: '' })
const DEFAULTS = {
  name: '',
  code: '',
  policyType: 'Corporate Policy',
  category: 'global',
  currency: 'INR',
  description: '',
  owner: '',
  effectiveFrom: '',
  effectiveTo: '',
  scope: { companyWide: true, departments: [], branches: [], businessUnits: [], grades: [], tripTypes: ['domestic', 'international'] },
  flight: { domestic: leg(15000, 7), international: leg(50000, 14) },
  hotel: { maxPerNight: 7500, maxPerNightIntl: 15000, category: 'Up to 4 Star', roomType: 'Single', maxNights: 5, breakfast: 'Included', chains: [], restriction: '' },
  ground: { vehicles: ['Sedan (4 seater)'], maxSeats: 6, airportTransfer: 'Economy Sedan', localTravel: 'As per policy', suvRequiresApproval: true, outstationKmApproval: 250 },
  controls: { mandatoryCostCentre: true, mandatoryProjectCode: false, purposeMandatory: true, weekendTravel: false, urgentBooking: true, outOfPolicyHandling: 'Mandatory approval with justification', restrictionHandling: 'Requires approval and reason' },
  approvalLevels: [
    { level: 1, approverRole: 'Reporting Manager', approver: 'Direct Manager', minAmount: 0, maxAmount: 20000, delegateAllowed: true, escalationHours: 24 },
    { level: 2, approverRole: 'Department Head', approver: 'Department Head', minAmount: 20000, maxAmount: 100000, delegateAllowed: true, escalationHours: 24 },
    { level: 3, approverRole: 'Finance Manager', approver: 'Travel Desk / Finance', minAmount: 100000, maxAmount: 500000, delegateAllowed: true, escalationHours: 48 },
    { level: 4, approverRole: 'Corporate Admin', approver: 'Company Owner / Admin', minAmount: 500000, maxAmount: null, delegateAllowed: true, escalationHours: 48 },
  ],
  thresholdBasis: 'customer_payable',
  changeSummary: '',
}
const STEPS = ['Basics', 'Applicability', 'Flight Rules', 'Hotel Rules', 'Ground Transport', 'Approvals', 'Review & Publish']
const list = (v) => v.split(',').map((x) => x.trim()).filter(Boolean)

function Section({ n, title, children }) {
  return (
    <Card id={`step-${n}`} className="flex scroll-mt-24 flex-col gap-4 p-5">
      <h2 className="text-base font-semibold text-ink">
        {n}. {title}
      </h2>
      {children}
    </Card>
  )
}

function MultiPick({ label, items, value, onChange, text = (x) => x.name }) {
  return (
    <fieldset className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <legend className="px-1 text-xs font-medium text-muted">
        {label} ({value.length ? `${value.length} selected` : 'none'})
      </legend>
      <div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto">
        {items.length === 0 && <p className="text-xs text-muted">Nothing configured yet.</p>}
        {items.map((x) => (
          <Checkbox key={x._id} label={text(x)} checked={value.includes(x._id)} onChange={(e) => onChange(e.target.checked ? [...value, x._id] : value.filter((v) => v !== x._id))} />
        ))}
      </div>
    </fieldset>
  )
}

export default function PolicyEditorPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { notify } = useAuth()
  const opts = useOptions()
  const { data: existing } = useSWR(id ? `/travel-policies/${id}` : null)
  const [form, setForm] = useState(id ? null : DEFAULTS)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!existing || form) return
    const { _id, organization, versions, history, checklist, totals, scopeSummary, assignedUsers, pendingChanges, rules, status, version, createdAt, updatedAt, createdBy, updatedBy, appliedBy, __v, ...rest } = existing
    setForm({ ...DEFAULTS, ...rest, owner: refId(rest.owner) || '', effectiveFrom: toDateInput(rest.effectiveFrom), effectiveTo: toDateInput(rest.effectiveTo), scope: { ...DEFAULTS.scope, ...rest.scope }, changeSummary: '' })
  }, [existing, form])

  if (!form) return <Loading />
  const set = (path, value) =>
    setForm((f) => {
      const next = structuredClone(f)
      const keys = path.split('.')
      let o = next
      keys.slice(0, -1).forEach((k) => (o = o[k]))
      o[keys.at(-1)] = value
      return next
    })
  const bind = (path, type = 'text') => {
    const value = path.split('.').reduce((o, k) => o?.[k], form)
    return {
      value: value ?? '',
      onChange: (e) => set(path, type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value),
      'aria-invalid': Boolean(errors[path]),
    }
  }
  const err = (path) => errors[path]
  const setLevel = (i, key, value) => set('approvalLevels', form.approvalLevels.map((l, j) => (j === i ? { ...l, [key]: value } : l)))

  async function submit(publish) {
    setBusy(publish ? 'publish' : 'draft')
    setError('')
    setErrors({})
    try {
      const body = { ...form, owner: form.owner || null, effectiveFrom: form.effectiveFrom || null, effectiveTo: form.effectiveTo || null }
      const saved = await api(`/travel-policies${id ? `/${id}` : ''}${publish ? '?publish=true' : ''}`, { method: id ? 'PUT' : 'POST', body })
      notify({ tone: 'success', message: publish ? `${saved.name} published` : 'Draft saved' })
      navigate(publish ? '/travel-policies' : `/travel-policies/${saved._id}/edit`, { replace: true })
    } catch (e) {
      setError(e.message)
      if (e.fields) setErrors(e.fields)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setBusy('')
    }
  }

  const checks = [
    ['Policy basics', form.name && form.code && form.effectiveFrom && form.owner],
    ['Applicability scope', form.scope.companyWide || form.scope.departments.length || form.scope.branches.length || form.scope.businessUnits.length || form.scope.grades.length],
    ['Flight rules', form.flight.domestic.maxFare && form.flight.international.maxFare],
    ['Hotel rules', form.hotel.maxPerNight],
    ['Ground transport rules', form.ground.vehicles.length],
    ['Approval hierarchy', form.approvalLevels.length],
  ]
  const done = checks.filter(([, ok]) => ok).length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={id ? `Edit ${existing?.name}` : 'Create Travel Policy'}
        sub="Define, configure and assign policy rules to control travel spend and ensure compliance."
        actions={
          <div className="flex gap-2">
            <Button variant="outline" icon={Save} loading={busy === 'draft'} disabled={Boolean(busy)} onClick={() => submit(false)}>
              Save Draft
            </Button>
            <Button icon={Send} loading={busy === 'publish'} disabled={Boolean(busy)} onClick={() => submit(true)}>
              Publish Policy
            </Button>
          </div>
        }
      />
      <nav aria-label="Policy sections" className="flex gap-2 overflow-x-auto">
        {STEPS.map((s, i) => (
          <a key={s} href={`#step-${i + 1}`} className="flex shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-primary">
            <span className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">{i + 1}</span>
            {s}
          </a>
        ))}
      </nav>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="flex flex-col gap-6">
          <Section n={1} title="Policy Basics">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Policy Name" required error={err('name')} className="sm:col-span-2">
                <Input {...bind('name')} placeholder="Global Travel Policy (FY 2025-26)" />
              </Field>
              <Field label="Policy Code" required error={err('code')}>
                <Input {...bind('code')} placeholder="GTP-2025-001" onChange={(e) => set('code', e.target.value.toUpperCase())} />
              </Field>
              <Field label="Scope Category">
                <Select {...bind('category')}>
                  {Object.entries(POLICY_CATEGORIES).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Policy Type">
                <Input {...bind('policyType')} />
              </Field>
              <Field label="Currency">
                <Select {...bind('currency')}>
                  {['INR', 'USD', 'AED', 'EUR'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Effective From" required error={err('effectiveFrom')}>
                <Input type="date" {...bind('effectiveFrom')} />
              </Field>
              <Field label="Effective To" error={err('effectiveTo')}>
                <Input type="date" {...bind('effectiveTo')} />
              </Field>
              <Field label="Policy Owner" required error={err('owner')}>
                <Select {...bind('owner')}>
                  <option value="">Select owner</option>
                  {opts.employees.map((e) => (
                    <option key={e._id} value={e._id}>
                      {personName(e)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Description" className="sm:col-span-3">
                <Textarea {...bind('description')} maxLength={500} />
              </Field>
            </div>
          </Section>

          <Section n={2} title="Applicability & Assignment">
            <div className="flex gap-6">
              {[
                [true, 'Company wide'],
                [false, 'Specific scope'],
              ].map(([v, l]) => (
                <label key={l} className="flex items-center gap-2 text-sm text-ink">
                  <input type="radio" name="scope-mode" className="accent-primary" checked={form.scope.companyWide === v} onChange={() => set('scope.companyWide', v)} />
                  {l}
                </label>
              ))}
            </div>
            {!form.scope.companyWide && (
              <div className="grid gap-3 md:grid-cols-2">
                <MultiPick label="Departments" items={opts.departments} value={form.scope.departments} onChange={(v) => set('scope.departments', v)} />
                <MultiPick label="Branches" items={opts.branches} value={form.scope.branches} onChange={(v) => set('scope.branches', v)} />
                <MultiPick label="Business Units" items={opts.businessUnits} value={form.scope.businessUnits} onChange={(v) => set('scope.businessUnits', v)} />
                <MultiPick label="Employee Grades" items={Object.entries(GRADES).map(([k, v]) => ({ _id: k, name: v }))} value={form.scope.grades} onChange={(v) => set('scope.grades', v)} />
              </div>
            )}
            <fieldset className="flex gap-6">
              <legend className="mb-2 text-xs font-medium text-muted">Trip types</legend>
              {['domestic', 'international'].map((t) => (
                <Checkbox
                  key={t}
                  label={t === 'domestic' ? 'Domestic' : 'International'}
                  checked={form.scope.tripTypes.includes(t)}
                  onChange={(e) => set('scope.tripTypes', e.target.checked ? [...form.scope.tripTypes, t] : form.scope.tripTypes.filter((x) => x !== t))}
                />
              ))}
            </fieldset>
            {err('scope.tripTypes') && <p className="text-xs text-danger">{err('scope.tripTypes')}</p>}
          </Section>

          <Section n={3} title="Flight Rules">
            <div className="grid gap-6 md:grid-cols-2">
              {['domestic', 'international'].map((k) => (
                <div key={k} className="flex flex-col gap-3">
                  <h3 className="text-sm font-semibold capitalize text-ink">{k}</h3>
                  <Field label="Cabin Class Allowed">
                    <Select {...bind(`flight.${k}.cabin`)}>
                      {Object.entries(CABINS).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Max Ticket Spend per Trip (INR)" required error={err(`flight.${k}.maxFare`)}>
                    <Input type="number" min="0" {...bind(`flight.${k}.maxFare`, 'number')} />
                  </Field>
                  <Field label="Advance Booking (days)" required error={err(`flight.${k}.advanceDays`)}>
                    <Input type="number" min="0" {...bind(`flight.${k}.advanceDays`, 'number')} />
                  </Field>
                  <Field label="Preferred Airlines (comma separated)">
                    <Input value={form.flight[k].airlines.join(', ')} onChange={(e) => set(`flight.${k}.airlines`, list(e.target.value))} />
                  </Field>
                  <Field label="Restricted Fare Conditions">
                    <Input {...bind(`flight.${k}.restriction`)} placeholder="Avoid non-refundable fares" />
                  </Field>
                </div>
              ))}
            </div>
          </Section>

          <Section n={4} title="Hotel Rules">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Max per Night, Domestic (INR)" required error={err('hotel.maxPerNight')}>
                <Input type="number" min="0" {...bind('hotel.maxPerNight', 'number')} />
              </Field>
              <Field label="Max per Night, International (INR)">
                <Input type="number" min="0" {...bind('hotel.maxPerNightIntl', 'number')} />
              </Field>
              <Field label="Hotel Category Allowed">
                <Input {...bind('hotel.category')} />
              </Field>
              <Field label="Room Type Allowed">
                <Input {...bind('hotel.roomType')} />
              </Field>
              <Field label="Maximum Nights per Trip" error={err('hotel.maxNights')}>
                <Input type="number" min="1" {...bind('hotel.maxNights', 'number')} />
              </Field>
              <Field label="Breakfast">
                <Input {...bind('hotel.breakfast')} />
              </Field>
              <Field label="Preferred Hotel Chains (comma separated)" className="sm:col-span-2">
                <Input value={form.hotel.chains.join(', ')} onChange={(e) => set('hotel.chains', list(e.target.value))} />
              </Field>
              <Field label="Restricted Conditions">
                <Input {...bind('hotel.restriction')} />
              </Field>
            </div>
          </Section>

          <Section n={5} title="Ground Transport & Other Controls">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Permitted Vehicles (comma separated)" className="sm:col-span-2" error={err('ground.vehicles')}>
                <Input value={form.ground.vehicles.join(', ')} onChange={(e) => set('ground.vehicles', list(e.target.value))} />
              </Field>
              <Field label="Maximum Seats">
                <Input type="number" min="1" {...bind('ground.maxSeats', 'number')} />
              </Field>
              <Field label="Airport Transfer">
                <Input {...bind('ground.airportTransfer')} />
              </Field>
              <Field label="Local Travel">
                <Input {...bind('ground.localTravel')} />
              </Field>
              <Field label="Outstation approval beyond (km)">
                <Input type="number" min="0" {...bind('ground.outstationKmApproval', 'number')} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Checkbox label="SUV / high-end cars require approval" checked={form.ground.suvRequiresApproval} onChange={(e) => set('ground.suvRequiresApproval', e.target.checked)} />
              {[
                ['mandatoryCostCentre', 'Mandatory cost centre'],
                ['mandatoryProjectCode', 'Mandatory project code'],
                ['purposeMandatory', 'Travel purpose mandatory'],
                ['weekendTravel', 'Weekend travel allowed'],
                ['urgentBooking', 'Urgent booking (less notice) allowed'],
              ].map(([k, l]) => (
                <Checkbox key={k} label={l} checked={form.controls[k]} onChange={(e) => set(`controls.${k}`, e.target.checked)} />
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Out-of-Policy Booking Justification">
                <Input {...bind('controls.outOfPolicyHandling')} />
              </Field>
              <Field label="Restriction Handling">
                <Input {...bind('controls.restrictionHandling')} />
              </Field>
            </div>
          </Section>

          <Section n={6} title="Approval Hierarchy & Limits">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    {['Level', 'Approver Role', 'Approver', 'Min (INR)', 'Max (INR, blank = no limit)', 'Delegate', 'Escalation (h)', ''].map((h) => (
                      <th key={h} className="px-2 py-2 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {form.approvalLevels.map((l, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="px-2 py-2 font-medium">{l.level}</td>
                      <td className="px-2 py-2">
                        <Input aria-label={`Level ${l.level} approver role`} value={l.approverRole} onChange={(e) => setLevel(i, 'approverRole', e.target.value)} />
                      </td>
                      <td className="px-2 py-2">
                        <Input aria-label={`Level ${l.level} approver`} value={l.approver} onChange={(e) => setLevel(i, 'approver', e.target.value)} />
                      </td>
                      <td className="px-2 py-2">
                        <Input aria-label={`Level ${l.level} minimum`} type="number" min="0" value={l.minAmount} onChange={(e) => setLevel(i, 'minAmount', Number(e.target.value))} />
                        {err(`approvalLevels.${i}.minAmount`) && <p className="text-xs text-danger">{err(`approvalLevels.${i}.minAmount`)}</p>}
                      </td>
                      <td className="px-2 py-2">
                        <Input aria-label={`Level ${l.level} maximum`} type="number" min="0" value={l.maxAmount ?? ''} onChange={(e) => setLevel(i, 'maxAmount', e.target.value === '' ? null : Number(e.target.value))} />
                        {err(`approvalLevels.${i}.maxAmount`) && <p className="text-xs text-danger">{err(`approvalLevels.${i}.maxAmount`)}</p>}
                      </td>
                      <td className="px-2 py-2">
                        <input type="checkbox" aria-label={`Level ${l.level} delegation allowed`} className="size-4 accent-primary" checked={l.delegateAllowed} onChange={(e) => setLevel(i, 'delegateAllowed', e.target.checked)} />
                      </td>
                      <td className="px-2 py-2">
                        <Input aria-label={`Level ${l.level} escalation hours`} type="number" min="1" className="w-20" value={l.escalationHours} onChange={(e) => setLevel(i, 'escalationHours', Number(e.target.value))} />
                      </td>
                      <td className="px-2 py-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Trash2}
                          aria-label={`Remove level ${l.level}`}
                          onClick={() => set('approvalLevels', form.approvalLevels.filter((_, j) => j !== i).map((x, j) => ({ ...x, level: j + 1 })))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                icon={Plus}
                disabled={form.approvalLevels.length >= 10}
                onClick={() => {
                  const last = form.approvalLevels.at(-1)
                  set('approvalLevels', [...form.approvalLevels, { level: form.approvalLevels.length + 1, approverRole: '', approver: '', minAmount: last?.maxAmount ?? 0, maxAmount: null, delegateAllowed: true, escalationHours: 24 }])
                }}
              >
                Add Level
              </Button>
              <Button variant="ghost" size="sm" onClick={() => set('approvalLevels', DEFAULTS.approvalLevels)}>
                Use Default Hierarchy
              </Button>
            </div>
            <fieldset className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
              <legend className="px-1 text-sm font-medium text-ink">Threshold amount basis</legend>
              {[
                ['customer_payable', 'Final customer payable amount (including taxes, fees & surcharges)'],
                ['supplier_net', 'Supplier net / base fare (excluding taxes & fees)'],
              ].map(([v, l]) => (
                <label key={v} className="flex items-center gap-2 text-sm text-ink">
                  <input type="radio" name="threshold" className="accent-primary" checked={form.thresholdBasis === v} onChange={() => set('thresholdBasis', v)} />
                  {l}
                </label>
              ))}
            </fieldset>
          </Section>

          <Section n={7} title="Review & Publish">
            <Field label="Change Summary (optional)">
              <Textarea {...bind('changeSummary')} maxLength={200} placeholder={id ? 'What changed in this version?' : 'Initial draft of the policy'} />
            </Field>
            <p className="text-xs text-muted">Publishing creates a new version and keeps previous versions for audit. Drafts are not applied to bookings.</p>
          </Section>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
          <Card className="flex flex-col gap-2 p-4">
            <h3 className="text-sm font-semibold text-ink">{id ? `Status: ${existing?.status}` : 'Draft Policy'}</h3>
            <p className="text-xs leading-relaxed text-muted">{id ? `Current version ${existing?.version}.` : 'Complete all sections and publish to make it active.'}</p>
          </Card>
          <Card className="flex flex-col gap-2 p-4">
            <h3 className="text-sm font-semibold text-ink">Validation Checklist</h3>
            <p className="text-xs text-muted">
              {done} of {checks.length} completed
            </p>
            <div className="h-1.5 rounded-full bg-line">
              <div className="h-1.5 rounded-full bg-primary" style={{ width: `${(done / checks.length) * 100}%` }} />
            </div>
            <ul className="flex flex-col gap-1.5 text-sm">
              {checks.map(([l, ok]) => (
                <li key={l} className="flex items-center gap-2">
                  <CheckCircle2 className={ok ? 'size-4 text-success' : 'size-4 text-line'} aria-hidden />
                  <span className={ok ? 'text-ink' : 'text-muted'}>{l}</span>
                  <span className="sr-only">{ok ? 'complete' : 'incomplete'}</span>
                </li>
              ))}
            </ul>
          </Card>
        </aside>
      </div>
    </div>
  )
}

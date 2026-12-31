import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import useSWR from 'swr'
import { AlertTriangle, BarChart3, BookOpen, Building2, Car, CheckCircle2, ClipboardList, Clock, Headphones, Info, Lightbulb, Plane, Plus, ShieldCheck, Trash2, Users } from 'lucide-react'
import { api, qs } from '../lib/api'
import { fmtDate, fmtDateTime, inr } from '../lib/format'
import { CABINS, currentFiscalYear, fiscalYearOptions, toDateInput } from '../lib/corporate'
import { Alert, Button, Card, Checkbox, Field, Input, Modal, Ring, Select, Spinner, Table, Tabs, Textarea, Toast, cn } from '../components/ui'
import { PageHeader, useOptions } from '../components/panels'
import { Checklist, HelpCards, MultiPick } from '../components/insights'
import { Kpi, NumberCell, PriorityBadge, SectionTitle, StateBadge, apiErrorMessage, toChecklist } from '../components/governance'

const MODULE_TABS = [
  { value: 'flight', label: 'Flights', icon: Plane },
  { value: 'hotel', label: 'Hotels', icon: Building2 },
  { value: 'ground', label: 'Ground Transport', icon: Car },
]
const STAR = ['Up to 2 Star', 'Up to 3 Star', 'Up to 4 Star', 'Up to 5 Star', 'Any']
const ROOM = ['Single / Twin', 'Single only', 'Twin sharing', 'Suite (approval)']
const BREAKFAST = ['Included', 'Not included', 'Optional']
const PRICE_BASIS = { final_payable: 'Final Payable (Incl. Taxes & Fees)', base_fare: 'Base Fare Only', supplier_net: 'Supplier Net Fare' }
const OVER = [
  { value: 'block', label: 'Block Booking', sub: 'Prevent booking if it exceeds the budget limit.' },
  { value: 'route', label: 'Route for Approval', sub: 'Allow booking request to go through approval workflow.' },
  { value: 'controlled', label: 'Allow Controlled Exception', sub: 'Allow booking with justification and post-approval.' },
]

const clone = (v) => JSON.parse(JSON.stringify(v))
function formFrom(rs) {
  const r = clone(rs)
  return {
    flight: r.flight,
    hotel: r.hotel,
    ground: r.ground,
    gradeCaps: r.gradeCaps,
    thresholds: r.thresholds,
    overBudget: r.overBudget,
    routing: r.routing,
    allowDelegation: r.allowDelegation ?? true,
    exceptions: r.exceptions,
    effectiveFrom: toDateInput(r.effectiveFrom),
    effectiveTo: toDateInput(r.effectiveTo),
    nextReviewDate: toDateInput(r.nextReviewDate),
  }
}
const optionList = (arr) => arr.map((v) => ({ value: v, label: v }))

function ThresholdSlider({ id, label, hint, value, min, max, onChange, tone }) {
  return (
    <div className="flex items-center gap-4">
      <div className="w-32 shrink-0">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      <input id={id} type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className={cn('h-2 flex-1 cursor-pointer', tone)} style={{ accentColor: 'var(--color-primary)' }} />
      <div className="flex w-20 items-center gap-1">
        <Input type="number" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={`${label} percent`} />
        <span className="text-sm text-muted">%</span>
      </div>
    </div>
  )
}

function Toggle({ checked, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cn('relative h-6 w-11 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-line')}>
      <span className={cn('absolute top-0.5 size-5 rounded-full bg-card shadow transition-transform', checked ? 'translate-x-5' : 'translate-x-0.5')} />
    </button>
  )
}

export default function BudgetRulesPage() {
  const opts = useOptions()
  const [fy, setFy] = useState(currentFiscalYear())
  const [scope, setScope] = useState({ businessUnit: '', department: '', grade: '' })
  const [tab, setTab] = useState('flight')
  const key = `/budget-rules${qs({ fy, ...scope })}`
  const { data, mutate, isLoading } = useSWR(key)
  const [form, setForm] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState(null)
  const [preview, setPreview] = useState(false)
  const [decide, setDecide] = useState(null)
  const [comment, setComment] = useState('')

  const rs = data?.ruleSet
  useEffect(() => {
    if (rs && !dirty) setForm(formFrom(rs))
  }, [rs, dirty])

  const locked = rs?.status === 'pending_approval'
  const set = (path, value) => {
    setDirty(true)
    setForm((f) => {
      const next = clone(f)
      const parts = path.split('.')
      let o = next
      for (let i = 0; i < parts.length - 1; i += 1) o = o[parts[i]]
      o[parts.at(-1)] = value
      return next
    })
  }

  const payload = useMemo(() => {
    if (!form) return null
    return { ...form, effectiveFrom: form.effectiveFrom || null, effectiveTo: form.effectiveTo || null, nextReviewDate: form.nextReviewDate || null, routing: form.routing.map((r) => ({ ...r, maxAmount: r.maxAmount === '' || r.maxAmount == null ? null : Number(r.maxAmount) })) }
  }, [form])

  async function run(kind, path, body, msg) {
    setBusy(kind)
    try {
      await api(`${path}${qs({ fy })}`, { method: kind === 'draft' ? 'PUT' : 'POST', body })
      setDirty(false)
      await mutate()
      setToast({ tone: 'success', title: msg })
    } catch (err) {
      setToast({ tone: 'danger', title: 'Could not save', message: apiErrorMessage(err) })
    } finally {
      setBusy('')
    }
  }

  async function submitDecision() {
    setBusy('decide')
    try {
      await api(`/budget-rules/changes/${decide.change._id}/decide`, { method: 'POST', body: { decision: decide.decision, comment: comment || undefined } })
      setDecide(null)
      setComment('')
      setDirty(false)
      await mutate()
      setToast({ tone: 'success', title: `Change ${decide.decision}` })
    } catch (err) {
      setToast({ tone: 'danger', title: 'Decision failed', message: apiErrorMessage(err) })
    } finally {
      setBusy('')
    }
  }

  if (isLoading || !form || !data) return <Spinner label="Loading budget rules" />
  const { stats } = data
  const gradeOpts = data.options.grades.map((g) => ({ value: g.grade, label: g.label }))

  const routingRow = (i, field, value) => {
    const next = clone(form.routing)
    next[i][field] = value
    set('routing', next)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Budget Rules & Thresholds"
        sub="Configure module-wise limits, employee & grade level caps, thresholds and booking enforcement."
        actions={
          <Link to="/travel-policies/budgets" className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary/30 px-4 text-sm font-medium text-primary hover:bg-primary-soft">
            <BarChart3 className="size-4" aria-hidden />
            View Budget Dashboard
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi icon={ClipboardList} label="Active Rules" value={stats.activeRules} sub={stats.newRules ? `+${stats.newRules} new this month` : 'Across all modules'} subTone={stats.newRules ? 'success' : 'muted'} />
        <Kpi icon={Users} tone="success" label="Employees Covered" value={stats.employeesCovered.toLocaleString('en-IN')} sub={`${stats.coveragePct}% of total employees`} subTone="success" />
        <Kpi icon={Clock} tone="warning" label="Pending Approvals" value={stats.pendingApprovals} sub={`${stats.highPriority} high priority`} subTone={stats.highPriority ? 'warning' : 'muted'} />
        <Kpi icon={ShieldCheck} tone="accent" label="Active Exceptions" value={stats.activeExceptions} sub="Requires review" />
        <Card className="flex items-center gap-4 p-4">
          <Ring value={Math.min(stats.utilisation, 100)} size={72} stroke={8}>
            <span className="text-xs font-semibold text-ink">{Math.round(stats.utilisation)}%</span>
          </Ring>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">Avg. Budget Utilisation</span>
            <span className="text-2xl font-bold text-ink">{stats.utilisation.toFixed(2)}%</span>
            <span className="text-xs text-muted">vs allocated budget</span>
          </div>
        </Card>
      </div>

      {locked && (
        <Alert tone="warning" title="Awaiting approval">
          These rules were submitted for approval and are read-only until every pending change is decided or withdrawn.
        </Alert>
      )}

      <Card className="flex flex-col gap-4 p-5">
        <h2 className="text-base font-semibold text-ink">Rule Scope</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Financial Period" required htmlFor="br-fy">
            <Select id="br-fy" value={fy} onChange={(e) => { setDirty(false); setFy(e.target.value) }}>
              {fiscalYearOptions().map((f) => (
                <option key={f}>{f}</option>
              ))}
            </Select>
          </Field>
          <Field label="Business Unit" htmlFor="br-bu">
            <Select id="br-bu" value={scope.businessUnit} onChange={(e) => setScope((s) => ({ ...s, businessUnit: e.target.value }))}>
              <option value="">All Business Units</option>
              {opts.businessUnits.map((b) => (
                <option key={b._id} value={b._id}>{b.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Department" htmlFor="br-dept">
            <Select id="br-dept" value={scope.department} onChange={(e) => setScope((s) => ({ ...s, department: e.target.value }))}>
              <option value="">All Departments</option>
              {opts.departments.map((d) => (
                <option key={d._id} value={d._id}>{d.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Employee Grade" htmlFor="br-grade">
            <Select id="br-grade" value={scope.grade} onChange={(e) => setScope((s) => ({ ...s, grade: e.target.value }))}>
              <option value="">All Grades</option>
              {gradeOpts.map((g) => (
                <option key={g.value} value={g.value}>{g.label}</option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end">
            <Button variant="ghost" onClick={() => setScope({ businessUnit: '', department: '', grade: '' })}>
              Reset Filters
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted">Scope filters show how many employees each rule set covers. Rules apply tenant-wide for the selected financial period.</p>
      </Card>

      <fieldset disabled={locked} className="flex flex-col gap-6">
        <Card className="flex flex-col pb-5">
          <Tabs tabs={MODULE_TABS} value={tab} onChange={setTab} className="px-5" />

          {tab === 'flight' && (
            <div className="flex flex-col gap-5">
              <SectionTitle n={1}>Flight Budget Rules</SectionTitle>
              <div className="overflow-x-auto px-5">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="text-xs text-muted">
                      <th rowSpan={2} scope="col" className="border border-line px-3 py-2 text-left font-semibold">Cabin Class</th>
                      <th colSpan={2} scope="colgroup" className="border border-line px-3 py-2 font-semibold">Domestic (Within Country)</th>
                      <th colSpan={2} scope="colgroup" className="border border-line px-3 py-2 font-semibold">International (Outside Country)</th>
                    </tr>
                    <tr className="text-xs text-muted">
                      <th scope="col" className="border border-line px-3 py-2 font-medium">Max Fare (Per Ticket)</th>
                      <th scope="col" className="border border-line px-3 py-2 font-medium">Advance Booking (Days)</th>
                      <th scope="col" className="border border-line px-3 py-2 font-medium">Max Fare (Per Ticket)</th>
                      <th scope="col" className="border border-line px-3 py-2 font-medium">Advance Booking (Days)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {form.flight.rows.map((r, i) => (
                      <tr key={r.cabin}>
                        <th scope="row" className="border border-line px-3 py-2 text-left font-medium text-ink">{CABINS[r.cabin]}</th>
                        {['domMaxFare', 'domAdvanceDays', 'intlMaxFare', 'intlAdvanceDays'].map((f) => (
                          <td key={f} className="border border-line px-2 py-1.5">
                            <NumberCell value={r[f]} step={f.includes('Days') ? 1 : 500} label={`${CABINS[r.cabin]} ${f}`} onChange={(v) => set(`flight.rows.${i}.${f}`, v)} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid gap-4 px-5 md:grid-cols-2">
                <Field label="Preferred Airlines" htmlFor="br-airlines" hint="Type a name and press Enter">
                  <TagInput id="br-airlines" value={form.flight.preferredAirlines} onChange={(v) => set('flight.preferredAirlines', v)} />
                </Field>
                <div className="flex flex-col gap-4">
                  <Field label="Restricted Fare Conditions" htmlFor="br-restricted">
                    <Input id="br-restricted" value={form.flight.restrictedFare} onChange={(e) => set('flight.restrictedFare', e.target.value)} />
                  </Field>
                  <Field label="Ticket Price Basis" htmlFor="br-basis">
                    <Select id="br-basis" value={form.flight.priceBasis} onChange={(e) => set('flight.priceBasis', e.target.value)}>
                      {Object.entries(PRICE_BASIS).map(([v, l]) => (
                        <option key={v} value={v}>{l}</option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Checkbox label="Allow higher class with approval" checked={form.flight.allowHigherClassWithApproval} onChange={(e) => set('flight.allowHigherClassWithApproval', e.target.checked)} />
              </div>
            </div>
          )}

          {tab === 'hotel' && (
            <div className="flex flex-col gap-5">
              <SectionTitle n={2}>Hotel Budget Rules</SectionTitle>
              <div className="grid gap-4 px-5 md:grid-cols-2">
                <Field label="Domestic — Max Room Cost Per Night (INR)" htmlFor="br-hdom">
                  <Input id="br-hdom" type="number" min={0} value={form.hotel.domMaxPerNight} onChange={(e) => set('hotel.domMaxPerNight', Number(e.target.value))} />
                </Field>
                <Field label="Domestic — Hotel Category Allowed" htmlFor="br-hdomc">
                  <Select id="br-hdomc" value={form.hotel.domCategory} onChange={(e) => set('hotel.domCategory', e.target.value)}>
                    {STAR.map((s) => <option key={s}>{s}</option>)}
                  </Select>
                </Field>
                <Field label="International — Max Room Cost Per Night (INR)" htmlFor="br-hintl">
                  <Input id="br-hintl" type="number" min={0} value={form.hotel.intlMaxPerNight} onChange={(e) => set('hotel.intlMaxPerNight', Number(e.target.value))} />
                </Field>
                <Field label="International — Hotel Category Allowed" htmlFor="br-hintlc">
                  <Select id="br-hintlc" value={form.hotel.intlCategory} onChange={(e) => set('hotel.intlCategory', e.target.value)}>
                    {STAR.map((s) => <option key={s}>{s}</option>)}
                  </Select>
                </Field>
                <Field label="Room Type Allowed" htmlFor="br-room">
                  <Select id="br-room" value={form.hotel.roomType} onChange={(e) => set('hotel.roomType', e.target.value)}>
                    {ROOM.map((s) => <option key={s}>{s}</option>)}
                  </Select>
                </Field>
                <Field label="Maximum Nights Per Trip" htmlFor="br-nights">
                  <Input id="br-nights" type="number" min={1} max={60} value={form.hotel.maxNights} onChange={(e) => set('hotel.maxNights', Number(e.target.value))} />
                </Field>
                <Field label="Breakfast" htmlFor="br-bf">
                  <Select id="br-bf" value={form.hotel.breakfast} onChange={(e) => set('hotel.breakfast', e.target.value)}>
                    {BREAKFAST.map((s) => <option key={s}>{s}</option>)}
                  </Select>
                </Field>
                <Field label="Preferred Hotel Chains" htmlFor="br-chains" hint="Type a name and press Enter">
                  <TagInput id="br-chains" value={form.hotel.preferredChains} onChange={(v) => set('hotel.preferredChains', v)} />
                </Field>
                <Field label="Restricted Conditions" htmlFor="br-hrestr" className="md:col-span-2">
                  <Input id="br-hrestr" value={form.hotel.restrictedConditions} onChange={(e) => set('hotel.restrictedConditions', e.target.value)} />
                </Field>
              </div>
            </div>
          )}

          {tab === 'ground' && (
            <div className="flex flex-col gap-5">
              <SectionTitle n={3}>Ground Transport Budget Rules</SectionTitle>
              <div className="overflow-x-auto px-5">
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr className="text-xs text-muted">
                      <th scope="col" className="border border-line px-3 py-2 text-left font-semibold">Vehicle Category</th>
                      {form.ground.caps.map((c) => (
                        <th key={c.category} scope="col" className="border border-line px-3 py-2 font-medium">{c.category}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row" className="border border-line px-3 py-2 text-left font-medium text-ink">Max Amount (INR)</th>
                      {form.ground.caps.map((c, i) => (
                        <td key={c.category} className="border border-line px-2 py-1.5">
                          <NumberCell value={c.maxAmount} step={c.category.includes('Km') ? 1 : 100} label={`${c.category} cap`} onChange={(v) => set(`ground.caps.${i}.maxAmount`, v)} />
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="grid gap-4 px-5 md:grid-cols-3">
                <Field label="Conditions" htmlFor="br-gcond">
                  <Input id="br-gcond" value={form.ground.conditions} onChange={(e) => set('ground.conditions', e.target.value)} />
                </Field>
                <Field label="Surge / Peak Time Pricing" htmlFor="br-surge">
                  <Input id="br-surge" value={form.ground.surgePricing} onChange={(e) => set('ground.surgePricing', e.target.value)} />
                </Field>
                <Field label="Advance Booking (Hours)" htmlFor="br-gadv">
                  <Input id="br-gadv" type="number" min={0} max={168} value={form.ground.advanceHours} onChange={(e) => set('ground.advanceHours', Number(e.target.value))} />
                </Field>
              </div>
            </div>
          )}
        </Card>

        <div className="grid gap-6 xl:grid-cols-2">
          <Card className="flex flex-col gap-4 pb-5">
            <SectionTitle n={4}>Employee / Grade Level Spending Caps</SectionTitle>
            <div className="overflow-x-auto px-5">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th scope="col" className="py-2 font-semibold">Employee Grade</th>
                    <th scope="col" className="py-2 font-semibold">Per Trip Cap (INR)</th>
                    <th scope="col" className="py-2 font-semibold">Monthly Cap</th>
                    <th scope="col" className="py-2 font-semibold">Quarterly Cap</th>
                    <th scope="col" className="py-2 font-semibold">Annual Cap</th>
                  </tr>
                </thead>
                <tbody>
                  {form.gradeCaps.map((g, i) => (
                    <tr key={g.grade} className="border-b border-line last:border-0">
                      <th scope="row" className="py-2 pr-2 text-left font-medium text-ink">{g.label}</th>
                      {['perTrip', 'monthly', 'quarterly', 'annual'].map((f) => (
                        <td key={f} className="py-1.5 pr-2">
                          <NumberCell value={g[f]} step={5000} label={`${g.label} ${f}`} onChange={(v) => set(`gradeCaps.${i}.${f}`, v)} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mx-5 flex items-start gap-2 rounded-lg bg-primary-soft/60 px-3 py-2 text-xs text-primary">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              Caps are applied based on trip start date and include flights, hotels & ground transport.
            </div>
          </Card>

          <Card className="flex flex-col gap-5 pb-5">
            <SectionTitle n={5}>Utilisation Thresholds & Alerts</SectionTitle>
            <div className="flex flex-col gap-5 px-5">
              <ThresholdSlider id="th-warn" label="Warning Threshold" hint={`(${form.thresholds.warn}% – ${form.thresholds.critical - 1}%)`} min={1} max={99} value={form.thresholds.warn} onChange={(v) => set('thresholds.warn', v)} />
              <ThresholdSlider id="th-crit" label="Critical Threshold" hint={`(${form.thresholds.critical}% – ${form.thresholds.exceeded - 1}%)`} min={2} max={100} value={form.thresholds.critical} onChange={(v) => set('thresholds.critical', v)} />
              <ThresholdSlider id="th-exc" label="Exceeded Threshold" hint={`(>= ${form.thresholds.exceeded}%)`} min={100} max={200} value={form.thresholds.exceeded} onChange={(v) => set('thresholds.exceeded', v)} />
              {form.thresholds.critical <= form.thresholds.warn && <p className="text-xs text-danger">Critical must be above the warning threshold.</p>}
              <Field label="Alert Recipients" htmlFor="th-rec">
                <MultiPick id="th-rec" options={optionList(data.options.recipients)} value={form.thresholds.recipients} onChange={(v) => set('thresholds.recipients', v)} placeholder="Add recipient…" />
              </Field>
            </div>
          </Card>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="flex flex-col gap-4 pb-5">
            <SectionTitle n={6}>Over-Budget Behaviour</SectionTitle>
            <div role="radiogroup" aria-label="Over-budget behaviour" className="flex flex-col gap-3 px-5">
              {OVER.map((o) => (
                <label key={o.value} className={cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3', form.overBudget === o.value ? 'border-primary bg-primary-soft/50' : 'border-line')}>
                  <input type="radio" name="overBudget" value={o.value} checked={form.overBudget === o.value} onChange={() => set('overBudget', o.value)} className="mt-1 accent-[var(--color-primary)]" />
                  <span className="flex flex-col">
                    <span className="text-sm font-medium text-ink">{o.label}</span>
                    <span className="text-xs text-muted">{o.sub}</span>
                  </span>
                </label>
              ))}
              <div className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
                <Lightbulb className="mt-0.5 size-4 shrink-0" aria-hidden />
                Recommended: Route for Approval. Ensures control while enabling business continuity.
              </div>
            </div>
          </Card>

          <Card className="flex flex-col gap-4 pb-5">
            <SectionTitle n={7} aside={<Button size="sm" variant="ghost" icon={Plus} onClick={() => set('routing', [...form.routing, { level: form.routing.length + 1, approverRole: 'Corporate Admin', minAmount: Number(form.routing.at(-1)?.maxAmount || 0) + 1, maxAmount: null, escalationHours: 24 }])}>Level</Button>}>
              Approval Routing & Escalation
            </SectionTitle>
            <div className="overflow-x-auto px-5">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th scope="col" className="py-2 font-semibold">Lvl</th>
                    <th scope="col" className="py-2 font-semibold">Approver Role</th>
                    <th scope="col" className="py-2 font-semibold">From (INR)</th>
                    <th scope="col" className="py-2 font-semibold">Up to (INR)</th>
                    <th scope="col" className="py-2 font-semibold">Esc. (Hrs)</th>
                    <th scope="col"><span className="sr-only">Remove</span></th>
                  </tr>
                </thead>
                <tbody>
                  {form.routing.map((r, i) => (
                    <tr key={i} className="border-b border-line last:border-0">
                      <td className="py-1.5 pr-2 text-muted">{r.level}</td>
                      <td className="py-1.5 pr-2">
                        <input aria-label={`Level ${r.level} approver role`} value={r.approverRole} onChange={(e) => routingRow(i, 'approverRole', e.target.value)} className="h-9 w-full min-w-28 rounded-md border border-line bg-card px-2 text-sm text-ink" />
                      </td>
                      <td className="py-1.5 pr-2"><NumberCell value={r.minAmount} label={`Level ${r.level} from`} onChange={(v) => routingRow(i, 'minAmount', v)} /></td>
                      <td className="py-1.5 pr-2">
                        <input type="number" min={0} aria-label={`Level ${r.level} up to`} placeholder="Above" value={r.maxAmount ?? ''} onChange={(e) => routingRow(i, 'maxAmount', e.target.value === '' ? null : Number(e.target.value))} className="h-9 w-full min-w-24 rounded-md border border-line bg-card px-2 text-sm text-ink" />
                      </td>
                      <td className="py-1.5 pr-2"><NumberCell value={r.escalationHours} step={1} label={`Level ${r.level} escalation hours`} onChange={(v) => routingRow(i, 'escalationHours', v)} /></td>
                      <td className="py-1.5">
                        {form.routing.length > 1 && (
                          <button type="button" aria-label={`Remove level ${r.level}`} onClick={() => set('routing', form.routing.filter((_, j) => j !== i).map((x, j) => ({ ...x, level: j + 1 })))} className="rounded p-1 text-muted hover:text-danger">
                            <Trash2 className="size-4" aria-hidden />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-5">
              <Checkbox label="Allow approver delegation" checked={form.allowDelegation} onChange={(e) => set('allowDelegation', e.target.checked)} />
            </div>
          </Card>

          <Card className="flex flex-col gap-4 pb-5">
            <SectionTitle n={8}>Policy Exception Rules</SectionTitle>
            <div className="flex flex-col gap-4 px-5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-ink">Allow Exception Requests</span>
                <Toggle label="Allow exception requests" checked={form.exceptions.allow} onChange={(v) => set('exceptions.allow', v)} />
              </div>
              <Field label="Mandatory Reason" htmlFor="ex-reason">
                <Select id="ex-reason" value={form.exceptions.mandatoryReason ? 'yes' : 'no'} onChange={(e) => set('exceptions.mandatoryReason', e.target.value === 'yes')}>
                  <option value="yes">Yes - With Approval</option>
                  <option value="no">No</option>
                </Select>
              </Field>
              <Field label="Maximum Override Allowed (% over limit)" htmlFor="ex-max">
                <Input id="ex-max" type="number" min={0} max={100} value={form.exceptions.maxOverridePct} onChange={(e) => set('exceptions.maxOverridePct', Number(e.target.value))} />
              </Field>
              <Field label="Exception Validity (Days)" htmlFor="ex-days">
                <Input id="ex-days" type="number" min={1} max={365} value={form.exceptions.validityDays} onChange={(e) => set('exceptions.validityDays', Number(e.target.value))} />
              </Field>
              <Field label="Requires Additional Approval" htmlFor="ex-add">
                <Select id="ex-add" value={form.exceptions.requiresAdditionalApproval ? 'yes' : 'no'} onChange={(e) => set('exceptions.requiresAdditionalApproval', e.target.value === 'yes')}>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </Select>
              </Field>
            </div>
          </Card>
        </div>
      </fieldset>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-4 pb-5">
          <SectionTitle n={9}>Effective Dates & Version</SectionTitle>
          <div className="grid grid-cols-2 gap-4 px-5">
            <Field label="Effective From" required htmlFor="ef-from">
              <Input id="ef-from" type="date" disabled={locked} value={form.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} />
            </Field>
            <Field label="Effective To" htmlFor="ef-to">
              <Input id="ef-to" type="date" disabled={locked} value={form.effectiveTo} onChange={(e) => set('effectiveTo', e.target.value)} />
            </Field>
            <Field label="Version Number" htmlFor="ef-ver">
              <Input id="ef-ver" readOnly value={`${rs.version} (${rs.status === 'published' ? 'Published' : 'Draft'})`} />
            </Field>
            <Field label="Next Review Date" htmlFor="ef-review">
              <Input id="ef-review" type="date" disabled={locked} value={form.nextReviewDate} onChange={(e) => set('nextReviewDate', e.target.value)} />
            </Field>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">Policy Status</span>
              <StateBadge status={rs.status} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">Last Updated</span>
              <span className="text-sm text-ink">{rs.updatedBy || '–'}</span>
              <span className="text-xs text-muted">{fmtDateTime(rs.updatedAt)}</span>
            </div>
          </div>
        </Card>

        <Card className="flex flex-col gap-3 pb-5 lg:col-span-2">
          <SectionTitle n={10}>Pending Rule Change Approvals</SectionTitle>
          <Table
            empty="No pending rule changes"
            rows={data.pending}
            columns={[
              { key: 'reference', label: 'Request ID', render: (c) => <span className="font-medium text-primary">{c.reference}</span> },
              { key: 'section', label: 'Rule Section' },
              { key: 'changeType', label: 'Change Type' },
              { key: 'requestedByName', label: 'Requested By' },
              { key: 'amountImpact', label: 'Amount Impact', render: (c) => (c.amountImpact ? `${c.amountImpact > 0 ? '+' : '-'}${inr(Math.abs(c.amountImpact))}` : '–') },
              { key: 'priority', label: 'Priority', render: (c) => <PriorityBadge priority={c.priority} /> },
              { key: 'status', label: 'Status', render: (c) => <StateBadge status={c.status} /> },
              {
                key: 'act',
                label: 'Action',
                render: (c) =>
                  data.canPublish ? (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => setDecide({ change: c, decision: 'approved' })}>Approve</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDecide({ change: c, decision: 'rejected' })}>Reject</Button>
                    </div>
                  ) : (
                    <span className="text-xs text-muted">Admin decides</span>
                  ),
              },
            ]}
          />
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="flex flex-col gap-3 pb-5">
          <SectionTitle n={11}>Recent Changes / Audit Log</SectionTitle>
          <Table
            empty="No changes recorded yet"
            rows={data.history}
            columns={[
              { key: 'createdAt', label: 'Date & Time', render: (h) => fmtDateTime(h.createdAt) },
              { key: 'actorName', label: 'Changed By', render: (h) => h.actorName || 'System' },
              { key: 'message', label: 'Details', className: 'max-w-sm' },
            ]}
          />
        </Card>
        <Checklist title="12. Assignment Validation Checklist" items={toChecklist(data.checklist)} onRerun={() => mutate()} />
      </div>

      <Card className="flex flex-col gap-4 p-5">
        <h2 className="text-base font-semibold text-ink">Need Help?</h2>
        <HelpCards
          items={[
            { icon: BookOpen, title: 'Budget Rules Guide', body: 'Learn how to configure module limits, spending caps and thresholds.', cta: 'View Guide', href: '/travel-policies/budgets' },
            { icon: BarChart3, title: 'Best Practices', body: 'Explore best practices for setting effective budget controls.', cta: 'View Best Practices', href: '/travel-policies' },
            { icon: ShieldCheck, title: 'Policy Enforcement', body: 'Understand booking enforcement and approval workflows.', cta: 'View Approvals', href: '/approvals' },
            { icon: Headphones, title: 'Contact Support', body: 'Get help from GoAhead support team for configuration.', cta: 'Contact Support', href: 'mailto:support@goaheadmobility.com' },
          ]}
        />
      </Card>

      <Card className="sticky bottom-3 z-10 flex flex-col gap-3 p-4 shadow-lg lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-2 text-sm text-muted">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          {dirty ? 'You have unsaved changes.' : locked ? 'Changes are awaiting approval.' : 'All changes saved.'}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={!dirty} onClick={() => { setDirty(false); setForm(formFrom(rs)) }}>Cancel</Button>
          {locked ? (
            <Button variant="outline" loading={busy === 'withdraw'} onClick={() => run('withdraw', '/budget-rules/withdraw', {}, 'Pending changes withdrawn')}>Withdraw Submission</Button>
          ) : (
            <>
              <Button variant="outline" loading={busy === 'draft'} onClick={() => run('draft', '/budget-rules', payload, 'Draft saved')}>Save Draft</Button>
              <Button variant="outline" onClick={() => setPreview(true)}>Preview Policy</Button>
              <Button loading={busy === 'submit'} onClick={() => run('submit', '/budget-rules/submit', payload, 'Submitted for approval')}>Submit for Approval</Button>
              {data.canPublish && (
                <Button className="bg-success hover:bg-success/90" icon={CheckCircle2} loading={busy === 'publish'} onClick={() => run('publish', '/budget-rules/publish', payload, 'Budget rules published')}>Publish Policy</Button>
              )}
            </>
          )}
        </div>
      </Card>

      <Modal open={preview} onClose={() => setPreview(false)} title={`Budget Rules Preview — ${fy}`} size="lg">
        <div className="flex flex-col gap-4 text-sm">
          <PreviewBlock title="Flights">{form.flight.rows.map((r) => `${CABINS[r.cabin]}: Domestic ${inr(r.domMaxFare)} (${r.domAdvanceDays}d), International ${inr(r.intlMaxFare)} (${r.intlAdvanceDays}d)`)}</PreviewBlock>
          <PreviewBlock title="Hotels">{[`Domestic ${inr(form.hotel.domMaxPerNight)}/night, ${form.hotel.domCategory}`, `International ${inr(form.hotel.intlMaxPerNight)}/night, ${form.hotel.intlCategory}`, `Max ${form.hotel.maxNights} nights, ${form.hotel.roomType}, breakfast ${form.hotel.breakfast.toLowerCase()}`]}</PreviewBlock>
          <PreviewBlock title="Ground Transport">{form.ground.caps.map((c) => `${c.category}: ${inr(c.maxAmount)}`)}</PreviewBlock>
          <PreviewBlock title="Thresholds">{[`Warning ${form.thresholds.warn}% · Critical ${form.thresholds.critical}% · Exceeded ${form.thresholds.exceeded}%`, `Over-budget: ${OVER.find((o) => o.value === form.overBudget)?.label}`]}</PreviewBlock>
          <PreviewBlock title="Approval Routing">{form.routing.map((r) => `L${r.level} ${r.approverRole}: ${inr(r.minAmount)} – ${r.maxAmount == null ? 'above' : inr(r.maxAmount)} (escalate after ${r.escalationHours}h)`)}</PreviewBlock>
          <p className="text-xs text-muted">Effective {fmtDate(form.effectiveFrom)} – {form.effectiveTo ? fmtDate(form.effectiveTo) : 'no end date'}</p>
        </div>
      </Modal>

      <Modal
        open={!!decide}
        onClose={() => setDecide(null)}
        title={decide ? `${decide.decision === 'approved' ? 'Approve' : 'Reject'} ${decide.change.reference}` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDecide(null)}>Cancel</Button>
            <Button variant={decide?.decision === "approved" ? "primary" : "dangerSolid"} loading={busy === 'decide'} onClick={submitDecision}>Confirm</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">{decide?.change.summary}</p>
          <Field label="Comment (optional)" htmlFor="dec-comment">
            <Textarea id="dec-comment" rows={3} maxLength={300} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
        </div>
      </Modal>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}

function PreviewBlock({ title, children }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-semibold text-ink">{title}</h3>
      <ul className="flex flex-col gap-0.5 text-muted">
        {children.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  )
}

function TagInput({ id, value, onChange }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim()
    if (v && !value.includes(v) && value.length < 20) onChange([...value, v])
    setDraft('')
  }
  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault()
            add()
          }
        }}
        onBlur={add}
        placeholder="Add…"
      />
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((v) => (
            <span key={v} className="inline-flex items-center gap-1 rounded-md bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
              {v}
              <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} className="hover:text-danger">
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

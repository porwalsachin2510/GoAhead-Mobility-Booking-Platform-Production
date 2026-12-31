import { useState } from 'react'
import useSWR from 'swr'
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertOctagon, AlertTriangle, BookOpen, CheckCircle2, CircleDollarSign, ClipboardList, Download, Headphones, Info, Lightbulb, Pencil, Plus, Settings2, ShieldAlert, Wallet, Receipt, PiggyBank } from 'lucide-react'
import { api, qs } from '../lib/api'
import { compactInr, fmtDate, fmtDateTime, inr, personName } from '../lib/format'
import { currentFiscalYear, fiscalYearOptions, toDateInput } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Alert, Badge, Button, Card, CardHeader, Field, Input, Modal, Progress, Ring, Select, Spinner, Table, Textarea, cn } from '../components/ui'
import { PageHeader, useOptions } from '../components/panels'
import { Checklist, HelpCards, MultiPick, exportRows } from '../components/insights'

const VIEWS = { business_unit: 'Business Unit', department: 'Department', branch: 'Branch', cost_centre: 'Cost Centre', project: 'Project' }
const HEALTH = { on_track: ['success', 'On Track'], warning: ['warning', 'Warning'], critical: ['danger', 'Critical'], exceeded: ['danger', 'Exceeded'] }
const MODULES = [
  { key: 'flight', label: 'Flights', color: 'var(--color-primary)' },
  { key: 'hotel', label: 'Hotels', color: 'var(--color-accent)' },
  { key: 'ground', label: 'Ground Transport', color: 'var(--color-success)' },
]
const FINANCE = ['company_owner', 'corporate_admin', 'finance_manager']
const pctOf = (n, d) => (d ? ((n / d) * 100).toFixed(2) : '0.00')

function Kpi({ icon: Icon, tone, label, value, sub }) {
  const tones = { info: 'bg-primary-soft text-primary', accent: 'bg-accent-soft text-accent', success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning' }
  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex items-center gap-2">
        <span className={cn('flex size-8 items-center justify-center rounded-lg', tones[tone])}>
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="text-xs font-medium text-muted">{label}</span>
      </div>
      <p className="truncate text-xl font-bold tracking-tight text-ink" title={value}>
        {value}
      </p>
      <p className="text-xs text-muted">{sub}</p>
    </Card>
  )
}

function TrendChart({ data }) {
  return (
    <div className="h-64 px-2">
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--color-muted)' }} tickLine={false} axisLine={false} />
          <YAxis tickFormatter={compactInr} tick={{ fontSize: 11, fill: 'var(--color-muted)' }} tickLine={false} axisLine={false} width={72} />
          <Tooltip formatter={(v) => inr(v)} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
          <Line type="monotone" dataKey="allocated" name="Allocated Budget" stroke="var(--color-primary)" strokeWidth={2} dot={false} />
          <Area type="monotone" dataKey="committed" name="Committed Spend" stroke="var(--color-accent)" fill="var(--color-accent-soft)" strokeWidth={2} />
          <Area type="monotone" dataKey="actual" name="Actual Spend" stroke="var(--color-success)" fill="var(--color-success-soft)" strokeWidth={2} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

function ModuleDonut({ modules }) {
  const total = MODULES.reduce((s, m) => s + (modules[m.key] || 0), 0)
  const data = MODULES.map((m) => ({ ...m, value: modules[m.key] || 0 }))
  return (
    <div className="flex flex-col items-center gap-6 px-5 pb-5 sm:flex-row">
      <div className="relative size-48 shrink-0">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90" role="img" aria-label="Spend by module">
          <circle cx="50" cy="50" r="38" fill="none" strokeWidth="13" style={{ stroke: 'var(--color-line)' }} />
          {total > 0 &&
            data.reduce(
              (acc, d) => {
                const len = (d.value / total) * 2 * Math.PI * 38
                acc.nodes.push(
                  <circle key={d.key} cx="50" cy="50" r="38" fill="none" strokeWidth="13" strokeDasharray={`${len} ${2 * Math.PI * 38}`} strokeDashoffset={-acc.offset} style={{ stroke: d.color }} />,
                )
                acc.offset += len
                return acc
              },
              { nodes: [], offset: 0 },
            ).nodes}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-xs text-muted">Total Spend</span>
          <span className="text-lg font-bold text-ink">{compactInr(total)}</span>
        </div>
      </div>
      <ul className="flex flex-col gap-4">
        {data.map((m) => (
          <li key={m.key} className="flex items-start gap-2">
            <span className="mt-1.5 size-2.5 rounded-full" style={{ background: m.color }} aria-hidden />
            <div>
              <p className="text-sm font-medium text-ink">{m.label}</p>
              <p className="text-xs text-muted">
                {compactInr(m.value)} ({pctOf(m.value, total)}%)
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function AllocationForm({ fy, canManage, onSaved }) {
  const { notify } = useAuth()
  const opts = useOptions()
  const blank = { scopeType: 'business_unit', scopeRef: '', amount: '', currency: 'INR', owners: [], notes: '' }
  const [form, setForm] = useState(blank)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const { data: scopes } = useSWR(`/budgets/scope-options${qs({ type: form.scopeType, fy })}`)
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  async function save(e) {
    e.preventDefault()
    setSaving(true)
    setErrors({})
    try {
      await api('/budgets', { method: 'POST', body: { ...form, fiscalYear: fy, amount: Number(form.amount) } })
      notify({ tone: 'success', message: 'Budget allocation saved' })
      setForm(blank)
      onSaved()
    } catch (err) {
      setErrors(err.fields || {})
      notify({ tone: 'danger', message: err.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="flex flex-col gap-4 pb-5">
      <CardHeader title="Create Budget Allocation" sub={`Financial period ${fy}`} />
      {!canManage ? (
        <p className="px-5 text-sm text-muted">Only finance managers and corporate admins can allocate budgets.</p>
      ) : (
        <form onSubmit={save} className="flex flex-col gap-4 px-5" noValidate>
          <Field label="Scope Type" required htmlFor="b-type">
            <Select id="b-type" value={form.scopeType} onChange={(e) => setForm({ ...form, scopeType: e.target.value, scopeRef: '' })}>
              {Object.entries(VIEWS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Scope" required error={errors.scopeRef} htmlFor="b-scope">
            <Select id="b-scope" value={form.scopeRef} error={errors.scopeRef} onChange={(e) => set('scopeRef', e.target.value)}>
              <option value="">Select {VIEWS[form.scopeType].toLowerCase()}</option>
              {(scopes?.items || []).map((s) => (
                <option key={s._id} value={s._id} disabled={s.hasBudget}>
                  {s.name}
                  {s.hasBudget ? ' (already budgeted)' : ''}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Currency" htmlFor="b-cur">
              <Select id="b-cur" value={form.currency} onChange={(e) => set('currency', e.target.value)}>
                <option value="INR">INR – Indian Rupee</option>
                <option value="USD">USD – US Dollar</option>
                <option value="AED">AED – UAE Dirham</option>
                <option value="EUR">EUR – Euro</option>
              </Select>
            </Field>
            <Field label="Budget Amount" required error={errors.amount} htmlFor="b-amt">
              <Input id="b-amt" type="number" min="1" inputMode="numeric" placeholder="Enter amount" value={form.amount} error={errors.amount} onChange={(e) => set('amount', e.target.value)} />
            </Field>
          </div>
          <Field label="Budget Owner" required error={errors.owners} htmlFor="b-owner">
            <MultiPick id="b-owner" placeholder="Select owner" value={form.owners} onChange={(v) => set('owners', v)} options={opts.employees.map((e) => ({ value: e._id, label: personName(e) }))} />
          </Field>
          <Field label="Notes (optional)" htmlFor="b-notes" hint={`${form.notes.length}/250`}>
            <Textarea id="b-notes" maxLength={250} placeholder="Add notes about this budget allocation…" value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" onClick={() => setForm(blank)}>
              Reset
            </Button>
            <Button type="submit" loading={saving}>
              Save Allocation
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}

function ChangeModal({ open, onClose, budgets, onSaved, initialKind = 'increase' }) {
  const { notify } = useAuth()
  const [form, setForm] = useState({ kind: initialKind, budget: '', targetBudget: '', amount: '', reason: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const source = budgets.find((b) => b._id === form.budget)

  async function submit() {
    setSaving(true)
    setErrors({})
    try {
      await api('/budgets/changes', { method: 'POST', body: { ...form, amount: Number(form.amount), targetBudget: form.kind === 'transfer' ? form.targetBudget : null } })
      notify({ tone: 'success', message: form.kind === 'transfer' ? 'Transfer submitted for approval' : 'Budget change submitted for approval' })
      setForm({ kind: initialKind, budget: '', targetBudget: '', amount: '', reason: '' })
      onSaved()
      onClose()
    } catch (err) {
      setErrors(err.fields || {})
      notify({ tone: 'danger', message: err.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Request Budget Change"
      footer={
        <>
          <Button variant="subtle" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={submit}>
            Submit for Approval
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Change Type" required htmlFor="c-kind">
          <Select id="c-kind" value={form.kind} onChange={(e) => set('kind', e.target.value)}>
            <option value="increase">Increase budget</option>
            <option value="decrease">Decrease budget</option>
            <option value="transfer">Transfer between budgets</option>
          </Select>
        </Field>
        <Field label={form.kind === 'transfer' ? 'Transfer From' : 'Budget'} required error={errors.budget} htmlFor="c-budget" hint={source ? `Available: ${inr(source.available)}` : undefined}>
          <Select id="c-budget" value={form.budget} error={errors.budget} onChange={(e) => set('budget', e.target.value)}>
            <option value="">Select budget</option>
            {budgets.map((b) => (
              <option key={b._id} value={b._id}>
                {b.scopeName} – {compactInr(b.amount)}
              </option>
            ))}
          </Select>
        </Field>
        {form.kind === 'transfer' && (
          <Field label="Transfer To" required error={errors.targetBudget} htmlFor="c-target">
            <Select id="c-target" value={form.targetBudget} error={errors.targetBudget} onChange={(e) => set('targetBudget', e.target.value)}>
              <option value="">Select budget</option>
              {budgets
                .filter((b) => b._id !== form.budget)
                .map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.scopeName}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        <Field label="Amount (INR)" required error={errors.amount} htmlFor="c-amt">
          <Input id="c-amt" type="number" min="1" value={form.amount} error={errors.amount} onChange={(e) => set('amount', e.target.value)} />
        </Field>
        <Field label="Justification" required error={errors.reason} htmlFor="c-reason">
          <Textarea id="c-reason" maxLength={300} value={form.reason} error={errors.reason} onChange={(e) => set('reason', e.target.value)} />
        </Field>
        <p className="text-xs leading-relaxed text-muted">Changes take effect only after a finance approver signs off. You cannot approve your own request.</p>
      </div>
    </Modal>
  )
}

function PlanModal({ open, onClose, plan, fy, onSaved }) {
  const { notify } = useAuth()
  const [form, setForm] = useState({ totalAmount: plan?.totalAmount || '', warnAt: plan?.warnAt ?? 70, criticalAt: plan?.criticalAt ?? 90 })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  async function submit() {
    setSaving(true)
    try {
      await api('/budgets/plan', { method: 'PUT', body: { fiscalYear: fy, totalAmount: Number(form.totalAmount), warnAt: Number(form.warnAt), criticalAt: Number(form.criticalAt) } })
      notify({ tone: 'success', message: 'Annual plan saved' })
      onSaved()
      onClose()
    } catch (err) {
      setErrors(err.fields || {})
      notify({ tone: 'danger', message: err.message })
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Annual Plan & Thresholds – ${fy}`}
      size="sm"
      footer={
        <>
          <Button variant="subtle" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={submit}>
            Save Plan
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Total Annual Budget (INR)" required error={errors.totalAmount} htmlFor="p-total">
          <Input id="p-total" type="number" min="0" value={form.totalAmount} onChange={(e) => setForm({ ...form, totalAmount: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Warning at (%)" error={errors.warnAt} htmlFor="p-warn">
            <Input id="p-warn" type="number" min="1" max="99" value={form.warnAt} onChange={(e) => setForm({ ...form, warnAt: e.target.value })} />
          </Field>
          <Field label="Critical at (%)" error={errors.criticalAt} htmlFor="p-crit">
            <Input id="p-crit" type="number" min="2" max="100" value={form.criticalAt} onChange={(e) => setForm({ ...form, criticalAt: e.target.value })} />
          </Field>
        </div>
      </div>
    </Modal>
  )
}

function ReconModal({ open, onClose, plan, fy, onSaved }) {
  const { notify } = useAuth()
  const r = plan?.reconciliation || {}
  const [from, setFrom] = useState(toDateInput(r.periodFrom))
  const [to, setTo] = useState(toDateInput(r.periodTo || new Date()))
  const [notes, setNotes] = useState(r.notes?.length ? r.notes : [{ text: '', done: true }])
  const [saving, setSaving] = useState(false)
  async function submit() {
    setSaving(true)
    try {
      await api('/budgets/plan/reconciliation', { method: 'PUT', body: { fiscalYear: fy, periodFrom: from, periodTo: to, notes: notes.filter((n) => n.text.trim()) } })
      notify({ tone: 'success', message: 'Reconciliation notes saved' })
      onSaved()
      onClose()
    } catch (err) {
      notify({ tone: 'danger', message: err.message })
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit Reconciliation Notes"
      footer={
        <>
          <Button variant="subtle" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={submit}>
            Save Notes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Period From" htmlFor="r-from">
            <Input id="r-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Period To" htmlFor="r-to">
            <Input id="r-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        {notes.map((n, i) => (
          <div key={i} className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" className="size-4 accent-primary" checked={n.done} onChange={(e) => setNotes(notes.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))} />
              Resolved
            </label>
            <Input aria-label={`Note ${i + 1}`} value={n.text} maxLength={240} onChange={(e) => setNotes(notes.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
            <Button variant="ghost" size="sm" onClick={() => setNotes(notes.filter((_, j) => j !== i))} aria-label="Remove note">
              Remove
            </Button>
          </div>
        ))}
        <Button variant="outline" size="sm" icon={Plus} className="self-start" onClick={() => setNotes([...notes, { text: '', done: false }])} disabled={notes.length >= 20}>
          Add Note
        </Button>
      </div>
    </Modal>
  )
}

function ThresholdCard({ tone, icon: Icon, title, items }) {
  const shells = { warning: 'border-warning/30 bg-warning-soft/40', critical: 'border-danger/25 bg-danger-soft/40', exceeded: 'border-danger/40 bg-danger-soft' }
  const text = { warning: 'text-warning', critical: 'text-danger', exceeded: 'text-danger' }
  return (
    <div className={cn('flex flex-col gap-3 rounded-lg border p-4', shells[tone])}>
      <div className="flex items-center gap-2">
        <Icon className={cn('size-4', text[tone])} aria-hidden />
        <span className={cn('text-xs font-semibold', text[tone])}>{title}</span>
      </div>
      <p className={cn('text-2xl font-bold', text[tone])}>{items.length}</p>
      <ul className="flex flex-col gap-1.5">
        {items.slice(0, 5).map((t) => (
          <li key={t._id} className="flex justify-between gap-2 text-xs">
            <span className="truncate text-ink">{t.name}</span>
            <span className="font-semibold text-ink">{t.utilisation.toFixed(2)}%</span>
          </li>
        ))}
        {!items.length && <li className="text-xs text-muted">None</li>}
      </ul>
    </div>
  )
}

export default function BudgetsPage() {
  const { user, notify } = useAuth()
  const [fy, setFy] = useState(currentFiscalYear())
  const [view, setView] = useState('business_unit')
  const [modal, setModal] = useState(null)
  const canManage = FINANCE.includes(user?.role)
  const { data, mutate, error } = useSWR(`/budgets/overview${qs({ fy, view })}`)
  const { data: pending, mutate: mutatePending } = useSWR('/budgets/changes?status=pending&limit=6')
  const { data: transfers, mutate: mutateTransfers } = useSWR('/budgets/changes?kind=transfer&limit=6')
  const { data: activity, mutate: mutateActivity } = useSWR('/budgets/activity?limit=6')

  const refreshAll = () => {
    mutate()
    mutatePending()
    mutateTransfers()
    mutateActivity()
  }

  async function decide(id, decision) {
    try {
      await api(`/budgets/changes/${id}/decide`, { method: 'POST', body: { decision } })
      notify({ tone: 'success', message: `Request ${decision}` })
      refreshAll()
    } catch (err) {
      notify({ tone: 'danger', message: err.message })
    }
  }

  if (error) return <Alert tone="danger" title="Could not load budgets">{error.message}</Alert>
  if (!data) return <Spinner label="Loading budgets" />
  const { kpis, plan, rows } = data
  const recon = plan.reconciliation || {}

  const exportTable = () =>
    exportRows(`budgets-${VIEWS[view].toLowerCase().replace(' ', '-')}-${fy}.csv`, [
      { label: 'Scope', value: (r) => r.scopeName },
      { label: 'Allocated (INR)', value: (r) => r.amount },
      { label: 'Committed (INR)', value: (r) => r.committed },
      { label: 'Actual (INR)', value: (r) => r.actual },
      { label: 'Available (INR)', value: (r) => r.available },
      { label: 'Utilisation %', value: (r) => r.utilisation },
      { label: 'Status', value: (r) => HEALTH[r.health][1] },
      { label: 'Owners', value: (r) => r.owners.map(personName).join('; ') },
    ], rows)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Travel Budgets"
        sub="Plan, allocate and monitor travel budgets across your organisation."
        actions={
          <>
            <div className="w-36 shrink-0">
              <Select aria-label="Financial period" value={fy} onChange={(e) => setFy(e.target.value)}>
                {fiscalYearOptions().map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </Select>
            </div>
            <Button variant="outline" icon={Download} onClick={exportTable} disabled={!rows.length}>
              Export
            </Button>
            {canManage && (
              <Button variant="subtle" icon={Settings2} onClick={() => setModal('plan')}>
                Annual Plan
              </Button>
            )}
            <Button icon={Plus} onClick={() => setModal('change')} disabled={!rows.length}>
              Request Budget Change
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi icon={Wallet} tone="info" label="Total Annual Budget" value={inr(kpis.total)} sub={kpis.total ? '100% of total plan' : 'Plan not set'} />
        <Kpi icon={ClipboardList} tone="info" label="Allocated Budget" value={inr(kpis.allocated)} sub={`${pctOf(kpis.allocated, kpis.total)}% of total plan`} />
        <Kpi icon={Receipt} tone="accent" label="Committed Spend" value={inr(kpis.committed)} sub={`${pctOf(kpis.committed, kpis.allocated)}% of allocated`} />
        <Kpi icon={CircleDollarSign} tone="success" label="Actual Spend" value={inr(kpis.actual)} sub={`${pctOf(kpis.actual, kpis.allocated)}% of allocated`} />
        <Kpi icon={PiggyBank} tone="warning" label="Available Balance" value={inr(kpis.available)} sub={`${pctOf(kpis.available, kpis.allocated)}% of allocated`} />
        <Card className="flex items-center gap-3 p-4">
          <Ring value={kpis.utilisation} size={64} stroke={7} tone={kpis.utilisation > 100 ? 'var(--color-danger)' : kpis.utilisation >= plan.criticalAt ? 'var(--color-warning)' : 'var(--color-primary)'}>
            <span className="text-xs font-bold text-ink">{Math.round(kpis.utilisation)}%</span>
          </Ring>
          <div className="flex flex-col">
            <span className="text-xs font-medium text-muted">Budget Utilisation</span>
            <span className="text-lg font-bold text-ink">{kpis.utilisation.toFixed(2)}%</span>
            <span className="text-xs text-muted">vs allocated budget</span>
          </div>
        </Card>
      </div>

      <Alert tone="info">
        Figures are calculated live from bookings in {fy} for the {VIEWS[view].toLowerCase()} view. Committed spend includes open (approved, not yet ticketed) bookings plus actual spend.
      </Alert>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="flex flex-col gap-3 pb-4 lg:col-span-3">
          <CardHeader title="Budget Performance Trend" sub="Cumulative by month" />
          <TrendChart data={data.trend} />
        </Card>
        <Card className="flex flex-col gap-3 lg:col-span-2">
          <CardHeader title="Spend by Module (YTD)" sub="Actual spend" />
          <ModuleDonut modules={data.modules} />
        </Card>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="flex flex-col gap-4 xl:col-span-2">
          <Card className="flex flex-col gap-4">
            <CardHeader
              title="Budget Allocation"
              sub={`By ${VIEWS[view].toLowerCase()} for ${fy}`}
              action={
                <Select aria-label="View by" value={view} onChange={(e) => setView(e.target.value)} className="w-40">
                  {Object.entries(VIEWS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              }
            />
            <Table
              empty={`No ${VIEWS[view].toLowerCase()} budgets for ${fy} yet. Create one with the allocation form.`}
              columns={[
                { key: 'scope', label: 'Scope', render: (r) => <span className="font-medium text-ink">{r.scopeName}</span> },
                { key: 'amount', label: 'Allocated', className: 'text-right', render: (r) => inr(r.amount) },
                { key: 'committed', label: 'Committed', className: 'text-right', render: (r) => inr(r.committed + r.actual) },
                { key: 'actual', label: 'Actual Spend', className: 'text-right', render: (r) => inr(r.actual) },
                { key: 'available', label: 'Available', className: 'text-right', render: (r) => <span className={r.available < 0 ? 'text-danger' : ''}>{inr(r.available)}</span> },
                { key: 'util', label: 'Utilisation', className: 'text-right', render: (r) => <span className={cn('font-semibold', HEALTH[r.health][0] === 'success' ? 'text-success' : `text-${HEALTH[r.health][0]}`)}>{r.utilisation.toFixed(2)}%</span> },
                { key: 'status', label: 'Status', render: (r) => <Badge tone={HEALTH[r.health][0]}>{HEALTH[r.health][1]}</Badge> },
              ]}
              rows={rows}
            />
            {rows.length > 0 && (
              <div className="flex flex-wrap justify-between gap-2 border-t border-line px-5 pb-4 pt-3 text-sm font-semibold text-ink">
                <span>Total ({rows.length})</span>
                <span>
                  {inr(kpis.allocated)} allocated · {inr(kpis.available)} available · {kpis.utilisation.toFixed(2)}%
                </span>
              </div>
            )}
          </Card>

          <Card className="flex flex-col gap-4 pb-5">
            <CardHeader title="Budget Thresholds & Alerts" sub={`Warning ${plan.warnAt}% · Critical ${plan.criticalAt}% · Exceeded above 100%`} />
            <div className="grid gap-3 px-5 sm:grid-cols-3">
              <ThresholdCard tone="warning" icon={AlertTriangle} title={`Warning (${plan.warnAt}% – ${plan.criticalAt}%)`} items={data.thresholds.warning} />
              <ThresholdCard tone="critical" icon={ShieldAlert} title={`Critical (${plan.criticalAt}% – 100%)`} items={data.thresholds.critical} />
              <ThresholdCard tone="exceeded" icon={AlertOctagon} title="Exceeded (over 100%)" items={data.thresholds.exceeded} />
            </div>
          </Card>
        </div>
        <AllocationForm fy={fy} canManage={canManage} onSaved={refreshAll} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col gap-3 pb-4">
          <CardHeader title="Pending Budget Change Approvals" />
          <ul className="flex flex-col divide-y divide-line px-5">
            {(pending?.items || []).map((c) => (
              <li key={c._id} className="flex flex-col gap-2 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">{c.reference}</span>
                  <Badge tone={c.priority === 'high' ? 'danger' : c.priority === 'medium' ? 'warning' : 'success'}>{c.priority[0].toUpperCase() + c.priority.slice(1)}</Badge>
                </div>
                <p className="text-xs text-muted">
                  {c.requestedByName} · {c.budget?.scopeName}
                  {c.kind === 'transfer' ? ` → ${c.targetBudget?.scopeName}` : ''}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <span className={cn('text-sm font-semibold', c.kind === 'decrease' ? 'text-danger' : 'text-success')}>
                    {c.kind === 'decrease' ? '−' : c.kind === 'transfer' ? '⇄ ' : '+'}
                    {inr(c.amount)}
                  </span>
                  {canManage && String(c.requestedBy) !== String(user?._id) && (
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="danger" onClick={() => decide(c._id, 'rejected')}>
                        Reject
                      </Button>
                      <Button size="sm" onClick={() => decide(c._id, 'approved')}>
                        Approve
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            ))}
            {!pending?.items?.length && <li className="py-3 text-sm text-muted">No pending requests</li>}
          </ul>
        </Card>

        <Card className="flex flex-col gap-3 pb-4">
          <CardHeader title="Budget Transfer History" />
          <ul className="flex flex-col divide-y divide-line px-5">
            {(transfers?.items || []).map((t) => (
              <li key={t._id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 flex-col">
                  <span className="text-xs font-semibold text-ink">{t.reference}</span>
                  <span className="truncate text-xs text-muted">
                    {t.budget?.scopeName} → {t.targetBudget?.scopeName}
                  </span>
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-sm font-semibold text-ink">{inr(t.amount)}</span>
                  <span className="text-xs text-muted">
                    {t.status === 'pending' ? 'Pending' : t.status === 'approved' ? fmtDate(t.decidedAt) : 'Rejected'}
                  </span>
                </div>
              </li>
            ))}
            {!transfers?.items?.length && <li className="py-3 text-sm text-muted">No transfers yet</li>}
          </ul>
        </Card>

        <Card className="flex flex-col gap-3 pb-4">
          <CardHeader title="Allocation Summary" sub="Budgeted vs total entities" />
          <ul className="flex flex-col gap-3 px-5">
            {data.summary.map((s) => (
              <li key={s.type} className="flex flex-col gap-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-ink">{s.label}</span>
                  <span className="text-muted">
                    {s.budgeted}/{s.total}
                    {s.allocated !== null && ` · ${compactInr(s.allocated)}`}
                  </span>
                </div>
                <Progress value={s.total ? (s.budgeted / s.total) * 100 : 0} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-3 pb-4">
          <CardHeader title="Recent Financial Activity" />
          <Table
            empty="No budget activity yet"
            columns={[
              { key: 'at', label: 'Date & Time', render: (a) => <span className="whitespace-nowrap text-xs">{fmtDateTime(a.createdAt)}</span> },
              { key: 'msg', label: 'Activity', render: (a) => <span className="text-xs text-ink">{a.message}</span> },
              { key: 'amt', label: 'Amount', className: 'text-right', render: (a) => <span className="text-xs">{a.meta?.amount ? inr(a.meta.amount) : '–'}</span> },
              { key: 'by', label: 'Performed By', render: (a) => <span className="text-xs">{a.actorName || 'System'}</span> },
            ]}
            rows={activity?.items || []}
          />
        </Card>
        <Card className="flex flex-col gap-3 pb-5">
          <CardHeader
            title="Reconciliation Notes"
            sub={recon.periodFrom ? `Period covered: ${fmtDate(recon.periodFrom)} – ${fmtDate(recon.periodTo)}` : 'No reconciliation recorded yet'}
            action={
              canManage && (
                <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setModal('recon')}>
                  Edit Notes
                </Button>
              )
            }
          />
          <ul className="flex flex-col gap-3 px-5">
            {(recon.notes || []).map((n, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-ink">
                {n.done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />}
                {n.text}
              </li>
            ))}
          </ul>
          {recon.updatedAt && (
            <p className="px-5 text-xs text-muted">
              Last updated by {recon.updatedBy} on {fmtDateTime(recon.updatedAt)}
            </p>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Checklist className="lg:col-span-2" title="Budget Validation Checklist" items={data.checklist} onRerun={() => mutate()} />
        <Card className="flex flex-col gap-4 p-5 lg:col-span-3">
          <h2 className="text-base font-semibold text-ink">Need Help?</h2>
          <HelpCards
            items={[
              { icon: BookOpen, title: 'Budget Setup Guide', body: 'Learn how to create, allocate and manage travel budgets.', cta: 'View Guide', href: '/support' },
              { icon: Lightbulb, title: 'Budget Best Practices', body: 'Set thresholds and owners so overruns are caught early.', cta: 'View Best Practices', href: '/support' },
              { icon: Headphones, title: 'Contact Support', body: 'Get help from GoAhead support for budget queries.', cta: 'Contact Support', href: '/support' },
            ]}
          />
        </Card>
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft px-4 py-3 text-sm text-ink">
        <Info className="size-4 shrink-0 text-primary" aria-hidden />
        Budgets are enforced during booking as per applicable policy rules and approval limits.
      </div>

      {modal === 'change' && <ChangeModal open onClose={() => setModal(null)} budgets={rows} onSaved={refreshAll} />}
      {modal === 'plan' && <PlanModal open onClose={() => setModal(null)} plan={plan} fy={fy} onSaved={refreshAll} />}
      {modal === 'recon' && <ReconModal open onClose={() => setModal(null)} plan={plan} fy={fy} onSaved={refreshAll} />}
    </div>
  )
}

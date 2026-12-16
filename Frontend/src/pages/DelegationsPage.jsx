import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { AlertTriangle, BookOpen, Building2, Calendar, CalendarClock, Car, CheckCircle2, ChevronLeft, ChevronRight, Clock, FileText, Headphones, Pause, Pencil, Plane, Play, Plus, Search, ShieldCheck, Users, XCircle } from 'lucide-react'
import { api, qs } from '../lib/api'
import { fmtDate, fmtDateTime, inr } from '../lib/format'
import { Alert, Avatar, Button, Card, Field, Input, Pagination, Select, Spinner, Table, Textarea, Toast, cn } from '../components/ui'
import { PageHeader, useOptions } from '../components/panels'
import { MultiPick } from '../components/insights'
import { Kpi, SectionTitle, StateBadge, apiErrorMessage } from '../components/governance'

const CATS = { flight: ['Flights', Plane], hotel: ['Hotels', Building2], ground: ['Ground Transport', Car] }
const ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Kathmandu', 'UTC']
const STATUS_KEY = { expiring_soon: 'expiring' }
const pad = (n) => String(n).padStart(2, '0')
const localInput = (d) => {
  const x = new Date(d)
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`
}
const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
const blank = (me) => {
  const start = new Date()
  start.setMinutes(0, 0, 0)
  start.setHours(start.getHours() + 1)
  return { primary: me || '', substitute: '', startAt: localInput(start), endAt: localInput(new Date(start.getTime() + 4 * 86400000)), timeZone: 'Asia/Kolkata', categories: ['flight', 'hotel', 'ground'], departments: [], maxAmount: '', allowExceptions: false, reason: '' }
}

function Status({ status }) {
  return <StateBadge status={STATUS_KEY[status] || status} />
}

export default function DelegationsPage() {
  const opts = useOptions()
  const people = useSWR('/delegations/approvers')
  const [draft, setDraft] = useState({ status: '', primary: '', department: '', from: '', to: '', q: '' })
  const [filters, setFilters] = useState(draft)
  const [page, setPage] = useState(1)
  const list = useSWR(`/delegations${qs({ ...filters, page, limit: 5 })}`)
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const cal = useSWR(`/delegations/calendar${qs({ month: monthKey(month) })}`)
  const [selected, setSelected] = useState(null)
  const detail = useSWR(selected ? `/delegations/${selected}` : null)
  const [form, setForm] = useState(null)
  const [editing, setEditing] = useState(null)
  const [errors, setErrors] = useState({})
  const [conflicts, setConflicts] = useState([])
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState(null)
  const [banner, setBanner] = useState(true)

  useEffect(() => {
    if (people.data && !form) setForm(blank(people.data.canManageAll ? '' : people.data.me))
  }, [people.data, form])
  useEffect(() => {
    if (!selected && list.data?.items?.[0]) setSelected(list.data.items[0]._id)
  }, [list.data, selected])

  const payload = useMemo(() => form && { ...form, startAt: form.startAt ? new Date(form.startAt).toISOString() : '', endAt: form.endAt ? new Date(form.endAt).toISOString() : '', maxAmount: Number(form.maxAmount || 0), excludeId: editing || undefined }, [form, editing])

  useEffect(() => {
    if (!payload?.primary || !payload.substitute || !payload.startAt || !payload.endAt) return setConflicts([])
    const t = setTimeout(() => {
      api('/delegations/check', { method: 'POST', body: payload }).then((r) => setConflicts(r.conflicts || [])).catch(() => setConflicts([]))
    }, 400)
    return () => clearTimeout(t)
  }, [payload])

  const refresh = () => Promise.all([list.mutate(), cal.mutate(), detail.mutate()])
  async function run(kind, fn, msg) {
    setBusy(kind)
    try {
      const r = await fn()
      await refresh()
      setToast({ tone: 'success', title: msg })
      return r || true
    } catch (err) {
      setErrors(err.fields || {})
      setToast({ tone: 'danger', title: 'Action failed', message: apiErrorMessage(err) })
      return false
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    setErrors({})
    const body = { ...payload }
    delete body.excludeId
    const r = await run('save', () => api(editing ? `/delegations/${editing}` : '/delegations', { method: editing ? 'PUT' : 'POST', body }), editing ? 'Delegation updated' : 'Delegation created')
    if (r) {
      if (r._id) setSelected(r._id)
      setEditing(null)
      setForm(blank(people.data.canManageAll ? '' : people.data.me))
    }
  }
  const startEdit = (d) => {
    setEditing(d._id)
    setErrors({})
    setForm({ primary: d.primary?._id || d.primary, substitute: d.substitute?._id || d.substitute, startAt: localInput(d.startAt), endAt: localInput(d.endAt), timeZone: d.timeZone, categories: d.categories, departments: (d.departments || []).map((x) => x._id || x), maxAmount: d.maxAmount, allowExceptions: d.allowExceptions, reason: d.reason })
    document.getElementById('delegation-form')?.scrollIntoView({ behavior: 'smooth' })
  }

  if (!list.data || !people.data || !form) return <Spinner label="Loading delegations" />
  const st = list.data.stats
  const approvers = people.data.approvers
  const employees = people.data.employees
  const d = detail.data
  const days = calendarDays(month)
  const covered = (day) => (cal.data?.items || []).filter((x) => new Date(x.startAt) <= new Date(day.getTime() + 86400000 - 1) && new Date(x.endAt) >= day)
  const today = new Date()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Approval Delegations"
        sub="Delegate your approval authority temporarily to a backup approver with defined scope and period."
        actions={<Button icon={Plus} onClick={() => { setEditing(null); setForm(blank(people.data.canManageAll ? '' : people.data.me)); document.getElementById('delegation-form')?.scrollIntoView({ behavior: 'smooth' }) }}>Create Delegation</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={Users} tone="success" label="Active Delegations" value={st.active} sub={`+${st.activeDelta} vs last month`} subTone={st.activeDelta ? 'success' : 'muted'} />
        <Kpi icon={Calendar} label="Scheduled" value={st.scheduled} sub={`+${st.scheduledDelta} vs last month`} />
        <Kpi icon={Clock} tone="warning" label="Expiring Soon" value={st.expiringSoon} sub="Within next 7 days" subTone={st.expiringSoon ? 'warning' : 'muted'} />
        <Kpi icon={FileText} tone="accent" label="Delegated Requests This Month" value={st.delegatedThisMonth} sub={st.delegatedDeltaPct == null ? 'No data last month' : `${st.delegatedDeltaPct >= 0 ? '+' : ''}${st.delegatedDeltaPct}% vs last month`} subTone={st.delegatedDeltaPct > 0 ? 'success' : 'muted'} />
      </div>

      {banner && (
        <div className="relative">
          <Alert tone="info" className="pr-10">
            Delegation transfers approval responsibility only for the configured period and scope. The original approver remains accountable. All decisions by a delegate are audited and respect the original approver&apos;s authority and limits.
          </Alert>
          <button type="button" aria-label="Dismiss notice" onClick={() => setBanner(false)} className="absolute right-3 top-3 rounded p-1 text-primary hover:bg-primary-soft">
            <XCircle className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <Card className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-6">
        <Field label="Status" htmlFor="df-status">
          <Select id="df-status" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
            <option value="">All Statuses</option>
            {['active', 'scheduled', 'expiring_soon', 'paused', 'expired', 'revoked'].map((s) => <option key={s} value={s}>{s.replace('_', ' ').replace(/^./, (c) => c.toUpperCase())}</option>)}
          </Select>
        </Field>
        <Field label="Primary Approver" htmlFor="df-primary">
          <Select id="df-primary" value={draft.primary} onChange={(e) => setDraft({ ...draft, primary: e.target.value })}>
            <option value="">All Approvers</option>
            {approvers.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
          </Select>
        </Field>
        <Field label="Department" htmlFor="df-dept">
          <Select id="df-dept" value={draft.department} onChange={(e) => setDraft({ ...draft, department: e.target.value })}>
            <option value="">All Departments</option>
            {opts.departments.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}
          </Select>
        </Field>
        <Field label="From" htmlFor="df-from"><Input id="df-from" type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
        <Field label="To" htmlFor="df-to"><Input id="df-to" type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
        <Field label="Search" htmlFor="df-q">
          <Input id="df-q" icon={Search} placeholder="Search delegations…" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && (setFilters(draft), setPage(1))} />
        </Field>
        <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-6">
          <Button variant="outline" onClick={() => { const e = { status: '', primary: '', department: '', from: '', to: '', q: '' }; setDraft(e); setFilters(e); setPage(1) }}>Clear</Button>
          <Button onClick={() => { setFilters(draft); setPage(1) }}>Apply Filters</Button>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card className="flex flex-col gap-3 pb-4">
            <SectionTitle>Delegations ({list.data.total})</SectionTitle>
            <Table
              rows={list.data.items}
              selectedKey={selected}
              onRowClick={(r) => setSelected(r._id)}
              empty="No delegations match these filters"
              columns={[
                { key: 'primary', label: 'Primary Approver', render: (r) => <span className="flex flex-col"><span className="font-medium text-ink">{r.primaryName}</span><span className="text-xs text-muted">{r.primary?.designation}</span></span> },
                { key: 'substitute', label: 'Backup Approver', render: (r) => <span className="flex flex-col"><span className="font-medium text-ink">{r.substituteName}</span><span className="text-xs text-muted">{r.substitute?.designation}</span></span> },
                { key: 'scope', label: 'Scope', render: (r) => (r.departments?.length ? r.departments.map((x) => x.name).join(', ') : 'All departments') },
                { key: 'period', label: 'Effective Period', render: (r) => <span className="flex flex-col text-xs"><span>{fmtDateTime(r.startAt)}</span><span className="text-muted">to {fmtDateTime(r.endAt)}</span></span> },
                { key: 'categories', label: 'Request Types', render: (r) => <span className="flex items-center gap-1 text-primary">{r.categories.map((c) => { const Icon = CATS[c][1]; return <Icon key={c} className="size-4" aria-label={CATS[c][0]} /> })}<span className="ml-1 text-xs text-muted">{r.categories.length === 3 ? 'All Travel' : `${r.categories.length} types`}</span></span> },
                { key: 'status', label: 'Status', render: (r) => <Status status={r.status} /> },
              ]}
            />
            <div className="px-5"><Pagination page={page} total={list.data.total} limit={5} onChange={setPage} label="delegations" /></div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card id="delegation-form" className="flex flex-col gap-4 p-5">
              <h2 className="text-base font-semibold text-ink">{editing ? 'Edit Delegation' : 'Create Delegation'}</h2>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Primary Approver" required htmlFor="dg-primary" error={errors.primary}>
                  <Select id="dg-primary" disabled={!people.data.canManageAll} value={form.primary} onChange={(e) => setForm({ ...form, primary: e.target.value })}>
                    <option value="">Select approver</option>
                    {approvers.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
                  </Select>
                </Field>
                <Field label="Substitute Approver" required htmlFor="dg-sub" error={errors.substitute}>
                  <Select id="dg-sub" value={form.substitute} onChange={(e) => setForm({ ...form, substitute: e.target.value })}>
                    <option value="">Select substitute</option>
                    {employees.filter((x) => x._id !== form.primary).map((a) => <option key={a._id} value={a._id}>{a.name}{a.designation ? ` (${a.designation})` : ''}</option>)}
                  </Select>
                </Field>
                <Field label="Start Date & Time" required htmlFor="dg-start" error={errors.startAt}><Input id="dg-start" type="datetime-local" value={form.startAt} onChange={(e) => setForm({ ...form, startAt: e.target.value })} /></Field>
                <Field label="End Date & Time" required htmlFor="dg-end" error={errors.endAt}><Input id="dg-end" type="datetime-local" value={form.endAt} onChange={(e) => setForm({ ...form, endAt: e.target.value })} /></Field>
                <Field label="Time Zone" required htmlFor="dg-tz">
                  <Select id="dg-tz" value={form.timeZone} onChange={(e) => setForm({ ...form, timeZone: e.target.value })}>{ZONES.map((z) => <option key={z}>{z}</option>)}</Select>
                </Field>
                <Field label="Maximum Approval Amount (INR)" required htmlFor="dg-max" error={errors.maxAmount}><Input id="dg-max" type="number" min={0} value={form.maxAmount} onChange={(e) => setForm({ ...form, maxAmount: e.target.value })} /></Field>
                <Field label="Request Categories" required htmlFor="dg-cats" className="col-span-2" error={errors.categories}>
                  <MultiPick id="dg-cats" options={Object.entries(CATS).map(([value, [label]]) => ({ value, label }))} value={form.categories} onChange={(v) => setForm({ ...form, categories: v })} />
                </Field>
                <Field label="Departments / Teams Covered" htmlFor="dg-depts" hint="Leave empty for all departments" className="col-span-2" error={errors.departments}>
                  <MultiPick id="dg-depts" options={opts.departments.map((o) => ({ value: o._id, label: o.name }))} value={form.departments} onChange={(v) => setForm({ ...form, departments: v })} placeholder="All departments" />
                </Field>
              </div>
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium text-ink">Policy Exceptions Can Be Approved?</legend>
                <div className="flex gap-4 text-sm">
                  {[[true, 'Allowed'], [false, 'Not Allowed']].map(([v, l]) => (
                    <label key={l} className="flex items-center gap-2"><input type="radio" name="allowEx" checked={form.allowExceptions === v} onChange={() => setForm({ ...form, allowExceptions: v })} className="accent-[var(--color-primary)]" />{l}</label>
                  ))}
                </div>
              </fieldset>
              <Field label="Reason / Notes" required htmlFor="dg-reason" error={errors.reason}>
                <Textarea id="dg-reason" rows={3} maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
              </Field>
              <span className="-mt-3 text-right text-xs text-muted">{form.reason.length}/500</span>
              {conflicts.length > 0 && (
                <div className="flex gap-2 rounded-lg border border-warning/40 bg-warning-soft p-3 text-xs text-warning" role="alert">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                  <div className="flex flex-col gap-1"><span className="font-semibold">Overlap Detected</span>{conflicts.map((c) => <span key={c.message}>{c.message.replace(/(\d{4}-\d{2}-\d{2})T[\d:.]+Z/g, (_, x) => fmtDate(x))}</span>)}</div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={() => { setEditing(null); setErrors({}); setForm(blank(people.data.canManageAll ? '' : people.data.me)) }}>Reset</Button>
                <Button loading={busy === 'save'} disabled={conflicts.length > 0} onClick={save}>{editing ? 'Update Delegation' : 'Save Delegation'}</Button>
              </div>
            </Card>

            <Card className="flex flex-col gap-4 p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-ink">Delegation Calendar</h2>
                <Button size="sm" variant="outline" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>Today</Button>
              </div>
              <div className="flex items-center justify-between">
                <button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="rounded p-1 text-primary hover:bg-primary-soft"><ChevronLeft className="size-5" aria-hidden /></button>
                <span className="font-semibold text-ink">{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</span>
                <button type="button" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="rounded p-1 text-primary hover:bg-primary-soft"><ChevronRight className="size-5" aria-hidden /></button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-xs">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => <span key={w} className="py-1 text-muted">{w}</span>)}
                {days.map((day) => {
                  const inMonth = day.getMonth() === month.getMonth()
                  const n = covered(day).length
                  const isToday = day.toDateString() === today.toDateString()
                  return (
                    <span key={day.toISOString()} title={n ? `${n} delegation(s)` : undefined} className={cn('flex size-8 items-center justify-center justify-self-center rounded-full', !inMonth && 'text-muted/50', isToday ? 'bg-primary font-semibold text-card' : n ? 'bg-primary-soft font-medium text-primary' : 'text-ink')}>
                      {day.getDate()}
                    </span>
                  )
                })}
              </div>
              <ul className="flex flex-col gap-3 border-t border-line pt-3">
                {(cal.data?.items || []).length ? cal.data.items.map((x) => (
                  <li key={x._id}>
                    <button type="button" onClick={() => setSelected(x._id)} className={cn('flex w-full items-center justify-between gap-2 rounded-lg border p-3 text-left text-sm', x.status === 'expiring_soon' ? 'border-warning/40 bg-warning-soft/40' : x.status === 'scheduled' ? 'border-primary/30 bg-primary-soft/40' : 'border-success/30 bg-success-soft/40')}>
                      <span className="flex flex-col"><span className="text-xs text-muted">{fmtDate(x.startAt)} – {fmtDate(x.endAt)}</span><span className="font-medium text-ink">{x.primaryName} → {x.substituteName}</span><span className="text-xs text-muted">{x.department || '—'}</span></span>
                      <Status status={x.status} />
                    </button>
                  </li>
                )) : <li className="text-sm text-muted">No delegations this month</li>}
              </ul>
            </Card>
          </div>
        </div>

        <Card className="flex h-fit flex-col gap-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">Delegation Details</h2>
            {d && <Status status={d.status} />}
          </div>
          {!selected ? <p className="text-sm text-muted">Select a delegation to see details</p> : !d ? <Spinner /> : (
            <>
              {[['Primary Approver', d.primaryName, d.primary?.designation], ['Backup Approver', d.substituteName, d.substitute?.designation]].map(([k, n, des]) => (
                <div key={k} className="flex flex-col gap-2">
                  <span className="text-xs text-muted">{k}</span>
                  <span className="flex items-center gap-3"><Avatar name={n} /><span className="flex flex-col"><span className="font-medium text-ink">{n}</span><span className="text-xs text-muted">{des}</span></span></span>
                </div>
              ))}
              <dl className="flex flex-col gap-2 border-t border-line pt-3 text-sm">
                {[['Reference', d.reference], ['Scope', d.departments?.length ? d.departments.map((x) => x.name).join(', ') : 'All departments'], ['Effective Period', `${fmtDateTime(d.startAt)} to ${fmtDateTime(d.endAt)}`], ['Time Zone', d.timeZone], ['Request Categories', d.categories.map((c) => CATS[c][0]).join(', ')], ['Max Approval Amount', `${inr(d.maxAmount)} per request`], ['Policy Exceptions', d.allowExceptions ? 'Allowed' : 'Not Allowed'], ['Reason', d.reason], ['Created By', d.createdBy], ['Created On', fmtDateTime(d.createdAt)], ['Last Updated', fmtDateTime(d.updatedAt)]].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-muted">{k}</dt><dd className="text-right text-ink">{v || '—'}</dd></div>
                ))}
              </dl>
              <div className="flex flex-col gap-3 border-t border-line pt-3">
                <span className="text-sm font-semibold text-ink">Audit Activity</span>
                <ol className="flex flex-col gap-3 border-l-2 border-primary/30 pl-4">
                  {[...(d.events || [])].reverse().slice(0, 8).map((ev, i) => (
                    <li key={i} className="flex flex-col text-xs">
                      <span className="font-medium text-ink">{ev.message}</span>
                      <span className="text-muted">{fmtDateTime(ev.at)}{ev.actor ? ` · ${ev.actor}` : ''}</span>
                    </li>
                  ))}
                </ol>
              </div>
              {!['revoked', 'expired'].includes(d.status) && (
                <div className="flex flex-col gap-2 border-t border-line pt-3">
                  {d.paused ? (
                    <Button className="bg-success hover:bg-success/90" icon={Play} loading={busy === 'resume'} onClick={() => run('resume', () => api(`/delegations/${d._id}/resume`, { method: 'POST' }), 'Delegation resumed')}>Resume Delegation</Button>
                  ) : (
                    <Button variant="outline" icon={Pause} loading={busy === 'pause'} onClick={() => run('pause', () => api(`/delegations/${d._id}/pause`, { method: 'POST' }), 'Delegation paused')}>Pause Delegation</Button>
                  )}
                  <Button icon={Pencil} onClick={() => startEdit(d)}>Edit Delegation</Button>
                  <Button variant="dangerSolid" icon={XCircle} loading={busy === 'revoke'} onClick={() => window.confirm('Revoke this delegation? Pending requests return to the primary approver.') && run('revoke', () => api(`/delegations/${d._id}/revoke`, { method: 'POST' }), 'Delegation revoked')}>Revoke Delegation</Button>
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <InfoCard icon={ShieldCheck} title="Delegation Rules" items={['Delegation must respect role permissions', 'Cannot exceed approval limits', 'Effective only within configured dates', 'Decisions are fully audited', 'Tenant isolation is enforced']} />
        <InfoCard icon={Users} title="Who Can Delegate?" items={['Department Heads', 'Managers', 'Finance Heads', 'Corporate Administrators']} />
        <InfoCard icon={CheckCircle2} title="Best Practices" items={['Delegate only for genuine absence', 'Set appropriate time boundaries', 'Define clear scope and limits', 'Review and revoke when no longer needed']} />
        <Card className="flex flex-col gap-3 p-5 text-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><Headphones className="size-4 text-primary" aria-hidden />Help & Support</h2>
          <a href="/approvals" className="flex items-center gap-2 text-primary hover:underline"><BookOpen className="size-4" aria-hidden />Approval Workflow</a>
          <a href="/travel-policies/budget-rules" className="flex items-center gap-2 text-primary hover:underline"><CalendarClock className="size-4" aria-hidden />Approval Matrix Reference</a>
          <a href="mailto:support@goaheadmobility.com" className="flex items-center gap-2 text-primary hover:underline"><Headphones className="size-4" aria-hidden />Contact Support Team</a>
        </Card>
      </div>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}

function InfoCard({ icon: Icon, title, items }) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><Icon className="size-4 text-primary" aria-hidden />{title}</h2>
      <ul className="flex flex-col gap-2 text-sm text-muted">
        {items.map((i) => <li key={i} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{i}</li>)}
      </ul>
    </Card>
  )
}

function calendarDays(month) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const offset = (first.getDay() + 6) % 7
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset)
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
}

import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import useSWR from 'swr'
import { CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, BarChart3, BookOpen, Building2, Car, CheckCircle2, Clock, Download, ExternalLink, FileText, Flag, Headphones, Info, Plane, RefreshCw, RotateCcw, Search, Settings2, UserCheck, X, XCircle } from 'lucide-react'
import { api, qs } from '../lib/api'
import { fmtDateTime, fmtShort, inr } from '../lib/format'
import { Alert, Avatar, Button, Card, Field, Input, Modal, Pagination, Select, Spinner, Table, Tabs, Textarea, Toast, cn } from '../components/ui'
import { PageHeader, useOptions } from '../components/panels'
import { Checklist, HelpCards, exportRows } from '../components/insights'
import { Kpi, PriorityBadge, SectionTitle, StateBadge, apiErrorMessage, toChecklist } from '../components/governance'

const TYPE = { flight: ['Flight', Plane, 'var(--color-primary)'], hotel: ['Hotel', Building2, 'var(--color-accent)'], ground: ['Ground Transport', Car, 'var(--color-success)'], refund: ['Refund & Others', RotateCcw, 'var(--color-danger)'] }
const EMPTY_FILTERS = { from: '', to: '', type: '', department: '', branch: '', approver: '', priority: '', status: '', q: '' }

function slaText(r) {
  if (r.slaHours == null) return '–'
  return r.slaHours < 0 ? `${Math.abs(r.slaHours)}h over` : `${r.slaHours}h`
}

export default function ApprovalsPage() {
  const nav = useNavigate()
  const opts = useOptions()
  const [range, setRange] = useState(7)
  const [tab, setTab] = useState('all')
  const [draft, setDraft] = useState(EMPTY_FILTERS)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const [checked, setChecked] = useState([])
  const [bulk, setBulk] = useState(null)
  const [decision, setDecision] = useState(null)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState(null)

  const dash = useSWR(`/approvals/dashboard${qs({ range })}`)
  const listKey = `/approvals${qs({ tab, page, limit: 8, ...filters })}`
  const list = useSWR(listKey)
  const detail = useSWR(selected ? `/approvals/${selected}` : null)

  const refresh = () => Promise.all([dash.mutate(), list.mutate(), detail.mutate()])

  async function act(kind, fn, msg) {
    setBusy(kind)
    try {
      const res = await fn()
      await refresh()
      setToast({ tone: 'success', title: msg(res) })
      return true
    } catch (err) {
      setToast({ tone: 'danger', title: 'Action failed', message: apiErrorMessage(err) })
      return false
    } finally {
      setBusy('')
    }
  }

  const submitDecision = async () => {
    const ok = await act('decide', () => api(`/approvals/${selected}/decision`, { method: 'POST', body: { decision, comment } }), () => ({ approve: 'Request approved', reject: 'Request rejected', request_changes: 'Changes requested' })[decision])
    if (ok) {
      setDecision(null)
      setComment('')
    }
  }
  const submitBulk = async () => {
    const ok = await act('bulk', () => api('/approvals/bulk', { method: 'POST', body: { ids: checked, decision: bulk, comment } }), (r) => `${r.succeeded} of ${checked.length} request(s) ${bulk === 'approve' ? 'approved' : 'rejected'}`)
    if (ok) {
      setBulk(null)
      setChecked([])
      setComment('')
    }
  }

  if (!dash.data) return <Spinner label="Loading approvals" />
  const d = dash.data
  const s = d.stats
  const rows = list.data?.items || []
  const tabs = list.data?.tabs || {}
  const totalType = d.byType.reduce((a, t) => a + t.count, 0)
  const pendingRows = rows.filter((r) => r.status === 'pending')
  const allChecked = pendingRows.length > 0 && pendingRows.every((r) => checked.includes(r._id))

  const columns = [
    {
      key: 'chk',
      label: <input type="checkbox" aria-label="Select all pending on this page" checked={allChecked} onChange={(e) => setChecked(e.target.checked ? pendingRows.map((r) => r._id) : [])} />,
      render: (r) => r.status === 'pending' && <input type="checkbox" aria-label={`Select ${r.reference}`} checked={checked.includes(r._id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setChecked((c) => (e.target.checked ? [...c, r._id] : c.filter((x) => x !== r._id)))} />,
    },
    { key: 'reference', label: 'Request ID', render: (r) => <span className="font-medium text-primary">{r.reference}</span> },
    { key: 'traveller', label: 'Traveller', render: (r) => r.traveller?.name || '–' },
    {
      key: 'requestType',
      label: 'Type',
      render: (r) => {
        const [label, Icon] = TYPE[r.requestType] || TYPE.flight
        return <span className="flex items-center gap-1.5 text-ink"><Icon className="size-4 text-primary" aria-hidden />{label.split(' ')[0]}</span>
      },
    },
    { key: 'summary', label: 'Summary', render: (r) => <span className="flex flex-col"><span className="text-ink">{r.summary || '–'}</span><span className="text-xs text-muted">{fmtShort(r.travelDate)}</span></span> },
    { key: 'amount', label: 'Amount', render: (r) => inr(r.amount) },
    { key: 'policyStatus', label: 'Policy', render: (r) => <StateBadge status={r.policyStatus === 'out_of_policy' ? 'out_of_policy' : 'compliant'} /> },
    { key: 'requestedAt', label: 'Submitted', render: (r) => <span className="text-xs">{fmtDateTime(r.requestedAt)}</span> },
    { key: 'cur', label: 'Current Approver', render: (r) => (r.currentApprover ? <span className="flex flex-col"><span className="text-ink">{r.currentApprover.name}</span><span className="text-xs text-muted">{r.currentApprover.role}</span></span> : '–') },
    { key: 'sla', label: 'SLA', render: (r) => <span className={cn('flex items-center gap-1 text-xs', r.overdue ? 'text-danger' : 'text-muted')}><Clock className="size-3.5" aria-hidden />{slaText(r)}</span> },
    { key: 'status', label: 'Status', render: (r) => (r.status === 'pending' ? <PriorityBadge priority={r.priority} /> : <StateBadge status={r.status} />) },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Approval Workflow Dashboard & Management"
        sub="Review, approve and manage all corporate travel booking requests."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/travel-policies/budget-rules" className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary/40 px-4 text-sm font-semibold text-primary hover:bg-primary-soft"><Settings2 className="size-4" aria-hidden />Approval Settings</Link>
            <Link to="/approvals/delegations" className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary/40 px-4 text-sm font-semibold text-primary hover:bg-primary-soft"><UserCheck className="size-4" aria-hidden />Delegations</Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi icon={FileText} label="Pending Approvals" value={s.pending} sub={`${s.pendingDelta >= 0 ? '+' : ''}${s.pendingDelta} vs yesterday`} />
        <Kpi icon={Flag} tone="warning" label="High Priority Requests" value={s.highPriority} sub={`+${s.highDelta} today`} subTone={s.highDelta ? 'warning' : 'muted'} />
        <Kpi icon={UserCheck} tone="accent" label="Awaiting My Action" value={s.mine} sub={`+${s.mineDelta} today`} />
        <Kpi icon={Clock} tone="danger" label="Overdue Requests" value={s.overdue} sub={`+${s.overdueDelta} breached today`} subTone={s.overdue ? 'danger' : 'muted'} />
        <Kpi icon={CheckCircle2} tone="success" label="Approved This Month" value={s.approvedMonth} sub={s.approvedDeltaPct == null ? 'No data last month' : `${s.approvedDeltaPct >= 0 ? '+' : ''}${s.approvedDeltaPct}% vs last month`} subTone={s.approvedDeltaPct > 0 ? 'success' : 'muted'} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-3 pb-4 lg:col-span-2">
          <SectionTitle aside={<Select aria-label="Trend range" value={range} onChange={(e) => setRange(Number(e.target.value))} className="w-36"><option value={7}>Last 7 Days</option><option value={14}>Last 14 Days</option><option value={30}>Last 30 Days</option></Select>}>Approval Workload Trend</SectionTitle>
          <div className="h-64 px-2">
            <ResponsiveContainer>
              <LineChart data={d.trend.map((t) => ({ ...t, label: fmtShort(t.date) }))} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--color-muted)' }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--color-muted)' }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                <Line type="monotone" dataKey="submitted" name="Submitted" stroke="var(--color-primary)" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="approved" name="Approved" stroke="var(--color-success)" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="rejected" name="Rejected" stroke="var(--color-danger)" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="flex flex-col gap-3 pb-4">
          <SectionTitle>Requests by Type ({d.byTypeScope})</SectionTitle>
          <div className="flex items-center gap-4 px-5">
            <div className="relative size-36 shrink-0">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={totalType ? d.byType : [{ type: 'none', count: 1 }]} dataKey="count" innerRadius="68%" outerRadius="100%" stroke="none" isAnimationActive={false}>
                    {(totalType ? d.byType : [{ type: 'none' }]).map((t) => <Cell key={t.type} fill={TYPE[t.type]?.[2] || 'var(--color-line)'} />)}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xs text-muted">Total</span>
                <span className="text-xl font-bold text-ink">{totalType}</span>
              </div>
            </div>
            <ul className="flex flex-col gap-2 text-sm">
              {d.byType.map((t) => (
                <li key={t.type} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: TYPE[t.type][2] }} aria-hidden />
                  <span className="text-ink">{TYPE[t.type][0]}</span>
                  <span className="text-muted">{t.count} ({totalType ? Math.round((t.count / totalType) * 100) : 0}%)</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>

      <Card className="flex flex-col gap-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="From" htmlFor="f-from"><Input id="f-from" type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
          <Field label="To" htmlFor="f-to"><Input id="f-to" type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
          <Field label="Request Type" htmlFor="f-type">
            <Select id="f-type" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
              <option value="">All Types</option>
              {Object.entries(TYPE).map(([v, [l]]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Department" htmlFor="f-dept">
            <Select id="f-dept" value={draft.department} onChange={(e) => setDraft({ ...draft, department: e.target.value })}>
              <option value="">All Departments</option>
              {opts.departments.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}
            </Select>
          </Field>
          <Field label="Branch" htmlFor="f-branch">
            <Select id="f-branch" value={draft.branch} onChange={(e) => setDraft({ ...draft, branch: e.target.value })}>
              <option value="">All Branches</option>
              {opts.branches.map((o) => <option key={o._id} value={o._id}>{o.name}</option>)}
            </Select>
          </Field>
          <Field label="Approver" htmlFor="f-appr">
            <Select id="f-appr" value={draft.approver} onChange={(e) => setDraft({ ...draft, approver: e.target.value })}>
              <option value="">All Approvers</option>
              {opts.employees.map((o) => <option key={o._id} value={o._id}>{o.name || `${o.firstName} ${o.lastName}`}</option>)}
            </Select>
          </Field>
          <Field label="Priority" htmlFor="f-prio">
            <Select id="f-prio" value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })}>
              <option value="">All Priorities</option>
              <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
            </Select>
          </Field>
          <Field label="Status" htmlFor="f-status">
            <Select id="f-status" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
              <option value="">All Statuses</option>
              <option value="pending">Pending</option><option value="overdue">Overdue</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="changes_requested">Changes Requested</option>
            </Select>
          </Field>
          <Field label="Search" htmlFor="f-q" className="lg:col-span-2">
            <Input id="f-q" icon={Search} placeholder="Request ID, traveller, route…" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && (setFilters(draft), setPage(1))} />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setPage(1) }}>Clear Filters</Button>
          <Button onClick={() => { setFilters(draft); setPage(1) }}>Apply Filters</Button>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className={cn('flex flex-col gap-3 pb-4', selected ? 'xl:col-span-2' : 'xl:col-span-3')}>
          <Tabs
            className="px-5"
            value={tab}
            onChange={(v) => { setTab(v); setPage(1); setChecked([]) }}
            tabs={[
              { value: 'all', label: `All Requests (${tabs.all ?? 0})` },
              { value: 'mine', label: `My Approvals (${tabs.mine ?? 0})` },
              { value: 'delegated', label: `Delegated (${tabs.delegated ?? 0})` },
              { value: 'escalated', label: `Escalated (${tabs.escalated ?? 0})` },
              { value: 'history', label: `History (${tabs.history ?? 0})` },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 px-5">
            <h2 className="text-base font-semibold text-ink">{tab === 'history' ? 'Decided Requests' : 'Approval Requests'} ({list.data?.total ?? 0})</h2>
            {checked.length > 0 && (
              <div className="flex gap-2">
                <span className="self-center text-xs text-muted">{checked.length} selected</span>
                <Button size="sm" onClick={() => setBulk('approve')}>Bulk Approve</Button>
                <Button size="sm" variant="danger" onClick={() => setBulk('reject')}>Bulk Reject</Button>
              </div>
            )}
          </div>
          {list.isLoading ? <Spinner /> : <Table rows={rows} columns={columns} onRowClick={(r) => setSelected(r._id)} selectedKey={selected} empty="No approval requests match these filters" />}
          <div className="px-5">
            <Pagination page={page} total={list.data?.total || 0} limit={8} onChange={setPage} label="requests" />
          </div>
        </Card>

        {selected && (
          <Card className="flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">Request Details</h2>
              <button type="button" aria-label="Close details" onClick={() => setSelected(null)} className="rounded p-1 text-muted hover:text-ink"><X className="size-4" aria-hidden /></button>
            </div>
            {!detail.data ? <Spinner /> : <DetailPanel data={detail.data} busy={busy} onDecide={(dc) => { setComment(''); setDecision(dc) }} onOpen={() => nav(`/approvals/${selected}`)} />}
          </Card>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-3 pb-5">
          <SectionTitle>Approval Hierarchy Overview</SectionTitle>
          <p className="px-5 text-xs text-muted">{d.hierarchy.policy} (Sequential)</p>
          <ol className="flex flex-col gap-3 px-5">
            {d.hierarchy.levels.length ? d.hierarchy.levels.map((l) => (
              <li key={l.level} className="flex items-center justify-between gap-2 border-l-2 border-primary/40 pl-3 text-sm">
                <span className="flex flex-col"><span className="text-xs text-muted">Level {l.level}</span><span className="font-medium text-ink">{l.approverRole}</span></span>
                <span className="text-xs text-muted">{l.maxAmount ? `${inr(l.minAmount)} – ${inr(l.maxAmount)}` : `Above ${inr(l.minAmount)}`}</span>
              </li>
            )) : <li className="text-sm text-muted">No approval levels configured</li>}
          </ol>
        </Card>
        <Card className="flex flex-col gap-3 pb-5">
          <SectionTitle>Approver Workload</SectionTitle>
          <ul className="flex flex-col gap-3 px-5">
            {d.workload.length ? d.workload.map((w) => {
              const max = Math.max(...d.workload.map((x) => x.pending))
              return (
                <li key={w.name} className="flex flex-col gap-1 text-sm">
                  <span className="flex justify-between"><span className="text-ink">{w.name} <span className="text-xs text-muted">({w.role})</span></span><span className="text-muted">{w.pending}</span></span>
                  <span className="flex h-2 overflow-hidden rounded-full bg-surface">
                    <span className="bg-primary" style={{ width: `${((w.pending - w.overdue) / max) * 100}%` }} />
                    <span className="bg-danger" style={{ width: `${(w.overdue / max) * 100}%` }} />
                  </span>
                </li>
              )
            }) : <li className="text-sm text-muted">No pending workload</li>}
          </ul>
          <p className="flex gap-4 px-5 text-xs text-muted"><span className="flex items-center gap-1"><span className="size-2 rounded-full bg-primary" />Pending</span><span className="flex items-center gap-1"><span className="size-2 rounded-full bg-danger" />Overdue</span></p>
        </Card>
        <Card className="flex flex-col gap-3 pb-5">
          <SectionTitle>Escalation Queue ({d.escalations.length})</SectionTitle>
          <ul className="flex flex-col divide-y divide-line px-5">
            {d.escalations.length ? d.escalations.map((e) => (
              <li key={e._id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <button type="button" onClick={() => setSelected(e._id)} className="flex flex-col text-left">
                  <span className="font-medium text-primary">{e.reference}</span>
                  <span className="text-xs text-muted">{e.reason} · from {e.from || 'System'} · {fmtDateTime(e.at)}</span>
                </button>
                {e.overdue ? <StateBadge status="escalated" /> : <PriorityBadge priority={e.priority} />}
              </li>
            )) : <li className="py-2 text-sm text-muted">No escalated requests</li>}
          </ul>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-3 pb-5">
          <SectionTitle>Policy Exception Requests ({d.exceptions.length})</SectionTitle>
          <ul className="flex flex-col divide-y divide-line px-5">
            {d.exceptions.length ? d.exceptions.map((e) => (
              <li key={e._id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <button type="button" onClick={() => setSelected(e._id)} className="flex flex-col text-left">
                  <span className="font-medium text-primary">{e.reference} · {e.traveller}</span>
                  <span className="text-xs text-muted">{e.reason} · approver {e.approver || '–'}</span>
                </button>
                <span className="text-sm text-ink">{inr(e.amount)}</span>
              </li>
            )) : <li className="py-2 text-sm text-muted">No out-of-policy requests pending</li>}
          </ul>
        </Card>
        <Card className="flex flex-col gap-3 pb-5">
          <SectionTitle>Recent Approval Decisions / Audit Trail</SectionTitle>
          <ul className="flex flex-col gap-3 px-5">
            {d.decisions.length ? d.decisions.map((x, i) => {
              const tone = x.action === 'Approved' ? 'text-success' : x.action === 'Rejected' ? 'text-danger' : 'text-warning'
              return (
                <li key={i} className="flex flex-col text-sm">
                  <span className="flex flex-wrap gap-x-2"><span className={cn('font-medium', tone)}>{x.action}</span><Link to={`/approvals/${x.approvalId}`} className="text-primary hover:underline">{x.reference}</Link><span className="text-muted">by {x.by}</span></span>
                  <span className="text-xs text-muted">{fmtDateTime(x.at)} · {x.summary}{x.comment ? ` · “${x.comment}”` : ''}</span>
                </li>
              )
            }) : <li className="text-sm text-muted">No decisions yet</li>}
          </ul>
        </Card>
        <Checklist title="Workflow Health Checklist" items={toChecklist(d.health)} onRerun={refresh} rerunLabel="Run Full Health Check" />
      </div>

      <Card className="flex flex-col gap-4 p-5">
        <h2 className="text-base font-semibold text-ink">Help & Support</h2>
        <HelpCards items={[{ icon: BookOpen, title: 'Approval Workflow Guide', body: 'Learn how sequential approvals, SLAs and escalations work.', cta: 'View Guide', href: '/travel-policies' }, { icon: Settings2, title: 'Approval Configuration', body: 'Set up hierarchies, limits, routing and delegation rules.', cta: 'View Settings', href: '/travel-policies/budget-rules' }, { icon: Headphones, title: 'Contact Support', body: 'Need help? Raise a ticket with GoAhead.', cta: 'Contact Support', href: 'mailto:support@goaheadmobility.com' }]} />
      </Card>

      <Alert tone="info" title="Important">Approval in the system does not confirm with the supplier. Final supplier booking confirmation is done separately by GoAhead.</Alert>

      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="outline" icon={Download} onClick={() => exportRows('approval-requests.csv', [{ label: 'Request ID', value: (r) => r.reference }, { label: 'Traveller', value: (r) => r.traveller?.name }, { label: 'Type', value: (r) => r.requestType }, { label: 'Summary', value: (r) => r.summary }, { label: 'Amount', value: (r) => r.amount }, { label: 'Policy', value: (r) => r.policyStatus }, { label: 'Status', value: (r) => r.status }, { label: 'Priority', value: (r) => r.priority }, { label: 'Submitted', value: (r) => r.requestedAt }], rows)}>Export Requests</Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setTab('all'); setPage(1) }}>Clear Filters</Button>
          <Button icon={RefreshCw} onClick={refresh}>Refresh</Button>
        </div>
      </div>

      <Modal
        open={!!decision}
        onClose={() => setDecision(null)}
        title={{ approve: 'Approve request', reject: 'Reject request', request_changes: 'Request changes' }[decision] || ''}
        footer={<><Button variant="ghost" onClick={() => setDecision(null)}>Cancel</Button><Button variant={decision === 'reject' ? 'dangerSolid' : 'primary'} loading={busy === 'decide'} onClick={submitDecision}>Confirm</Button></>}
      >
        <Field label={decision === 'approve' ? 'Comment (optional)' : 'Comment'} required={decision !== 'approve'} htmlFor="dc-comment">
          <Textarea id="dc-comment" rows={4} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
      </Modal>
      <Modal
        open={!!bulk}
        onClose={() => setBulk(null)}
        title={`${bulk === 'approve' ? 'Approve' : 'Reject'} ${checked.length} request(s)`}
        footer={<><Button variant="ghost" onClick={() => setBulk(null)}>Cancel</Button><Button variant={bulk === 'reject' ? 'dangerSolid' : 'primary'} loading={busy === 'bulk'} onClick={submitBulk}>Confirm</Button></>}
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">Each request is checked against your approval authority. Requests you cannot act on are skipped.</p>
          <Field label="Comment" required={bulk === 'reject'} htmlFor="bk-comment"><Textarea id="bk-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        </div>
      </Modal>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}

function DetailPanel({ data, onDecide, onOpen, busy }) {
  const { approval: a, booking: b, traveller: t, budget, policy } = data
  const limitRule = a.exceptions?.find((e) => e.status !== 'compliant')
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-primary">{a.reference}</span>
        <PriorityBadge priority={a.priority} />
      </div>
      {t && (
        <div className="flex items-center gap-3">
          <Avatar name={t.name} />
          <span className="flex flex-col"><span className="font-medium text-ink">{t.name}</span><span className="text-xs text-muted">{t.designation} · {t.department}</span></span>
        </div>
      )}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-line pt-3">
        <dt className="text-muted">Route</dt><dd className="text-right text-ink">{b?.type === 'hotel' ? b?.hotelName || b?.destination : [b?.origin, b?.destination].filter(Boolean).join(' → ')}</dd>
        <dt className="text-muted">Departure</dt><dd className="text-right text-ink">{fmtDateTime(b?.startDate)}</dd>
        {b?.endDate && <><dt className="text-muted">Return</dt><dd className="text-right text-ink">{fmtDateTime(b.endDate)}</dd></>}
        {b?.supplier && <><dt className="text-muted">Supplier</dt><dd className="text-right text-ink">{b.supplier}</dd></>}
        <dt className="text-muted">Booking Ref</dt><dd className="text-right text-ink">{b?.reference}</dd>
        <dt className="text-muted">Total Amount</dt><dd className="text-right font-semibold text-ink">{inr(a.amount)}</dd>
      </dl>
      <div className="flex items-center justify-between border-t border-line pt-3">
        <span className="text-muted">Policy Status</span>
        <StateBadge status={a.policyStatus === 'out_of_policy' ? 'out_of_policy' : 'compliant'} />
      </div>
      {limitRule && <p className="text-xs text-danger">{limitRule.rule}: {limitRule.requested} vs {limitRule.limit}</p>}
      {policy && <p className="text-xs text-muted">View Policy: <span className="text-primary">{policy.name}</span></p>}
      <div className="flex flex-col gap-1 border-t border-line pt-3">
        <span className="font-medium text-ink">Budget Impact</span>
        {budget.found ? (
          <>
            <span className="flex justify-between text-muted"><span>{budget.scopeName}</span><span>{budget.fiscalYear}</span></span>
            <span className="flex justify-between"><span className="text-muted">Available Budget</span><span className={budget.sufficient ? 'text-success' : 'text-danger'}>{inr(budget.available)}</span></span>
          </>
        ) : <span className="text-xs text-muted">No budget allocated for this scope</span>}
      </div>
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <span className="font-medium text-ink">Approval Chain</span>
        <ol className="flex flex-col gap-2">
          {a.steps.map((st) => (
            <li key={st.level} className={cn('flex items-center justify-between rounded-lg border px-3 py-2', st.status === 'pending' ? 'border-warning/40 bg-warning-soft/40' : 'border-line')}>
              <span className="flex flex-col"><span className="text-ink">{st.delegateName ? `${st.delegateName} (for ${st.approverName})` : st.approverName}</span><span className="text-xs text-muted">L{st.level} · {st.role}</span></span>
              <StateBadge status={st.status} />
            </li>
          ))}
        </ol>
      </div>
      {data.canAct ? (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          {!data.authority.withinLimit && <p className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="size-3.5" aria-hidden />Above your approval limit — approving forwards to the next level.</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button className="bg-success hover:bg-success/90" icon={CheckCircle2} disabled={!!busy} onClick={() => onDecide('approve')}>Approve</Button>
            <Button variant="dangerSolid" icon={XCircle} disabled={!!busy} onClick={() => onDecide('reject')}>Reject</Button>
          </div>
          <Button variant="outline" onClick={() => onDecide('request_changes')}>Request Changes</Button>
        </div>
      ) : (
        <p className="flex items-center gap-1 border-t border-line pt-3 text-xs text-muted"><Info className="size-3.5" aria-hidden />{a.status === 'pending' ? 'You are not the current approver for this request.' : `This request was ${a.status.replace('_', ' ')}.`}</p>
      )}
      <Button variant="ghost" icon={ExternalLink} onClick={onOpen}>Open full request</Button>
    </div>
  )
}

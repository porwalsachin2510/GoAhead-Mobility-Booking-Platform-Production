import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import useSWR from 'swr'
import { AlertTriangle, ArrowLeft, ArrowUpRight, BookOpen, Calendar, CheckCircle2, Clock, Download, Flag, Headphones, PiggyBank, ShieldCheck, User, UserPlus, Wallet, XCircle, RotateCcw } from 'lucide-react'
import { api } from '../lib/api'
import { fmtDate, fmtDateTime, inr } from '../lib/format'
import { Alert, Avatar, Button, Card, Checkbox, Field, Modal, Select, Spinner, Table, Textarea, Toast, cn } from '../components/ui'
import { PriorityBadge, SectionTitle, StateBadge, apiErrorMessage } from '../components/governance'

const ESC_REASONS = ['SLA Breach', 'No Action Taken', 'Above Approval Limit', 'Needs Senior Review', 'Conflict of Interest']
const DECISIONS = {
  approve: { label: 'Approve', sub: 'Approve this request and move to next level', icon: CheckCircle2, cls: 'border-success bg-success text-card' },
  reject: { label: 'Reject', sub: 'Reject this request', icon: XCircle, cls: 'border-danger bg-danger text-card' },
  request_changes: { label: 'Request Changes', sub: 'Send back for changes / more info', icon: RotateCcw, cls: 'border-warning/40 bg-warning-soft text-warning' },
}

function Metric({ icon: Icon, label, value, tone = 'text-primary' }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line p-3">
      <Icon className={cn('size-5 shrink-0', tone)} aria-hidden />
      <span className="flex flex-col"><span className="text-xs text-muted">{label}</span><span className="font-semibold text-ink">{value}</span></span>
    </div>
  )
}

export default function ApprovalDetailPage() {
  const { id } = useParams()
  const { data, mutate, error } = useSWR(`/approvals/${id}`)
  const people = useSWR('/delegations/approvers')
  const [choice, setChoice] = useState('')
  const [comment, setComment] = useState('')
  const [share, setShare] = useState(true)
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState(null)
  const [modal, setModal] = useState(null)
  const [extra, setExtra] = useState({ to: '', reason: ESC_REASONS[3], note: '' })
  const [err, setErr] = useState('')

  async function run(kind, fn, msg) {
    setBusy(kind)
    setErr('')
    try {
      await fn()
      await mutate()
      setToast({ tone: 'success', title: msg })
      return true
    } catch (e) {
      setErr(apiErrorMessage(e))
      setToast({ tone: 'danger', title: 'Action failed', message: apiErrorMessage(e) })
      return false
    } finally {
      setBusy('')
    }
  }

  if (error) return <Alert tone="danger" title="Request not available">{error.message}</Alert>
  if (!data) return <Spinner label="Loading request" />
  const { approval: a, booking: b, traveller: t, policy, budget, authority } = data
  const pendingStep = a.steps.find((s) => s.status === 'pending')
  const nights = b?.endDate ? Math.max(1, Math.round((new Date(b.endDate) - new Date(b.startDate)) / 86400000)) : null
  const advance = Math.round((new Date(b?.startDate) - new Date(a.requestedAt)) / 86400000)
  const fare = b?.fare || {}
  const breakdown = [
    ['Base Fare', fare.base ?? b?.amount],
    ['Taxes & Fees', fare.taxes],
    ['Service Fee', fare.serviceFee],
    ['Convenience Fee', fare.convenienceFee],
  ].filter(([, v]) => v != null && v > 0)

  const decide = () => {
    if (choice !== 'approve' && !comment.trim()) return setErr('A comment is required for this decision')
    return run('decide', () => api(`/approvals/${id}/decision`, { method: 'POST', body: { decision: choice, comment, shareComment: share } }), `${DECISIONS[choice].label} recorded`).then((ok) => ok && (setChoice(''), setComment('')))
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-ink text-balance">Approval Request #{a.reference}</h1>
            <StateBadge status={a.status === 'pending' && data.canAct ? 'pending' : a.status} />
          </div>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span className="flex items-center gap-1"><Calendar className="size-4" aria-hidden />Submitted on {fmtDateTime(a.requestedAt)}</span>
            <span className="flex items-center gap-1"><Flag className="size-4" aria-hidden />Priority: <PriorityBadge priority={a.priority} /></span>
            {t && <span className="flex items-center gap-1"><User className="size-4" aria-hidden />Requested by: {t.name} ({t.employeeCode})</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/approvals" className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary/40 px-4 text-sm font-semibold text-primary hover:bg-primary-soft"><ArrowLeft className="size-4" aria-hidden />Back to Approvals</Link>
          <Button variant="outline" icon={Download} onClick={() => window.print()}>Download Request</Button>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card className="flex flex-col gap-4 p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><User className="size-4 text-primary" aria-hidden />Traveller Summary</h2>
            {t ? (
              <div className="flex flex-col gap-4 sm:flex-row">
                <div className="flex items-center gap-3 sm:w-48">
                  <Avatar name={t.name} size="lg" />
                  <span className="flex flex-col"><span className="font-semibold text-ink">{t.name}</span><span className="text-xs text-muted">{t.employeeCode}</span></span>
                </div>
                <dl className="grid flex-1 grid-cols-2 gap-3 text-sm md:grid-cols-3">
                  {[['Department', t.department], ['Business Unit', t.businessUnit], ['Cost Centre', t.costCentre], ['Designation', t.designation], ['Location', t.location], ['Manager', t.manager?.name]].map(([k, v]) => (
                    <div key={k} className="flex flex-col"><dt className="text-xs text-muted">{k}</dt><dd className="text-ink">{v || '–'}</dd></div>
                  ))}
                </dl>
              </div>
            ) : <p className="text-sm text-muted">Traveller record not found</p>}
          </Card>

          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-base font-semibold text-ink">Trip Itinerary</h2>
            <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface/60 p-4 text-sm">
              <span className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                <StateBadge status="scheduled" />
                {b?.type === 'hotel' ? b?.hotelName || b?.destination : `${b?.origin || '–'} → ${b?.destination || '–'}`}
                <span className="font-normal text-muted">{fmtDate(b?.startDate)}</span>
              </span>
              <span className="text-muted">{[b?.supplier, b?.flightNumber, b?.cabin].filter(Boolean).join(' · ') || b?.reference}</span>
              {b?.endDate && <span className="text-muted">{b?.type === 'hotel' ? 'Check-out' : 'Return'}: {fmtDateTime(b.endDate)}</span>}
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-5">
              {[['Trip Type', b?.tripType || 'Business'], ['Traveller Type', 'Employee'], ['Advance Booking', `${Math.max(advance, 0)} days`], ['Purpose', b?.purpose], ['Duration', nights ? `${nights + 1} Days / ${nights} Nights` : 'Same day']].map(([k, v]) => (
                <div key={k} className="flex flex-col"><dt className="text-xs text-muted">{k}</dt><dd className="text-ink">{v || '–'}</dd></div>
              ))}
            </dl>
          </Card>

          <Card className="flex flex-col gap-3 pb-5">
            <SectionTitle aside={<span className="text-xs text-muted">Currency: {b?.currency || 'INR'}</span>}>Booking Cost Breakdown</SectionTitle>
            <Table
              rows={[...breakdown.map(([k, v]) => ({ k, v })), { k: 'Total Customer Payable', v: a.amount, total: true }]}
              rowKey={(r) => r.k}
              columns={[
                { key: 'k', label: 'Description', render: (r) => <span className={r.total ? 'font-semibold text-ink' : ''}>{r.k}</span> },
                { key: 'n', label: 'Travellers', render: () => 1 },
                { key: 'v', label: 'Total (INR)', render: (r) => <span className={r.total ? 'font-semibold text-primary' : ''}>{inr(r.v)}</span> },
              ]}
            />
          </Card>

          <Card className="flex flex-col gap-3 pb-5">
            <SectionTitle>Policy Compliance Comparison</SectionTitle>
            <p className="px-5 text-xs text-muted">Applicable Policy: {policy ? `${policy.name}${policy.code ? ` (${policy.code})` : ''} · v${policy.version || 1} · effective ${fmtDate(policy.effectiveFrom)}` : 'No policy resolved'}</p>
            <Table
              rows={a.exceptions?.length ? a.exceptions : []}
              rowKey={(r) => r.rule}
              empty="All rules compliant"
              columns={[
                { key: 'rule', label: 'Policy Rule' },
                { key: 'limit', label: 'Limit / Allowed' },
                { key: 'requested', label: 'Requested / Actual', render: (r) => <span className={r.status === 'compliant' ? '' : 'text-danger'}>{r.requested}</span> },
                { key: 'status', label: 'Status', render: (r) => <StateBadge status={r.status} /> },
                { key: 'variance', label: 'Variance', render: (r) => r.variance || '—' },
              ]}
            />
          </Card>

          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-base font-semibold text-ink">Budget Impact (Finance)</h2>
            {budget.found ? (
              <div className="flex flex-col gap-4 md:flex-row">
                <dl className="flex flex-col gap-3 text-sm md:w-48">
                  <div><dt className="text-xs text-muted">Budget Owner</dt><dd className="font-medium text-ink">{budget.owner || budget.scopeName}</dd></div>
                  <div><dt className="text-xs text-muted">Budget Scope</dt><dd className="text-ink">{budget.scopeName}</dd></div>
                  <div><dt className="text-xs text-muted">Financial Period</dt><dd className="text-ink">{budget.fiscalYear}</dd></div>
                </dl>
                <div className="grid flex-1 grid-cols-2 gap-3">
                  <Metric icon={Wallet} label="Allocated Budget" value={inr(budget.allocated)} />
                  <Metric icon={PiggyBank} label="Available Budget" value={inr(budget.available)} tone="text-accent" />
                  <Metric icon={Flag} label="Committed Spend" value={inr(budget.committed)} tone="text-warning" />
                  <Metric icon={Clock} label="This Booking (Impact)" value={inr(budget.impact)} tone="text-danger" />
                  <Metric icon={CheckCircle2} label="Actual Spend (YTD)" value={inr(budget.actual)} tone="text-success" />
                  <Metric icon={ArrowUpRight} label="Projected After Booking" value={inr(budget.after)} />
                </div>
              </div>
            ) : <p className="text-sm text-muted">No active budget is allocated to this traveller&apos;s department, cost centre, project or business unit for {budget.fiscalYear}.</p>}
            {budget.found && (
              <p className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-sm', budget.sufficient ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>
                {budget.sufficient ? <CheckCircle2 className="size-4" aria-hidden /> : <AlertTriangle className="size-4" aria-hidden />}
                {budget.sufficient ? 'Sufficient budget is available for this booking.' : 'This booking exceeds the available budget.'}
              </p>
            )}
          </Card>

          <Card className="flex flex-col gap-3 p-5">
            <h2 className="text-base font-semibold text-ink">Business Justification</h2>
            <p className="rounded-lg bg-surface/60 p-4 text-sm leading-relaxed text-ink">{a.justification || b?.purpose || 'No justification provided.'}</p>
            <p className="text-xs text-muted">Submitted by {t?.name} on {fmtDateTime(a.requestedAt)}</p>
          </Card>

          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-base font-semibold text-ink">Approval Chain</h2>
            <ol className="flex flex-col gap-4">
              <li className="flex items-start gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-success text-xs font-bold text-card">1</span>
                <span className="flex flex-1 flex-col text-sm"><span className="text-xs text-muted">Requested By</span><span className="font-medium text-ink">{t?.name}</span></span>
                <span className="flex flex-col items-end text-xs"><span className="text-muted">{fmtDateTime(a.requestedAt)}</span><span className="font-medium text-success">Submitted</span></span>
              </li>
              {a.steps.map((s, i) => (
                <li key={s.level} className="flex items-start gap-3">
                  <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold', s.status === 'approved' ? 'bg-success text-card' : s.status === 'pending' ? 'bg-warning text-card' : s.status === 'rejected' ? 'bg-danger text-card' : 'bg-line text-muted')}>{i + 2}</span>
                  <span className="flex flex-1 flex-col text-sm">
                    <span className="text-xs text-muted">{s.role}</span>
                    <span className="font-medium text-ink">{s.approverName}</span>
                    {s.delegateName && <span className="text-xs text-primary">Delegated to {s.delegateName}</span>}
                  </span>
                  <span className="flex flex-col items-end gap-1 text-xs">
                    <span className="text-muted">{s.actedAt ? fmtDateTime(s.actedAt) : '—'}</span>
                    <StateBadge status={s.status} />
                    {s === pendingStep && <span className="text-warning">Current Approver</span>}
                  </span>
                </li>
              ))}
            </ol>
          </Card>

          <Card className="flex flex-col gap-3 pb-5">
            <SectionTitle>Previous Comments / Activity</SectionTitle>
            <Table
              rows={[...(a.comments || [])].reverse().map((c, i) => ({ ...c, i }))}
              rowKey={(r) => r.i}
              empty="No activity yet"
              columns={[
                { key: 'at', label: 'Date & Time', render: (c) => fmtDateTime(c.at) },
                { key: 'by', label: 'By' },
                { key: 'action', label: 'Action' },
                { key: 'comment', label: 'Comments', render: (c) => (c.shared === false ? <span className="italic text-muted">Private note</span> : c.comment || '—') },
              ]}
            />
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card className="flex flex-col gap-2 p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><ShieldCheck className="size-4 text-primary" aria-hidden />Policy Status</h2>
            <StateBadge status={a.policyStatus === 'out_of_policy' ? 'out_of_policy' : 'compliant'} />
            <p className="text-sm text-ink">{a.exceptions?.filter((e) => e.status !== 'compliant').length || 0} Exception(s)</p>
            <p className="text-xs text-muted">{a.policyStatus === 'out_of_policy' ? 'This request has exceptions and requires approval.' : 'This request is within policy.'}</p>
          </Card>

          <Card className="flex flex-col gap-2 p-5">
            <h2 className="text-base font-semibold text-ink">Approval Authority</h2>
            <span className="text-xs text-muted">{authority.actingAs === 'delegate' ? 'Delegation limit' : 'Your Approval Limit'}</span>
            <span className="font-semibold text-success">{authority.actingAs === 'admin' ? 'Administrator — no limit' : authority.delegation?.maxAmount ? `Up to ${inr(authority.delegation.maxAmount)}` : authority.limit ? `Up to ${inr(authority.limit)} per trip` : 'No limit set'}</span>
            <span className="text-xs text-muted">This Request Amount</span>
            <span className="font-semibold text-ink">{inr(a.amount)}</span>
            <span className={cn('flex items-center gap-1 text-sm', authority.withinLimit ? 'text-success' : 'text-warning')}>
              {authority.withinLimit ? <CheckCircle2 className="size-4" aria-hidden /> : <AlertTriangle className="size-4" aria-hidden />}
              {authority.withinLimit ? 'Within Approval Limit' : 'Above your limit — will move to next level'}
            </span>
          </Card>

          <Card className="flex flex-col gap-2 p-5">
            <h2 className="text-base font-semibold text-ink">Budget Availability</h2>
            {budget.found ? (
              <>
                <span className="flex justify-between text-sm"><span className="text-muted">Available Budget</span><span className="font-semibold text-ink">{inr(budget.available)}</span></span>
                <span className="flex justify-between text-sm"><span className="text-muted">This Request (Impact)</span><span className="font-semibold text-ink">{inr(budget.impact)}</span></span>
                <span className="flex justify-between text-sm"><span className="text-muted">After Approval</span><span className={cn('font-semibold', budget.sufficient ? 'text-ink' : 'text-danger')}>{inr(budget.after)}</span></span>
              </>
            ) : <span className="text-sm text-muted">No budget allocated</span>}
          </Card>

          {data.canAct ? (
            <Card className="flex flex-col gap-3 p-5">
              <h2 className="text-base font-semibold text-ink">Your Decision <span className="text-danger">(Required)</span></h2>
              <div role="radiogroup" aria-label="Decision" className="flex flex-col gap-2">
                {Object.entries(DECISIONS).map(([k, d]) => (
                  <button key={k} type="button" role="radio" aria-checked={choice === k} onClick={() => setChoice(k)} className={cn('flex items-start gap-3 rounded-lg border p-3 text-left transition', d.cls, choice === k ? 'ring-2 ring-primary ring-offset-2' : 'opacity-90 hover:opacity-100')}>
                    <d.icon className="mt-0.5 size-5 shrink-0" aria-hidden />
                    <span className="flex flex-col"><span className="font-semibold">{d.label}</span><span className="text-xs opacity-90">{d.sub}</span></span>
                  </button>
                ))}
              </div>
              <span className="pt-2 text-sm font-medium text-ink">Optional Actions</span>
              <Button variant="subtle" icon={UserPlus} disabled={authority.actingAs === 'delegate'} onClick={() => setModal('delegate')}>Delegate Approval</Button>
              <Button variant="subtle" icon={ArrowUpRight} onClick={() => setModal('escalate')}>Escalate</Button>
              <Field label={`Decision Comment${choice && choice !== 'approve' ? ' (Required)' : ''}`} htmlFor="d-comment">
                <Textarea id="d-comment" rows={4} maxLength={1000} placeholder="Enter your comments here…" value={comment} onChange={(e) => setComment(e.target.value)} />
              </Field>
              <span className="text-right text-xs text-muted">{comment.length}/1000</span>
              <Checkbox label="Share comment with requester" checked={share} onChange={(e) => setShare(e.target.checked)} />
              {err && <p className="text-sm text-danger" role="alert">{err}</p>}
              <Button disabled={!choice} loading={busy === 'decide'} onClick={decide}>Submit Decision</Button>
              <p className="rounded-lg bg-warning-soft p-3 text-xs leading-relaxed text-warning">Approval does not confirm the booking with supplier. Final booking confirmation is done separately by GoAhead.</p>
            </Card>
          ) : (
            <Alert tone="info" title={a.status === 'pending' ? 'Awaiting another approver' : 'Decision complete'}>
              {a.status === 'pending' ? `Currently with ${pendingStep?.delegateName || pendingStep?.approverName || '—'}.` : `This request was ${a.status.replace('_', ' ')}${a.decidedBy ? ` by ${a.decidedBy}` : ''}.`}
            </Alert>
          )}

          <Card className="flex flex-col gap-2 p-5 text-sm">
            <h2 className="text-base font-semibold text-ink">Request Information</h2>
            {[['Request ID', a.reference], ['Booking Reference', b?.reference], ['Submitted On', fmtDateTime(a.requestedAt)], ['Last Updated', fmtDateTime(a.updatedAt)], ['Channel', a.channel], ['SLA Due', a.slaDueAt ? fmtDateTime(a.slaDueAt) : '—'], ['IP Address', a.ip || '—'], ['Device / Browser', a.device || '—']].map(([k, v]) => (
              <span key={k} className="flex justify-between gap-3"><span className="text-muted">{k}</span><span className="text-right text-ink">{v}</span></span>
            ))}
          </Card>

          <Card className="flex flex-col gap-2 p-5 text-sm">
            <h2 className="text-base font-semibold text-ink">Need Help?</h2>
            <Link to="/approvals" className="flex items-center gap-2 text-primary hover:underline"><BookOpen className="size-4" aria-hidden />Approval Workflow Guide</Link>
            <Link to="/travel-policies/budget-rules" className="flex items-center gap-2 text-primary hover:underline"><ShieldCheck className="size-4" aria-hidden />Policy & Approval Matrix</Link>
            <a href="mailto:support@goaheadmobility.com" className="flex items-center gap-2 text-primary hover:underline"><Headphones className="size-4" aria-hidden />Contact Support</a>
          </Card>
        </div>
      </div>

      <Modal
        open={modal === 'delegate'}
        onClose={() => setModal(null)}
        title="Delegate this approval"
        footer={<><Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button><Button loading={busy === 'delegate'} onClick={async () => (await run('delegate', () => api(`/approvals/${id}/delegate`, { method: 'POST', body: { to: extra.to, comment: extra.note } }), 'Request delegated')) && setModal(null)}>Delegate</Button></>}
      >
        <div className="flex flex-col gap-3">
          <Field label="Delegate to" required htmlFor="dl-to">
            <Select id="dl-to" value={extra.to} onChange={(e) => setExtra({ ...extra, to: e.target.value })}>
              <option value="">Select approver</option>
              {(people.data?.approvers || []).filter((p) => p._id !== a.traveller).map((p) => <option key={p._id} value={p._id}>{p.name}{p.designation ? ` (${p.designation})` : ''}</option>)}
            </Select>
          </Field>
          <Field label="Note for delegate" required htmlFor="dl-note"><Textarea id="dl-note" rows={3} value={extra.note} onChange={(e) => setExtra({ ...extra, note: e.target.value })} /></Field>
          {err && <p className="text-sm text-danger" role="alert">{err}</p>}
        </div>
      </Modal>
      <Modal
        open={modal === 'escalate'}
        onClose={() => setModal(null)}
        title="Escalate to next level"
        footer={<><Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button><Button loading={busy === 'escalate'} onClick={async () => (await run('escalate', () => api(`/approvals/${id}/escalate`, { method: 'POST', body: { reason: extra.reason, comment: extra.note || undefined } }), 'Request escalated')) && setModal(null)}>Escalate</Button></>}
      >
        <div className="flex flex-col gap-3">
          <Field label="Reason" required htmlFor="es-reason">
            <Select id="es-reason" value={extra.reason} onChange={(e) => setExtra({ ...extra, reason: e.target.value })}>{ESC_REASONS.map((r) => <option key={r}>{r}</option>)}</Select>
          </Field>
          <Field label="Comment (optional)" htmlFor="es-note"><Textarea id="es-note" rows={3} value={extra.note} onChange={(e) => setExtra({ ...extra, note: e.target.value })} /></Field>
          {err && <p className="text-sm text-danger" role="alert">{err}</p>}
        </div>
      </Modal>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}

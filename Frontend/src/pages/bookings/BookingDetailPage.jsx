import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import useSWR from 'swr'
import { AlertTriangle, ArrowLeft, CheckCircle2, Copy, Hourglass, Printer, XCircle } from 'lucide-react'
import { fmtDateTime } from '../../lib/format'
import { CANCEL_STATUS, REFUND_STATUS, countdown, money } from '../../lib/booking'
import { Alert, Badge, Button, Card, CardHeader, Empty, cn } from '../../components/ui'
import { Loading } from '../../components/panels'
import { BookingStatusBadge, OfferItinerary, PolicyBadge, PriceBreakdown, SummaryAside, Tracker } from '../../components/booking'
import { fareRules } from './wizard/FareStep'
import { AmendPanel, CancelPanel, WithdrawPanel } from './detail/ManagePanels'
import RefundSection from './detail/RefundSection'

const DONE = ['confirmed', 'ticketed', 'supplier_confirmed', 'completed']

function headline(b) {
  if (b.cancellation && b.cancellation.status !== 'withdrawn')
    return b.cancellation.status === 'confirmed'
      ? ['Flight Cancellation Confirmation & Refund Transaction History', 'Track cancellation outcome and refund transactions until the amount is credited or adjusted.']
      : ['Cancellation Request Details & Refund Tracking', 'Review supplier rules, estimated charges and track the refund status.']
  if (b.status === 'awaiting_approval') return ['Approval Submission & Booking Status Tracking', 'Track this booking request, approval workflow and fulfilment progress.']
  if (DONE.includes(b.status)) return ['Booking Confirmation, PNR & Ticket Details', 'Your booking is confirmed and has been issued by the supplier.']
  return ['Booking Details', 'Booking status, itinerary and activity.']
}

function trackerSteps(b, a) {
  const approved = !a || a.status === 'approved'
  const st = (cond, current) => (cond ? 'done' : current ? 'current' : 'todo')
  const confirmed = DONE.includes(b.status)
  const failed = ['rejected', 'failed'].includes(b.status)
  return [
    { n: 1, label: 'Approval Status', state: failed && a?.status === 'rejected' ? 'failed' : st(approved, b.status === 'awaiting_approval'), sub: a ? a.status.replace('_', ' ') : 'Not required' },
    { n: 2, label: 'Supplier Booking', state: st(confirmed, b.status === 'booking_pending'), sub: b.supplier },
    { n: 3, label: 'Ticketing', state: st(['ticketed', 'completed'].includes(b.status) || (confirmed && b.type !== 'flight'), confirmed && b.type === 'flight') },
    { n: 4, label: 'Payment', state: st(b.ledger?.status === 'captured' || b.ledger?.status === 'settled', confirmed), sub: 'Invoice on account' },
    { n: 5, label: 'Invoice', state: 'todo', sub: 'After billing cycle' },
    { n: 6, label: 'Documents', state: st(confirmed, false) },
  ]
}

export default function BookingDetailPage() {
  const { id } = useParams()
  const { data, error, isLoading, mutate } = useSWR(`/bookings/${id}`)
  const [copied, setCopied] = useState(false)
  if (isLoading) return <Loading />
  if (error) return <Empty title="Booking not found" message={error.message} action={<Link to="/bookings" className="text-sm font-semibold text-primary">Back to bookings</Link>} />
  const { booking: b, approval: a, policy, refundEstimate, actions } = data
  const [title, sub] = headline(b)
  const o = b.offer || {}
  const cancelled = b.cancellation && b.cancellation.status !== 'withdrawn'
  const deadline = b.ticketingDeadline || o.lastTicketingDate
  const pendingStep = a?.steps?.find((s) => s.status === 'pending')

  const copy = () => {
    navigator.clipboard?.writeText(b.reference)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Breadcrumb" className="text-xs text-muted">
        <Link to="/bookings" className="hover:text-primary">
          Bookings
        </Link>{' '}
        / <span className="text-primary">{b.reference}</span>
      </nav>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-balance text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
          <p className="text-sm text-muted">{sub}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/bookings" className="inline-flex h-10 items-center gap-2 rounded-lg border border-primary/40 bg-card px-4 text-sm font-semibold text-primary hover:bg-primary-soft">
            <ArrowLeft className="size-4" aria-hidden /> Back to Bookings
          </Link>
          <Button variant="subtle" icon={Printer} onClick={() => window.print()}>
            View / Print Itinerary
          </Button>
        </div>
      </div>

      <Card className="grid grid-cols-2 gap-4 p-5 lg:grid-cols-6">
        <div className="col-span-2 flex flex-col gap-1">
          <span className="text-xs text-muted">Request / Booking Reference</span>
          <span className="flex items-center gap-2 text-lg font-bold text-ink">
            {b.reference}
            <button type="button" onClick={copy} aria-label="Copy reference" className="text-muted hover:text-primary">
              <Copy className="size-4" />
            </button>
            {copied && <span className="text-xs font-normal text-success">Copied</span>}
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted">Booking Status</span>
          <BookingStatusBadge status={b.status} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted">Policy</span>
          <PolicyBadge status={b.policyStatus} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted">Supplier PNR / Ref</span>
          <span className="text-sm font-semibold text-ink">{b.pnr || b.providerRef || 'Not issued yet'}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted">Submitted On</span>
          <span className="text-sm font-semibold text-ink">{fmtDateTime(b.createdAt)}</span>
          <span className="text-xs text-muted">by {b.bookedByName}</span>
        </div>
        {cancelled && (
          <>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">Cancellation Status</span>
              <BookingStatusBadge status={b.cancellation.status} map={CANCEL_STATUS} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">Refund Status</span>
              {b.refund ? <BookingStatusBadge status={b.refund.status} map={REFUND_STATUS} /> : <span className="text-sm text-muted">–</span>}
            </div>
          </>
        )}
      </Card>

      {b.status === 'awaiting_approval' && (
        <Alert tone="warning" title="Your request has been submitted for approval and is NOT a confirmed booking.">
          The booking will be confirmed and tickets issued only after the required approvals and supplier confirmation.
        </Alert>
      )}
      {DONE.includes(b.status) && !cancelled && (
        <div className="flex items-center gap-3 rounded-xl border border-success/30 bg-success-soft p-4">
          <CheckCircle2 className="size-8 shrink-0 text-success" aria-hidden />
          <div>
            <p className="font-semibold text-ink">Booking Confirmed{b.ticketNumber ? ' & Ticket Issued' : ''}</p>
            <p className="text-sm text-muted">Supplier reference {b.providerRef || b.pnr}. All times shown are local airport / property times.</p>
          </div>
        </div>
      )}
      {b.status === 'rejected' && <Alert tone="danger" title="Request rejected">The approver rejected this request. No booking was made with the supplier.</Alert>}
      {b.outcome === 'unknown' && <Alert tone="warning" title="Supplier outcome unknown">The supplier did not return a definitive response. GoAhead operations is reconciling the status; the booking will not be retried blindly.</Alert>}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="1. Itinerary Details" />
            <div className="mt-3 border-t border-line">
              <OfferItinerary offer={{ ...o, vertical: b.type }} />
            </div>
          </Card>

          {a && (
            <Card className="flex flex-col gap-4 pb-5">
              <CardHeader title={`2. Approval Workflow · ${a.reference}`} sub={pendingStep ? `SLA: ${countdown(a.slaDueAt) || '–'} remaining` : undefined} />
              <ol className="flex flex-col gap-3 px-5">
                <li className="flex items-start gap-3 rounded-lg border border-line p-3">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-success text-xs font-bold text-card">1</span>
                  <div className="flex flex-1 flex-col text-sm">
                    <span className="text-xs text-muted">Submitted By</span>
                    <span className="font-semibold text-ink">{b.bookedByName}</span>
                    <span className="text-xs text-muted">{fmtDateTime(a.requestedAt)}</span>
                  </div>
                  <Badge tone="success">Submitted</Badge>
                </li>
                {a.steps.map((s, i) => (
                  <li key={i} className={cn('flex items-start gap-3 rounded-lg border p-3', s.status === 'pending' ? 'border-warning/40 bg-warning-soft/40' : 'border-line')}>
                    <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold', s.status === 'approved' ? 'bg-success text-card' : s.status === 'rejected' ? 'bg-danger text-card' : s.status === 'pending' ? 'bg-primary text-card' : 'bg-line text-muted')}>{i + 2}</span>
                    <div className="flex flex-1 flex-col gap-0.5 text-sm">
                      <span className="text-xs text-muted">{s.role}</span>
                      <span className="font-semibold text-ink">{s.delegateName ? `${s.delegateName} (delegate of ${s.approverName})` : s.approverName}</span>
                      <span className="text-xs text-muted">{s.decidedAt ? `Decided ${fmtDateTime(s.decidedAt)}` : s.status === 'pending' ? 'Awaiting decision' : 'Will be notified after the previous approver'}</span>
                      {s.comment && <span className="mt-1 rounded bg-surface px-2 py-1 text-xs text-ink">{s.comment}</span>}
                    </div>
                    <Badge tone={s.status === 'approved' ? 'success' : s.status === 'rejected' ? 'danger' : s.status === 'pending' ? 'warning' : 'neutral'}>{s.status === 'waiting' ? 'Upcoming' : s.status}</Badge>
                  </li>
                ))}
              </ol>
              {a.exceptions?.length > 0 && (
                <div className="mx-5 flex flex-col gap-1 rounded-lg border border-danger/30 bg-danger-soft p-3 text-xs text-ink">
                  <span className="font-semibold text-danger">Policy exceptions</span>
                  {a.exceptions.map((e, i) => (
                    <span key={i}>
                      {e.rule || e.label}: {e.message || `${e.requested ?? ''} vs allowed ${e.allowed ?? ''}`}
                    </span>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-base font-semibold text-ink">3. Booking & Fulfilment Status Tracker</h2>
            <Tracker steps={trackerSteps(b, a)} />
            <p className="text-xs text-muted">These statuses are independent and update at each step of the booking lifecycle.</p>
          </Card>

          {b.passengerDetails && (
            <Card className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
              <h2 className="col-span-2 text-base font-semibold text-ink sm:col-span-4">4. Passenger Details</h2>
              {[
                ['Name', `${b.passengerDetails.title} ${b.passengerDetails.firstName} ${b.passengerDetails.lastName}`],
                ['Type', b.passengerDetails.type],
                ['Nationality', b.passengerDetails.nationality],
                ['Document', b.passengerDetails.document ? `${b.passengerDetails.document.type} ${b.passengerDetails.document.numberMasked}` : '–'],
                ['Expiry', b.passengerDetails.document?.expiryDate],
                ['Email', b.passengerDetails.email],
                ['Mobile', b.passengerDetails.phone],
                ['Frequent flyer', b.passengerDetails.frequentFlyer || '–'],
                ['Meal / Seat', `${b.passengerDetails.meal || '–'} / ${b.passengerDetails.seat || '–'}`],
                ['Emergency contact', b.emergencyContact ? `${b.emergencyContact.name} (${b.emergencyContact.relationship})` : '–'],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col">
                  <span className="text-xs text-muted">{k}</span>
                  <span className="truncate text-sm font-medium capitalize text-ink">{v || '–'}</span>
                </div>
              ))}
            </Card>
          )}

          <Card className="grid gap-5 p-5 sm:grid-cols-2">
            <PriceBreakdown pricing={o.pricing || { total: b.amount, currency: b.currency }} title="5. Fare & Payment Summary" />
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-ink">Fare Rules Snapshot</h3>
              {fareRules({ ...o, vertical: b.type }).map(([k, v]) => (
                <div key={k} className="text-xs">
                  <p className="font-semibold text-ink">{k}</p>
                  <p className="text-muted">{v.join(' · ')}</p>
                </div>
              ))}
            </div>
          </Card>

          {cancelled && <RefundSection booking={b} />}

          <Card className="flex flex-col gap-3 pb-5">
            <CardHeader title="Activity / Audit History" />
            <ol className="flex flex-col px-5">
              {[...(b.events || [])].reverse().map((e, i) => (
                <li key={i} className="flex gap-3 border-l-2 border-line pb-4 pl-4 last:pb-0">
                  <div className="flex flex-1 flex-col gap-0.5">
                    <span className="text-sm font-medium text-ink">{e.message}</span>
                    <span className="text-xs text-muted">
                      {fmtDateTime(e.at || e.createdAt)} · {e.actor || 'System'}
                    </span>
                  </div>
                </li>
              ))}
              {!b.events?.length && <li className="text-sm text-muted">No activity yet.</li>}
            </ol>
          </Card>
        </div>

        <aside className="flex flex-col gap-4">
          <SummaryAside
            offer={{ ...o, pricing: undefined }}
            traveller={b.traveller}
            extra={
              <dl className="flex flex-col gap-1.5 border-t border-line pt-3 text-sm">
                {[
                  ['Department', b.traveller?.department],
                  ['Cost Centre', b.costCentre?.code],
                  ['Project', b.project?.code || '–'],
                  ['Purpose', b.purpose],
                  ['Policy', policy ? `${policy.name} v${policy.version || 1}` : '–'],
                  ['Amount', money(b.amount, b.currency)],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt className="text-muted">{k}</dt>
                    <dd className="text-right font-medium text-ink">{v || '–'}</dd>
                  </div>
                ))}
              </dl>
            }
          />
          {deadline && !cancelled && !DONE.includes(b.status) && (
            <Card className="flex flex-col gap-1 border-warning/40 bg-warning-soft/40 p-4">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-warning">
                <Hourglass className="size-4" aria-hidden /> Ticketing Deadline
              </span>
              <span className="text-2xl font-bold text-warning">{countdown(deadline)}</span>
              <span className="text-xs text-muted">Fare may change after the deadline.</span>
            </Card>
          )}
          {actions.canWithdraw && <WithdrawPanel id={b.id} onDone={mutate} />}
          {actions.canAmend && <AmendPanel booking={b} onDone={mutate} />}
          {actions.canCancel && <CancelPanel booking={b} estimate={refundEstimate} onDone={mutate} />}
          {b.cancellation?.status === 'supplier_pending' && <CancelPanel booking={b} estimate={refundEstimate} onDone={mutate} withdrawOnly />}
          {b.amendments?.length > 0 && (
            <Card className="flex flex-col gap-2 p-4">
              <h2 className="text-sm font-semibold text-ink">Amendment requests</h2>
              {b.amendments.map((m) => (
                <div key={m.reference} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-ink">
                    {m.reference} · {m.changeType.replace('_', ' ')}
                  </span>
                  <Badge tone={m.status === 'completed' ? 'success' : m.status === 'rejected' ? 'danger' : 'warning'}>{m.status}</Badge>
                </div>
              ))}
            </Card>
          )}
          <Alert tone="info" title="Need assistance?">
            Our travel support team is available 24x7 at +91 22 1234 5678 or support@goahead.in.
          </Alert>
          {['rejected', 'cancelled'].includes(b.status) && !cancelled && (
            <div className="flex items-center gap-2 text-sm text-muted">
              <XCircle className="size-4 text-danger" aria-hidden /> No further actions are available.
            </div>
          )}
          {b.status === 'booking_pending' && (
            <div className="flex items-center gap-2 text-sm text-warning">
              <AlertTriangle className="size-4" aria-hidden /> Waiting for supplier confirmation.
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

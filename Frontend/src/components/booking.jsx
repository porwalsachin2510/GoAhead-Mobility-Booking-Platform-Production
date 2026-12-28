import { Building2, Car, Check, Plane, ShieldCheck, ShieldAlert } from 'lucide-react'
import { Badge, Card, cn } from './ui'
import { BOOKING_STATUS, CABINS, fmtDay, fmtDuration, fmtTime, money, airportName } from '../lib/booking'

export const SERVICE_ICON = { flight: Plane, hotel: Building2, ground: Car }

export function BookingStatusBadge({ status, map = BOOKING_STATUS }) {
  const [label, tone] = map[status] || [String(status || '–').replace(/_/g, ' '), 'neutral']
  return <Badge tone={tone}>{label}</Badge>
}

export function PolicyBadge({ status }) {
  if (!status) return null
  const ok = status === 'within_policy' || status === 'in_policy'
  return <Badge tone={ok ? 'success' : 'danger'}>{ok ? 'Within Policy' : 'Out of Policy'}</Badge>
}

export function Stepper({ steps, current }) {
  return (
    <Card className="overflow-x-auto">
      <ol className="flex min-w-max items-center gap-2 p-4">
        {steps.map((s, i) => {
          const done = i < current
          const active = i === current
          return (
            <li key={s} className="flex items-center gap-2">
              <span
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                  done && 'bg-success text-card',
                  active && 'bg-primary text-card',
                  !done && !active && 'border border-line text-muted',
                )}
                aria-hidden
              >
                {done ? <Check className="size-4" /> : i + 1}
              </span>
              <span className="flex flex-col">
                <span className={cn('text-sm font-semibold', active ? 'text-primary' : 'text-ink')}>{s}</span>
                <span className="text-xs text-muted">{done ? 'Completed' : active ? 'In progress' : 'Pending'}</span>
              </span>
              {i < steps.length - 1 && <span className="mx-3 h-px w-8 bg-line" aria-hidden />}
            </li>
          )
        })}
      </ol>
    </Card>
  )
}

export function FlightLeg({ leg, label }) {
  if (!leg) return null
  const first = leg.segments?.[0] || {}
  const last = leg.segments?.at(-1) || first
  return (
    <div className="flex flex-col gap-3 border-b border-line p-4 last:border-0 sm:flex-row sm:items-center">
      <div className="flex w-40 shrink-0 flex-col gap-1">
        {label && <span className="w-fit rounded bg-primary-soft px-2 py-0.5 text-xs font-bold text-primary">{label}</span>}
        <span className="text-sm font-semibold text-ink">{first.carrierName || first.carrier}</span>
        <span className="text-xs text-muted">
          {first.flightNumber} {first.aircraft ? `· ${first.aircraft}` : ''}
        </span>
      </div>
      <div className="flex flex-1 items-center gap-3">
        <div className="flex flex-col">
          <span className="text-xs font-semibold text-muted">{first.from}</span>
          <span className="text-2xl font-bold text-ink">{fmtTime(first.departAt)}</span>
          <span className="text-xs text-muted">{fmtDay(first.departAt)}</span>
          <span className="text-xs text-muted">{airportName(first.from)}</span>
        </div>
        <div className="flex flex-1 flex-col items-center gap-1 px-2 text-xs text-muted">
          <span>{fmtDuration(leg.durationMin)}</span>
          <span className="h-px w-full bg-line" aria-hidden />
          <span className={leg.stops ? 'text-warning' : 'text-success'}>{leg.stops ? `${leg.stops} stop` : 'Non-stop'}</span>
        </div>
        <div className="flex flex-col items-end text-right">
          <span className="text-xs font-semibold text-muted">{last.to}</span>
          <span className="text-2xl font-bold text-ink">{fmtTime(last.arriveAt)}</span>
          <span className="text-xs text-muted">{fmtDay(last.arriveAt)}</span>
          <span className="text-xs text-muted">{airportName(last.to)}</span>
        </div>
      </div>
    </div>
  )
}

export function OfferItinerary({ offer }) {
  if (!offer) return null
  if (offer.itineraries) return offer.itineraries.map((leg, i) => <FlightLeg key={i} leg={leg} label={offer.itineraries.length > 1 ? (i ? 'RETURN' : 'OUTBOUND') : 'OUTBOUND'} />)
  if (offer.hotelName)
    return (
      <div className="flex flex-col gap-1 p-4">
        <span className="text-base font-semibold text-ink">{offer.hotelName}</span>
        <span className="text-sm text-muted">
          {offer.roomType} · {offer.boardType} · {offer.stars ? `${offer.stars}-star` : ''} {offer.zone ? `· ${offer.zone}` : ''}
        </span>
        {offer.nights && <span className="text-sm text-muted">{offer.nights} night(s)</span>}
      </div>
    )
  return (
    <div className="flex flex-col gap-1 p-4">
      <span className="text-base font-semibold text-ink">{offer.vehicleClass}</span>
      <span className="text-sm text-muted">
        {offer.seats} seats · {offer.bags} bags · {offer.distanceKm} km · {offer.dispatchType}
      </span>
    </div>
  )
}

export function PriceBreakdown({ pricing, title = 'Price Breakdown' }) {
  if (!pricing) return null
  const c = pricing.currency || 'INR'
  const rows = [
    ['Supplier Base Fare', pricing.supplierCost],
    ['Taxes & Charges', pricing.tax],
    ['GoAhead Service Fee', (pricing.serviceFee || 0) + (pricing.markup || 0)],
    ['Corporate Discount', 0],
  ]
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <dl className="flex flex-col gap-1.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-muted">{k}</dt>
            <dd className={cn('font-medium', k === 'Corporate Discount' ? 'text-warning' : 'text-ink')}>{k === 'Corporate Discount' ? `- ${money(v, c)}` : money(v, c)}</dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center justify-between border-t border-line pt-2">
        <span className="text-sm font-semibold text-ink">Total Corporate Payable</span>
        <span className="text-xl font-bold text-primary">{money(pricing.total, c)}</span>
      </div>
    </div>
  )
}

export function PolicyCard({ policyStatus, policy, offer }) {
  const ok = policyStatus === 'within_policy' || policyStatus === 'in_policy'
  const Icon = ok ? ShieldCheck : ShieldAlert
  return (
    <div className={cn('flex items-start gap-3 rounded-lg border p-3', ok ? 'border-success/30 bg-success-soft' : 'border-danger/30 bg-danger-soft')}>
      <Icon className={cn('mt-0.5 size-5 shrink-0', ok ? 'text-success' : 'text-danger')} aria-hidden />
      <div className="flex flex-col gap-0.5 text-sm">
        <span className={cn('font-semibold', ok ? 'text-success' : 'text-danger')}>{ok ? 'Policy Compliant' : 'Out of Policy'}</span>
        <span className="text-xs leading-relaxed text-ink">
          {ok ? 'This option is within your corporate travel policy.' : 'This option breaches the travel policy and will be routed for approval before booking.'}
          {policy?.name ? ` Policy: ${policy.name}${policy.version ? ` v${policy.version}` : ''}.` : ''}
          {offer?.cabin ? ` Cabin: ${CABINS[offer.cabin] || offer.cabin}.` : ''}
        </span>
      </div>
    </div>
  )
}

export function SummaryAside({ offer, traveller, extra, children }) {
  return (
    <Card className="flex flex-col gap-4 p-4">
      <h2 className="text-base font-semibold text-ink">Booking Summary</h2>
      {offer?.itineraries?.map((leg, i) => {
        const s = leg.segments?.[0] || {}
        const l = leg.segments?.at(-1) || s
        return (
          <div key={i} className="flex flex-col gap-0.5 text-sm">
            <span className="text-xs font-bold text-primary">{i ? 'RETURN' : 'OUTBOUND'}</span>
            <span className="font-semibold text-ink">
              {s.from} → {l.to}
            </span>
            <span className="text-xs text-muted">
              {fmtDay(s.departAt)} · {fmtTime(s.departAt)} - {fmtTime(l.arriveAt)} · {s.flightNumber}
            </span>
          </div>
        )
      })}
      {offer && !offer.itineraries && <span className="text-sm font-semibold text-ink">{offer.hotelName || offer.vehicleClass}</span>}
      {traveller && (
        <div className="flex flex-col gap-0.5 border-t border-line pt-3 text-sm">
          <span className="text-xs text-muted">Traveller</span>
          <span className="font-semibold text-ink">{traveller.name}</span>
          <span className="text-xs text-muted">
            {traveller.code} {traveller.designation ? `· ${traveller.designation}` : ''}
          </span>
        </div>
      )}
      {extra}
      {offer?.pricing && (
        <div className="border-t border-line pt-3">
          <PriceBreakdown pricing={offer.pricing} title="Fare Summary" />
        </div>
      )}
      {children}
    </Card>
  )
}

export function Tracker({ steps }) {
  return (
    <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {steps.map((s) => (
        <li key={s.label} className="flex flex-col items-center gap-1.5 text-center">
          <span
            className={cn(
              'flex size-8 items-center justify-center rounded-full border-2 text-xs font-bold',
              s.state === 'done' && 'border-success bg-success text-card',
              s.state === 'current' && 'border-warning bg-warning-soft text-warning',
              s.state === 'failed' && 'border-danger bg-danger-soft text-danger',
              (!s.state || s.state === 'todo') && 'border-line text-muted',
            )}
            aria-hidden
          >
            {s.state === 'done' ? <Check className="size-4" /> : s.n}
          </span>
          <span className="text-xs font-semibold text-ink">{s.label}</span>
          <span className="text-xs text-muted">{s.sub || (s.state === 'done' ? 'Completed' : s.state === 'current' ? 'In progress' : 'Pending')}</span>
        </li>
      ))}
    </ol>
  )
}

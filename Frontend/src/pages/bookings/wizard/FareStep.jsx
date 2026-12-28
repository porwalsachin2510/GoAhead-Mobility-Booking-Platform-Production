import { useState } from 'react'
import { api } from '../../../lib/api'
import { CABINS, countdown, money } from '../../../lib/booking'
import { fmtDateTime } from '../../../lib/format'
import { Alert, Badge, Button, Card, CardHeader, Tabs } from '../../../components/ui'
import { apiErrorMessage } from '../../../components/governance'
import { OfferItinerary, PolicyCard, PriceBreakdown, SummaryAside } from '../../../components/booking'

export function fareRules(o) {
  const t = o?.pricing?.total || 0
  if (o?.vertical === 'hotel' || o?.hotelName)
    return [
      ['Cancellation', o.refundable ? [`Free cancellation until ${fmtDateTime(o.cancelDeadline)}`, 'After deadline: first night charged'] : ['Non-refundable rate', '100% charged on cancellation']],
      ['Changes', ['Date / room changes subject to availability and rate difference']],
      ['No-show', ['Full stay charged']],
    ]
  if (o?.vehicleClass)
    return [
      ['Cancellation', ['Free up to 2 hours before pickup', 'Less than 2 hours: 50% charged']],
      ['Changes', ['Pickup time / location change allowed up to 2 hours before pickup']],
      ['No-show', ['100% charged after 30 minutes wait']],
    ]
  return [
    ['Cancellation', o?.refundable ? [`More than 24 hours: ${money(t * 0.1)} per pax`, `Less than 24 hours: ${money(t * 0.25)} per pax`] : ['Non-refundable fare', 'Only part of airport taxes refundable']],
    ['Rescheduling / Change', [`Date change: ${money(o?.changeFee ? o.changeFee * 10 : 0)} per pax`, 'Plus fare difference at time of change']],
    ['No-Show Penalty', ['Domestic: 100% charges', 'Refund not allowed']],
    ['Other Conditions', ['Name change not allowed', 'Partial cancellation not allowed']],
  ]
}

export default function FareStep({ w, update, ctx, next, back }) {
  const o = w.offer
  const [tab, setTab] = useState('fare')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [change, setChange] = useState(null)
  const isFlight = w.service === 'flight'

  async function proceed() {
    setBusy(true)
    setErr('')
    try {
      const r = await api(`/bookings/offers/${o.id}/revalidate`, { method: 'POST' })
      update({ offer: { ...o, ...r.offer } })
      if (r.priceChanged && !change) {
        setChange(r)
        return
      }
      next()
    } catch (e) {
      setErr(apiErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title="Selected Itinerary" action={<Badge tone="success">{o.itineraries?.length > 1 ? 'Round Trip' : isFlight ? 'One-way' : o.hotelName ? 'Hotel' : 'Transfer'}</Badge>} />
          <div className="mt-3 border-t border-line">
            <OfferItinerary offer={o} />
          </div>
        </Card>

        <Card className="pb-5">
          <Tabs
            className="px-3"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'fare', label: 'Fare & Pricing' },
              { value: 'rules', label: 'Fare Rules' },
              ...(isFlight ? [{ value: 'baggage', label: 'Baggage' }, { value: 'extras', label: 'Seats & Extras' }] : []),
            ]}
          />
          <div className="flex flex-col gap-4 p-5">
            {tab === 'fare' && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-ink">Selected fare</span>
                  {o.fareBrand && <Badge tone="info">{`${CABINS[o.cabin] || ''} ${o.fareBrand}`}</Badge>}
                  <Badge tone={o.refundable ? 'success' : 'danger'}>{o.refundable ? 'Refundable' : 'Non-refundable'}</Badge>
                </div>
                <PriceBreakdown pricing={o.pricing} title="Fare Breakdown" />
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-line p-3">
                    <p className="text-xs text-muted">Fare type</p>
                    <p className={o.refundable ? 'text-sm font-semibold text-success' : 'text-sm font-semibold text-danger'}>{o.refundable ? 'Refundable' : 'Non-refundable'}</p>
                  </div>
                  <div className="rounded-lg border border-line p-3">
                    <p className="text-xs text-muted">{isFlight ? 'Ticketing deadline' : 'Offer valid until'}</p>
                    <p className="text-sm font-semibold text-ink">{countdown(o.lastTicketingDate || o.expiresAt)} remaining</p>
                  </div>
                  <div className="rounded-lg border border-line p-3">
                    <p className="text-xs text-muted">Availability</p>
                    <p className="text-sm font-semibold text-success">{o.seatsLeft ? `${o.seatsLeft} seats available` : 'Available'}</p>
                  </div>
                </div>
              </>
            )}
            {tab === 'rules' && (
              <div className="grid gap-3 sm:grid-cols-2">
                {fareRules(o).map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-line p-3">
                    <p className="text-sm font-semibold text-ink">{k}</p>
                    <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4 text-xs leading-relaxed text-muted">
                      {v.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                ))}
                <p className="text-xs text-warning sm:col-span-2">Fare rules are set by the airline / supplier and may change. Please review carefully before proceeding.</p>
              </div>
            )}
            {tab === 'baggage' && (
              <table className="text-sm">
                <tbody>
                  <tr className="border-b border-line">
                    <td className="py-2 text-ink">Checked baggage</td>
                    <td className="py-2 font-semibold text-ink">{o.baggage}</td>
                    <td className="py-2 text-success">Included</td>
                  </tr>
                  <tr>
                    <td className="py-2 text-ink">Cabin baggage</td>
                    <td className="py-2 font-semibold text-ink">7 kg</td>
                    <td className="py-2 text-success">Included</td>
                  </tr>
                </tbody>
              </table>
            )}
            {tab === 'extras' && <p className="text-sm text-muted">Seat, meal and special assistance preferences are captured on the passenger step and sent to the supplier as requests, subject to supplier API support.</p>}
          </div>
        </Card>

        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <div className="flex flex-col gap-3">
            <h2 className="text-base font-semibold text-ink">Policy & Approval</h2>
            <PolicyCard policyStatus={o.policyStatus} policy={ctx?.policy} offer={o} />
            <p className="text-xs text-muted">
              {o.policyStatus === 'out_of_policy' ? 'Approval required: the request will follow the configured approval hierarchy.' : 'If the amount is above the approval threshold the request will still be routed for approval.'}
            </p>
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <h2 className="text-base font-semibold text-ink">Corporate Allocation</h2>
            {[
              ['Department', ctx?.traveller?.department],
              ['Cost Centre', ctx?.costCentres?.find((c) => c.id === w.costCentre)?.code || ctx?.traveller?.costCentre?.code],
              ['Project Code', ctx?.projects?.find((p) => p.id === w.project)?.code || '–'],
              ['Purpose', w.purpose],
              ['Trip Owner', ctx?.traveller?.name],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <span className="text-muted">{k}</span>
                <span className="font-medium text-ink">{v || '–'}</span>
              </div>
            ))}
          </div>
        </Card>

        {change && (
          <Alert tone="warning" title="Price changed at revalidation">
            The supplier price changed from {money(change.previousTotal)} to {money(change.newTotal)} ({change.difference > 0 ? '+' : ''}
            {money(change.difference)}). Continue to accept the new fare.
          </Alert>
        )}
        {err && <Alert tone="danger" title="Could not revalidate this fare">{err}</Alert>}
        <div className="flex flex-wrap justify-between gap-3">
          <Button variant="subtle" onClick={back}>
            Back to Results
          </Button>
          <Button onClick={proceed} loading={busy}>
            {change ? 'Accept new fare & continue' : isFlight ? 'Continue to Passenger Details' : 'Continue to Review'}
          </Button>
        </div>
      </div>
      <aside className="flex flex-col gap-4">
        <SummaryAside offer={o} traveller={ctx?.traveller} />
        <Alert tone="warning" title="Important notice">
          Fares and availability are real-time. The final fare is revalidated before booking. No seats are held until the booking is confirmed.
        </Alert>
      </aside>
    </div>
  )
}

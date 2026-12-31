import { useMemo, useState } from 'react'
import { Luggage, Pencil } from 'lucide-react'
import { CABINS, airportName, fmtDuration, fmtTime, money, offerTitle } from '../../../lib/booking'
import { Badge, Button, Card, Checkbox, Empty, Field, Select } from '../../../components/ui'
import { PolicyBadge } from '../../../components/booking'

export default function ResultsStep({ w, update, next, back }) {
  const offers = w.search?.offers || []
  const c = w.criteria || {}
  const [sort, setSort] = useState('recommended')
  const [f, setF] = useState({ nonStop: false, refundable: false, inPolicy: false, carrier: '' })
  const carriers = useMemo(() => [...new Set(offers.map((o) => o.carrier).filter(Boolean))], [offers])

  const list = useMemo(() => {
    let l = offers.filter((o) => (!f.nonStop || !o.itineraries?.some((i) => i.stops)) && (!f.refundable || o.refundable) && (!f.inPolicy || o.policyStatus !== 'out_of_policy') && (!f.carrier || o.carrier === f.carrier))
    if (sort === 'price') l = [...l].sort((a, b) => a.pricing.total - b.pricing.total)
    if (sort === 'duration') l = [...l].sort((a, b) => (a.itineraries?.[0]?.durationMin || 0) - (b.itineraries?.[0]?.durationMin || 0))
    if (sort === 'departure') l = [...l].sort((a, b) => new Date(a.itineraries?.[0]?.segments?.[0]?.departAt) - new Date(b.itineraries?.[0]?.segments?.[0]?.departAt))
    if (sort === 'recommended') l = [...l].sort((a, b) => (a.policyStatus === 'out_of_policy') - (b.policyStatus === 'out_of_policy') || a.pricing.total - b.pricing.total)
    return l
  }, [offers, f, sort])

  const summary =
    w.service === 'flight'
      ? `${c.origin} → ${c.destination} · ${c.tripType === 'round' ? 'Round trip' : 'One-way'} · ${c.departDate}${c.tripType === 'round' ? ` - ${c.returnDate}` : ''} · ${c.adults} adult · ${CABINS[c.cabin]}`
      : w.service === 'hotel'
        ? `${airportName(c.cityCode)} · ${c.checkIn} to ${c.checkOut} · ${c.rooms} room · ${c.adults} guest`
        : `${c.pickup} → ${c.dropoff} · ${c.date} ${c.time} · ${c.passengers} pax`

  const choose = (o) => {
    update({ offer: o })
    next()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 lg:col-span-2">
        <p className="text-sm font-semibold text-ink">{summary}</p>
        <Button variant="outline" size="sm" icon={Pencil} onClick={back}>
          Edit Search
        </Button>
      </Card>

      <Card className="flex h-fit flex-col gap-4 p-4">
        <h2 className="text-sm font-semibold text-ink">Filters</h2>
        {w.service === 'flight' && <Checkbox label="Non-stop only" checked={f.nonStop} onChange={(e) => setF((s) => ({ ...s, nonStop: e.target.checked }))} />}
        <Checkbox label="Refundable only" checked={f.refundable} onChange={(e) => setF((s) => ({ ...s, refundable: e.target.checked }))} />
        <Checkbox label="Within policy only" checked={f.inPolicy} onChange={(e) => setF((s) => ({ ...s, inPolicy: e.target.checked }))} />
        {carriers.length > 0 && (
          <Field label="Airline" htmlFor="rc">
            <Select id="rc" value={f.carrier} onChange={(e) => setF((s) => ({ ...s, carrier: e.target.value }))}>
              <option value="">All airlines</option>
              {carriers.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
          </Field>
        )}
        <Button variant="subtle" size="sm" onClick={() => setF({ nonStop: false, refundable: false, inPolicy: false, carrier: '' })}>
          Clear all
        </Button>
      </Card>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            <span className="font-semibold text-ink">{list.length}</span> options found · fares include taxes & GoAhead service fee
          </p>
          <label className="flex items-center gap-2 text-sm text-muted">
            Sort by
            <Select value={sort} onChange={(e) => setSort(e.target.value)} className="w-44">
              <option value="recommended">Recommended</option>
              <option value="price">Lowest price</option>
              {w.service === 'flight' && <option value="duration">Shortest duration</option>}
              {w.service === 'flight' && <option value="departure">Earliest departure</option>}
            </Select>
          </label>
        </div>
        {!list.length && <Empty title="No options match these filters" message="Clear filters or modify the search." />}
        {list.map((o) => (
          <Card key={o.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <div className="flex flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-ink">{offerTitle(o)}</span>
                {o.fareBrand && <Badge tone="info">{o.fareBrand}</Badge>}
                {o.stars && <Badge tone="warning">{o.stars}-star</Badge>}
                <PolicyBadge status={o.policyStatus} />
              </div>
              {o.itineraries?.map((leg, i) => {
                const s = leg.segments[0]
                const l = leg.segments.at(-1)
                return (
                  <div key={i} className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="w-16 text-xs font-bold text-primary">{i ? 'RETURN' : 'OUTBOUND'}</span>
                    <span className="font-semibold text-ink">
                      {fmtTime(s.departAt)} {s.from}
                    </span>
                    <span className="text-xs text-muted">
                      {fmtDuration(leg.durationMin)} · {leg.stops ? `${leg.stops} stop` : 'Non-stop'}
                    </span>
                    <span className="font-semibold text-ink">
                      {fmtTime(l.arriveAt)} {l.to}
                    </span>
                  </div>
                )
              })}
              {!o.itineraries && (
                <span className="text-xs text-muted">
                  {o.roomType || `${o.seats} seats · ${o.bags} bags`} {o.boardType ? `· ${o.boardType}` : ''} {o.zone ? `· ${o.zone}` : ''} {o.etaMin ? `· ETA ${o.etaMin} min` : ''}
                </span>
              )}
              <div className="flex flex-wrap gap-3 text-xs text-muted">
                {o.baggage && (
                  <span className="flex items-center gap-1">
                    <Luggage className="size-3.5" aria-hidden /> {o.baggage}
                  </span>
                )}
                <span className={o.refundable ? 'text-success' : 'text-danger'}>{o.refundable ? 'Refundable' : 'Non-refundable'}</span>
                {o.seatsLeft && <span>{o.seatsLeft} seats left</span>}
              </div>
            </div>
            <div className="flex items-center gap-4 sm:flex-col sm:items-end">
              <div className="flex flex-col sm:items-end">
                <span className="text-xl font-bold text-ink">{money(o.pricing.total, o.pricing.currency)}</span>
                <span className="text-xs text-muted">{w.service === 'hotel' ? `${o.nights || 1} night(s) total` : 'total payable'}</span>
              </div>
              <Button size="sm" onClick={() => choose(o)}>
                Select
              </Button>
            </div>
          </Card>
        ))}
        <div className="flex justify-start">
          <Button variant="subtle" onClick={back}>
            Back to Trip Details
          </Button>
        </div>
      </div>
    </div>
  )
}

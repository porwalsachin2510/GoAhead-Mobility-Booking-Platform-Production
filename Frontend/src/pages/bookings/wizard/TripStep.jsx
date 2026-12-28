import { useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { api } from '../../../lib/api'
import { AIRPORTS, CABINS, GROUND_TYPES, isDomestic, isoDate } from '../../../lib/booking'
import { Alert, Button, Card, CardHeader, Checkbox, Field, Input, Select, Textarea, cn } from '../../../components/ui'
import { apiErrorMessage } from '../../../components/governance'

const plus = (days) => isoDate(Date.now() + days * 86400000)
const DEFAULTS = {
  flight: { tripType: 'round', origin: 'DEL', destination: 'BOM', departDate: plus(14), returnDate: plus(17), adults: 1, children: 0, infants: 0, cabin: 'economy', nonStop: false },
  hotel: { cityCode: 'BOM', checkIn: plus(14), checkOut: plus(16), rooms: 1, adults: 1, children: 0 },
  ground: { serviceType: 'airport_transfer', pickup: 'Indira Gandhi Intl. Airport, Delhi', dropoff: 'Connaught Place, New Delhi', date: plus(14), time: '09:00', passengers: 1, bags: 1, vehicleClass: 'Sedan' },
}

function AirportSelect({ id, value, onChange }) {
  return (
    <Select id={id} value={value} onChange={onChange}>
      {AIRPORTS.map(([c, n]) => (
        <option key={c} value={c}>
          {c} - {n}
        </option>
      ))}
    </Select>
  )
}

export default function TripStep({ w, update, next, back }) {
  const [c, setC] = useState(w.criteria || DEFAULTS[w.service])
  const [err, setErr] = useState('')
  const [fields, setFields] = useState({})
  const [busy, setBusy] = useState(false)
  const set = (k, num) => (e) => setC((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : num ? Number(e.target.value) : e.target.value }))

  async function search() {
    setBusy(true)
    setErr('')
    setFields({})
    try {
      let body = c
      if (w.service === 'flight') {
        body = { ...c, returnDate: c.tripType === 'round' ? c.returnDate : '', international: !(isDomestic(c.origin) && isDomestic(c.destination)) }
        delete body.tripType
      }
      const res = await api(`/bookings/search/${w.service}`, { method: 'POST', body })
      update({ criteria: c, search: res, offer: undefined, notes: w.notes ?? '' })
      next()
    } catch (e) {
      setErr(apiErrorMessage(e))
      setFields(e.fields || {})
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {w.service === 'flight' && (
        <Card className="flex flex-col gap-5 pb-5">
          <CardHeader title="1. Journey Details" />
          <div className="flex gap-2 px-5" role="radiogroup" aria-label="Journey type">
            {[
              ['oneway', 'One-way'],
              ['round', 'Round-trip'],
            ].map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={c.tripType === v} onClick={() => setC((s) => ({ ...s, tripType: v }))} className={cn('rounded-lg border px-4 py-2 text-sm font-semibold', c.tripType === v ? 'border-primary bg-primary-soft text-primary' : 'border-line text-ink')}>
                {l}
              </button>
            ))}
          </div>
          <div className="grid gap-4 px-5 sm:grid-cols-[1fr_auto_1fr]">
            <Field label="From (Origin)" required htmlFor="fo" error={fields.origin}>
              <AirportSelect id="fo" value={c.origin} onChange={set('origin')} />
            </Field>
            <button type="button" aria-label="Swap origin and destination" onClick={() => setC((s) => ({ ...s, origin: s.destination, destination: s.origin }))} className="mt-6 flex size-10 items-center justify-center self-start rounded-lg border border-line text-primary hover:bg-surface">
              <ArrowLeftRight className="size-4" />
            </button>
            <Field label="To (Destination)" required htmlFor="fd" error={fields.destination}>
              <AirportSelect id="fd" value={c.destination} onChange={set('destination')} />
            </Field>
          </div>
          <div className="grid gap-4 px-5 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Departure Date" required htmlFor="fdd" error={fields.departDate}>
              <Input id="fdd" type="date" min={plus(0)} value={c.departDate} onChange={set('departDate')} />
            </Field>
            {c.tripType === 'round' && (
              <Field label="Return Date" required htmlFor="frd" error={fields.returnDate}>
                <Input id="frd" type="date" min={c.departDate} value={c.returnDate} onChange={set('returnDate')} />
              </Field>
            )}
            <Field label="Cabin Class" required htmlFor="fc">
              <Select id="fc" value={c.cabin} onChange={set('cabin')}>
                {Object.entries(CABINS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 px-5 sm:grid-cols-4">
            <Field label="Adults (12+ yrs)" htmlFor="fa">
              <Select id="fa" value={c.adults} onChange={set('adults', true)}>
                {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
              </Select>
            </Field>
            <Field label="Children (2-11 yrs)" htmlFor="fch">
              <Select id="fch" value={c.children} onChange={set('children', true)}>
                {[0, 1, 2, 3].map((n) => <option key={n}>{n}</option>)}
              </Select>
            </Field>
            <Field label="Infants (below 2)" htmlFor="fin">
              <Select id="fin" value={c.infants} onChange={set('infants', true)}>
                {[0, 1, 2].map((n) => <option key={n}>{n}</option>)}
              </Select>
            </Field>
            <div className="flex items-end pb-2">
              <Checkbox label="Direct flights only" checked={c.nonStop} onChange={set('nonStop')} />
            </div>
          </div>
        </Card>
      )}

      {w.service === 'hotel' && (
        <Card className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
          <h2 className="text-base font-semibold text-ink sm:col-span-2 lg:col-span-3">1. Stay Details</h2>
          <Field label="Destination / City" required htmlFor="hc" error={fields.cityCode}>
            <AirportSelect id="hc" value={c.cityCode} onChange={set('cityCode')} />
          </Field>
          <Field label="Check-in" required htmlFor="hi" error={fields.checkIn}>
            <Input id="hi" type="date" min={plus(0)} value={c.checkIn} onChange={set('checkIn')} />
          </Field>
          <Field label="Check-out" required htmlFor="ho" error={fields.checkOut}>
            <Input id="ho" type="date" min={c.checkIn} value={c.checkOut} onChange={set('checkOut')} />
          </Field>
          <Field label="Rooms" htmlFor="hr">
            <Select id="hr" value={c.rooms} onChange={set('rooms', true)}>
              {[1, 2, 3].map((n) => <option key={n}>{n}</option>)}
            </Select>
          </Field>
          <Field label="Guests" htmlFor="hg">
            <Select id="hg" value={c.adults} onChange={set('adults', true)}>
              {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
            </Select>
          </Field>
        </Card>
      )}

      {w.service === 'ground' && (
        <Card className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
          <h2 className="text-base font-semibold text-ink sm:col-span-2 lg:col-span-3">1. Transfer Details</h2>
          <Field label="Trip type" htmlFor="gt">
            <Select id="gt" value={c.serviceType} onChange={set('serviceType')}>
              {Object.entries(GROUND_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Pickup location" required htmlFor="gp" error={fields.pickup} className="lg:col-span-2">
            <Input id="gp" value={c.pickup} onChange={set('pickup')} />
          </Field>
          <Field label="Drop location" required htmlFor="gd" error={fields.dropoff} className="sm:col-span-2 lg:col-span-3">
            <Input id="gd" value={c.dropoff} onChange={set('dropoff')} />
          </Field>
          <Field label="Journey date" required htmlFor="gdt" error={fields.date}>
            <Input id="gdt" type="date" min={plus(0)} value={c.date} onChange={set('date')} />
          </Field>
          <Field label="Pickup time" required htmlFor="gtm" error={fields.time}>
            <Input id="gtm" type="time" value={c.time} onChange={set('time')} />
          </Field>
          <Field label="Passengers" htmlFor="gps">
            <Select id="gps" value={c.passengers} onChange={set('passengers', true)}>
              {[1, 2, 3, 4, 5, 6, 7, 10, 12].map((n) => <option key={n}>{n}</option>)}
            </Select>
          </Field>
        </Card>
      )}

      <Card className="flex flex-col gap-2 p-5">
        <Field label="Policy notes to approver (optional)" htmlFor="tn" hint={`${(w.notes || '').length} / 500 characters`}>
          <Textarea id="tn" rows={3} maxLength={500} value={w.notes || ''} onChange={(e) => update({ notes: e.target.value })} placeholder="e.g. Client meeting in Mumbai on 06 May" />
        </Field>
      </Card>

      {err && <Alert tone="danger" title="Search could not run">{err}</Alert>}
      <Alert tone="warning" title="Important notice">
        Displayed inventory, availability and fares are not guaranteed until the supplier search and fare revalidation. Policy and budget checks run before booking confirmation.
      </Alert>
      <div className="flex flex-wrap justify-between gap-3">
        <Button variant="subtle" onClick={back}>
          Back
        </Button>
        <Button onClick={search} loading={busy}>
          {w.service === 'flight' ? 'Continue to Flight Search' : w.service === 'hotel' ? 'Search Hotels' : 'Search Vehicles'}
        </Button>
      </div>
    </div>
  )
}

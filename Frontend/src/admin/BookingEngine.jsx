import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, Plane, RefreshCw, Search } from 'lucide-react'
import { Alert, Button, Card, Field, Input, Select, Tabs, Textarea, cn } from '../components/ui'
import { Assurance, Detail, Kpi, KpiGrid, MiniTable, PageHeader, Panel, Pill, d, dt, label, money, useAdmin, useAdminAction } from './kit'

const fmtTime = (v) => (v ? new Date(v).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '–')
const dur = (m) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '–')
const today = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)

export function OrgPicker({ value, onChange }) {
  const { data } = useAdmin('/organisations', { limit: 100, status: 'active' })
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Booking for organisation">
      <option value="">Select organisation</option>
      {(data?.items || []).map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </Select>
  )
}

function FlightForm({ c, set }) {
  return (
    <>
      <Field label="From (IATA)"><Input value={c.origin} maxLength={3} onChange={(e) => set({ origin: e.target.value.toUpperCase() })} placeholder="SIN" required /></Field>
      <Field label="To (IATA)"><Input value={c.destination} maxLength={3} onChange={(e) => set({ destination: e.target.value.toUpperCase() })} placeholder="DXB" required /></Field>
      <Field label="Depart"><Input type="date" min={today()} value={c.departDate} onChange={(e) => set({ departDate: e.target.value })} required /></Field>
      <Field label="Return (optional)"><Input type="date" min={c.departDate} value={c.returnDate} onChange={(e) => set({ returnDate: e.target.value })} /></Field>
      <Field label="Adults"><Input type="number" min={1} max={9} value={c.adults} onChange={(e) => set({ adults: e.target.value })} /></Field>
      <Field label="Cabin">
        <Select value={c.cabin} onChange={(e) => set({ cabin: e.target.value })}>
          {['economy', 'premium_economy', 'business', 'first'].map((x) => <option key={x} value={x}>{label(x)}</option>)}
        </Select>
      </Field>
    </>
  )
}

function HotelForm({ c, set }) {
  return (
    <>
      <Field label="City (IATA code)"><Input value={c.cityCode} maxLength={3} onChange={(e) => set({ cityCode: e.target.value.toUpperCase() })} placeholder="SIN" required /></Field>
      <Field label="Check-in"><Input type="date" min={today()} value={c.checkIn} onChange={(e) => set({ checkIn: e.target.value })} required /></Field>
      <Field label="Check-out"><Input type="date" min={c.checkIn} value={c.checkOut} onChange={(e) => set({ checkOut: e.target.value })} required /></Field>
      <Field label="Rooms"><Input type="number" min={1} max={5} value={c.rooms} onChange={(e) => set({ rooms: e.target.value })} /></Field>
      <Field label="Adults"><Input type="number" min={1} max={10} value={c.adults} onChange={(e) => set({ adults: e.target.value })} /></Field>
      <Field label="Children"><Input type="number" min={0} max={6} value={c.children} onChange={(e) => set({ children: e.target.value })} /></Field>
    </>
  )
}

function GroundForm({ c, set }) {
  return (
    <>
      <Field label="Pickup address"><Input value={c.pickup} onChange={(e) => set({ pickup: e.target.value })} placeholder="Changi Airport Terminal 3" required /></Field>
      <Field label="Drop-off address"><Input value={c.dropoff} onChange={(e) => set({ dropoff: e.target.value })} placeholder="Marina Bay Sands" required /></Field>
      <Field label="Pickup date & time"><Input type="datetime-local" value={c.pickupAt} onChange={(e) => set({ pickupAt: e.target.value })} required /></Field>
      <Field label="Passengers"><Input type="number" min={1} max={60} value={c.passengers} onChange={(e) => set({ passengers: e.target.value })} /></Field>
      <Field label="Bags"><Input type="number" min={0} max={60} value={c.bags} onChange={(e) => set({ bags: e.target.value })} /></Field>
      <Field label="Flight number (optional)"><Input value={c.flightNumber} maxLength={10} onChange={(e) => set({ flightNumber: e.target.value.toUpperCase() })} placeholder="SQ 328" /></Field>
    </>
  )
}

const GROUND_TABS = [
  { value: 'airport_transfer', label: 'Airport Transfer' },
  { value: 'point_to_point', label: 'Point-to-Point' },
  { value: 'hourly', label: 'Hourly Hire' },
  { value: 'shuttle', label: 'Employee Shuttle' },
  { value: 'event', label: 'Event Transport' },
]

const DEFAULTS = {
  flight: { origin: '', destination: '', departDate: today(14), returnDate: '', adults: 1, cabin: 'economy' },
  hotel: { cityCode: '', checkIn: today(14), checkOut: today(17), rooms: 1, adults: 1, children: 0 },
  ground: { serviceType: 'airport_transfer', pickup: '', dropoff: '', pickupAt: `${today(7)}T09:30`, passengers: 1, bags: 1, flightNumber: '' },
}

function FlightOffer({ o }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
        <Plane className="size-4 text-primary" aria-hidden /> {o.carrier}
        <span className="text-xs font-normal text-muted">{o.itineraries?.[0]?.segments?.[0]?.flightNumber} · {o.itineraries?.[0]?.segments?.[0]?.aircraft}</span>
      </div>
      {o.itineraries?.map((leg, i) => {
        const s = leg.segments[0]
        const e = leg.segments[leg.segments.length - 1]
        return (
          <div key={i} className="flex items-center gap-3 text-xs">
            <div className="flex flex-col"><span className="text-base font-bold text-ink">{fmtTime(s.departAt)}</span><span className="text-muted">{s.from} · {d(s.departAt)}</span></div>
            <div className="flex flex-1 flex-col items-center text-muted">
              <span>{dur(leg.durationMin)}</span>
              <span className="h-px w-full bg-line" aria-hidden />
              <span className={leg.stops ? 'text-warning' : 'text-success'}>{leg.stops ? `${leg.stops} stop` : 'Non-stop'}</span>
            </div>
            <div className="flex flex-col text-right"><span className="text-base font-bold text-ink">{fmtTime(e.arriveAt)}</span><span className="text-muted">{e.to} · {d(e.arriveAt)}</span></div>
          </div>
        )
      })}
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        <span className="rounded-md bg-surface px-2 py-0.5 text-muted">{label(o.cabin)} · {o.fareBrand} · {o.baggage}</span>
        <span className="rounded-md bg-surface px-2 py-0.5 text-muted">{o.refundable ? 'Refundable' : `Change fee ${o.changeFee}`}</span>
        <span className="rounded-md bg-surface px-2 py-0.5 text-muted">{o.seatsLeft} seats left</span>
      </div>
    </div>
  )
}

function HotelOffer({ o }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-ink">{o.hotelName} <span className="text-warning" aria-label={`${o.stars} stars`}>{'★'.repeat(o.stars || 0)}</span></span>
      <span className="text-xs text-muted">{o.zone} · {o.distanceKm} km from centre · Guest rating {o.rating}</span>
      <span className="text-xs text-ink">{o.roomType} · {o.boardType} · {o.nights} night{o.nights > 1 ? 's' : ''}</span>
      <span className={cn('text-xs', o.refundable ? 'text-success' : 'text-danger')}>{o.refundable ? `Free cancellation until ${d(o.cancelDeadline)}` : 'Non-refundable'}</span>
    </div>
  )
}

function GroundOffer({ o }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-ink">{o.vehicleClass}</span>
      <span className="text-xs text-muted">{o.seats} seats · {o.bags} bags · {(o.features || []).join(' · ')}</span>
      <span className="text-xs text-ink">Est. pickup {o.etaMin} min · {o.distanceKm} km · {o.dispatchType}</span>
    </div>
  )
}

const OFFER_VIEW = { flight: FlightOffer, hotel: HotelOffer, ground: GroundOffer }

function Checkout({ vertical, offer, organisation, onDone, onClose }) {
  const act = useAdminAction()
  const [check, setCheck] = useState(null)
  const [busy, setBusy] = useState('')
  const [q, setQ] = useState('')
  const [traveller, setTraveller] = useState('')
  const [purpose, setPurpose] = useState('')
  const [key] = useState(() => crypto.randomUUID())
  const { data: tr } = useAdmin('/bookings/travellers', { organization: organisation, q })
  const current = check?.offer || offer

  const recheck = async () => {
    setBusy('recheck')
    try {
      setCheck(await act(`/bookings/offers/${offer.id}/revalidate`, { revalidate: false }))
    } catch {
      /* toast shown */
    } finally {
      setBusy('')
    }
  }
  const submit = async () => {
    setBusy('book')
    try {
      const r = await act('/bookings/book', {
        body: { offerId: offer.id, travellerId: traveller, idempotencyKey: key, acceptedTotal: current.pricing.total, purpose: purpose || undefined },
        success: 'Booking submitted',
      })
      onDone(r)
    } catch {
      /* toast shown */
    } finally {
      setBusy('')
    }
  }

  const p = current.pricing
  return (
    <Panel title="Checkout & booking" action={<Button variant="ghost" size="sm" onClick={onClose}>Close</Button>}>
      <div className="flex flex-col gap-4">
        {!check ? (
          <Alert tone="warning" title="Revalidate before booking">Prices are live. Recheck price and availability with the supplier before proceeding.</Alert>
        ) : check.priceChanged ? (
          <Alert tone="warning" title="Price changed">
            Previous {money(check.previousTotal, p.currency)} → new {money(check.newTotal, p.currency)} ({check.difference > 0 ? '+' : ''}{money(check.difference, p.currency)}). Booking will proceed at the new price.
          </Alert>
        ) : (
          <Alert tone="success" title="Price confirmed">Supplier confirmed availability at {money(p.total, p.currency)} · checked {dt(check.checkedAt)}</Alert>
        )}
        <Detail
          rows={[
            ['Supplier', `${current.providerName || current.provider}`],
            ['Base fare', money(p.supplierCost, p.currency)],
            ['Markup', money(p.markup, p.currency)],
            ['Service fee', money(p.serviceFee, p.currency)],
            ['Taxes', money(p.tax, p.currency)],
            ['Total', <span key="t" className="text-base font-bold text-primary">{money(p.total, p.currency)}</span>],
            ['Policy', <Pill key="p" value={current.policyStatus} />],
          ]}
        />
        {current.policyReasons?.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs text-warning">
            {current.policyReasons.map((r) => <li key={r} className="flex gap-1.5"><AlertTriangle className="size-3.5 shrink-0" aria-hidden />{r}</li>)}
          </ul>
        )}
        <Button variant="outline" icon={RefreshCw} loading={busy === 'recheck'} onClick={recheck}>Recheck price & availability</Button>
        <Field label="Find traveller">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email" />
        </Field>
        <Field label="Traveller" required>
          <Select value={traveller} onChange={(e) => setTraveller(e.target.value)}>
            <option value="">Select traveller</option>
            {(tr?.travellers || []).map((t) => <option key={t.id} value={t.id}>{t.name} · {t.email}</option>)}
          </Select>
        </Field>
        <Field label="Trip purpose">
          <Textarea value={purpose} maxLength={200} onChange={(e) => setPurpose(e.target.value)} placeholder="Client meeting" />
        </Field>
        <Button disabled={!check || !traveller} loading={busy === 'book'} onClick={submit}>
          {current.policyStatus === 'in_policy' ? 'Confirm booking' : 'Submit for approval'}
        </Button>
        <p className="text-xs leading-relaxed text-muted">A reservation is not a confirmed booking. Confirmation happens only after the supplier responds. {vertical === 'flight' && 'Ticketing follows confirmation.'}</p>
      </div>
    </Panel>
  )
}

export function BookingEnginePage({ vertical, title, sub, crumb, kpiLabels }) {
  const [org, setOrg] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [criteria, setCriteria] = useState(DEFAULTS[vertical])
  const [result, setResult] = useState(null)
  const [searching, setSearching] = useState(false)
  const [selected, setSelected] = useState(null)
  const [policyFilter, setPolicyFilter] = useState('all')
  const [sort, setSort] = useState('price')
  const [confirmation, setConfirmation] = useState(null)
  const act = useAdminAction()
  const { data: engine } = useAdmin(`/bookings/engine/${vertical}`)
  const k = engine?.kpis
  const set = (patch) => setCriteria((c) => ({ ...c, ...patch }))
  const Form = { flight: FlightForm, hotel: HotelForm, ground: GroundForm }[vertical]
  const View = OFFER_VIEW[vertical]

  const run = async (e) => {
    e.preventDefault()
    setSearching(true)
    setSelected(null)
    setConfirmation(null)
    try {
      const body = { ...criteria, organization: org, currency }
      if (vertical === 'ground') body.pickupAt = new Date(criteria.pickupAt).toISOString()
      if (vertical === 'flight' && !body.returnDate) delete body.returnDate
      setResult(await act(`/bookings/search/${vertical}`, { body, revalidate: false }))
    } catch {
      /* toast shown */
    } finally {
      setSearching(false)
    }
  }

  const offers = useMemo(() => {
    const list = (result?.offers || []).filter((o) => policyFilter === 'all' || o.policyStatus === policyFilter)
    return [...list].sort((a, b) => (sort === 'price' ? a.pricing.total - b.pricing.total : (a.itineraries?.[0]?.durationMin || a.etaMin || a.distanceKm || 0) - (b.itineraries?.[0]?.durationMin || b.etaMin || b.distanceKm || 0)))
  }, [result, policyFilter, sort])
  const counts = useMemo(() => (result?.offers || []).reduce((m, o) => ({ ...m, [o.policyStatus]: (m[o.policyStatus] || 0) + 1 }), {}), [result])

  return (
    <>
      <PageHeader crumbs={['Booking Engine', crumb]} title={title} sub={sub} />
      <KpiGrid cols={4}>
        <Kpi icon={Search} label={kpiLabels[0]} value={k?.searchesDay ?? '–'} sub={`${k?.searchesHour ?? 0} this hour`} />
        <Kpi icon={RefreshCw} tone="warning" label="Supplier responses (24h)" value={k ? `${k.supplierResponses.responded} / ${k.supplierResponses.queried}` : '–'} sub="responded / queried" />
        <Kpi icon={Clock} tone="accent" label="Approvals pending" value={k?.approvals ?? '–'} sub="awaiting approver" />
        <Kpi icon={CheckCircle2} tone="success" label={vertical === 'flight' ? 'Ticketing deadlines (48h)' : 'Pending confirmation'} value={(vertical === 'flight' ? k?.deadlines : k?.pendingConfirmation) ?? '–'} sub={vertical === 'flight' ? 'confirmed, not ticketed' : 'awaiting supplier'} />
      </KpiGrid>

      <Card className="flex flex-col gap-4 p-4">
        {vertical === 'ground' && <Tabs tabs={GROUND_TABS} value={criteria.serviceType} onChange={(v) => set({ serviceType: v })} />}
        <form onSubmit={run} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
          <Field label="Organisation" required><OrgPicker value={org} onChange={setOrg} /></Field>
          <Form c={criteria} set={set} />
          <Field label="Currency">
            <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {['USD', 'SGD', 'AED', 'INR', 'EUR', 'GBP'].map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Button type="submit" icon={Search} loading={searching} disabled={!org}>Search</Button>
        </form>
        {result && (
          <p className="text-xs text-muted">
            Search {result.searchId.slice(0, 8)} · {result.organization.name} · policy {result.policy?.name || 'none assigned'} · {result.providers.responded}/{result.providers.queried} suppliers responded in {result.durationMs} ms
            {result.providers.errors?.length > 0 && <span className="text-danger"> · {result.providers.errors.map((x) => `${x.name}: ${x.error}`).join('; ')}</span>}
          </p>
        )}
      </Card>

      {confirmation && (
        <Alert tone={confirmation.approvalRequired ? 'warning' : 'success'} title={`Booking ${confirmation.booking.reference} · ${label(confirmation.booking.status)}`}>
          {confirmation.approvalRequired ? 'This booking needs approval under the organisation policy. Approvers have been notified.' : `Supplier reference ${confirmation.booking.providerRef || 'pending'}${confirmation.booking.pnr ? ` · PNR ${confirmation.booking.pnr}` : ''}.`}
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[220px_1fr_360px]">
        <Panel title="Filters">
          <div className="flex flex-col gap-3 text-xs">
            <Field label="Policy status">
              <Select value={policyFilter} onChange={(e) => setPolicyFilter(e.target.value)}>
                <option value="all">All ({result?.offers?.length || 0})</option>
                {['in_policy', 'approval_required', 'out_of_policy'].map((s) => <option key={s} value={s}>{label(s)} ({counts[s] || 0})</option>)}
              </Select>
            </Field>
            <Field label="Sort by">
              <Select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="price">Lowest price</option>
                <option value="duration">{vertical === 'hotel' ? 'Nearest to centre' : vertical === 'ground' ? 'Fastest pickup' : 'Shortest duration'}</option>
              </Select>
            </Field>
          </div>
        </Panel>
        <Panel title={result ? `${offers.length} options found` : 'Results'}>
          {!result ? (
            <p className="py-10 text-center text-sm text-muted">Choose an organisation and run a search to compare live supplier options.</p>
          ) : !offers.length ? (
            <p className="py-10 text-center text-sm text-muted">No options match. Adjust the criteria or filters.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {offers.map((o) => (
                <li key={o.id} className={cn('flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center', selected?.id === o.id ? 'border-primary bg-primary-soft/40' : 'border-line')}>
                  <div className="flex-1"><View o={o} /></div>
                  <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
                    <span className="text-lg font-bold text-ink">{money(o.pricing.total, o.pricing.currency)}</span>
                    <span className="text-[11px] text-muted">incl. taxes & fees · {o.providerName || o.provider}</span>
                    <Pill value={o.policyStatus} />
                    <Button size="sm" onClick={() => setSelected(o)}>Select</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {selected ? (
          <Checkout key={selected.id} vertical={vertical} offer={selected} organisation={org} onClose={() => setSelected(null)} onDone={(r) => { setConfirmation(r); setSelected(null) }} />
        ) : (
          <Panel title="Supplier response health" sub="(24h)">
            <MiniTable
              rows={engine?.providers}
              rowKey={(r) => r.code}
              empty="No suppliers configured for this vertical"
              columns={[
                { key: 'name', label: 'Supplier' },
                { key: 'status', label: 'Status', render: (r) => <Pill value={r.health || r.status} /> },
                { key: 'success', label: 'Success', render: (r) => (r.success == null ? '–' : `${r.success}%`) },
                { key: 'avgMs', label: 'Avg', render: (r) => (r.avgMs == null ? '–' : `${r.avgMs} ms`) },
              ]}
            />
          </Panel>
        )}
      </div>

      <div className={cn('grid grid-cols-1 gap-4', vertical === 'flight' && 'lg:grid-cols-2')}>
        <Panel title={`Recent ${label(vertical)} bookings`} sub="(all organisations)">
          <MiniTable
            rows={engine?.recent}
            columns={[
              { key: 'reference', label: 'Booking ref', render: (r) => <span className="font-medium text-primary">{r.reference}</span> },
              { key: 'traveller', label: 'Traveller' },
              { key: 'route', label: vertical === 'hotel' ? 'Hotel' : 'Route', render: (r) => r.hotelName || `${r.origin || '–'} → ${r.destination || '–'}` },
              { key: 'startDate', label: 'Date', render: (r) => d(r.startDate) },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
              { key: 'amount', label: 'Amount', render: (r) => money(r.amount, r.currency) },
            ]}
          />
        </Panel>
        {vertical === 'flight' && (
          <Panel title="Ticketing deadlines" sub="(next 48h)">
            <MiniTable
              rows={engine?.deadlines}
              empty="No ticketing deadlines in the next 48 hours"
              columns={[
                { key: 'pnr', label: 'PNR / Ref', render: (r) => r.pnr || r.reference },
                { key: 'traveller', label: 'Traveller' },
                { key: 'ticketingDeadline', label: 'Issue by', render: (r) => <span className="text-danger">{dt(r.ticketingDeadline)}</span> },
                { key: 'supplier', label: 'Provider', render: (r) => r.supplier || r.providerCode },
              ]}
            />
          </Panel>
        )}
      </div>
      <Assurance>Important guardrails: a reservation is not ticket issuance. Confirmation occurs only after supplier response. When an outcome is unknown or timed out, reconcile with the supplier before any retry.</Assurance>
    </>
  )
}

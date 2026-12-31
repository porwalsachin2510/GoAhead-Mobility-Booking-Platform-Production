import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Pencil } from 'lucide-react'
import { api } from '../../../lib/api'
import { useAuth } from '../../../context/AuthContext'
import { countdown, money } from '../../../lib/booking'
import { Alert, Button, Card, CardHeader, Checkbox } from '../../../components/ui'
import { apiErrorMessage } from '../../../components/governance'
import { OfferItinerary, PolicyCard, PriceBreakdown, SummaryAside } from '../../../components/booking'
import { fareRules } from './FareStep'

const Edit = ({ onClick }) => (
  <Button variant="outline" size="sm" icon={Pencil} onClick={onClick}>
    Edit
  </Button>
)

export default function ReviewStep({ w, ctx, back, go }) {
  const navigate = useNavigate()
  const { notify } = useAuth()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const o = w.offer
  const t = ctx?.traveller
  const p = w.passenger
  const outOfPolicy = o.policyStatus === 'out_of_policy'
  const threshold = ctx?.policy?.approvalThreshold
  const needsApproval = outOfPolicy || (threshold && o.pricing.total > threshold)

  async function submit() {
    setBusy(true)
    setErr('')
    try {
      const res = await api('/bookings', {
        method: 'POST',
        body: {
          offerId: o.id,
          travellerId: w.travellerId,
          idempotencyKey: w.idempotencyKey,
          acceptedTotal: o.pricing.total,
          purpose: w.purpose,
          costCentre: w.costCentre || undefined,
          project: w.project || '',
          notesToApprover: w.notes || '',
          passenger: p,
          emergencyContact: w.emergency,
          consent: true,
        },
      })
      notify({ tone: 'success', message: res.approvalRequired ? `Submitted for approval (${res.approval?.reference})` : `Booking ${res.booking.reference} ${res.booking.status}` })
      navigate(`/bookings/${res.booking.id}`)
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
          <CardHeader title="1. Selected Itinerary" action={<Edit onClick={() => go(2)} />} />
          <div className="mt-3 border-t border-line">
            <OfferItinerary offer={o} />
          </div>
        </Card>

        {p && (
          <Card className="flex flex-col gap-3 pb-5">
            <CardHeader title="2. Passenger Details" action={<Edit onClick={() => go(4)} />} />
            <dl className="grid grid-cols-2 gap-3 px-5 text-sm sm:grid-cols-4">
              {[
                ['Passenger', `${p.title} ${p.firstName} ${p.middleName || ''} ${p.lastName}`],
                ['Type', p.type],
                ['Nationality', p.nationality],
                ['Date of Birth', p.dateOfBirth],
                ['Document', p.document ? `${p.document.type} ····${p.document.number.slice(-2)}` : 'Not provided'],
                ['Email', p.email],
                ['Mobile', p.phone],
                ['Emergency contact', `${w.emergency?.name} (${w.emergency?.relationship})`],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col">
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="truncate font-medium capitalize text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
        )}

        <Card className="flex flex-col gap-3 pb-5">
          <CardHeader title="3. Fare & Travel Conditions" action={<Edit onClick={() => go(3)} />} />
          <div className="grid gap-3 px-5 sm:grid-cols-2">
            {fareRules(o).map(([k, v]) => (
              <div key={k} className="text-xs">
                <p className="font-semibold text-ink">{k}</p>
                <ul className="list-disc pl-4 text-muted">
                  {v.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>

        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-base font-semibold text-ink">4. Policy Validation & Approval</h2>
          <PolicyCard policyStatus={o.policyStatus} policy={ctx?.policy} offer={o} />
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-muted">Approval required</dt>
              <dd className="font-semibold text-ink">{needsApproval ? 'Yes' : 'No (auto-confirm)'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Approval threshold</dt>
              <dd className="font-semibold text-ink">{threshold ? money(threshold) : 'Per policy'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Selected cost</dt>
              <dd className="font-semibold text-ink">{money(o.pricing.total)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">First approver</dt>
              <dd className="font-semibold text-ink">{needsApproval ? t?.manager || 'Reporting manager' : '–'}</dd>
            </div>
          </dl>
        </Card>

        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <div className="flex flex-col gap-2 text-sm">
            <h2 className="text-base font-semibold text-ink">5. Corporate Financial Allocation</h2>
            {[
              ['Department', t?.department],
              ['Cost Centre', ctx?.costCentres?.find((c) => c.id === w.costCentre)?.code || t?.costCentre?.code],
              ['Project Code', ctx?.projects?.find((x) => x.id === w.project)?.code || '–'],
              ['Travel Purpose', w.purpose],
              ['Notes to approver', w.notes || '–'],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <span className="text-muted">{k}</span>
                <span className="text-right font-medium text-ink">{v}</span>
              </div>
            ))}
          </div>
          <PriceBreakdown pricing={o.pricing} title="6. Price Breakdown" />
        </Card>

        <Card className="flex flex-col gap-2 p-5">
          <h2 className="text-base font-semibold text-ink">7. Payment / Billing Method</h2>
          <p className="text-sm text-ink">Invoice On Account. Your organisation will be invoiced as per the approved payment terms.</p>
        </Card>

        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-base font-semibold text-ink">8. Confirmation</h2>
          <Checkbox label="I confirm that I have reviewed the itinerary, fare rules, baggage policy, cancellation terms, traveller details and corporate policy. The information provided is accurate and complete." checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
          {needsApproval && <Alert tone="danger">Approval pending does not mean the booking is confirmed. Ticketing happens only after approval and supplier fare revalidation.</Alert>}
        </Card>

        {err && <Alert tone="danger" title="Could not submit">{err}</Alert>}
        <div className="flex flex-wrap justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="subtle" onClick={back}>
              Back
            </Button>
            <Button variant="outline" onClick={() => go(1)}>
              Modify Search
            </Button>
          </div>
          <Button onClick={submit} disabled={!confirm} loading={busy}>
            {needsApproval ? 'Submit for Approval' : 'Confirm Booking'}
          </Button>
        </div>
      </div>
      <aside className="flex flex-col gap-4">
        <SummaryAside offer={o} traveller={t}>
          {(o.lastTicketingDate || o.expiresAt) && (
            <div className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm">
              <p className="text-xs text-muted">{o.lastTicketingDate ? 'Ticketing deadline' : 'Fare held until'}</p>
              <p className="text-lg font-bold text-warning">{countdown(o.lastTicketingDate || o.expiresAt)}</p>
            </div>
          )}
        </SummaryAside>
      </aside>
    </div>
  )
}

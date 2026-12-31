import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { isoDate } from '../../../lib/booking'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Checkbox, Field, Input, Select } from '../../../components/ui'
import { SummaryAside } from '../../../components/booking'

function initial(t, saved) {
  if (saved) return saved
  return {
    title: t?.gender === 'female' ? 'Ms' : 'Mr',
    firstName: t?.firstName || '',
    middleName: '',
    lastName: t?.lastName || '',
    dateOfBirth: t?.dateOfBirth ? isoDate(t.dateOfBirth) : '',
    gender: t?.gender || 'male',
    nationality: t?.nationality || 'Indian',
    type: 'adult',
    email: t?.email || '',
    phone: (t?.phone || '').replace(/^\+\d+\s/, ''),
    document: { type: 'passport', number: '', issuingCountry: 'India', issueDate: '', expiryDate: '' },
    frequentFlyer: '',
    meal: 'No preference',
    seat: 'No preference',
    specialAssistance: '',
  }
}

export default function PassengerStep({ w, update, ctx, next, back }) {
  const t = ctx?.traveller
  const [p, setP] = useState(() => initial(t, w.passenger))
  const [e, setE] = useState(w.emergency || { name: '', relationship: 'Spouse', phone: '', email: '' })
  const [consent, setConsent] = useState(Boolean(w.passengerConsent))
  const [errors, setErrors] = useState({})
  const set = (k) => (ev) => setP((s) => ({ ...s, [k]: ev.target.value }))
  const setDoc = (k) => (ev) => setP((s) => ({ ...s, document: { ...s.document, [k]: ev.target.value } }))
  const setEm = (k) => (ev) => setE((s) => ({ ...s, [k]: ev.target.value }))
  const intl = w.criteria?.origin && w.offer?.itineraries && !['DEL', 'BOM', 'BLR', 'MAA', 'HYD', 'CCU', 'GOI', 'AMD', 'PNQ'].includes(w.criteria.destination)

  function validate() {
    const er = {}
    if (!p.firstName.trim()) er.firstName = 'Required'
    if (!p.lastName.trim()) er.lastName = 'Required'
    if (!p.dateOfBirth) er.dateOfBirth = 'Required'
    if (!/^\S+@\S+\.\S+$/.test(p.email)) er.email = 'Enter a valid email'
    if (p.phone.replace(/\D/g, '').length < 6) er.phone = 'Enter a valid number'
    if (intl || p.document.number) {
      if (p.document.number.trim().length < 5) er.number = 'Enter the document number'
      if (!p.document.expiryDate) er.expiryDate = 'Required'
      const lastLeg = w.offer?.itineraries?.at(-1)?.segments?.at(-1)?.arriveAt
      if (p.document.expiryDate && lastLeg && new Date(p.document.expiryDate) < new Date(new Date(lastLeg).getTime() + 182 * 86400000)) er.expiryDate = 'Passport must be valid for at least 6 months after the return date'
    }
    if (!e.name.trim()) er.emName = 'Required'
    if (e.phone.replace(/\D/g, '').length < 6) er.emPhone = 'Enter a valid number'
    if (!consent) er.consent = 'Please confirm the information is correct'
    setErrors(er)
    return !Object.keys(er).length
  }

  function proceed() {
    if (!validate()) return
    const passenger = { ...p, document: p.document.number ? p.document : undefined }
    update({ passenger, emergency: e, passengerConsent: true })
    next()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex flex-col gap-6">
        <Card className="flex flex-col gap-4 pb-5">
          <CardHeader title="1. Selected Passenger" sub="Details are pre-filled from the saved traveller profile." />
          {t && (
            <div className="mx-5 flex items-center gap-3 rounded-lg border border-line p-3">
              <Avatar name={t.name} />
              <div className="flex flex-col">
                <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                  {t.name} <Badge tone="success">Active</Badge>
                </span>
                <span className="text-xs text-muted">
                  {t.code} · {t.designation} · {t.email}
                </span>
              </div>
            </div>
          )}
        </Card>

        <Card className="grid gap-4 p-5 sm:grid-cols-4">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-4">
            <h2 className="text-base font-semibold text-ink">2. Passenger Details (as per travel ID)</h2>
            <span className="text-xs text-danger">Name must match travel document exactly</span>
          </div>
          <Field label="Title" required htmlFor="pt">
            <Select id="pt" value={p.title} onChange={set('title')}>
              {['Mr', 'Mrs', 'Ms', 'Dr', 'Mx'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
          </Field>
          <Field label="First / Given Name" required htmlFor="pf" error={errors.firstName}>
            <Input id="pf" value={p.firstName} onChange={set('firstName')} />
          </Field>
          <Field label="Middle Name" htmlFor="pm">
            <Input id="pm" value={p.middleName} onChange={set('middleName')} />
          </Field>
          <Field label="Last / Surname" required htmlFor="pl" error={errors.lastName}>
            <Input id="pl" value={p.lastName} onChange={set('lastName')} />
          </Field>
          <Field label="Date of Birth" required htmlFor="pd" error={errors.dateOfBirth}>
            <Input id="pd" type="date" max={isoDate(Date.now())} value={p.dateOfBirth} onChange={set('dateOfBirth')} />
          </Field>
          <Field label="Gender" required htmlFor="pg">
            <Select id="pg" value={p.gender} onChange={set('gender')}>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="non_binary">Non-binary</option>
              <option value="undisclosed">Prefer not to say</option>
            </Select>
          </Field>
          <Field label="Nationality" required htmlFor="pn">
            <Input id="pn" value={p.nationality} onChange={set('nationality')} />
          </Field>
          <Field label="Passenger Type" required htmlFor="pty">
            <Select id="pty" value={p.type} onChange={set('type')}>
              <option value="adult">Adult</option>
              <option value="child">Child</option>
              <option value="infant">Infant</option>
            </Select>
          </Field>
          <Field label="Corporate Email" required htmlFor="pe" error={errors.email} className="sm:col-span-2">
            <Input id="pe" type="email" value={p.email} onChange={set('email')} />
          </Field>
          <Field label="Mobile Number" required htmlFor="pp" error={errors.phone} className="sm:col-span-2">
            <Input id="pp" inputMode="tel" value={p.phone} onChange={set('phone')} />
          </Field>
        </Card>

        <Card className="grid gap-4 p-5 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <h2 className="text-base font-semibold text-ink">3. Identity Document</h2>
            <p className="text-xs text-muted">{intl ? 'Required for this international itinerary.' : 'Optional for domestic travel. A photo ID is required at the airport.'}</p>
          </div>
          <Field label="Document Type" htmlFor="dt">
            <Select id="dt" value={p.document.type} onChange={setDoc('type')}>
              <option value="passport">Passport</option>
              <option value="national_id">National ID</option>
            </Select>
          </Field>
          <Field label="Document Number" required={intl} htmlFor="dn" error={errors.number} hint="Stored masked; only the last digits are shown">
            <Input id="dn" autoComplete="off" value={p.document.number} onChange={setDoc('number')} />
          </Field>
          <Field label="Issuing Country" htmlFor="dc">
            <Input id="dc" value={p.document.issuingCountry} onChange={setDoc('issuingCountry')} />
          </Field>
          <Field label="Date of Issue" htmlFor="di">
            <Input id="di" type="date" value={p.document.issueDate} onChange={setDoc('issueDate')} />
          </Field>
          <Field label="Date of Expiry" required={intl} htmlFor="de" error={errors.expiryDate}>
            <Input id="de" type="date" value={p.document.expiryDate} onChange={setDoc('expiryDate')} />
          </Field>
          <Field label="Frequent Flyer Number" htmlFor="ff">
            <Input id="ff" value={p.frequentFlyer} onChange={set('frequentFlyer')} placeholder="e.g. 6E12345678" />
          </Field>
          <Field label="Meal Preference" htmlFor="ml">
            <Select id="ml" value={p.meal} onChange={set('meal')}>
              {['No preference', 'Veg Meal', 'Non-veg Meal', 'Jain Meal', 'Vegan Meal'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
          </Field>
          <Field label="Seat Preference" htmlFor="st">
            <Select id="st" value={p.seat} onChange={set('seat')}>
              {['No preference', 'Aisle', 'Window'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
          </Field>
          <Field label="Special Assistance" htmlFor="sa">
            <Input id="sa" value={p.specialAssistance} onChange={set('specialAssistance')} placeholder="Wheelchair, medical assistance…" />
          </Field>
        </Card>

        <Card className="grid gap-4 p-5 sm:grid-cols-4">
          <h2 className="text-base font-semibold text-ink sm:col-span-4">4. Emergency Contact (for travel)</h2>
          <Field label="Contact Name" required htmlFor="en" error={errors.emName}>
            <Input id="en" value={e.name} onChange={setEm('name')} />
          </Field>
          <Field label="Relationship" required htmlFor="er">
            <Select id="er" value={e.relationship} onChange={setEm('relationship')}>
              {['Spouse', 'Parent', 'Sibling', 'Friend', 'Colleague', 'Other'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
          </Field>
          <Field label="Mobile Number" required htmlFor="ep" error={errors.emPhone}>
            <Input id="ep" inputMode="tel" value={e.phone} onChange={setEm('phone')} />
          </Field>
          <Field label="Email" htmlFor="ee">
            <Input id="ee" type="email" value={e.email} onChange={setEm('email')} />
          </Field>
        </Card>

        <Card className="flex flex-col gap-2 p-5">
          <h2 className="text-base font-semibold text-ink">5. Traveller Consent & Confirmation</h2>
          <Checkbox label="I confirm that the above information is true and matches my travel document, and I authorise GoAhead Mobility to use it for travel booking and fulfilment." checked={consent} onChange={(ev) => setConsent(ev.target.checked)} />
          {errors.consent && <p className="text-xs text-danger">{errors.consent}</p>}
        </Card>

        <div className="flex flex-wrap justify-between gap-3">
          <Button variant="subtle" onClick={back}>
            Back to Flight Details
          </Button>
          <Button onClick={proceed}>Continue to Review</Button>
        </div>
      </div>
      <aside className="flex flex-col gap-4">
        <SummaryAside offer={w.offer} traveller={t} />
        <Alert tone="info" title="Privacy & security">
          <span className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            Passport and ID numbers are masked before storage and on screen. Data is shared with suppliers only when required for the booking.
          </span>
        </Alert>
      </aside>
    </div>
  )
}

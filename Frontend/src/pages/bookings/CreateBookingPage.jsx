import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { Stepper } from '../../components/booking'
import { PageHeader } from '../../components/panels'
import TravellerStep from './wizard/TravellerStep'
import TripStep from './wizard/TripStep'
import ResultsStep from './wizard/ResultsStep'
import FareStep from './wizard/FareStep'
import PassengerStep from './wizard/PassengerStep'
import ReviewStep from './wizard/ReviewStep'

const TITLES = [
  ['Create Booking — Traveller & Travel Type Selection', 'Select the traveller, travel service and basic trip information to start a new booking.'],
  ['Trip Details & Passenger Configuration', 'Enter trip preferences and business information to continue.'],
  ['Search Results', 'Compare live supplier options. Fares include taxes and the GoAhead service fee.'],
  ['Details, Fare Rules & Baggage Information', 'Review the selected option, fare rules, baggage allowance and policy compliance.'],
  ['Passenger Details & Traveller Information', 'Enter passenger and identity details exactly as per the travel document.'],
  ['Review, Policy Validation & Final Price Confirmation', 'Review your booking details, policy compliance and final price before submitting.'],
]

export default function CreateBookingPage() {
  const [step, setStep] = useState(0)
  const [w, setW] = useState(() => ({ mode: 'employee', idempotencyKey: crypto.randomUUID(), service: 'flight', purpose: 'Business Travel' }))
  const update = (patch) => setW((s) => ({ ...s, ...patch }))
  const { data: ctx } = useSWR(w.travellerId ? `/bookings/context?traveller=${w.travellerId}` : null)

  const isFlight = w.service === 'flight'
  const labels = useMemo(
    () => ['Traveller & Service', 'Trip Details', 'Search', 'Fare Details', ...(isFlight ? ['Passenger Details'] : []), 'Review & Confirm'],
    [isFlight],
  )
  const pageStep = !isFlight && step === 4 ? 5 : step
  const stepperIndex = !isFlight && step >= 4 ? step - 1 : step
  const go = (n) => {
    setStep(n)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const next = () => go(step === 3 && !isFlight ? 5 : step + 1)
  const back = () => go(step === 5 && !isFlight ? 3 : step - 1)
  const common = { w, update, ctx, next, back, go }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={TITLES[pageStep][0]} sub={TITLES[pageStep][1]} />
      <Stepper steps={labels} current={stepperIndex} />
      {step === 0 && <TravellerStep {...common} />}
      {step === 1 && <TripStep {...common} />}
      {step === 2 && <ResultsStep {...common} />}
      {step === 3 && <FareStep {...common} />}
      {step === 4 && isFlight && <PassengerStep {...common} />}
      {step === 5 && <ReviewStep {...common} />}
    </div>
  )
}

import { BookingEnginePage } from '../BookingEngine'

export function FlightsPage() {
  return (
    <BookingEnginePage
      vertical="flight"
      crumb="Flights"
      title="Flight Search & Booking Management"
      sub="Search, compare and book flights across multiple suppliers with real-time availability, policy compliance and transparent pricing."
      kpiLabels={['Flight searches (24h)']}
    />
  )
}

export function HotelsPage() {
  return (
    <BookingEnginePage
      vertical="hotel"
      crumb="Hotels"
      title="Hotel Search & Booking Management"
      sub="Search, compare and book hotels with policy compliance, supplier attribution and transparent pricing."
      kpiLabels={['Hotel searches (24h)']}
    />
  )
}

export function GroundPage() {
  return (
    <BookingEnginePage
      vertical="ground"
      crumb="Ground Transport"
      title="Ground Transportation Search & Booking Management"
      sub="Airport transfers, point-to-point corporate cabs, hourly hire, employee transport, shuttles and event transport."
      kpiLabels={['Journey searches (24h)']}
    />
  )
}

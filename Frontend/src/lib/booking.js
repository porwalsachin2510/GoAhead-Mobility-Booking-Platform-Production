export const AIRPORTS = [
  ['DEL', 'Delhi (Indira Gandhi Intl.)', true],
  ['BOM', 'Mumbai (Chhatrapati Shivaji)', true],
  ['BLR', 'Bengaluru (Kempegowda Intl.)', true],
  ['MAA', 'Chennai Intl.', true],
  ['HYD', 'Hyderabad (Rajiv Gandhi Intl.)', true],
  ['CCU', 'Kolkata (Netaji Subhas Chandra Bose)', true],
  ['GOI', 'Goa (Dabolim)', true],
  ['AMD', 'Ahmedabad (Sardar Vallabhbhai Patel)', true],
  ['PNQ', 'Pune Intl.', true],
  ['DXB', 'Dubai Intl.', false],
  ['SIN', 'Singapore Changi', false],
  ['LHR', 'London Heathrow', false],
  ['BKK', 'Bangkok Suvarnabhumi', false],
  ['JFK', 'New York (John F. Kennedy)', false],
  ['KWI', 'Kuwait Intl.', false],
  ['KTM', 'Kathmandu (Tribhuvan Intl.)', false],
]
export const airportName = (code) => AIRPORTS.find((a) => a[0] === code)?.[1] || code
export const isDomestic = (code) => AIRPORTS.find((a) => a[0] === code)?.[2] ?? false

export const SERVICE_LABELS = { flight: 'Flight', hotel: 'Hotel', ground: 'Ground Transport' }
export const CABINS = { economy: 'Economy', premium_economy: 'Premium Economy', business: 'Business', first: 'First' }
export const PURPOSES = ['Business Travel', 'Client meeting', 'Conference / Event', 'Training', 'Site visit', 'Relocation']
export const GROUND_TYPES = { airport_transfer: 'Airport Transfer', point_to_point: 'Point to Point', hourly: 'Hourly / Local', shuttle: 'Employee Shuttle', event: 'Event Transport' }
export const CANCEL_REASONS = { change_of_plans: 'Change of plans', meeting_cancelled: 'Meeting cancelled', medical: 'Medical reasons', visa_issue: 'Visa issue', duplicate_booking: 'Duplicate booking', other: 'Other' }
export const CHANGE_TYPES = { date_change: 'Date change', time_change: 'Time change', reroute: 'Reroute', name_correction: 'Name correction', room_change: 'Room change', pickup_change: 'Pickup change', other: 'Other' }

export const BOOKING_STATUS = {
  awaiting_approval: ['Approval Pending', 'warning'],
  approved: ['Approved', 'info'],
  booking_pending: ['Supplier Processing', 'info'],
  confirmed: ['Confirmed', 'success'],
  ticketed: ['Ticketed', 'success'],
  supplier_confirmed: ['Supplier Confirmed', 'success'],
  request_received: ['Requested', 'info'],
  completed: ['Completed', 'success'],
  cancelled: ['Cancelled', 'danger'],
  rejected: ['Rejected', 'danger'],
  failed: ['Failed', 'danger'],
}
export const REFUND_STATUS = {
  not_initiated: ['Refund Not Initiated', 'warning'],
  supplier_initiated: ['Supplier Refund Initiated', 'info'],
  supplier_received: ['Supplier Refund Received', 'info'],
  reconciliation: ['Finance Reconciliation', 'info'],
  processing: ['Corporate Refund Processing', 'info'],
  completed: ['Refund Completed', 'success'],
}
export const CANCEL_STATUS = {
  requested: ['Cancellation Requested', 'warning'],
  supplier_pending: ['Awaiting Supplier', 'warning'],
  confirmed: ['Cancellation Confirmed', 'success'],
  rejected: ['Cancellation Rejected', 'danger'],
  withdrawn: ['Withdrawn', 'neutral'],
}

export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '–')
export const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }) : '–')
export const fmtDuration = (min) => (min ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m` : '–')
export const money = (n, currency = 'INR') =>
  n === undefined || n === null ? '–' : new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(n) || 0)

export function offerTitle(o) {
  if (!o) return ''
  if (o.vertical === 'flight' || o.itineraries) return `${o.carrier || ''} ${o.itineraries?.[0]?.segments?.[0]?.flightNumber || ''}`.trim()
  if (o.hotelName) return o.hotelName
  return o.vehicleClass || 'Selected option'
}

export function countdown(to) {
  if (!to) return null
  const ms = new Date(to) - Date.now()
  if (ms <= 0) return 'Passed'
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  return h > 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${String(h).padStart(2, '0')}h : ${String(m).padStart(2, '0')}m`
}

export const isoDate = (d) => {
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

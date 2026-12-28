import crypto from 'node:crypto'
import { Booking } from '../models/Operations.js'
import { Organization } from '../models/Organization.js'
import { Employee, TravelPolicy } from '../models/Structure.js'
import { Offer, PlatformSetting, Provider, ReconciliationException, SearchSession } from '../models/Platform.js'
import { activeProviders, callProvider, ProviderError } from '../providers/gateway.js'
import { HttpError } from '../utils/http.js'

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100
const OFFER_TTL_MIN = 20

// Units of currency per 1 USD. Admins can override in Settings > Localization (fxRates).
const DEFAULT_FX = { USD: 1, SGD: 1.34, INR: 83.2, AED: 3.67, EUR: 0.92, GBP: 0.79, KWD: 0.31, NPR: 133.1 }

export async function fxRates() {
  const s = await PlatformSetting.findOne({ key: 'platform' }).select('localization').lean()
  return { ...DEFAULT_FX, ...(s?.localization?.fxRates || {}) }
}

export function convert(amount, from, to, rates) {
  if (!from || !to || from === to) return round2(amount)
  return round2((amount / (rates[from] || 1)) * (rates[to] || 1))
}

// Pricing is calculated on the server only: supplier cost -> markup -> service fee -> tax.
export function priceOffer(supplierAmount, supplierCurrency, displayCurrency, org, vertical, rates) {
  const cost = convert(supplierAmount, supplierCurrency, displayCurrency, rates)
  const rule = org?.pricing?.[vertical] || {}
  const markup = round2(cost * ((rule.percent || 0) / 100))
  const serviceFee = round2(convert(rule.fixed || 0, 'USD', displayCurrency, rates))
  const tax = round2((markup + serviceFee) * ((org?.pricing?.taxPercent ?? 0) / 100))
  return { supplierCost: cost, markup, serviceFee, tax, total: round2(cost + markup + serviceFee + tax), currency: displayCurrency, fxRate: round2((rates[displayCurrency] || 1) / (rates[supplierCurrency] || 1) * 10000) / 10000 }
}

async function policyFor(orgId) {
  return TravelPolicy.findOne({ organization: orgId, status: { $in: ['active', undefined] } }).sort({ updatedAt: -1 }).lean()
}

function evaluatePolicy(vertical, offer, pricing, policy, criteria, rates) {
  if (!policy) return { status: 'in_policy', reasons: [] }
  const reasons = []
  const pc = policy.currency || 'INR'
  const inPolicyCcy = convert(pricing.total, pricing.currency, pc, rates)
  if (vertical === 'flight') {
    const intl = criteria.international ?? true
    const rule = intl ? policy.flight?.international : policy.flight?.domestic
    if (rule?.maxFare && inPolicyCcy > rule.maxFare) reasons.push(`Fare exceeds ${pc} ${rule.maxFare} cap`)
    const order = ['economy', 'premium_economy', 'business', 'first']
    if (rule?.cabin && order.indexOf(offer.cabin) > order.indexOf(rule.cabin)) reasons.push(`Cabin above ${rule.cabin}`)
  }
  if (vertical === 'hotel') {
    const nightly = inPolicyCcy / Math.max(1, offer.nights || 1)
    const cap = policy.hotel?.maxPerNightIntl || policy.hotel?.maxPerNight
    if (cap && nightly > cap * 1.25) reasons.push(`Nightly rate well above ${pc} ${cap} cap`)
    else if (cap && nightly > cap) reasons.push(`Nightly rate above ${pc} ${cap} cap`)
  }
  const approvalAbove = policy.rules?.approvalRequiredAbove
  if (approvalAbove && inPolicyCcy > approvalAbove) reasons.push(`Total above ${pc} ${approvalAbove} approval threshold`)
  if (!reasons.length) return { status: 'in_policy', reasons }
  const hard = reasons.some((r) => r.includes('well above') || r.startsWith('Cabin'))
  return { status: hard ? 'out_of_policy' : 'approval_required', reasons }
}

export async function search(vertical, criteria, { organizationId, user, correlationId }) {
  const settings = await PlatformSetting.findOne({ key: 'platform' }).lean()
  if (settings?.emergency?.bookingsFrozen) throw new HttpError(423, 'New bookings are temporarily paused by the platform team')
  const org = await Organization.findById(organizationId)
  if (!org || org.kind === 'platform') throw new HttpError(422, 'Choose the corporate organisation you are booking for')
  if (org.products && org.products[vertical] === false) throw new HttpError(422, `${vertical} bookings are not enabled for ${org.legalName}`)

  const providers = await activeProviders(vertical)
  if (!providers.length) throw new HttpError(503, `No ${vertical} supplier is configured. Add credentials in .env or enable sandbox providers.`)
  const searchId = `${vertical.slice(0, 2).toUpperCase()}S-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
  const started = Date.now()
  const rates = await fxRates()
  const policy = await policyFor(org._id)
  const currency = criteria.currency || settings?.localization?.displayCurrency || 'USD'

  const results = await Promise.allSettled(providers.map((p) => callProvider(p, 'search', { ...criteria, vertical, currency }, { organization: org._id, correlationId })))
  const responded = []
  const errors = []
  const docs = []
  const expiresAt = new Date(Date.now() + OFFER_TTL_MIN * 60000)
  results.forEach((r, i) => {
    const p = providers[i]
    if (r.status === 'rejected') return errors.push({ provider: p.code, name: p.name, error: r.reason?.message })
    responded.push(p.code)
    for (const o of r.value.offers) {
      const pricing = priceOffer(o.supplierAmount, o.supplierCurrency, currency, org, vertical, rates)
      const policyEval = evaluatePolicy(vertical, o, pricing, policy, criteria, rates)
      const { raw, ...data } = o
      docs.push({ searchId, vertical, providerCode: p.code, providerOfferId: o.providerOfferId, organization: org._id, supplierAmount: o.supplierAmount, supplierCurrency: o.supplierCurrency, pricing, data: { ...data, raw, providerName: p.name, policyReasons: policyEval.reasons }, policyStatus: policyEval.status, expiresAt })
    }
  })
  const saved = docs.length ? await Offer.insertMany(docs) : []
  await SearchSession.create({ searchId, vertical, organization: org._id, criteria, requestedBy: user._id, requestedByName: `${user.firstName} ${user.lastName}`, providersQueried: providers.map((p) => p.code), providersResponded: responded, resultCount: saved.length, durationMs: Date.now() - started })

  return {
    searchId,
    currency,
    organization: { id: org._id, name: org.legalName },
    policy: policy ? { id: policy._id, name: policy.name } : null,
    providers: { queried: providers.length, responded: responded.length, errors },
    durationMs: Date.now() - started,
    offers: saved.map(publicOffer),
  }
}

export function publicOffer(o) {
  const { raw, ...data } = o.data || {}
  return { id: o._id, searchId: o.searchId, vertical: o.vertical, provider: o.providerCode, pricing: o.pricing, policyStatus: o.policyStatus, expiresAt: o.expiresAt, ...data }
}

export async function revalidate(offerId) {
  const offer = await Offer.findById(offerId)
  if (!offer) throw new HttpError(410, 'This offer has expired. Please search again.')
  const provider = await Provider.findOne({ code: offer.providerCode })
  const res = await callProvider(provider, 'price_recheck', { vertical: offer.vertical, providerOfferId: offer.providerOfferId, supplierAmount: offer.supplierAmount, supplierCurrency: offer.supplierCurrency, raw: offer.data.raw }, { organization: offer.organization })
  if (!res.available) throw new HttpError(409, 'This option is no longer available from the supplier')
  const org = await Organization.findById(offer.organization)
  const rates = await fxRates()
  const newPricing = priceOffer(res.supplierAmount, res.supplierCurrency || offer.supplierCurrency, offer.pricing.currency, org, offer.vertical, rates)
  const changed = Math.abs(newPricing.total - offer.pricing.total) >= 0.01
  const previous = offer.pricing
  if (changed) {
    offer.supplierAmount = res.supplierAmount
    offer.pricing = newPricing
    if (res.raw) offer.data = { ...offer.data, raw: res.raw }
    offer.markModified('data')
  }
  offer.expiresAt = new Date(Date.now() + OFFER_TTL_MIN * 60000)
  await offer.save()
  return { offer: publicOffer(offer), priceChanged: changed, previousTotal: previous.total, newTotal: newPricing.total, difference: round2(newPricing.total - previous.total), checkedAt: new Date() }
}

const nextRef = (vertical) => `${{ flight: 'FLY', hotel: 'HTL', ground: 'JT' }[vertical]}-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`

// Booking is idempotent on idempotencyKey. A supplier timeout leaves the booking in
// booking_pending with outcome=unknown and opens a reconciliation case; it is never retried blindly.
export async function book({ offerId, travellerId, idempotencyKey, acceptedTotal, purpose, costCentre, specialRequests, user }) {
  if (!idempotencyKey || idempotencyKey.length < 8) throw new HttpError(422, 'idempotencyKey is required')
  const existing = await Booking.findOne({ idempotencyKey })
  if (existing) return { booking: existing, replayed: true }

  const offer = await Offer.findById(offerId)
  if (!offer) throw new HttpError(410, 'This offer has expired. Please search again.')
  if (acceptedTotal === undefined || Math.abs(Number(acceptedTotal) - offer.pricing.total) >= 0.01) {
    throw new HttpError(409, `Price changed to ${offer.pricing.currency} ${offer.pricing.total}. Review and accept the new price.`)
  }
  const traveller = await Employee.findOne({ _id: travellerId, organization: offer.organization })
  if (!traveller) throw new HttpError(422, 'Traveller does not belong to this organisation')
  const provider = await Provider.findOne({ code: offer.providerCode })
  const d = offer.data
  const startDate = offer.vertical === 'flight' ? d.itineraries?.[0]?.segments?.[0]?.departAt : offer.vertical === 'hotel' ? d.checkIn : d.pickupAt
  const endDate = offer.vertical === 'flight' ? (d.itineraries?.at(-1)?.segments?.at(-1)?.arriveAt) : offer.vertical === 'hotel' ? d.checkOut : d.pickupAt
  const needsApproval = offer.policyStatus !== 'in_policy'
  const actor = `${user.firstName} ${user.lastName}`

  const booking = await Booking.create({
    organization: offer.organization, reference: nextRef(offer.vertical), type: offer.vertical, traveller: traveller._id, department: traveller.department, branch: traveller.branch,
    costCentre: costCentre || traveller.costCentre, purpose, origin: d.itineraries?.[0]?.segments?.[0]?.from || d.pickup, destination: d.itineraries?.[0]?.segments?.at(-1)?.to || d.dropoff || d.cityCode,
    hotelName: d.hotelName, startDate: startDate || new Date(), endDate: endDate || startDate || new Date(), amount: offer.pricing.total, currency: offer.pricing.currency,
    policyStatus: offer.policyStatus === 'in_policy' ? 'within_policy' : 'out_of_policy', status: needsApproval ? 'awaiting_approval' : 'booking_pending',
    supplier: d.providerName, provider: provider?._id, providerCode: offer.providerCode, idempotencyKey, offerSnapshot: { ...d, raw: undefined, offerId: String(offer._id), pricing: offer.pricing, specialRequests },
    ticketingDeadline: d.lastTicketingDate, bookedBy: user._id, bookedByName: actor, bookingChannel: 'admin_console',
    ledger: { supplierCost: offer.pricing.supplierCost, markup: offer.pricing.markup, serviceFee: offer.pricing.serviceFee, tax: offer.pricing.tax, total: offer.pricing.total, supplierCurrency: offer.supplierCurrency, fxRate: offer.pricing.fxRate, commissionExpected: 0 },
    events: [{ type: 'created', message: `Booking created from ${offer.providerCode} offer`, actor }],
  })
  if (needsApproval) return { booking, approvalRequired: true }
  return { booking: await sendToSupplier(booking, offer, provider, traveller, actor) }
}

export async function sendToSupplier(booking, offer, provider, traveller, actor) {
  try {
    const res = await callProvider(provider, 'book', { vertical: booking.type, providerOfferId: offer.providerOfferId, raw: offer.data.raw, reference: booking.reference, lastTicketingDate: offer.data.lastTicketingDate, specialRequests: booking.offerSnapshot?.specialRequests, traveller: { firstName: traveller.firstName, lastName: traveller.lastName, email: traveller.email, phone: traveller.phone, phoneCountryCode: traveller.phoneCountryCode, gender: traveller.gender, dateOfBirth: traveller.dateOfBirth?.toISOString?.().slice(0, 10) } }, { organization: booking.organization })
    booking.providerRef = res.providerRef
    booking.pnr = res.pnr
    booking.status = res.status === 'confirmed' ? (booking.type === 'flight' ? 'confirmed' : 'supplier_confirmed') : 'booking_pending'
    if (res.ticketingDeadline) booking.ticketingDeadline = res.ticketingDeadline
    booking.events.push({ type: 'supplier_confirmed', message: `Supplier confirmed (${res.providerRef})`, actor: 'System' })
  } catch (err) {
    const unknown = err instanceof ProviderError && ['timeout', 'network', 'server'].includes(err.type)
    booking.outcome = unknown ? 'unknown' : 'known'
    booking.status = unknown ? 'booking_pending' : 'failed'
    booking.events.push({ type: unknown ? 'unknown_outcome' : 'failed', message: unknown ? `No reliable supplier response (${err.message}). Held for reconciliation.` : `Supplier rejected: ${err.message}`, actor: 'System' })
    if (unknown) {
      await ReconciliationException.create({ caseId: `EXC-${Date.now().toString(36).toUpperCase()}`, booking: booking._id, bookingRef: booking.reference, providerCode: booking.providerCode, organization: booking.organization, type: 'booking', internalState: { status: 'booking_pending' }, providerState: { status: 'unknown' }, amountInternal: booking.amount, currency: booking.currency, timeline: [{ message: 'Booking sent; no reliable response' }] })
    }
  }
  await booking.save()
  return booking
}

// Approvals usually outlive the 20-minute offer TTL, so fulfilment falls back to the
// supplier offer id captured on the booking when the live offer document has expired.
export async function fulfilApproved(booking, actor) {
  if (booking.status !== 'approved') return booking
  const snap = booking.offerSnapshot || {}
  const live = snap.offerId ? await Offer.findById(snap.offerId) : null
  const offer = live || { providerOfferId: snap.providerOfferId, data: { raw: snap.raw || { sandbox: Boolean(snap.sandbox) }, lastTicketingDate: snap.lastTicketingDate } }
  const provider = await Provider.findOne({ code: booking.providerCode })
  const traveller = await Employee.findById(booking.traveller)
  if (!provider || !offer.providerOfferId || !traveller) {
    booking.events.push({ type: 'fulfilment_blocked', message: 'Approved, but the supplier offer is no longer available. Search again and rebook.', actor: 'System' })
    await booking.save()
    return booking
  }
  booking.status = 'booking_pending'
  booking.events.push({ type: 'sent_to_supplier', message: `Sent to ${booking.supplier || booking.providerCode} after approval`, actor })
  return sendToSupplier(booking, offer, provider, traveller, actor)
}

export async function reconcileBooking(booking) {
  const provider = await Provider.findOne({ code: booking.providerCode })
  if (!provider) throw new HttpError(422, 'Unknown provider')
  if (!booking.providerRef) return { found: false, status: 'unknown', note: 'No provider reference was returned; check the supplier extranet by client reference ' + booking.reference }
  const res = await callProvider(provider, 'retrieve', { providerRef: booking.providerRef, reference: booking.reference }, { organization: booking.organization })
  return { found: res.found, status: res.status }
}

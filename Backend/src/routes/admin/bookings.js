import { Router } from 'express'
import { z } from 'zod'
import { allow, platformAudit, requireReason } from '../../middleware/platform.js'
import { Booking } from '../../models/Operations.js'
import { Employee } from '../../models/Structure.js'
import { Offer, Provider, ProviderApiLog, SearchSession } from '../../models/Platform.js'
import { book, reconcileBooking, revalidate, search, sendToSupplier } from '../../services/bookingEngine.js'
import { callProvider } from '../../providers/gateway.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { daysAgo, eq, listPage, oid, orgFilter, sendCsv, textFilter } from './common.js'

const router = Router()
const actor = (req) => `${req.user.firstName} ${req.user.lastName}`

const bookingRow = (b) => ({
  id: b._id, reference: b.reference, type: b.type, organisation: b.organization?.legalName, organisationId: b.organization?._id,
  traveller: b.traveller ? `${b.traveller.firstName} ${b.traveller.lastName}` : '', origin: b.origin, destination: b.destination, hotelName: b.hotelName,
  startDate: b.startDate, endDate: b.endDate, status: b.status, outcome: b.outcome, policyStatus: b.policyStatus, amount: b.amount, currency: b.currency,
  supplier: b.supplier, providerCode: b.providerCode, providerRef: b.providerRef, pnr: b.pnr, ticketingDeadline: b.ticketingDeadline, dispatchStatus: b.dispatchStatus, createdAt: b.createdAt,
})

const populate = [{ path: 'organization', select: 'legalName' }, { path: 'traveller', select: 'firstName lastName email' }]

function bookingFilters(req) {
  const q = req.query
  const f = { ...orgFilter(req), ...eq(q.type, 'type'), ...eq(q.status, 'status'), ...eq(q.provider, 'providerCode'), ...textFilter(q.q, ['reference', 'pnr', 'providerRef', 'destination', 'hotelName']) }
  if (q.attention === 'true') f.$or = [{ status: { $in: ['booking_pending', 'failed'] } }, { outcome: 'unknown' }]
  return f
}

router.get('/', allow('bookings'), asyncHandler(async (req, res) => {
  res.json(await listPage(Booking, bookingFilters(req), req, { populate, map: bookingRow }))
}))

router.get('/export', allow('bookings'), asyncHandler(async (req, res) => {
  const rows = (await Booking.find(bookingFilters(req)).sort({ createdAt: -1 }).limit(10000).populate(populate).lean()).map(bookingRow)
  await platformAudit(req, { action: 'bookings_exported', category: 'export', entityType: 'Booking', message: `${rows.length} rows` })
  sendCsv(res, 'bookings.csv', rows, ['reference', 'type', 'organisation', 'traveller', 'origin', 'destination', 'startDate', 'status', 'policyStatus', 'amount', 'currency', 'supplier', 'providerRef'].map((k) => ({ label: k, value: k })))
}))

// Dashboard header + side panels for the Flights / Hotels / Ground Transport pages.
router.get('/engine/:vertical', allow('bookings'), asyncHandler(async (req, res) => {
  const vertical = req.params.vertical
  if (!['flight', 'hotel', 'ground'].includes(vertical)) throw new HttpError(404, 'Unknown vertical')
  const hour = new Date(Date.now() - 3600000)
  const day = daysAgo(1)
  const [searchesHour, searchesDay, sessions, approvals, pendingConf, deadlines, recent, providers] = await Promise.all([
    SearchSession.countDocuments({ vertical, createdAt: { $gte: hour } }),
    SearchSession.countDocuments({ vertical, createdAt: { $gte: day } }),
    SearchSession.find({ vertical, createdAt: { $gte: day } }).select('providersQueried providersResponded').lean(),
    Booking.countDocuments({ type: vertical, status: 'awaiting_approval' }),
    Booking.countDocuments({ type: vertical, status: 'booking_pending' }),
    vertical === 'flight' ? Booking.find({ type: 'flight', status: 'confirmed', ticketingDeadline: { $gte: new Date(), $lte: new Date(Date.now() + 48 * 3600000) } }).sort({ ticketingDeadline: 1 }).limit(6).populate(populate).lean() : [],
    Booking.find({ type: vertical }).sort({ createdAt: -1 }).limit(6).populate(populate).lean(),
    Provider.find({ vertical: { $in: [vertical, 'multi'] } }).lean(),
  ])
  const health = await ProviderApiLog.aggregate([
    { $match: { createdAt: { $gte: day }, providerCode: { $in: providers.map((p) => p.code) } } },
    { $group: { _id: '$providerCode', total: { $sum: 1 }, ok: { $sum: { $cond: ['$ok', 1, 0] } }, timeouts: { $sum: { $cond: [{ $eq: ['$errorType', 'timeout'] }, 1, 0] } }, avg: { $avg: '$durationMs' }, last: { $max: '$createdAt' } } },
  ])
  const queried = sessions.reduce((s, x) => s + (x.providersQueried?.length || 0), 0)
  const responded = sessions.reduce((s, x) => s + (x.providersResponded?.length || 0), 0)
  let dispatch = null
  if (vertical === 'ground') {
    const rows = await Booking.aggregate([{ $match: { type: 'ground', createdAt: { $gte: daysAgo(7) } } }, { $group: { _id: '$dispatchStatus', n: { $sum: 1 } } }])
    dispatch = Object.fromEntries(rows.map((r) => [r._id || 'unassigned', r.n]))
  }
  res.json({
    kpis: { searchesHour, searchesDay, supplierResponses: { responded, queried }, approvals, pendingConfirmation: pendingConf, deadlines: deadlines.length },
    providers: providers.map((p) => { const h = health.find((x) => x._id === p.code); return { code: p.code, name: p.name, environment: p.environment, health: p.health, status: p.status, success: h ? Math.round((h.ok / h.total) * 1000) / 10 : null, timeouts: h ? Math.round((h.timeouts / h.total) * 1000) / 10 : null, errors: h ? Math.round(((h.total - h.ok) / h.total) * 1000) / 10 : null, avgMs: h ? Math.round(h.avg) : null, lastAt: h?.last } }),
    deadlines: deadlines.map(bookingRow), recent: recent.map(bookingRow), dispatch,
  })
}))

const flightSchema = z.object({
  organization: z.string(), origin: z.string().trim().toUpperCase().length(3), destination: z.string().trim().toUpperCase().length(3),
  departDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  adults: z.coerce.number().int().min(1).max(9).default(1), children: z.coerce.number().int().min(0).max(8).default(0), infants: z.coerce.number().int().min(0).max(4).default(0),
  cabin: z.enum(['economy', 'premium_economy', 'business', 'first']).default('economy'), nonStop: z.boolean().optional(), currency: z.string().length(3).optional(), international: z.boolean().optional(),
})
const hotelSchema = z.object({
  organization: z.string(), cityCode: z.string().trim().toUpperCase().min(3).max(3), destinationName: z.string().max(80).optional(),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rooms: z.coerce.number().int().min(1).max(5).default(1), adults: z.coerce.number().int().min(1).max(10).default(1), children: z.coerce.number().int().min(0).max(6).default(0), childAges: z.array(z.coerce.number().int().min(0).max(17)).max(6).optional(), currency: z.string().length(3).optional(),
}).refine((d) => d.checkOut > d.checkIn, { message: 'Check-out must be after check-in', path: ['checkOut'] })
const groundSchema = z.object({
  organization: z.string(), serviceType: z.enum(['airport_transfer', 'point_to_point', 'hourly', 'shuttle', 'event']).default('airport_transfer'),
  pickup: z.string().trim().min(3).max(200), dropoff: z.string().trim().min(3).max(200), pickupAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid pickup time'),
  passengers: z.coerce.number().int().min(1).max(60).default(1), bags: z.coerce.number().int().min(0).max(60).default(1), vehicleClass: z.string().max(40).optional(), flightNumber: z.string().max(10).optional(), currency: z.string().length(3).optional(),
})
const SCHEMAS = { flight: flightSchema, hotel: hotelSchema, ground: groundSchema }

router.post('/search/:vertical', allow('bookings', 'write'), asyncHandler(async (req, res) => {
  const schema = SCHEMAS[req.params.vertical]
  if (!schema) throw new HttpError(404, 'Unknown vertical')
  const criteria = validate(schema, req.body)
  const organizationId = oid(criteria.organization, 'organisation')
  const result = await search(req.params.vertical, criteria, { organizationId, user: req.user, correlationId: req.correlationId })
  res.json(result)
}))

router.get('/search/:searchId', allow('bookings'), asyncHandler(async (req, res) => {
  const offers = await Offer.find({ searchId: String(req.params.searchId) }).lean()
  if (!offers.length) throw new HttpError(410, 'Search results expired. Please search again.')
  const { publicOffer } = await import('../../services/bookingEngine.js')
  res.json({ offers: offers.map(publicOffer) })
}))

router.post('/offers/:id/revalidate', allow('bookings', 'write'), asyncHandler(async (req, res) => {
  res.json(await revalidate(oid(req.params.id)))
}))

router.get('/travellers', allow('bookings'), asyncHandler(async (req, res) => {
  const org = oid(req.query.organization, 'organisation')
  const travellers = await Employee.find({ organization: org, status: { $ne: 'inactive' }, ...textFilter(req.query.q, ['firstName', 'lastName', 'email']) }).select('firstName lastName email phone costCentre department').limit(25).populate('costCentre', 'name code').lean()
  res.json({ travellers: travellers.map((t) => ({ id: t._id, name: `${t.firstName} ${t.lastName}`, email: t.email, phone: t.phone, costCentre: t.costCentre })) })
}))

const bookSchema = z.object({
  offerId: z.string(), travellerId: z.string(), idempotencyKey: z.string().min(8).max(80), acceptedTotal: z.number(),
  purpose: z.string().max(200).optional(), specialRequests: z.string().max(300).optional(),
})

router.post('/book', allow('bookings', 'write'), asyncHandler(async (req, res) => {
  const d = validate(bookSchema, req.body)
  const result = await book({ ...d, offerId: oid(d.offerId), travellerId: oid(d.travellerId), user: req.user })
  if (!result.replayed) await platformAudit(req, { action: 'booking_created', category: 'booking', entityType: 'Booking', entity: result.booking._id, entityName: result.booking.reference, targetOrganization: result.booking.organization, message: `${result.booking.status} via ${result.booking.providerCode}` })
  res.status(result.replayed ? 200 : 201).json({ booking: bookingRow(result.booking.toObject ? result.booking.toObject() : result.booking), approvalRequired: Boolean(result.approvalRequired), replayed: Boolean(result.replayed) })
}))

router.get('/:id', allow('bookings'), asyncHandler(async (req, res) => {
  const b = await Booking.findById(oid(req.params.id)).populate(populate).lean()
  if (!b) throw new HttpError(404, 'Booking not found')
  res.json({ booking: { ...bookingRow(b), events: b.events, ledger: b.ledger, offer: b.offerSnapshot, purpose: b.purpose, bookedByName: b.bookedByName, driverName: b.driverName, vehicle: b.vehicle } })
}))

router.post('/:id/approve', allow('bookings', 'write'), asyncHandler(async (req, res) => {
  const reason = requireReason(req.body)
  const b = await Booking.findById(oid(req.params.id))
  if (!b || b.status !== 'awaiting_approval') throw new HttpError(409, 'Booking is not awaiting approval')
  const offer = await Offer.findById(b.offerSnapshot?.offerId)
  if (!offer) throw new HttpError(410, 'The supplier offer expired. Search again and rebook.')
  const provider = await Provider.findOne({ code: b.providerCode })
  const traveller = await Employee.findById(b.traveller)
  b.status = 'booking_pending'
  b.events.push({ type: 'approved', message: `Approved by platform: ${reason}`, actor: actor(req) })
  await sendToSupplier(b, offer, provider, traveller, actor(req))
  await platformAudit(req, { action: 'booking_approved_override', category: 'booking', entityType: 'Booking', entity: b._id, entityName: b.reference, reason, privileged: true, targetOrganization: b.organization })
  res.json({ booking: bookingRow(b.toObject()) })
}))

router.post('/:id/cancel', allow('bookings', 'write'), asyncHandler(async (req, res) => {
  const reason = requireReason(req.body)
  const b = await Booking.findById(oid(req.params.id))
  if (!b) throw new HttpError(404, 'Booking not found')
  if (['cancelled', 'completed'].includes(b.status)) throw new HttpError(409, `Booking is already ${b.status}`)
  if (b.providerRef) {
    const provider = await Provider.findOne({ code: b.providerCode })
    const r = await callProvider(provider, 'cancel', { providerRef: b.providerRef }, { organization: b.organization })
    b.events.push({ type: 'cancel_requested', message: `Supplier cancellation: ${r.status}${r.penalty ? `, penalty ${r.penalty}` : ''}`, actor: actor(req) })
    if (r.status === 'cancelled') b.status = 'cancelled'
    else b.events.push({ type: 'cancel_pending', message: 'Awaiting supplier cancellation confirmation', actor: actor(req) })
  } else {
    b.status = 'cancelled'
    b.events.push({ type: 'cancelled', message: `Cancelled before supplier confirmation: ${reason}`, actor: actor(req) })
  }
  await b.save()
  await platformAudit(req, { action: 'booking_cancelled', category: 'booking', entityType: 'Booking', entity: b._id, entityName: b.reference, reason, privileged: true, targetOrganization: b.organization })
  res.json({ booking: bookingRow(b.toObject()) })
}))

router.post('/:id/reconcile', allow('bookings', 'write'), asyncHandler(async (req, res) => {
  const b = await Booking.findById(oid(req.params.id))
  if (!b) throw new HttpError(404, 'Booking not found')
  const r = await reconcileBooking(b)
  if (r.found && r.status === 'confirmed') {
    b.status = b.type === 'flight' ? 'confirmed' : 'supplier_confirmed'
    b.outcome = 'known'
    b.events.push({ type: 'reconciled', message: 'Supplier record retrieved and confirmed', actor: actor(req) })
    await b.save()
  }
  await platformAudit(req, { action: 'booking_reconciled', category: 'reconciliation', entityType: 'Booking', entity: b._id, entityName: b.reference, message: JSON.stringify(r) })
  res.json({ result: r, booking: bookingRow(b.toObject()) })
}))

router.post('/:id/dispatch', allow('operations', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ status: z.enum(['unassigned', 'assigned', 'driver_accepted', 'en_route', 'arrived', 'in_trip', 'completed', 'cancelled']), driverName: z.string().max(80).optional(), vehicle: z.string().max(80).optional() }), req.body)
  const b = await Booking.findOne({ _id: oid(req.params.id), type: 'ground' })
  if (!b) throw new HttpError(404, 'Ground booking not found')
  b.dispatchStatus = d.status
  if (d.driverName) b.driverName = d.driverName
  if (d.vehicle) b.vehicle = d.vehicle
  if (d.status === 'completed') b.status = 'completed'
  b.events.push({ type: 'dispatch', message: `Dispatch ${d.status}${d.driverName ? ` (${d.driverName})` : ''}`, actor: actor(req) })
  await b.save()
  res.json({ booking: bookingRow(b.toObject()) })
}))

export default router

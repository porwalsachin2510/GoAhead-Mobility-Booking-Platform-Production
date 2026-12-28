import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Approval, Booking } from '../models/Operations.js'
import { Budget, Project } from '../models/Corporate.js'
import { CostCentre, Employee, fiscalRange, fiscalYearOf } from '../models/Structure.js'
import { Offer, Provider } from '../models/Platform.js'
import { requireAuth, ADMIN_ROLES } from '../middleware/auth.js'
import { book, publicOffer, revalidate, search } from '../services/bookingEngine.js'
import { callProvider } from '../providers/gateway.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'
import { buildChain, evaluateCompliance, nextApprovalRef, policyForTraveller, priorityFor } from '../utils/approvalEngine.js'

const router = Router()
router.use(requireAuth)

const OVERSIGHT = [...ADMIN_ROLES, 'travel_manager', 'finance_manager']
const BOOK_FOR_OTHERS = [...ADMIN_ROLES, 'travel_manager']
const ACTIVE = ['awaiting_approval', 'approved', 'booking_pending', 'confirmed', 'ticketed', 'request_received', 'supplier_confirmed']
const SPENT = ['confirmed', 'ticketed', 'supplier_confirmed', 'completed']
const COMMITTED = ['awaiting_approval', 'approved', 'booking_pending', 'request_received']
const DAY = 86400000
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100
const name = (e) => (e ? `${e.firstName || ''} ${e.lastName || ''}`.trim() : '')
const objId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference')
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

function mask(value, keep = 2) {
  const s = String(value || '').replace(/\s/g, '')
  if (!s) return ''
  return `${s[0]}${'*'.repeat(Math.max(s.length - keep - 1, 3))}${s.slice(-keep)}`
}

function scope(req) {
  const base = { organization: req.orgId }
  if (OVERSIGHT.includes(req.user.role)) return base
  const me = req.user.employee
  return { ...base, $or: [{ traveller: me || null }, { bookedBy: req.user._id }] }
}

async function loadBooking(req, id) {
  assertObjectId(id)
  const b = await Booking.findOne({ _id: id, ...scope(req) })
  if (!b) throw new HttpError(404, 'Booking not found')
  return b
}

function completeness(e) {
  const fields = [e.firstName, e.lastName, e.email, e.phone, e.designation, e.department, e.costCentre, e.manager || e.approver, e.dateOfBirth, e.gender, e.nationality]
  return Math.round((fields.filter(Boolean).length / fields.length) * 100)
}

const travellerView = (e) => e && ({
  id: e._id, name: name(e), firstName: e.firstName, lastName: e.lastName, code: e.employeeCode, designation: e.designation, email: e.email,
  phone: e.phone ? `${e.phoneCountryCode || '+91'} ${e.phone}` : '', department: e.department?.name, departmentId: e.department?._id,
  costCentre: e.costCentre ? { id: e.costCentre._id, code: e.costCentre.code, name: e.costCentre.name } : null,
  manager: name(e.approver || e.manager), dateOfBirth: e.dateOfBirth, gender: e.gender, nationality: e.nationality, status: e.status, profile: completeness(e),
})
const travellerPopulate = [{ path: 'department', select: 'name' }, { path: 'costCentre', select: 'code name' }, { path: 'manager', select: 'firstName lastName' }, { path: 'approver', select: 'firstName lastName' }]

function row(b) {
  return {
    id: b._id, reference: b.reference, type: b.type, status: b.status, policyStatus: b.policyStatus, outcome: b.outcome,
    traveller: b.traveller ? { id: b.traveller._id, name: name(b.traveller), code: b.traveller.employeeCode } : null,
    department: b.department?.name, costCentre: b.costCentre?.code, origin: b.origin, destination: b.destination, hotelName: b.hotelName,
    startDate: b.startDate, endDate: b.endDate, amount: b.amount, currency: b.currency, supplier: b.supplier, pnr: b.pnr,
    flightNumber: b.offerSnapshot?.itineraries?.[0]?.segments?.[0]?.flightNumber, vehicleClass: b.offerSnapshot?.vehicleClass,
    cancellation: b.cancellation?.status || null, refund: b.refund?.status || null, createdAt: b.createdAt,
  }
}
const listPopulate = [{ path: 'traveller', select: 'firstName lastName employeeCode' }, { path: 'department', select: 'name' }, { path: 'costCentre', select: 'code' }]

const listSchema = z.object({
  tab: z.enum(['all', 'flight', 'hotel', 'ground', 'pending', 'upcoming', 'past', 'cancelled']).default('all'),
  status: z.string().max(30).optional(),
  policy: z.enum(['within_policy', 'out_of_policy']).optional(),
  department: objId.optional(),
  q: z.string().trim().max(80).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
})

router.get('/', asyncHandler(async (req, res) => {
  const f = validate(listSchema, req.query)
  const now = new Date()
  const base = scope(req)
  const and = []
  if (['flight', 'hotel', 'ground'].includes(f.tab)) and.push({ type: f.tab })
  if (f.tab === 'pending') and.push({ status: 'awaiting_approval' })
  if (f.tab === 'upcoming') and.push({ status: { $in: ACTIVE }, startDate: { $gte: now } })
  if (f.tab === 'past') and.push({ endDate: { $lt: now }, status: { $nin: ['cancelled', 'rejected'] } })
  if (f.tab === 'cancelled') and.push({ status: { $in: ['cancelled', 'rejected'] } })
  if (f.status) and.push({ status: f.status })
  if (f.policy) and.push({ policyStatus: f.policy })
  if (f.department) and.push({ department: f.department })
  const from = f.from ? new Date(f.from) : null
  const to = f.to ? new Date(f.to) : null
  if (from && !Number.isNaN(from.getTime())) and.push({ startDate: { $gte: from } })
  if (to && !Number.isNaN(to.getTime())) and.push({ startDate: { $lte: new Date(to.getTime() + DAY - 1) } })
  if (f.q) {
    const rx = new RegExp(escapeRegex(f.q), 'i')
    const t = await Employee.find({ organization: req.orgId, $or: [{ firstName: rx }, { lastName: rx }, { employeeCode: rx }] }).select('_id').lean()
    and.push({ $or: [{ reference: rx }, { pnr: rx }, { origin: rx }, { destination: rx }, { hotelName: rx }, { traveller: { $in: t.map((x) => x._id) } }] })
  }
  const filter = and.length ? { ...base, $and: and } : base
  const next30 = new Date(now.getTime() + 30 * DAY)
  const [items, total, all, upcoming, pending, confirmed, cancelled, counts] = await Promise.all([
    Booking.find(filter).sort({ createdAt: -1 }).skip((f.page - 1) * f.limit).limit(f.limit).populate(listPopulate).lean(),
    Booking.countDocuments(filter),
    Booking.countDocuments(base),
    Booking.countDocuments({ ...base, status: { $in: ACTIVE }, startDate: { $gte: now, $lte: next30 } }),
    Booking.countDocuments({ ...base, status: 'awaiting_approval' }),
    Booking.countDocuments({ ...base, status: { $in: SPENT } }),
    Booking.countDocuments({ ...base, status: { $in: ['cancelled', 'rejected'] } }),
    Booking.aggregate([{ $match: base }, { $group: { _id: '$type', n: { $sum: 1 } } }]),
  ])
  const byType = Object.fromEntries(counts.map((c) => [c._id, c.n]))
  res.json({ items: items.map(row), total, page: f.page, limit: f.limit, stats: { total: all, upcoming, pending, confirmed, cancelled, byType } })
}))

router.get('/travellers', asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60)
  const filter = { organization: req.orgId, status: { $ne: 'inactive' } }
  if (!BOOK_FOR_OTHERS.includes(req.user.role)) filter._id = req.user.employee || null
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i')
    filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }, { employeeCode: rx }, { designation: rx }]
  }
  const list = await Employee.find(filter).sort({ firstName: 1 }).limit(12).populate(travellerPopulate).lean()
  res.json({ travellers: list.map(travellerView), canBookForOthers: BOOK_FOR_OTHERS.includes(req.user.role), self: req.user.employee || null })
}))

async function budgetFor(org, departmentId) {
  if (!departmentId) return null
  const fy = fiscalYearOf(new Date())
  const budget = await Budget.findOne({ organization: org, fiscalYear: fy, scopeType: 'department', scopeRef: departmentId, status: 'active' }).lean()
  if (!budget) return null
  const { from, to } = fiscalRange(fy)
  const agg = await Booking.aggregate([
    { $match: { organization: new mongoose.Types.ObjectId(String(org)), department: new mongoose.Types.ObjectId(String(departmentId)), startDate: { $gte: from, $lt: to }, status: { $in: [...SPENT, ...COMMITTED] } } },
    { $group: { _id: { $in: ['$status', SPENT] }, sum: { $sum: '$amount' } } },
  ])
  const spent = agg.find((a) => a._id === true)?.sum || 0
  const committed = agg.find((a) => a._id === false)?.sum || 0
  return { fiscalYear: fy, amount: budget.amount, spent: round2(spent), committed: round2(committed), available: round2(budget.amount - spent - committed), currency: budget.currency, scope: budget.scopeName }
}

function policyView(p) {
  if (!p) return null
  const lvl = [...(p.approvalLevels || [])].sort((a, b) => a.level - b.level)
  return {
    id: p._id, name: p.name, version: p.version, currency: p.currency || 'INR',
    flight: { domestic: p.flight?.domestic || null, international: p.flight?.international || null },
    hotel: { maxPerNight: p.hotel?.maxPerNight, maxPerNightIntl: p.hotel?.maxPerNightIntl, maxNights: p.hotel?.maxNights },
    ground: { vehicles: p.ground?.vehicles || [] },
    approvalThreshold: lvl[0]?.maxAmount ?? p.rules?.approvalRequiredAbove ?? null,
    approvalLevels: lvl.map((l) => ({ level: l.level, role: l.approverRole, minAmount: l.minAmount, maxAmount: l.maxAmount })),
  }
}

router.get('/context', asyncHandler(async (req, res) => {
  const id = String(req.query.traveller || req.user.employee || '')
  assertObjectId(id, 'traveller')
  if (!BOOK_FOR_OTHERS.includes(req.user.role) && String(req.user.employee) !== id) throw new HttpError(403, 'You can only book travel for yourself')
  const t = await Employee.findOne({ _id: id, organization: req.orgId }).populate(travellerPopulate).lean()
  if (!t) throw new HttpError(404, 'Traveller not found')
  const [policy, budget, costCentres, projects] = await Promise.all([
    policyForTraveller(req.orgId, t, new Date()),
    budgetFor(req.orgId, t.department?._id),
    CostCentre.find({ organization: req.orgId, status: { $ne: 'inactive' } }).select('code name').sort({ code: 1 }).lean(),
    Project.find({ organization: req.orgId, status: { $nin: ['closed', 'inactive', 'archived'] } }).select('code name').sort({ code: 1 }).limit(100).lean(),
  ])
  res.json({
    traveller: travellerView(t), policy: policyView(policy), budget,
    costCentres: costCentres.map((c) => ({ id: c._id, code: c.code, name: c.name })),
    projects: projects.map((p) => ({ id: p._id, code: p.code, name: p.name })),
    requester: { name: actorName(req.user), role: req.user.role, email: req.user.email },
  })
}))

const flightSchema = z.object({
  origin: z.string().trim().toUpperCase().length(3, 'Use a 3-letter airport code'), destination: z.string().trim().toUpperCase().length(3, 'Use a 3-letter airport code'),
  departDate: dateStr, returnDate: dateStr.optional().or(z.literal('')),
  adults: z.coerce.number().int().min(1).max(9).default(1), children: z.coerce.number().int().min(0).max(8).default(0), infants: z.coerce.number().int().min(0).max(4).default(0),
  cabin: z.enum(['economy', 'premium_economy', 'business', 'first']).default('economy'), nonStop: z.boolean().optional(), international: z.boolean().optional(),
}).refine((d) => d.origin !== d.destination, { message: 'Origin and destination must differ', path: ['destination'] })
  .refine((d) => !d.returnDate || d.returnDate >= d.departDate, { message: 'Return date must be after departure', path: ['returnDate'] })
const hotelSchema = z.object({
  cityCode: z.string().trim().toUpperCase().length(3, 'Use a 3-letter city code'), destinationName: z.string().max(80).optional(), checkIn: dateStr, checkOut: dateStr,
  rooms: z.coerce.number().int().min(1).max(5).default(1), adults: z.coerce.number().int().min(1).max(10).default(1), children: z.coerce.number().int().min(0).max(6).default(0),
}).refine((d) => d.checkOut > d.checkIn, { message: 'Check-out must be after check-in', path: ['checkOut'] })
const groundSchema = z.object({
  serviceType: z.enum(['airport_transfer', 'point_to_point', 'hourly', 'shuttle', 'event']).default('airport_transfer'),
  pickup: z.string().trim().min(3).max(200), dropoff: z.string().trim().min(3).max(200), date: dateStr, time: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM'),
  passengers: z.coerce.number().int().min(1).max(60).default(1), bags: z.coerce.number().int().min(0).max(60).default(1), vehicleClass: z.string().max(40).optional(),
})
const SEARCH = { flight: flightSchema, hotel: hotelSchema, ground: groundSchema }

router.post('/search/:vertical', asyncHandler(async (req, res) => {
  const schema = SEARCH[req.params.vertical]
  if (!schema) throw new HttpError(404, 'Unknown travel service')
  const c = validate(schema, req.body)
  const criteria = req.params.vertical === 'flight'
    ? { ...c, from: c.origin, to: c.destination, returnDate: c.returnDate || undefined, international: c.international ?? false, currency: 'INR' }
    : req.params.vertical === 'ground' ? { ...c, pickupAt: `${c.date}T${c.time}:00`, currency: 'INR' } : { ...c, currency: 'INR' }
  const result = await search(req.params.vertical, criteria, { organizationId: req.orgId, user: req.user, correlationId: req.correlationId })
  res.json({ ...result, criteria })
}))

async function ownOffer(req, id) {
  assertObjectId(id, 'offer')
  const o = await Offer.findOne({ _id: id, organization: req.orgId })
  if (!o) throw new HttpError(410, 'This fare has expired. Please search again.')
  return o
}

router.get('/search/:searchId', asyncHandler(async (req, res) => {
  const offers = await Offer.find({ searchId: String(req.params.searchId).slice(0, 60), organization: req.orgId }).lean()
  if (!offers.length) throw new HttpError(410, 'Search results expired. Please search again.')
  res.json({ offers: offers.map(publicOffer) })
}))

router.get('/offers/:id', asyncHandler(async (req, res) => {
  res.json({ offer: publicOffer(await ownOffer(req, req.params.id)) })
}))

router.post('/offers/:id/revalidate', asyncHandler(async (req, res) => {
  await ownOffer(req, req.params.id)
  res.json(await revalidate(req.params.id))
}))

const passengerSchema = z.object({
  title: z.enum(['Mr', 'Mrs', 'Ms', 'Dr', 'Mx']), firstName: z.string().trim().min(1).max(60), middleName: z.string().trim().max(60).optional().or(z.literal('')), lastName: z.string().trim().min(1).max(60),
  dateOfBirth: dateStr, gender: z.enum(['male', 'female', 'non_binary', 'undisclosed']), nationality: z.string().trim().min(2).max(40), type: z.enum(['adult', 'child', 'infant']).default('adult'),
  email: z.string().trim().email(), phone: z.string().trim().min(6).max(20),
  document: z.object({ type: z.enum(['passport', 'national_id']), number: z.string().trim().min(5).max(20), issuingCountry: z.string().trim().min(2).max(40), issueDate: dateStr.optional().or(z.literal('')), expiryDate: dateStr }).optional(),
  frequentFlyer: z.string().trim().max(30).optional().or(z.literal('')), meal: z.string().max(30).optional(), seat: z.string().max(20).optional(), specialAssistance: z.string().max(200).optional().or(z.literal('')),
})
const bookSchema = z.object({
  offerId: objId, travellerId: objId, idempotencyKey: z.string().min(8).max(80), acceptedTotal: z.number(),
  purpose: z.string().trim().min(2).max(200), costCentre: objId.optional(), project: objId.optional().or(z.literal('')), notesToApprover: z.string().trim().max(500).optional().or(z.literal('')),
  passenger: passengerSchema.optional(),
  emergencyContact: z.object({ name: z.string().trim().min(2).max(80), relationship: z.string().max(30), phone: z.string().trim().min(6).max(20), email: z.string().trim().email().optional().or(z.literal('')) }).optional(),
  consent: z.literal(true, { errorMap: () => ({ message: 'Confirm the details and fare rules to continue' }) }),
})

router.post('/', asyncHandler(async (req, res) => {
  const d = validate(bookSchema, req.body)
  if (!BOOK_FOR_OTHERS.includes(req.user.role) && String(req.user.employee) !== d.travellerId) throw new HttpError(403, 'You can only book travel for yourself')
  const offer = await ownOffer(req, d.offerId)
  if (d.costCentre && !(await CostCentre.exists({ _id: d.costCentre, organization: req.orgId }))) throw new HttpError(422, 'Cost centre does not belong to your organisation')
  if (d.project && !(await Project.exists({ _id: d.project, organization: req.orgId }))) throw new HttpError(422, 'Project does not belong to your organisation')
  if (offer.vertical === 'flight' && !d.passenger) throw new HttpError(422, 'Passenger details are required for flights', { passenger: 'Required' })
  if (d.passenger?.document?.type === 'passport') {
    const lastLeg = offer.data?.itineraries?.at(-1)?.segments?.at(-1)?.arriveAt
    const minExpiry = new Date(new Date(lastLeg || Date.now()).getTime() + 182 * DAY)
    if (new Date(d.passenger.document.expiryDate) < minExpiry) throw new HttpError(422, 'Passport must be valid for at least 6 months after the return date', { expiryDate: 'Passport expires too soon' })
  }

  const result = await book({ offerId: offer._id, travellerId: d.travellerId, idempotencyKey: d.idempotencyKey, acceptedTotal: d.acceptedTotal, purpose: d.purpose, costCentre: d.costCentre, user: req.user })
  const b = result.booking
  if (result.replayed) return res.json({ booking: { id: b._id, reference: b.reference, status: b.status }, replayed: true })

  const p = d.passenger
  b.bookingChannel = String(req.user.employee) === d.travellerId ? 'employee_self_booking' : 'corporate_admin'
  if (d.project) b.project = d.project
  b.notesToApprover = d.notesToApprover || undefined
  b.passengers = offer.vertical === 'flight' ? 1 : b.passengers
  if (p) {
    b.passengerDetails = {
      title: p.title, firstName: p.firstName, middleName: p.middleName || '', lastName: p.lastName, dateOfBirth: p.dateOfBirth, gender: p.gender, nationality: p.nationality, type: p.type,
      email: p.email, phone: p.phone, frequentFlyer: p.frequentFlyer ? mask(p.frequentFlyer, 4) : '', meal: p.meal, seat: p.seat, specialAssistance: p.specialAssistance || '',
      document: p.document ? { type: p.document.type, numberMasked: mask(p.document.number), issuingCountry: p.document.issuingCountry, issueDate: p.document.issueDate || null, expiryDate: p.document.expiryDate } : null,
    }
  }
  if (d.emergencyContact) b.emergencyContact = d.emergencyContact
  b.events.push({ type: 'submitted', message: result.approvalRequired ? 'Request submitted for approval' : 'Within policy, sent to supplier', actor: actorName(req.user) })

  let approval = null
  if (result.approvalRequired) {
    const traveller = await Employee.findOne({ _id: d.travellerId, organization: req.orgId }).lean()
    const policy = await policyForTraveller(req.orgId, traveller, new Date())
    approval = new Approval({
      organization: req.orgId, reference: await nextApprovalRef(req.orgId), booking: b._id, traveller: traveller._id, requestType: b.type, amount: b.amount,
      policy: policy?._id, policyStatus: b.policyStatus, exceptions: evaluateCompliance(b, policy), priority: priorityFor(b.amount, b.policyStatus, b.startDate),
      justification: d.notesToApprover || d.purpose, channel: b.bookingChannel === 'employee_self_booking' ? 'Self Booking (Web)' : 'Travel Desk (Web)', ip: req.ip, device: String(req.headers['user-agent'] || '').slice(0, 120),
      comments: [{ by: actorName(req.user), action: 'Submitted', comment: d.notesToApprover || 'Request submitted for approval.' }],
    })
    await buildChain(approval, { traveller, policy })
    await approval.save()
    const first = approval.steps[0]
    if (first) b.events.push({ type: 'assigned', message: `Assigned to ${first.delegateName || first.approverName} (${first.role})`, actor: 'System' })
  }
  await b.save()
  await audit(req, { action: 'booking.created', entityType: 'booking', entity: b._id, entityName: b.reference, message: `${b.type} booking ${b.reference} (${b.status})`, meta: { approval: approval?.reference } })
  res.status(201).json({ booking: { id: b._id, reference: b.reference, status: b.status }, approvalRequired: Boolean(result.approvalRequired), approval: approval ? { id: approval._id, reference: approval.reference } : null })
}))

function refundEstimate(b) {
  const snap = b.offerSnapshot || {}
  const pr = snap.pricing || b.ledger || {}
  const supplier = round2(pr.supplierCost ?? b.amount)
  const fees = round2((pr.markup || 0) + (pr.serviceFee || 0) + (pr.tax || 0))
  const refundable = snap.refundable ?? (b.type === 'hotel' ? snap.refundable : false)
  const hoursToStart = (new Date(b.startDate) - Date.now()) / 3600000
  const taxesPart = b.type === 'flight' ? round2(supplier - (snap.baseAmount ? round2(supplier * (snap.baseAmount / (snap.supplierAmount || 1))) : supplier * 0.82)) : 0
  let penalty
  if (b.type === 'ground') penalty = hoursToStart < 2 ? round2(supplier * 0.5) : 0
  else if (refundable) penalty = hoursToStart < 24 ? round2(supplier * 0.25) : round2(supplier * 0.1)
  else penalty = round2((supplier - taxesPart) * 0.9)
  const airlineFee = b.type === 'flight' && !refundable ? round2(supplier * 0.05) : 0
  const nonRefundableTaxes = b.type === 'flight' && !refundable ? round2(taxesPart * 0.5) : 0
  const approved = Math.max(0, round2(supplier - penalty - airlineFee - nonRefundableTaxes))
  return { originalAmount: round2(b.amount), supplierRefundable: supplier, supplierPenalty: penalty, airlineFee, nonRefundableTaxes, serviceFee: fees, approvedAmount: approved, refundable: Boolean(refundable) }
}

router.get('/:id', asyncHandler(async (req, res) => {
  const b = await loadBooking(req, req.params.id)
  await b.populate([{ path: 'traveller', populate: travellerPopulate }, { path: 'costCentre', select: 'code name' }, { path: 'project', select: 'code name' }, { path: 'department', select: 'name' }])
  const approval = await Approval.findOne({ booking: b._id, organization: req.orgId }).sort({ createdAt: -1 }).populate('policy', 'name version').lean()
  const policy = approval?.policy || null
  const o = b.toObject()
  const snap = { ...(o.offerSnapshot || {}) }
  delete snap.raw
  const canWithdraw = b.status === 'awaiting_approval' && approval?.status === 'pending' && !approval.steps.some((s) => ['approved', 'rejected', 'changes_requested'].includes(s.status))
  res.json({
    booking: {
      ...row(o), traveller: travellerView(o.traveller), costCentre: o.costCentre, project: o.project, purpose: o.purpose, notesToApprover: o.notesToApprover, bookedByName: o.bookedByName,
      bookingChannel: o.bookingChannel, providerRef: o.providerRef, ticketNumber: o.ticketNumber, ticketingDeadline: o.ticketingDeadline, offer: snap, ledger: o.ledger,
      passengerDetails: o.passengerDetails, emergencyContact: o.emergencyContact, amendments: o.amendments || [], cancellation: o.cancellation?.status ? o.cancellation : null,
      refund: o.refund?.status ? o.refund : null, events: o.events || [], driverName: o.driverName, vehicle: o.vehicle, dispatchStatus: o.dispatchStatus,
    },
    approval: approval && { id: approval._id, reference: approval.reference, status: approval.status, steps: approval.steps, comments: approval.comments.filter((c) => c.shared !== false), exceptions: approval.exceptions, slaDueAt: approval.slaDueAt, priority: approval.priority, requestedAt: approval.requestedAt, decidedAt: approval.decidedAt },
    policy: policy && { name: policy.name, version: policy.version },
    refundEstimate: ['confirmed', 'ticketed', 'supplier_confirmed', 'approved', 'booking_pending', 'awaiting_approval'].includes(b.status) || b.refund?.status ? refundEstimate(b) : null,
    actions: { canWithdraw, canAmend: ['confirmed', 'ticketed', 'supplier_confirmed'].includes(b.status) && !b.cancellation?.status, canCancel: ['confirmed', 'ticketed', 'supplier_confirmed', 'approved', 'booking_pending'].includes(b.status) && !b.cancellation?.status },
  })
}))

router.post('/:id/withdraw', asyncHandler(async (req, res) => {
  const { reason } = validate(z.object({ reason: z.string().trim().min(3).max(300) }), req.body)
  const b = await loadBooking(req, req.params.id)
  const a = await Approval.findOne({ booking: b._id, organization: req.orgId, status: 'pending' })
  if (b.status !== 'awaiting_approval' || !a) throw new HttpError(409, 'Only requests awaiting approval can be withdrawn')
  if (a.steps.some((s) => ['approved', 'rejected', 'changes_requested'].includes(s.status))) throw new HttpError(409, 'An approver has already acted on this request')
  const actor = actorName(req.user)
  a.status = 'cancelled'
  a.decidedAt = new Date()
  a.decidedBy = actor
  a.slaDueAt = null
  a.steps.forEach((s) => { if (['pending', 'waiting'].includes(s.status)) s.status = 'skipped' })
  a.comments.push({ by: actor, action: 'Withdrawn', comment: reason })
  b.status = 'cancelled'
  b.events.push({ type: 'withdrawn', message: `Request withdrawn: ${reason}`, actor })
  await Promise.all([a.save(), b.save()])
  await audit(req, { action: 'booking.withdrawn', entityType: 'booking', entity: b._id, entityName: b.reference, message: reason })
  res.json({ ok: true, status: b.status })
}))

router.post('/:id/amend', asyncHandler(async (req, res) => {
  const d = validate(z.object({
    changeType: z.enum(['date_change', 'time_change', 'reroute', 'name_correction', 'room_change', 'pickup_change', 'other']),
    preferredDate: dateStr.optional().or(z.literal('')), preferredTime: z.string().max(20).optional(), reason: z.string().trim().min(5).max(300),
  }), req.body)
  const b = await loadBooking(req, req.params.id)
  if (!['confirmed', 'ticketed', 'supplier_confirmed'].includes(b.status) || b.cancellation?.status) throw new HttpError(409, 'Only confirmed bookings can be amended')
  if (b.amendments.some((a) => ['requested', 'in_review'].includes(a.status))) throw new HttpError(409, 'An amendment request is already open for this booking')
  const ref = `AMD-${b.reference}-${b.amendments.length + 1}`
  const actor = actorName(req.user)
  b.amendments.push({ reference: ref, changeType: d.changeType, preferredDate: d.preferredDate || undefined, preferredTime: d.preferredTime, reason: d.reason, requestedBy: actor })
  b.events.push({ type: 'amendment_requested', message: `${d.changeType.replace('_', ' ')} requested (${ref}). GoAhead operations will confirm the supplier charge.`, actor })
  await b.save()
  await audit(req, { action: 'booking.amendment_requested', entityType: 'booking', entity: b._id, entityName: b.reference, message: ref, meta: d })
  res.status(201).json({ reference: ref })
}))

router.post('/:id/cancel', asyncHandler(async (req, res) => {
  const d = validate(z.object({
    scope: z.enum(['entire', 'passenger', 'segment']).default('entire'), segments: z.array(z.string().max(40)).max(6).default([]),
    reason: z.enum(['change_of_plans', 'meeting_cancelled', 'medical', 'visa_issue', 'duplicate_booking', 'other']), notes: z.string().trim().min(5).max(500),
    acknowledged: z.literal(true, { errorMap: () => ({ message: 'Confirm that you reviewed the cancellation charges' }) }),
  }), req.body)
  const b = await loadBooking(req, req.params.id)
  if (b.cancellation?.status) throw new HttpError(409, 'A cancellation request already exists for this booking')
  if (!['confirmed', 'ticketed', 'supplier_confirmed', 'approved', 'booking_pending'].includes(b.status)) throw new HttpError(409, `A ${b.status.replace('_', ' ')} booking cannot be cancelled`)
  const actor = actorName(req.user)
  const now = new Date()
  const est = refundEstimate(b)
  b.cancellation = { reference: `CXL-${b.reference}`, scope: d.scope, segments: d.segments, reason: d.reason, notes: d.notes, requestedBy: actor, requestedByRole: req.user.role, requestedAt: now, status: 'requested' }
  b.events.push({ type: 'cancellation_requested', message: `Cancellation requested: ${d.reason.replace(/_/g, ' ')}`, actor })

  if (b.providerRef) {
    const provider = await Provider.findOne({ code: b.providerCode })
    try {
      const r = await callProvider(provider, 'cancel', { providerRef: b.providerRef }, { organization: b.organization })
      if (r.status === 'cancelled') {
        b.cancellation.status = 'confirmed'
        b.cancellation.confirmedAt = new Date()
        b.cancellation.supplierRef = r.cancellationRef || `CAN-${b.providerRef}`
        b.status = 'cancelled'
        b.events.push({ type: 'cancellation_confirmed', message: `Supplier confirmed cancellation (${b.cancellation.supplierRef})`, actor: 'System' })
      } else {
        b.cancellation.status = 'supplier_pending'
        b.events.push({ type: 'cancellation_pending', message: 'Awaiting supplier cancellation confirmation', actor: 'System' })
      }
    } catch (err) {
      b.cancellation.status = 'supplier_pending'
      b.events.push({ type: 'cancellation_pending', message: `Supplier did not confirm (${err.message}). Assigned to GoAhead operations.`, actor: 'System' })
    }
  } else {
    b.cancellation.status = 'confirmed'
    b.cancellation.confirmedAt = new Date()
    b.status = 'cancelled'
    b.events.push({ type: 'cancellation_confirmed', message: 'Cancelled before supplier confirmation; no charges apply', actor: 'System' })
  }

  const charged = Boolean(b.providerRef)
  b.refund = {
    ...est, approvedAmount: charged ? est.approvedAmount : 0, refundedAmount: 0,
    status: !charged ? 'completed' : b.cancellation.status === 'confirmed' ? 'supplier_initiated' : 'not_initiated',
    reconciliationRef: charged ? `RCN-${b.reference}` : undefined,
    transactions: charged && b.cancellation.status === 'confirmed' && est.approvedAmount > 0 ? [{ id: `REF-${b.reference}-1`, amount: est.approvedAmount, type: 'Refund', method: 'Credit Note / Bank Transfer', status: 'pending' }] : [],
  }
  if (charged && b.cancellation.status === 'confirmed') b.events.push({ type: 'refund_initiated', message: `Supplier refund initiated, estimated ${b.currency} ${est.approvedAmount}`, actor: 'System' })
  await b.save()
  await audit(req, { action: 'booking.cancellation_requested', entityType: 'booking', entity: b._id, entityName: b.reference, message: d.reason, meta: { status: b.cancellation.status, refund: b.refund.approvedAmount } })
  res.status(201).json({ cancellation: b.cancellation, refund: b.refund, status: b.status })
}))

router.post('/:id/cancel/withdraw', asyncHandler(async (req, res) => {
  const b = await loadBooking(req, req.params.id)
  if (b.cancellation?.status !== 'supplier_pending' && b.cancellation?.status !== 'requested') throw new HttpError(409, 'This cancellation can no longer be withdrawn')
  b.cancellation.status = 'withdrawn'
  b.refund = undefined
  b.events.push({ type: 'cancellation_withdrawn', message: 'Cancellation request withdrawn', actor: actorName(req.user) })
  await b.save()
  res.json({ ok: true })
}))

export default router

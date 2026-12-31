import { Router } from 'express'
import { z } from 'zod'
import { allow, platformAudit, requireReason } from '../../middleware/platform.js'
import { AuditLog, Booking } from '../../models/Operations.js'
import { TravelPolicy } from '../../models/Structure.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { daysAgo, eq, listPage, oid, orgFilter, textFilter } from './common.js'

const router = Router()
const pop = [{ path: 'organization', select: 'legalName tradingName' }, { path: 'traveller', select: 'firstName lastName' }]

router.get('/', allow('policies'), asyncHandler(async (req, res) => {
  const f = { ...orgFilter(req), ...eq(req.query.status, 'status'), ...textFilter(req.query.q, ['name', 'code']) }
  const page = await listPage(TravelPolicy, f, req, { sort: { updatedAt: -1 }, populate: { path: 'organization', select: 'legalName tradingName' } })
  const [active, awaiting, exceptions, scheduled] = await Promise.all([
    TravelPolicy.countDocuments({ status: 'active' }),
    Booking.countDocuments({ status: 'awaiting_approval' }),
    Booking.countDocuments({ policyStatus: 'out_of_policy', createdAt: { $gte: daysAgo(30) } }),
    TravelPolicy.countDocuments({ effectiveFrom: { $gt: new Date() } }),
  ])
  res.json({ ...page, kpis: { active, awaiting, exceptions, scheduled } })
}))

router.get('/queue', allow('policies'), asyncHandler(async (req, res) => {
  const items = await Booking.find({ ...orgFilter(req), status: 'awaiting_approval' }).sort({ createdAt: 1 }).limit(50).populate(pop).lean()
  const reasons = await Booking.aggregate([{ $match: { policyStatus: 'out_of_policy', createdAt: { $gte: daysAgo(90) } } }, { $unwind: { path: '$offerSnapshot.policyReasons', preserveNullAndEmptyArrays: false } }, { $group: { _id: '$offerSnapshot.policyReasons', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 6 }])
  res.json({
    items: items.map((b) => ({ id: b._id, reference: b.reference, traveller: b.traveller ? `${b.traveller.firstName} ${b.traveller.lastName}` : '', organisation: b.organization?.legalName, type: b.type, amount: b.amount, currency: b.currency, policyStatus: b.policyStatus, reasons: b.offerSnapshot?.policyReasons || [], waitingHours: Math.round((Date.now() - new Date(b.createdAt)) / 3600000) })),
    reasons: reasons.map((r) => ({ reason: r._id, count: r.n })),
  })
}))

router.get('/:id', allow('policies'), asyncHandler(async (req, res) => {
  const p = await TravelPolicy.findById(oid(req.params.id)).populate('organization', 'legalName').lean()
  if (!p) throw new HttpError(404, 'Policy not found')
  const history = await AuditLog.find({ entityType: 'TravelPolicy', entity: p._id }).sort({ createdAt: -1 }).limit(10).lean()
  res.json({ policy: p, history: history.map((h) => ({ at: h.createdAt, actor: h.actorName, action: h.action, reason: h.reason, changes: h.changes })) })
}))

const updateSchema = z.object({
  status: z.enum(['draft', 'active', 'archived']).optional(),
  effectiveFrom: z.coerce.date().optional(),
  rules: z.object({ flightCabin: z.string().max(30), maxHotelPerNight: z.number().min(0), advanceBookingDays: z.number().int().min(0).max(365), approvalRequiredAbove: z.number().min(0) }).partial().optional(),
  flight: z.object({ domestic: z.object({ cabin: z.string(), maxFare: z.number().min(0), advanceDays: z.number().int().min(0) }).partial(), international: z.object({ cabin: z.string(), maxFare: z.number().min(0), advanceDays: z.number().int().min(0) }).partial() }).partial().optional(),
  hotel: z.object({ maxPerNight: z.number().min(0), maxPerNightIntl: z.number().min(0), category: z.string().max(40), maxNights: z.number().int().min(1).max(90) }).partial().optional(),
  reason: z.string(),
})

router.patch('/:id', allow('policies', 'write'), asyncHandler(async (req, res) => {
  const d = validate(updateSchema, req.body)
  const reason = requireReason(req.body)
  const p = await TravelPolicy.findById(oid(req.params.id))
  if (!p) throw new HttpError(404, 'Policy not found')
  const changes = []
  const apply = (prefix, obj) => {
    for (const [k, v] of Object.entries(obj || {})) {
      if (v && typeof v === 'object' && !(v instanceof Date)) apply(`${prefix}${k}.`, v)
      else { const path = `${prefix}${k}`; const from = p.get(path); if (String(from) !== String(v)) { changes.push({ field: path, from, to: v }); p.set(path, v) } }
    }
  }
  apply('', { status: d.status, effectiveFrom: d.effectiveFrom, rules: d.rules, flight: d.flight, hotel: d.hotel })
  if (!changes.length) return res.json({ policy: p, changes })
  // Policy changes never alter historical bookings — those keep their own offer and evaluation snapshot.
  const [maj, min] = String(p.version || 'v1.0').replace('v', '').split('.').map(Number)
  p.version = `v${maj || 1}.${(min || 0) + 1}`
  p.appliedBy = `${req.user.firstName} ${req.user.lastName}`
  await p.save()
  await platformAudit(req, { action: 'policy_updated', category: 'policy', entityType: 'TravelPolicy', entity: p._id, entityName: p.name, changes, reason, targetOrganization: p.organization })
  res.json({ policy: p, changes })
}))

router.post('/:id/simulate', allow('policies'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ vertical: z.enum(['flight', 'hotel']), amount: z.number().min(0), nights: z.number().int().min(1).default(1), refundable: z.boolean().default(true), international: z.boolean().default(false) }), req.body)
  const p = await TravelPolicy.findById(oid(req.params.id)).lean()
  if (!p) throw new HttpError(404, 'Policy not found')
  const reasons = []
  if (d.vertical === 'hotel') {
    const cap = d.international ? p.hotel?.maxPerNightIntl : p.hotel?.maxPerNight
    if (cap && d.amount / d.nights > cap) reasons.push(`Exceeds nightly cap of ${cap} by ${Math.round(d.amount / d.nights - cap)}`)
    if (!d.refundable) reasons.push('Non-refundable rate')
  } else {
    const cap = d.international ? p.flight?.international?.maxFare : p.flight?.domestic?.maxFare
    if (cap && d.amount > cap) reasons.push(`Fare exceeds cap of ${cap}`)
  }
  const approvalAbove = p.rules?.approvalRequiredAbove
  const result = reasons.length > 1 ? 'out_of_policy' : reasons.length || (approvalAbove && d.amount > approvalAbove) ? 'approval_required' : 'in_policy'
  res.json({ result, reasons })
}))

export default router

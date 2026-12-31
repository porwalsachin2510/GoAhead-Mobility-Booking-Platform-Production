import { Router } from 'express'
import { z } from 'zod'
import { allow, platformAudit, ref } from '../../middleware/platform.js'
import { Booking } from '../../models/Operations.js'
import { SupportCase } from '../../models/Platform.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { daysAgo, dateRange, eq, listPage, oid, orgFilter, textFilter } from './common.js'

const router = Router()
const actor = (req) => `${req.user.firstName} ${req.user.lastName}`
const SLA_HOURS = { critical: 4, high: 8, medium: 24, low: 72 }
const OPEN = ['unassigned', 'triaged', 'in_progress', 'waiting_customer', 'waiting_supplier', 'escalated']

router.get('/', allow('support'), asyncHandler(async (req, res) => {
  const q = req.query
  const f = { ...orgFilter(req), ...eq(q.category, 'category'), ...eq(q.priority, 'priority'), ...eq(q.channel, 'channel'), ...eq(q.assignedTo, 'assignedTo'), ...dateRange(req), ...textFilter(q.q, ['caseId', 'bookingRef', 'title', 'requesterName']) }
  if (q.view === 'mine') f.assignedTo = actor(req)
  else if (q.view && q.view !== 'all') f.status = q.view
  const page = await listPage(SupportCase, f, req, { sort: { slaDueAt: 1 }, populate: { path: 'organization', select: 'legalName' } })
  const week = daysAgo(7)
  const soon = new Date(Date.now() + 4 * 3600000)
  const [open, urgent, atRisk, supplier, tabs, byCategory, byChannel, sla, workload, resolved, rating, supplierQueue] = await Promise.all([
    SupportCase.countDocuments({ status: { $in: OPEN } }),
    SupportCase.countDocuments({ status: { $in: OPEN }, priority: { $in: ['high', 'critical'] } }),
    SupportCase.countDocuments({ status: { $in: OPEN }, slaDueAt: { $lte: soon } }),
    SupportCase.countDocuments({ status: 'waiting_supplier' }),
    SupportCase.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    SupportCase.aggregate([{ $match: { createdAt: { $gte: week } } }, { $group: { _id: '$category', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 6 }]),
    SupportCase.aggregate([{ $match: { createdAt: { $gte: week } } }, { $group: { _id: '$channel', n: { $sum: 1 } } }]),
    SupportCase.aggregate([{ $match: { createdAt: { $gte: week } } }, { $project: { met: { $cond: [{ $and: ['$resolvedAt', { $lte: ['$resolvedAt', '$slaDueAt'] }] }, 1, 0] }, breached: { $cond: [{ $or: [{ $gt: ['$resolvedAt', '$slaDueAt'] }, { $and: [{ $not: ['$resolvedAt'] }, { $lt: ['$slaDueAt', new Date()] }] }] }, 1, 0] } } }, { $group: { _id: null, met: { $sum: '$met' }, breached: { $sum: '$breached' }, total: { $sum: 1 } } }]),
    SupportCase.aggregate([{ $match: { status: { $in: OPEN }, assignedTo: { $ne: null } } }, { $group: { _id: '$assignedTo', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 6 }]),
    SupportCase.find({ status: 'resolved', resolvedAt: { $gte: week } }).sort({ resolvedAt: -1 }).limit(5).select('caseId title resolvedAt').lean(),
    SupportCase.aggregate([{ $match: { rating: { $gte: 1 } } }, { $group: { _id: '$rating', n: { $sum: 1 } } }]),
    SupportCase.aggregate([{ $match: { status: { $in: ['waiting_supplier', 'escalated'] }, supplierName: { $ne: null } } }, { $group: { _id: '$supplierName', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 5 }]),
  ])
  const ratings = rating.reduce((s, r) => s + r._id * r.n, 0)
  const ratingCount = rating.reduce((s, r) => s + r.n, 0)
  res.json({
    ...page,
    kpis: { open, urgent, atRisk, supplier },
    tabs: Object.fromEntries(tabs.map((t) => [t._id, t.n])),
    byCategory: byCategory.map((c) => ({ category: c._id, count: c.n })), byChannel: byChannel.map((c) => ({ channel: c._id, count: c.n })),
    sla: sla[0] || { met: 0, breached: 0, total: 0 }, workload: workload.map((w) => ({ agent: w._id, count: w.n })), resolved,
    feedback: { average: ratingCount ? Math.round((ratings / ratingCount) * 10) / 10 : null, count: ratingCount, distribution: rating.map((r) => ({ stars: r._id, count: r.n })) },
    supplierQueue: supplierQueue.map((s) => ({ supplier: s._id, count: s.n })),
  })
}))

router.get('/:id', allow('support'), asyncHandler(async (req, res) => {
  const c = await SupportCase.findById(oid(req.params.id)).populate({ path: 'organization', select: 'legalName' }).populate({ path: 'booking', select: 'reference type origin destination hotelName startDate supplier providerRef status' }).lean()
  if (!c) throw new HttpError(404, 'Case not found')
  res.json({ case: c })
}))

const createSchema = z.object({
  title: z.string().trim().min(3).max(140), category: z.string().trim().min(2).max(60), priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  channel: z.enum(['email', 'web', 'phone', 'whatsapp', 'other']).default('web'), bookingRef: z.string().max(40).optional(), summary: z.string().max(2000).optional(),
  impact: z.string().max(300).optional(), requesterName: z.string().max(80).optional(), requesterEmail: z.string().email().optional().or(z.literal('')),
})

router.post('/', allow('support', 'write'), asyncHandler(async (req, res) => {
  const d = validate(createSchema, req.body)
  const booking = d.bookingRef ? await Booking.findOne({ reference: d.bookingRef }).select('organization supplier reference') : null
  if (d.bookingRef && !booking) throw new HttpError(422, 'Booking reference not found')
  const c = await SupportCase.create({ ...d, caseId: ref('SC'), organization: booking?.organization, booking: booking?._id, supplierName: booking?.supplier, slaDueAt: new Date(Date.now() + SLA_HOURS[d.priority] * 3600000), timeline: [{ message: 'Case created', by: actor(req) }] })
  await platformAudit(req, { action: 'support_case_created', category: 'support', entityType: 'SupportCase', entity: c._id, entityName: c.caseId, targetOrganization: c.organization })
  res.status(201).json({ case: c })
}))

const updateSchema = z.object({
  status: z.enum(['unassigned', 'triaged', 'in_progress', 'waiting_customer', 'waiting_supplier', 'escalated', 'resolved', 'closed']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'critical']).optional(), assignedTo: z.string().max(80).optional(), team: z.string().max(60).optional(),
  escalate: z.boolean().optional(), note: z.string().max(2000).optional(), internal: z.boolean().default(true),
})

router.patch('/:id', allow('support', 'write'), asyncHandler(async (req, res) => {
  const d = validate(updateSchema, req.body)
  const c = await SupportCase.findById(oid(req.params.id))
  if (!c) throw new HttpError(404, 'Case not found')
  if (c.status === 'closed') throw new HttpError(409, 'Case is closed')
  const by = actor(req)
  if (d.assignedTo !== undefined && d.assignedTo !== c.assignedTo) { c.assignedTo = d.assignedTo; c.timeline.push({ message: `Assigned to ${d.assignedTo}`, by }); if (c.status === 'unassigned') c.status = 'in_progress' }
  if (d.team) c.team = d.team
  if (d.priority && d.priority !== c.priority) { c.timeline.push({ message: `Priority ${c.priority} → ${d.priority}`, by }); c.priority = d.priority; c.slaDueAt = new Date(new Date(c.createdAt).getTime() + SLA_HOURS[d.priority] * 3600000) }
  if (d.escalate) { c.escalationLevel = Math.min(3, (c.escalationLevel || 0) + 1); c.status = 'escalated'; c.timeline.push({ message: `Escalated to level ${c.escalationLevel}`, by }) }
  if (d.status && d.status !== c.status) {
    if (d.status === 'resolved' && !d.note && !c.messages.length) throw new HttpError(422, 'Add a resolution note before resolving')
    c.timeline.push({ message: `Status ${c.status} → ${d.status}`, by }); c.status = d.status
    if (['resolved', 'closed'].includes(d.status)) c.resolvedAt = new Date()
  }
  if (d.note) c.messages.push({ author: by, body: d.note, internal: d.internal })
  await c.save()
  await platformAudit(req, { action: 'support_case_updated', category: 'support', entityType: 'SupportCase', entity: c._id, entityName: c.caseId, targetOrganization: c.organization, message: Object.keys(d).filter((k) => d[k] !== undefined).join(', ') })
  res.json({ case: c })
}))

export default router

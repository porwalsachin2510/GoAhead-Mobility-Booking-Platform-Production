import { Router } from 'express'
import { allow } from '../../middleware/platform.js'
import { Booking, ChangeRequest } from '../../models/Operations.js'
import { SupportCase } from '../../models/Platform.js'
import { asyncHandler } from '../../utils/http.js'
import { orgFilter } from './common.js'

const router = Router()

const populate = [{ path: 'organization', select: 'legalName tradingName' }, { path: 'traveller', select: 'firstName lastName' }]
const item = (b) => ({
  id: b._id, reference: b.reference, type: b.type, organisation: b.organization?.tradingName || b.organization?.legalName,
  traveller: b.traveller ? `${b.traveller.firstName} ${b.traveller.lastName}` : '', route: b.type === 'hotel' ? b.hotelName : [b.origin, b.destination].filter(Boolean).join(' → '),
  startDate: b.startDate, status: b.status, outcome: b.outcome, dispatchStatus: b.dispatchStatus, ticketingDeadline: b.ticketingDeadline,
  amount: b.amount, currency: b.currency, supplier: b.supplier || b.providerCode, driverName: b.driverName, vehicle: b.vehicle, createdAt: b.createdAt,
})

router.get('/', allow('operations'), asyncHandler(async (req, res) => {
  const org = orgFilter(req)
  const now = new Date()
  const in24h = new Date(now.getTime() + 86400000)
  const in48h = new Date(now.getTime() + 2 * 86400000)
  const queues = {
    dispatch: { ...org, type: 'ground', status: { $nin: ['cancelled', 'completed', 'failed', 'rejected'] }, dispatchStatus: { $nin: ['completed', 'cancelled'] } },
    unknown: { ...org, outcome: 'unknown' },
    pending: { ...org, status: 'booking_pending' },
    approvals: { ...org, status: 'awaiting_approval' },
    deadlines: { ...org, ticketingDeadline: { $gte: now, $lte: in24h }, status: { $nin: ['ticketed', 'cancelled', 'failed'] } },
    failed: { ...org, status: 'failed' },
  }
  const fetch = (f, sort = { createdAt: -1 }) => Booking.find(f).sort(sort).limit(25).populate(populate).lean()
  const [dispatch, unknown, pending, approvals, deadlines, failed, upcoming, counts, changeRequests, cases] = await Promise.all([
    fetch(queues.dispatch, { startDate: 1 }), fetch(queues.unknown), fetch(queues.pending), fetch(queues.approvals), fetch(queues.deadlines, { ticketingDeadline: 1 }), fetch(queues.failed),
    Booking.find({ ...org, startDate: { $gte: now, $lte: in48h }, status: { $nin: ['cancelled', 'failed', 'rejected'] } }).sort({ startDate: 1 }).limit(10).populate(populate).lean(),
    Promise.all(Object.values(queues).map((f) => Booking.countDocuments(f))),
    ChangeRequest.find({ ...org, status: 'pending' }).sort({ createdAt: -1 }).limit(10).select('entityType entityName requestType summary requestedByName createdAt').lean(),
    SupportCase.find({ status: { $nin: ['resolved', 'closed'] } }).sort({ createdAt: -1 }).limit(8).lean(),
  ])
  const [dispatchN, unknownN, pendingN, approvalsN, deadlinesN, failedN] = counts
  res.json({
    kpis: { dispatch: dispatchN, unknown: unknownN, pending: pendingN, approvals: approvalsN, deadlines: deadlinesN, failed: failedN, changeRequests: changeRequests.length, upcoming48h: upcoming.length },
    queues: { dispatch: dispatch.map(item), unknown: unknown.map(item), pending: pending.map(item), approvals: approvals.map(item), deadlines: deadlines.map(item), failed: failed.map(item) },
    upcoming: upcoming.map(item),
    changeRequests: changeRequests.map((c) => ({ id: c._id, type: c.entityType, name: c.entityName, requestType: c.requestType, summary: c.summary, by: c.requestedByName, at: c.createdAt })),
    cases: cases.map((c) => ({ id: c._id, reference: c.reference, subject: c.subject || c.title, priority: c.priority, status: c.status, at: c.createdAt })),
  })
}))

export default router

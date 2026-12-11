import { Router } from 'express'
import { z } from 'zod'
import { Booking, Approval, Invoice, Notification } from '../models/Operations.js'
import { Department } from '../models/Structure.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'

const router = Router()
router.use(requireAuth)

const SPEND_STATUSES = ['approved', 'booking_pending', 'confirmed', 'ticketed', 'supplier_confirmed', 'completed']
const ACTIVE_STATUSES = ['approved', 'booking_pending', 'confirmed', 'ticketed', 'supplier_confirmed', 'request_received']

function parseRange(query) {
  const now = new Date()
  const to = query.to ? new Date(query.to) : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59)
  const from = query.from ? new Date(query.from) : new Date(now.getFullYear(), now.getMonth(), 1)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) throw new HttpError(400, 'Invalid date range')
  return { from, to }
}

const pct = (cur, prev) => (prev ? ((cur - prev) / prev) * 100 : cur ? 100 : 0)

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const { from, to } = parseRange(req.query)
    const span = to - from
    const prevFrom = new Date(from.getTime() - span)
    const prevTo = new Date(from.getTime() - 1)
    const now = new Date()

    const spendMatch = (a, b) => ({ organization: org, status: { $in: SPEND_STATUSES }, startDate: { $gte: a, $lte: b } })
    const sum = async (match) => (await Booking.aggregate([{ $match: match }, { $group: { _id: null, t: { $sum: '$amount' } } }]))[0]?.t || 0

    const [spend, prevSpend, activeBookings, prevActive, pendingApprovals, prevPending, upcomingTrips, prevUpcoming] = await Promise.all([
      sum(spendMatch(from, to)),
      sum(spendMatch(prevFrom, prevTo)),
      Booking.countDocuments({ organization: org, status: { $in: ACTIVE_STATUSES }, startDate: { $gte: from, $lte: to } }),
      Booking.countDocuments({ organization: org, status: { $in: ACTIVE_STATUSES }, startDate: { $gte: prevFrom, $lte: prevTo } }),
      Approval.countDocuments({ organization: org, status: 'pending' }),
      Approval.countDocuments({ organization: org, requestedAt: { $gte: prevFrom, $lte: prevTo } }),
      Booking.countDocuments({ organization: org, status: { $in: ['confirmed', 'ticketed', 'approved', 'supplier_confirmed'] }, startDate: { $gte: now } }),
      Booking.countDocuments({ organization: org, status: { $in: ['confirmed', 'ticketed', 'completed'] }, startDate: { $gte: prevFrom, $lte: prevTo } }),
    ])

    const budgetAgg = await Department.aggregate([{ $match: { organization: org } }, { $group: { _id: null, allocated: { $sum: '$budget.allocated' } } }])
    const totalBudget = budgetAgg[0]?.allocated || 0
    const ytdStart = new Date(now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1, 3, 1)
    const ytdSpend = await sum({ organization: org, status: { $in: SPEND_STATUSES }, startDate: { $gte: ytdStart } })

    const trendStart = new Date(to.getFullYear(), to.getMonth() - 5, 1)
    const trendAgg = await Booking.aggregate([
      { $match: { organization: org, status: { $in: SPEND_STATUSES }, startDate: { $gte: new Date(trendStart.getFullYear() - 1, trendStart.getMonth(), 1), $lte: to } } },
      { $group: { _id: { y: { $year: '$startDate' }, m: { $month: '$startDate' } }, t: { $sum: '$amount' } } },
    ])
    const trendMap = Object.fromEntries(trendAgg.map((x) => [`${x._id.y}-${x._id.m}`, x.t]))
    const trend = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(trendStart.getFullYear(), trendStart.getMonth() + i, 1)
      return {
        month: d.toLocaleString('en-US', { month: 'short' }),
        current: trendMap[`${d.getFullYear()}-${d.getMonth() + 1}`] || 0,
        previous: trendMap[`${d.getFullYear() - 1}-${d.getMonth() + 1}`] || 0,
      }
    })

    const mixAgg = await Booking.aggregate([{ $match: spendMatch(from, to) }, { $group: { _id: '$type', t: { $sum: '$amount' } } }])
    const mix = ['flight', 'hotel', 'ground'].map((type) => ({ type, amount: mixAgg.find((m) => m._id === type)?.t || 0 }))

    const deptAgg = await Booking.aggregate([
      { $match: spendMatch(from, to) },
      { $group: { _id: '$department', t: { $sum: '$amount' } } },
      { $sort: { t: -1 } },
      { $lookup: { from: 'departments', localField: '_id', foreignField: '_id', as: 'd' } },
    ])
    const deptTop = deptAgg.slice(0, 5).map((x) => ({ name: x.d[0]?.name || 'Unassigned', amount: x.t }))
    const deptOther = deptAgg.slice(5).reduce((s, x) => s + x.t, 0)
    if (deptOther) deptTop.push({ name: 'Others', amount: deptOther })

    const ytdByType = await Booking.aggregate([{ $match: { organization: org, status: { $in: SPEND_STATUSES }, startDate: { $gte: ytdStart } } }, { $group: { _id: '$type', t: { $sum: '$amount' } } }])
    const share = { flight: 0.6, hotel: 0.25, ground: 0.15 }
    const budgetVsActual = ['flight', 'hotel', 'ground'].map((type) => ({ type, actual: ytdByType.find((x) => x._id === type)?.t || 0, budget: Math.round(totalBudget * share[type]) }))

    const upcoming = await Booking.find({ organization: org, startDate: { $gte: now }, status: { $in: ['confirmed', 'ticketed', 'awaiting_approval', 'approved', 'supplier_confirmed'] } })
      .sort({ startDate: 1 })
      .limit(5)
      .populate('traveller', 'firstName lastName designation')
      .lean()

    const approvals = await Approval.find({ organization: org, status: 'pending' })
      .sort({ requestedAt: -1 })
      .limit(5)
      .populate('traveller', 'firstName lastName designation')
      .populate('booking', 'origin destination purpose reference type')
      .lean()

    const ground = await Booking.aggregate([{ $match: { organization: org, type: 'ground', startDate: { $gte: from, $lte: to } } }, { $group: { _id: '$status', n: { $sum: 1 } } }])
    const gCount = (s) => ground.filter((g) => s.includes(g._id)).reduce((a, g) => a + g.n, 0)

    const invoices = await Invoice.find({ organization: org }).lean()
    const inv = (pred) => invoices.filter(pred)
    const total = (list, f = (i) => i.amount) => list.reduce((s, i) => s + f(i), 0)
    const overdue = inv((i) => i.status === 'overdue' || (['issued', 'due', 'partially_paid'].includes(i.status) && new Date(i.dueDate) < now))
    const pending = inv((i) => ['issued', 'due', 'partially_paid'].includes(i.status) && new Date(i.dueDate) >= now)
    const nextDue = pending.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))[0]

    const recent = await Booking.find({ organization: org, 'events.0': { $exists: true } }).sort({ updatedAt: -1 }).limit(5).lean()
    const outOfPolicy = await Booking.countDocuments({ organization: org, policyStatus: 'out_of_policy', status: { $in: ['awaiting_approval'] } })
    const budgetPct = totalBudget ? Math.round((ytdSpend / totalBudget) * 100) : 0

    const alerts = []
    if (pendingApprovals) alerts.push({ kind: 'approval', title: `${pendingApprovals} approvals are pending`, message: 'Please review pending requests.', link: '#approvals', cta: 'View approvals' })
    if (outOfPolicy) alerts.push({ kind: 'policy', title: 'Policy exception detected', message: `${outOfPolicy} booking${outOfPolicy > 1 ? 's are' : ' is'} out of policy.`, link: '#approvals', cta: 'View details' })
    if (budgetPct >= 50) alerts.push({ kind: 'budget', title: `Budget utilisation at ${budgetPct}%`, message: `Your travel budget is ${budgetPct}% utilised.`, link: '#budget', cta: 'View budget' })
    if (overdue.length) alerts.push({ kind: 'invoice', title: `${overdue.length} invoice${overdue.length > 1 ? 's are' : ' is'} overdue`, message: `Total overdue amount ₹${total(overdue, (i) => i.amount - i.paidAmount).toLocaleString('en-IN')}`, link: '#invoices', cta: 'View invoices' })

    const spark = trend.map((t) => t.current)
    res.json({
      range: { from, to },
      kpis: {
        totalSpend: { value: spend, change: pct(spend, prevSpend), spark },
        activeBookings: { value: activeBookings, change: activeBookings - prevActive },
        pendingApprovals: { value: pendingApprovals, change: pendingApprovals - prevPending },
        upcomingTrips: { value: upcomingTrips, change: upcomingTrips - prevUpcoming },
        budget: { utilised: ytdSpend, total: totalBudget, pct: budgetPct },
      },
      trend,
      mix,
      departments: deptTop,
      budgetVsActual,
      upcoming,
      approvals,
      ground: {
        received: gCount(['request_received']),
        supplierConfirmed: gCount(['supplier_confirmed']),
        confirmed: gCount(['confirmed', 'completed']),
      },
      invoices: {
        total: { count: invoices.length, amount: total(invoices) },
        paid: { count: inv((i) => i.status === 'paid').length, amount: total(inv((i) => i.status === 'paid')) },
        pending: { count: pending.length, amount: total(pending, (i) => i.amount - i.paidAmount) },
        overdue: { count: overdue.length, amount: total(overdue, (i) => i.amount - i.paidAmount) },
        nextDue: nextDue ? { date: nextDue.dueDate, amount: nextDue.amount - nextDue.paidAmount, number: nextDue.number } : null,
      },
      recentActivity: recent.flatMap((b) => b.events.slice(-1).map((e) => ({ ...e, bookingType: b.type, reference: b.reference, route: b.type === 'hotel' ? b.hotelName : `${b.origin} → ${b.destination}`, pnr: b.pnr, supplier: b.supplier, driverName: b.driverName, vehicle: b.vehicle }))).sort((a, b) => new Date(b.at) - new Date(a.at)),
      alerts,
    })
  }),
)

router.get(
  '/approvals',
  asyncHandler(async (req, res) => {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending'
    const items = await Approval.find({ organization: req.orgId, status })
      .sort({ requestedAt: -1 })
      .limit(50)
      .populate('traveller', 'firstName lastName designation')
      .populate('booking', 'origin destination purpose reference type startDate endDate')
      .lean()
    res.json({ items })
  }),
)

router.post(
  '/approvals/:id/decision',
  requireRole(...ADMIN_ROLES, 'approver', 'travel_manager'),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { decision, comment } = validate(z.object({ decision: z.enum(['approve', 'reject']), comment: z.string().trim().max(500).optional() }), req.body)
    const approval = await Approval.findOne({ _id: req.params.id, organization: req.orgId })
    if (!approval) throw new HttpError(404, 'Approval not found')
    if (approval.status !== 'pending') throw new HttpError(409, `Already ${approval.status}`)
    if (decision === 'reject' && !comment) throw new HttpError(422, 'Provide a reason for rejection', { comment: 'Required' })
    if (approval.policyStatus === 'out_of_policy' && decision === 'approve' && !comment) {
      throw new HttpError(422, 'Out-of-policy approvals need a justification comment', { comment: 'Required for out-of-policy approval' })
    }
    if (req.user.employee && String(approval.traveller) === String(req.user.employee)) throw new HttpError(403, 'You cannot approve your own trip')
    const booking = await Booking.findOne({ _id: approval.booking, organization: req.orgId })
    if (!booking || booking.status !== 'awaiting_approval') throw new HttpError(409, 'Booking is no longer awaiting approval')
    approval.status = decision === 'approve' ? 'approved' : 'rejected'
    approval.decidedAt = new Date()
    approval.decidedBy = actorName(req.user)
    approval.comment = comment
    await approval.save()
    booking.status = decision === 'approve' ? 'approved' : 'rejected'
    booking.events.push({ type: `approval.${approval.status}`, message: `Trip ${approval.status}`, actor: actorName(req.user) })
    await booking.save()
    await audit(req, { action: `approval.${approval.status}`, entityType: 'booking', entity: booking._id, entityName: booking.reference, message: `Trip ${booking.reference} ${approval.status}`, meta: { comment } })
    res.json(approval)
  }),
)

router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const filter = { organization: req.orgId, $or: [{ user: req.user._id }, { user: null }] }
    const [items, unread] = await Promise.all([Notification.find(filter).sort({ createdAt: -1 }).limit(20).lean(), Notification.countDocuments({ ...filter, read: false })])
    res.json({ items, unread })
  }),
)

router.post(
  '/notifications/read-all',
  asyncHandler(async (req, res) => {
    await Notification.updateMany({ organization: req.orgId, $or: [{ user: req.user._id }, { user: null }], read: false }, { $set: { read: true } })
    res.json({ ok: true })
  }),
)

export default router

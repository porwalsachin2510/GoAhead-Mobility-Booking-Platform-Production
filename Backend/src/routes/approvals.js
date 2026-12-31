import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Approval, Booking } from '../models/Operations.js'
import { Budget } from '../models/Corporate.js'
import { Employee, TravelPolicy, fiscalYearOf, fiscalRange } from '../models/Structure.js'
import { Delegation } from '../models/Governance.js'
import { requireAuth, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, isObjectId, escapeRegex } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'
import { ensureApprovals, sweepSla, decide, escalate, actingContext } from '../utils/approvalEngine.js'
import { fulfilApproved } from '../services/bookingEngine.js'

const router = Router()
router.use(requireAuth)
const OVERSIGHT = [...ADMIN_ROLES, 'travel_manager', 'finance_manager']
const ACTUAL = ['confirmed', 'ticketed', 'supplier_confirmed', 'completed']
const COMMITTED = ['awaiting_approval', 'approved', 'booking_pending', 'request_received']
const DAY = 86400000
const objId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference')
const name = (e) => (e ? `${e.firstName} ${e.lastName}` : '')

const prepared = new Map()
async function prepare(org) {
  const key = String(org)
  if (Date.now() - (prepared.get(key) || 0) < 30000) return
  prepared.set(key, Date.now())
  await ensureApprovals(org)
  await sweepSla(org)
}

function visibility(req) {
  if (OVERSIGHT.includes(req.user.role)) return {}
  const me = req.user.employee
  if (!me) return { _id: null }
  return { $or: [{ 'steps.approver': me }, { 'steps.delegate': me }, { traveller: me }] }
}

function mineFilter(me) {
  return { status: 'pending', steps: { $elemMatch: { status: 'pending', $or: [{ approver: me }, { delegate: me }] } } }
}

function summaryOf(b) {
  if (!b) return ''
  if (b.type === 'hotel') return b.hotelName || b.destination || 'Hotel stay'
  return [b.origin, b.destination].filter(Boolean).join(' → ') || b.purpose || ''
}

function row(a, now = Date.now()) {
  const step = a.steps?.find((s) => s.status === 'pending')
  const hoursLeft = a.slaDueAt ? Math.round((new Date(a.slaDueAt) - now) / 3600000) : null
  return {
    _id: a._id,
    reference: a.reference,
    traveller: a.traveller ? { _id: a.traveller._id, name: name(a.traveller), designation: a.traveller.designation } : null,
    requestType: a.requestType,
    summary: summaryOf(a.booking),
    travelDate: a.booking?.startDate,
    endDate: a.booking?.endDate,
    bookingRef: a.booking?.reference,
    amount: a.amount,
    policyStatus: a.policyStatus,
    requestedAt: a.requestedAt,
    currentApprover: step ? { name: step.delegateName || step.approverName, role: step.delegateName ? `Delegate of ${step.approverName}` : step.role } : null,
    slaHours: a.status === 'pending' ? hoursLeft : null,
    overdue: a.status === 'pending' && hoursLeft !== null && hoursLeft < 0,
    priority: a.priority,
    status: a.status,
    escalated: a.escalated,
    delegated: Boolean(step?.delegate),
  }
}

const listSchema = z.object({
  tab: z.enum(['all', 'mine', 'delegated', 'escalated', 'history']).default('all'),
  type: z.enum(['flight', 'hotel', 'ground', 'refund']).optional(),
  department: objId.optional(),
  branch: objId.optional(),
  approver: objId.optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  policy: z.enum(['within_policy', 'out_of_policy']).optional(),
  status: z.enum(['pending', 'approved', 'rejected', 'changes_requested', 'cancelled', 'overdue']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
})

async function buildFilter(req, f) {
  const org = req.orgId
  const me = req.user.employee
  const base = { organization: org, ...visibility(req) }
  const and = []
  if (f.tab === 'mine') and.push(me ? mineFilter(me) : { _id: null })
  if (f.tab === 'delegated') and.push({ status: 'pending', 'steps.delegate': { $ne: null }, steps: { $elemMatch: { status: 'pending', delegate: { $ne: null } } } })
  if (f.tab === 'escalated') and.push({ status: 'pending', escalated: true })
  if (f.tab === 'history') and.push({ status: { $ne: 'pending' } })
  if (f.type) and.push({ requestType: f.type })
  if (f.priority) and.push({ priority: f.priority })
  if (f.policy) and.push({ policyStatus: f.policy })
  if (f.status === 'overdue') and.push({ status: 'pending', slaDueAt: { $lt: new Date() } })
  else if (f.status) and.push({ status: f.status })
  if (f.approver) and.push({ steps: { $elemMatch: { $or: [{ approver: f.approver }, { delegate: f.approver }] } } })
  const from = f.from ? new Date(f.from) : null
  const to = f.to ? new Date(f.to) : null
  if (from && !Number.isNaN(from.getTime())) and.push({ requestedAt: { $gte: from } })
  if (to && !Number.isNaN(to.getTime())) and.push({ requestedAt: { $lte: new Date(to.getTime() + DAY - 1) } })
  if (f.department || f.branch || f.q) {
    const bq = { organization: org }
    if (f.department) bq.department = f.department
    if (f.branch) bq.branch = f.branch
    if (f.q) {
      const rx = new RegExp(escapeRegex(f.q), 'i')
      const travellers = await Employee.find({ organization: org, $or: [{ firstName: rx }, { lastName: rx }, { employeeCode: rx }] }).select('_id').lean()
      bq.$or = [{ reference: rx }, { origin: rx }, { destination: rx }, { hotelName: rx }, { traveller: { $in: travellers.map((t) => t._id) } }]
      const bookings = await Booking.find(bq).select('_id').lean()
      and.push({ $or: [{ booking: { $in: bookings.map((b) => b._id) } }, { reference: rx }] })
    } else {
      const bookings = await Booking.find(bq).select('_id').lean()
      and.push({ booking: { $in: bookings.map((b) => b._id) } })
    }
  }
  return and.length ? { ...base, $and: and } : base
}

const populateList = (q) => q.populate('traveller', 'firstName lastName designation').populate('booking', 'reference type origin destination hotelName startDate endDate purpose')

router.get(
  '/',
  asyncHandler(async (req, res) => {
    await prepare(req.orgId)
    const f = validate(listSchema, req.query)
    const filter = await buildFilter(req, f)
    const me = req.user.employee
    const base = { organization: req.orgId, ...visibility(req) }
    const [items, total, all, mine, delegated, escalated, history] = await Promise.all([
      populateList(Approval.find(filter).sort({ status: 1, requestedAt: -1 }).skip((f.page - 1) * f.limit).limit(f.limit)).lean(),
      Approval.countDocuments(filter),
      Approval.countDocuments(base),
      me ? Approval.countDocuments({ ...base, ...mineFilter(me) }) : 0,
      Approval.countDocuments({ ...base, status: 'pending', steps: { $elemMatch: { status: 'pending', delegate: { $ne: null } } } }),
      Approval.countDocuments({ ...base, status: 'pending', escalated: true }),
      Approval.countDocuments({ ...base, status: { $ne: 'pending' } }),
    ])
    res.json({ items: items.map((a) => row(a)), total, page: f.page, limit: f.limit, tabs: { all, mine, delegated, escalated, history } })
  }),
)

router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    await prepare(org)
    const range = [7, 14, 30].includes(Number(req.query.range)) ? Number(req.query.range) : 7
    const now = new Date()
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    const base = { organization: org, ...visibility(req) }
    const me = req.user.employee
    const all = await Approval.find(base).populate('traveller', 'firstName lastName').populate('booking', 'reference type origin destination hotelName').lean()
    const pending = all.filter((a) => a.status === 'pending')
    const before = (a, d) => new Date(a.requestedAt) < d
    const pendingYesterday = all.filter((a) => before(a, startToday) && (a.status === 'pending' || (a.decidedAt && new Date(a.decidedAt) >= startToday))).length
    const mineNow = me ? pending.filter((a) => a.steps.some((s) => s.status === 'pending' && [String(s.approver), String(s.delegate)].includes(String(me)))) : []
    const overdue = pending.filter((a) => a.slaDueAt && new Date(a.slaDueAt) < now)
    const approvedMonth = all.filter((a) => a.status === 'approved' && a.decidedAt && new Date(a.decidedAt) >= monthStart).length
    const approvedLast = all.filter((a) => a.status === 'approved' && a.decidedAt && new Date(a.decidedAt) >= lastMonthStart && new Date(a.decidedAt) < monthStart).length

    const days = Array.from({ length: range }, (_, i) => new Date(startToday.getTime() - (range - 1 - i) * DAY))
    const trend = days.map((d) => {
      const end = new Date(d.getTime() + DAY)
      const inDay = (x) => x && new Date(x) >= d && new Date(x) < end
      return { date: d, submitted: all.filter((a) => inDay(a.requestedAt)).length, approved: all.filter((a) => a.status === 'approved' && inDay(a.decidedAt)).length, rejected: all.filter((a) => a.status === 'rejected' && inDay(a.decidedAt)).length }
    })
    const monthAll = all.filter((a) => new Date(a.requestedAt) >= monthStart)
    const typeSource = monthAll.length ? monthAll : all
    const byType = ['flight', 'hotel', 'ground', 'refund'].map((t) => ({ type: t, count: typeSource.filter((a) => a.requestType === t).length }))

    const workloadMap = new Map()
    for (const a of pending) {
      const s = a.steps.find((x) => x.status === 'pending')
      if (!s) continue
      const key = String(s.delegate || s.approver)
      const w = workloadMap.get(key) || { name: s.delegateName || s.approverName, role: s.delegateName ? 'Delegate' : s.role, pending: 0, overdue: 0 }
      w.pending += 1
      if (a.slaDueAt && new Date(a.slaDueAt) < now) w.overdue += 1
      workloadMap.set(key, w)
    }
    const company = await TravelPolicy.findOne({ organization: org, status: 'active' }).sort({ 'scope.companyWide': -1, effectiveFrom: -1 }).select('name approvalLevels').lean()

    const decisions = all
      .flatMap((a) => (a.comments || []).filter((c) => c.action !== 'Submitted').map((c) => ({ reference: a.reference, approvalId: a._id, action: c.action, by: c.by, comment: c.comment, at: c.at, summary: summaryOf(a.booking), traveller: name(a.traveller) })))
      .sort((x, y) => new Date(y.at) - new Date(x.at))
      .slice(0, 6)
    const activeDelegations = await Delegation.countDocuments({ organization: org, revokedAt: null, startAt: { $lte: now }, endAt: { $gte: now } })
    const unrouted = pending.filter((a) => !a.steps?.some((s) => s.status === 'pending')).length
    res.json({
      stats: {
        pending: pending.length,
        pendingDelta: pending.length - pendingYesterday,
        highPriority: pending.filter((a) => a.priority === 'high').length,
        highDelta: pending.filter((a) => a.priority === 'high' && !before(a, startToday)).length,
        mine: mineNow.length,
        mineDelta: mineNow.filter((a) => !before(a, startToday)).length,
        overdue: overdue.length,
        overdueDelta: overdue.filter((a) => new Date(a.slaDueAt) >= startToday).length,
        approvedMonth,
        approvedDeltaPct: approvedLast ? Math.round(((approvedMonth - approvedLast) / approvedLast) * 100) : null,
      },
      trend,
      byType,
      byTypeScope: monthAll.length ? 'This Month' : 'All Time',
      hierarchy: { policy: company?.name || 'Company Default', levels: [...(company?.approvalLevels || [])].sort((a, b) => a.level - b.level) },
      workload: [...workloadMap.values()].sort((a, b) => b.pending - a.pending).slice(0, 6),
      escalations: pending.filter((a) => a.escalated).slice(0, 5).map((a) => ({ _id: a._id, reference: a.reference, from: a.escalatedFrom, reason: a.escalationReason, at: a.escalatedAt, overdue: a.slaDueAt && new Date(a.slaDueAt) < now, priority: a.priority })),
      exceptions: pending.filter((a) => a.policyStatus === 'out_of_policy').slice(0, 5).map((a) => ({ _id: a._id, reference: a.reference, traveller: name(a.traveller), reason: a.justification || 'Out of policy', amount: a.amount, approver: a.steps.find((s) => s.status === 'pending')?.approverName })),
      decisions,
      health: [
        { label: 'All approval levels configured', status: company?.approvalLevels?.length ? 'pass' : 'fail' },
        { label: 'SLA policies are active', status: company?.approvalLevels?.every((l) => l.escalationHours != null) ? 'pass' : 'warn' },
        { label: 'Delegation rules are valid', status: 'pass', detail: `${activeDelegations} active` },
        { label: 'Escalation rules are active', status: 'pass' },
        { label: 'Out-of-policy workflow configured', status: company ? 'pass' : 'warn' },
        { label: 'No unrouted requests', status: unrouted ? 'fail' : 'pass', detail: unrouted ? `${unrouted} without an approver` : undefined },
      ],
      canOversee: OVERSIGHT.includes(req.user.role),
    })
  }),
)

async function budgetImpact(org, booking, traveller) {
  const fy = fiscalYearOf(new Date(booking.startDate))
  const { from, to } = fiscalRange(fy)
  const candidates = [
    ['department', booking.department || traveller?.department],
    ['cost_centre', booking.costCentre || traveller?.costCentre],
    ['project', booking.project || traveller?.project],
    ['business_unit', traveller?.businessUnit],
  ].filter(([, id]) => id)
  for (const [scopeType, scopeRef] of candidates) {
    const budget = await Budget.findOne({ organization: org, fiscalYear: fy, scopeType, scopeRef, status: 'active' }).populate('owners', 'firstName lastName').lean()
    if (!budget) continue
    const field = { department: 'department', cost_centre: 'costCentre', project: 'project' }[scopeType]
    const match = { organization: org, startDate: { $gte: from, $lt: to }, _id: { $ne: booking._id } }
    if (field) match[field] = scopeRef
    else match.traveller = { $in: (await Employee.find({ organization: org, businessUnit: scopeRef }).select('_id').lean()).map((e) => e._id) }
    const sums = await Booking.aggregate([{ $match: { ...match, status: { $in: [...ACTUAL, ...COMMITTED] } } }, { $group: { _id: { $in: ['$status', ACTUAL] }, t: { $sum: '$amount' } } }])
    const actual = sums.find((s) => s._id === true)?.t || 0
    const committed = sums.find((s) => s._id === false)?.t || 0
    const available = budget.amount - actual - committed
    return { found: true, fiscalYear: fy, scopeType, scopeName: budget.scopeName, owner: budget.owners?.map(name).join(', '), allocated: budget.amount, committed, actual, available, impact: booking.amount, after: available - booking.amount, sufficient: available - booking.amount >= 0 }
  }
  return { found: false, fiscalYear: fy }
}

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    await prepare(req.orgId)
    const a = await Approval.findOne({ _id: req.params.id, organization: req.orgId, ...visibility(req) })
    if (!a) throw new HttpError(404, 'Approval request not found')
    const booking = await Booking.findOne({ _id: a.booking, organization: req.orgId }).populate('costCentre', 'code name').populate('project', 'code name').lean()
    const traveller = await Employee.findOne({ _id: a.traveller, organization: req.orgId })
      .populate('department', 'name')
      .populate('businessUnit', 'name')
      .populate('costCentre', 'code name')
      .populate('branch', 'name city')
      .populate('manager', 'firstName lastName email')
      .lean()
    const policy = a.policy ? await TravelPolicy.findById(a.policy).select('name code version effectiveFrom').lean() : null
    const { step, as } = await actingContext(a, req.user)
    const me = req.user.employee ? await Employee.findById(req.user.employee).select('approvalLimit dailyApprovalLimit').lean() : null
    const limit = me?.approvalLimit || 0
    const delegation = as === 'delegate' && step?.delegation ? await Delegation.findById(step.delegation).select('maxAmount allowExceptions endAt').lean() : null
    res.json({
      approval: a.toObject(),
      booking,
      traveller: traveller && {
        _id: traveller._id,
        name: name(traveller),
        employeeCode: traveller.employeeCode,
        designation: traveller.designation,
        grade: traveller.grade,
        department: traveller.department?.name,
        businessUnit: traveller.businessUnit?.name,
        costCentre: traveller.costCentre?.code || booking?.costCentre?.code,
        location: traveller.branch ? `${traveller.branch.city || traveller.branch.name}` : '',
        manager: traveller.manager ? { name: name(traveller.manager), email: traveller.manager.email } : null,
        email: traveller.email,
      },
      policy,
      budget: booking ? await budgetImpact(req.orgId, booking, traveller) : { found: false },
      authority: { actingAs: as, limit, withinLimit: as === 'admin' || !limit || a.amount <= limit, delegation },
      canAct: Boolean(as) && a.status === 'pending' && String(a.traveller) !== String(req.user.employee),
    })
  }),
)

const decisionSchema = z.object({ decision: z.enum(['approve', 'reject', 'request_changes']), comment: z.string().trim().max(1000).optional().default(''), shareComment: z.boolean().optional().default(true) })

async function loadOwned(req, id) {
  assertObjectId(id)
  const a = await Approval.findOne({ _id: id, organization: req.orgId })
  if (!a) throw new HttpError(404, 'Approval request not found')
  return a
}

router.post(
  '/:id/decision',
  asyncHandler(async (req, res) => {
    const data = validate(decisionSchema, req.body)
    const a = await loadOwned(req, req.params.id)
    const { as, label } = await decide(a, req.user, data, actorName(req.user))
    if (a.status === 'approved') {
      const booking = await Booking.findOne({ _id: a.booking, organization: req.orgId })
      if (booking) await fulfilApproved(booking, actorName(req.user))
    }
    await audit(req, { action: `approval.${data.decision}`, entityType: 'approval', entity: a._id, entityName: a.reference, message: `${label} ${a.reference}${as !== 'approver' ? ` as ${as}` : ''}`, meta: { comment: data.comment, status: a.status } })
    res.json(a)
  }),
)

router.post(
  '/bulk',
  asyncHandler(async (req, res) => {
    const { ids, decision, comment } = validate(z.object({ ids: z.array(objId).min(1).max(50), decision: z.enum(['approve', 'reject']), comment: z.string().trim().max(1000).optional().default('') }), req.body)
    const results = []
    for (const id of ids) {
      try {
        const a = await loadOwned(req, id)
        await decide(a, req.user, { decision, comment }, actorName(req.user))
        await audit(req, { action: `approval.${decision}`, entityType: 'approval', entity: a._id, entityName: a.reference, message: `Bulk ${decision === 'approve' ? 'approved' : 'rejected'} ${a.reference}`, meta: { comment } })
        results.push({ id, ok: true })
      } catch (err) {
        results.push({ id, ok: false, message: err.message })
      }
    }
    res.json({ results, succeeded: results.filter((r) => r.ok).length })
  }),
)

router.post(
  '/:id/escalate',
  asyncHandler(async (req, res) => {
    const data = validate(z.object({ reason: z.enum(['SLA Breach', 'No Action Taken', 'Above Approval Limit', 'Needs Senior Review', 'Conflict of Interest']), comment: z.string().trim().max(500).optional() }), req.body)
    const a = await loadOwned(req, req.params.id)
    await escalate(a, req.user, data, actorName(req.user))
    await audit(req, { action: 'approval.escalated', entityType: 'approval', entity: a._id, entityName: a.reference, message: `Escalated ${a.reference} (${data.reason})` })
    res.json(a)
  }),
)

router.post(
  '/:id/delegate',
  asyncHandler(async (req, res) => {
    const { to, comment } = validate(z.object({ to: objId, comment: z.string().trim().min(3, 'Add a note for the delegate').max(500) }), req.body)
    const a = await loadOwned(req, req.params.id)
    if (a.status !== 'pending') throw new HttpError(409, 'Only pending requests can be delegated')
    const { step, as } = await actingContext(a, req.user)
    if (!step || !as || as === 'delegate') throw new HttpError(403, 'Only the assigned approver or an administrator can delegate this request')
    const target = await Employee.findOne({ _id: to, organization: req.orgId, status: 'active' }).lean()
    if (!target) throw new HttpError(422, 'Choose an active employee', { to: 'Not found' })
    if ([String(a.traveller), String(step.approver)].includes(String(target._id))) throw new HttpError(422, 'Choose someone other than the traveller or current approver', { to: 'Invalid delegate' })
    if (target.approvalLimit && a.amount > target.approvalLimit) throw new HttpError(422, `${name(target)}'s approval limit is below this request`, { to: 'Limit too low' })
    step.delegate = target._id
    step.delegateName = name(target)
    step.delegation = undefined
    a.comments.push({ by: actorName(req.user), action: 'Delegated', comment: `Delegated to ${name(target)}: ${comment}`, at: new Date() })
    await a.save()
    await audit(req, { action: 'approval.delegated', entityType: 'approval', entity: a._id, entityName: a.reference, message: `Delegated ${a.reference} to ${name(target)}` })
    res.json(a)
  }),
)

router.post(
  '/:id/comment',
  asyncHandler(async (req, res) => {
    const { comment } = validate(z.object({ comment: z.string().trim().min(1).max(1000) }), req.body)
    const a = await Approval.findOne({ _id: req.params.id, organization: req.orgId, ...visibility(req) })
    if (!a) throw new HttpError(404, 'Approval request not found')
    a.comments.push({ by: actorName(req.user), action: 'Comment', comment, at: new Date() })
    await a.save()
    res.json(a)
  }),
)

export default router

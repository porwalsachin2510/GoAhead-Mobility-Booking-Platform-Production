import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Delegation, DELEGATION_CATEGORIES, delegationStatus } from '../models/Governance.js'
import { Approval } from '../models/Operations.js'
import { Employee, Department } from '../models/Structure.js'
import { User } from '../models/User.js'
import { requireAuth, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'

const router = Router()
router.use(requireAuth)
const DAY = 86400000
const objId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference')
const name = (e) => (e ? `${e.firstName} ${e.lastName}` : '')
const APPROVER_ROLES = [...ADMIN_ROLES, 'travel_manager', 'finance_manager', 'approver']
const isAdmin = (req) => ADMIN_ROLES.includes(req.user.role)

const delegationSchema = z
  .object({
    primary: objId,
    substitute: objId,
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
    timeZone: z.enum(['Asia/Kolkata', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Kathmandu', 'UTC']).default('Asia/Kolkata'),
    categories: z.array(z.enum(DELEGATION_CATEGORIES)).min(1, 'Choose at least one request category'),
    departments: z.array(objId).max(50).default([]),
    maxAmount: z.coerce.number().min(0).max(1e9),
    allowExceptions: z.boolean().default(false),
    reason: z.string().trim().min(5, 'Explain why you are delegating').max(500),
  })
  .superRefine((d, ctx) => {
    if (d.primary === d.substitute) ctx.addIssue({ code: 'custom', path: ['substitute'], message: 'Substitute must be a different person' })
    if (d.endAt <= d.startAt) ctx.addIssue({ code: 'custom', path: ['endAt'], message: 'End must be after start' })
    if (d.endAt - d.startAt > 90 * DAY) ctx.addIssue({ code: 'custom', path: ['endAt'], message: 'Delegations can run for at most 90 days' })
  })

async function approverIds(org) {
  const [users, heads, flagged] = await Promise.all([
    User.find({ organization: org, role: { $in: APPROVER_ROLES }, employee: { $ne: null } }).select('employee').lean(),
    Department.find({ organization: org, head: { $ne: null } }).select('head').lean(),
    Employee.find({ organization: org, $or: [{ 'permissions.canApprove': true }, { approvalLimit: { $gt: 0 } }] }).select('_id').lean(),
  ])
  const managers = await Employee.distinct('manager', { organization: org, manager: { $ne: null } })
  return new Set([...users.map((u) => String(u.employee)), ...heads.map((h) => String(h.head)), ...flagged.map((e) => String(e._id)), ...managers.map(String)])
}

async function conflicts(org, d, excludeId) {
  const window = { startAt: { $lt: d.endAt }, endAt: { $gt: d.startAt }, revokedAt: null }
  const ex = excludeId ? { _id: { $ne: excludeId } } : {}
  const [samePrimary, substituteAway, chain] = await Promise.all([
    Delegation.findOne({ organization: org, primary: d.primary, ...window, ...ex }).populate('substitute', 'firstName lastName').lean(),
    Delegation.findOne({ organization: org, primary: d.substitute, ...window, ...ex }).lean(),
    Delegation.findOne({ organization: org, substitute: d.primary, ...window, ...ex }).populate('primary', 'firstName lastName').lean(),
  ])
  const out = []
  if (samePrimary) out.push({ field: 'startAt', message: `This approver already delegates to ${name(samePrimary.substitute)} from ${samePrimary.startAt.toISOString()} to ${samePrimary.endAt.toISOString()}` })
  if (substituteAway) out.push({ field: 'substitute', message: `The substitute has their own delegation from ${substituteAway.startAt.toISOString()} to ${substituteAway.endAt.toISOString()} and will be away` })
  if (chain) out.push({ field: 'primary', message: `This approver is covering for ${name(chain.primary)} in this period; chained delegation is not allowed` })
  return out
}

async function validateParties(req, d) {
  const [primary, substitute] = await Promise.all([Employee.findOne({ _id: d.primary, organization: req.orgId }).lean(), Employee.findOne({ _id: d.substitute, organization: req.orgId }).lean()])
  if (!primary) throw new HttpError(422, 'Primary approver not found', { primary: 'Not found' })
  if (!substitute || substitute.status !== 'active') throw new HttpError(422, 'Substitute must be an active employee', { substitute: 'Not active' })
  if (!isAdmin(req) && String(req.user.employee) !== String(d.primary)) throw new HttpError(403, 'You can only delegate your own approval authority')
  if (!(await approverIds(req.orgId)).has(String(primary._id))) throw new HttpError(422, `${name(primary)} does not hold approval authority`, { primary: 'Not an approver' })
  if (primary.approvalLimit && d.maxAmount > primary.approvalLimit) throw new HttpError(422, `Cannot exceed the primary approver's limit of ₹${primary.approvalLimit.toLocaleString('en-IN')}`, { maxAmount: 'Above approval limit' })
  if (d.departments.length && (await Department.countDocuments({ _id: { $in: d.departments }, organization: req.orgId })) !== d.departments.length) throw new HttpError(422, 'Some departments were not found', { departments: 'Not found' })
  return { primary, substitute }
}

// Pending steps owned by the primary pick up (or drop) the delegate immediately so the change takes effect without waiting for the next request.
async function propagate(org, d) {
  const status = delegationStatus(d)
  const live = ['active', 'expiring_soon'].includes(status)
  const approvals = await Approval.find({ organization: org, status: 'pending', steps: { $elemMatch: { status: 'pending', $or: [{ approver: d.primary }, { delegation: d._id }] } } }).populate('booking', 'department')
  const sub = await Employee.findById(d.substitute).select('firstName lastName').lean()
  let touched = 0
  for (const a of approvals) {
    const step = a.steps.find((s) => s.status === 'pending')
    const fits = live && (!d.categories?.length || d.categories.includes(a.requestType === 'refund' ? 'flight' : a.requestType)) && (!d.departments?.length || d.departments.map(String).includes(String(a.booking?.department))) && (!d.maxAmount || a.amount <= d.maxAmount)
    if (fits && String(step.approver) === String(d.primary) && !step.delegate) {
      Object.assign(step, { delegate: d.substitute, delegateName: name(sub), delegation: d._id })
      touched += 1
    } else if (!fits && String(step.delegation) === String(d._id)) {
      step.delegate = undefined
      step.delegateName = undefined
      step.delegation = undefined
      touched += 1
    } else continue
    await a.save()
  }
  return touched
}

function shape(d, now = new Date()) {
  return { ...d, status: delegationStatus(d, now), primaryName: name(d.primary), substituteName: name(d.substitute) }
}

const populate = (q) =>
  q
    .populate('primary', 'firstName lastName designation department approvalLimit')
    .populate('substitute', 'firstName lastName designation department')
    .populate('departments', 'name')

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const f = validate(
      z.object({
        status: z.enum(['active', 'scheduled', 'expiring_soon', 'expired', 'paused', 'revoked']).optional(),
        primary: objId.optional(),
        department: objId.optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        q: z.string().trim().max(60).optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(50).default(5),
      }),
      req.query,
    )
    const filter = { organization: org }
    if (!isAdmin(req)) filter.$or = [{ primary: req.user.employee }, { substitute: req.user.employee }]
    if (f.primary) filter.primary = f.primary
    if (f.department) filter.departments = f.department
    const from = f.from ? new Date(f.from) : null
    const to = f.to ? new Date(f.to) : null
    if (from && !Number.isNaN(from.getTime())) filter.endAt = { $gte: from }
    if (to && !Number.isNaN(to.getTime())) filter.startAt = { $lte: new Date(to.getTime() + DAY - 1) }
    let list = (await populate(Delegation.find(filter).sort({ startAt: -1 })).lean()).map((d) => shape(d))
    if (f.q) {
      const rx = new RegExp(escapeRegex(f.q), 'i')
      list = list.filter((d) => rx.test(d.primaryName) || rx.test(d.substituteName) || rx.test(d.reason) || d.departments.some((x) => rx.test(x.name)))
    }
    if (f.status) list = list.filter((d) => d.status === f.status || (f.status === 'active' && d.status === 'expiring_soon'))
    const now = new Date()
    const all = (await Delegation.find({ organization: org, ...(isAdmin(req) ? {} : { $or: [{ primary: req.user.employee }, { substitute: req.user.employee }] }) }).lean()).map((d) => shape(d, now))
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    const delegatedRequests = (since, until) =>
      Approval.countDocuments({ organization: org, steps: { $elemMatch: { delegate: { $ne: null }, status: { $in: ['approved', 'rejected', 'changes_requested'] }, actedAt: { $gte: since, ...(until && { $lt: until }) } } } })
    const [thisMonth, prevMonth] = await Promise.all([delegatedRequests(monthStart), delegatedRequests(lastMonth, monthStart)])
    const activeNow = all.filter((d) => ['active', 'expiring_soon'].includes(d.status))
    const createdBefore = (d) => new Date(d.createdAt) < monthStart
    res.json({
      items: list.slice((f.page - 1) * f.limit, f.page * f.limit),
      total: list.length,
      page: f.page,
      limit: f.limit,
      stats: {
        active: activeNow.length,
        activeDelta: activeNow.filter((d) => !createdBefore(d)).length,
        scheduled: all.filter((d) => d.status === 'scheduled').length,
        scheduledDelta: all.filter((d) => d.status === 'scheduled' && !createdBefore(d)).length,
        expiringSoon: activeNow.filter((d) => new Date(d.endAt) - now <= 7 * DAY).length,
        delegatedThisMonth: thisMonth,
        delegatedDeltaPct: prevMonth ? Math.round(((thisMonth - prevMonth) / prevMonth) * 100) : null,
      },
      canManageAll: isAdmin(req),
    })
  }),
)

router.get(
  '/approvers',
  asyncHandler(async (req, res) => {
    const ids = [...(await approverIds(req.orgId))]
    const list = await Employee.find({ organization: req.orgId, _id: { $in: ids }, status: 'active' }).select('firstName lastName designation approvalLimit department').populate('department', 'name').sort({ firstName: 1 }).lean()
    const employees = await Employee.find({ organization: req.orgId, status: 'active' }).select('firstName lastName designation department').populate('department', 'name').sort({ firstName: 1 }).lean()
    res.json({ approvers: list.map((e) => ({ ...e, name: name(e) })), employees: employees.map((e) => ({ ...e, name: name(e) })), me: req.user.employee, canManageAll: isAdmin(req) })
  }),
)

router.get(
  '/calendar',
  asyncHandler(async (req, res) => {
    const m = /^(\d{4})-(\d{2})$/.exec(String(req.query.month || ''))
    const now = new Date()
    const start = m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1)
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1)
    const filter = { organization: req.orgId, startAt: { $lt: end }, endAt: { $gte: start }, revokedAt: null }
    if (!isAdmin(req)) filter.$or = [{ primary: req.user.employee }, { substitute: req.user.employee }]
    const list = await Delegation.find(filter).populate('primary', 'firstName lastName department').populate('substitute', 'firstName lastName').populate({ path: 'primary', populate: { path: 'department', select: 'name' } }).sort({ startAt: 1 }).lean()
    res.json({ month: start, items: list.map((d) => ({ _id: d._id, startAt: d.startAt, endAt: d.endAt, status: delegationStatus(d), primaryName: name(d.primary), substituteName: name(d.substitute), department: d.primary?.department?.name })) })
  }),
)

router.post(
  '/check',
  asyncHandler(async (req, res) => {
    const d = validate(z.object({ primary: objId, substitute: objId, startAt: z.coerce.date(), endAt: z.coerce.date(), excludeId: objId.optional() }), req.body)
    res.json({ conflicts: d.endAt > d.startAt ? await conflicts(req.orgId, d, d.excludeId) : [] })
  }),
)

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const d = await populate(Delegation.findOne({ _id: req.params.id, organization: req.orgId })).populate({ path: 'primary', populate: { path: 'department', select: 'name' } }).populate({ path: 'substitute', populate: { path: 'department', select: 'name' } }).lean()
    if (!d) throw new HttpError(404, 'Delegation not found')
    if (!isAdmin(req) && ![String(d.primary._id), String(d.substitute._id)].includes(String(req.user.employee))) throw new HttpError(404, 'Delegation not found')
    res.json(shape(d))
  }),
)

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const data = validate(delegationSchema, req.body)
    const { primary, substitute } = await validateParties(req, data)
    const issues = await conflicts(req.orgId, data)
    if (issues.length) throw new HttpError(409, issues[0].message, Object.fromEntries(issues.map((i) => [i.field, i.message])))
    const count = await Delegation.countDocuments({ organization: req.orgId })
    const d = await Delegation.create({ ...data, organization: req.orgId, reference: `DLG-${new Date().getFullYear()}-${String(count + 1).padStart(3, '0')}`, createdBy: actorName(req.user), createdByUser: req.user._id, events: [{ type: 'created', message: 'Delegation created', actor: actorName(req.user) }] })
    const touched = await propagate(req.orgId, d)
    await audit(req, { action: 'delegation.created', entityType: 'delegation', entity: d._id, entityName: d.reference, message: `${name(primary)} delegated approvals to ${name(substitute)}${touched ? ` (${touched} pending request(s) re-routed)` : ''}` })
    res.status(201).json(d)
  }),
)

async function loadManaged(req) {
  assertObjectId(req.params.id)
  const d = await Delegation.findOne({ _id: req.params.id, organization: req.orgId })
  if (!d) throw new HttpError(404, 'Delegation not found')
  if (!isAdmin(req) && String(d.primary) !== String(req.user.employee)) throw new HttpError(403, 'Only the primary approver or an administrator can change this delegation')
  return d
}

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const d = await loadManaged(req)
    if (['revoked', 'expired'].includes(delegationStatus(d))) throw new HttpError(409, 'Revoked or expired delegations cannot be edited')
    const data = validate(delegationSchema, req.body)
    if (String(data.primary) !== String(d.primary)) throw new HttpError(422, 'The primary approver cannot be changed', { primary: 'Locked' })
    await validateParties(req, data)
    const issues = await conflicts(req.orgId, data, d._id)
    if (issues.length) throw new HttpError(409, issues[0].message, Object.fromEntries(issues.map((i) => [i.field, i.message])))
    const subChanged = String(data.substitute) !== String(d.substitute)
    if (subChanged) await Approval.updateMany({ organization: req.orgId, status: 'pending', 'steps.delegation': d._id }, { $unset: { 'steps.$[s].delegate': 1, 'steps.$[s].delegateName': 1, 'steps.$[s].delegation': 1 } }, { arrayFilters: [{ 's.delegation': d._id, 's.status': 'pending' }] })
    d.set({ ...data, updatedBy: actorName(req.user) })
    d.events.push({ type: 'updated', message: 'Delegation updated', actor: actorName(req.user) })
    await d.save()
    await propagate(req.orgId, d)
    await audit(req, { action: 'delegation.updated', entityType: 'delegation', entity: d._id, entityName: d.reference, message: `Updated delegation ${d.reference}` })
    res.json(d)
  }),
)

router.post(
  '/:id/:action',
  asyncHandler(async (req, res) => {
    if (!['pause', 'resume', 'revoke'].includes(req.params.action)) throw new HttpError(404, 'Unknown action')
    const d = await loadManaged(req)
    const st = delegationStatus(d)
    const { action } = req.params
    if (st === 'revoked' || st === 'expired') throw new HttpError(409, `Delegation is already ${st}`)
    if (action === 'pause' && d.paused) throw new HttpError(409, 'Delegation is already paused')
    if (action === 'resume' && !d.paused) throw new HttpError(409, 'Delegation is not paused')
    if (action === 'pause') d.paused = true
    if (action === 'resume') d.paused = false
    if (action === 'revoke') Object.assign(d, { revokedAt: new Date(), revokedBy: actorName(req.user) })
    const label = { pause: 'paused', resume: 'resumed', revoke: 'revoked' }[action]
    d.events.push({ type: action, message: `Delegation ${label}`, actor: actorName(req.user) })
    await d.save()
    await propagate(req.orgId, d)
    await audit(req, { action: `delegation.${action}`, entityType: 'delegation', entity: d._id, entityName: d.reference, message: `Delegation ${d.reference} ${label}` })
    res.json(d)
  }),
)

export default router

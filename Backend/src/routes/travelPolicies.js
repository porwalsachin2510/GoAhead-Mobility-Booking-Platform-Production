import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { TravelPolicy, Employee, Department, Branch, BusinessUnit } from '../models/Structure.js'
import { PolicyException } from '../models/Corporate.js'
import { Booking, AuditLog, ChangeRequest } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex, paginate } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'

const router = Router()
router.use(requireAuth)
const MANAGE = [...ADMIN_ROLES, 'travel_manager']
const GRADES = ['manager', 'senior', 'staff', 'support', 'executive']
const objId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference')
const money = z.coerce.number().min(0).max(1e9)
const dateish = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => (v ? new Date(v) : null))
  .refine((d) => d === null || !Number.isNaN(d.getTime()), 'Invalid date')
const strList = z.array(z.string().trim().max(60)).max(20).default([])

const flightLeg = z.object({
  cabin: z.enum(['economy', 'premium_economy', 'business', 'first']).default('economy'),
  maxFare: money,
  advanceDays: z.coerce.number().int().min(0).max(90),
  airlines: strList,
  restriction: z.string().trim().max(120).optional().default(''),
})

const policySchema = z
  .object({
    name: z.string().trim().min(3, 'Policy name is required').max(100),
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,24}$/, 'Use 3-24 letters, numbers or dashes'),
    policyType: z.string().trim().max(40).default('Corporate Policy'),
    category: z.enum(['global', 'domestic', 'international', 'executive', 'project']).default('global'),
    currency: z.enum(['INR', 'USD', 'AED', 'EUR']).default('INR'),
    description: z.string().trim().max(500).optional().default(''),
    owner: objId.optional().nullable(),
    effectiveFrom: dateish,
    effectiveTo: dateish,
    scope: z.object({
      companyWide: z.boolean().default(true),
      departments: z.array(objId).max(200).default([]),
      branches: z.array(objId).max(200).default([]),
      businessUnits: z.array(objId).max(200).default([]),
      grades: z.array(z.enum(GRADES)).default([]),
      tripTypes: z.array(z.enum(['domestic', 'international'])).min(1, 'Choose at least one trip type').default(['domestic', 'international']),
    }),
    flight: z.object({ domestic: flightLeg, international: flightLeg }),
    hotel: z.object({
      maxPerNight: money,
      maxPerNightIntl: money,
      category: z.string().trim().max(40),
      roomType: z.string().trim().max(40),
      maxNights: z.coerce.number().int().min(1).max(60),
      breakfast: z.string().trim().max(40),
      chains: strList,
      restriction: z.string().trim().max(120).optional().default(''),
    }),
    ground: z.object({
      vehicles: strList,
      maxSeats: z.coerce.number().int().min(1).max(60),
      airportTransfer: z.string().trim().max(60),
      localTravel: z.string().trim().max(60),
      suvRequiresApproval: z.boolean(),
      outstationKmApproval: z.coerce.number().int().min(0).max(5000),
    }),
    controls: z.object({
      mandatoryCostCentre: z.boolean(),
      mandatoryProjectCode: z.boolean(),
      purposeMandatory: z.boolean(),
      weekendTravel: z.boolean(),
      urgentBooking: z.boolean(),
      outOfPolicyHandling: z.string().trim().max(80),
      restrictionHandling: z.string().trim().max(80),
    }),
    approvalLevels: z
      .array(
        z.object({
          level: z.coerce.number().int().min(1).max(10),
          approverRole: z.string().trim().min(2).max(60),
          approver: z.string().trim().max(60).optional().default(''),
          minAmount: money,
          maxAmount: z.union([money, z.null()]).optional(),
          delegateAllowed: z.boolean().default(true),
          escalationHours: z.coerce.number().int().min(1).max(240),
        }),
      )
      .max(10),
    thresholdBasis: z.enum(['customer_payable', 'supplier_net']).default('customer_payable'),
    changeSummary: z.string().trim().max(200).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.effectiveFrom && d.effectiveTo && d.effectiveTo < d.effectiveFrom) ctx.addIssue({ code: 'custom', path: ['effectiveTo'], message: 'Must be after effective from' })
    const levels = [...d.approvalLevels].sort((a, b) => a.level - b.level)
    for (let i = 0; i < levels.length; i += 1) {
      const l = levels[i]
      if (l.maxAmount != null && l.maxAmount < l.minAmount) ctx.addIssue({ code: 'custom', path: ['approvalLevels', i, 'maxAmount'], message: 'Max must be above min' })
      if (i > 0 && levels[i - 1].maxAmount != null && l.minAmount < levels[i - 1].maxAmount) ctx.addIssue({ code: 'custom', path: ['approvalLevels', i, 'minAmount'], message: 'Levels must not overlap' })
    }
  })

function checklist(p) {
  const s = p.scope || {}
  const hasScope = s.companyWide || s.departments?.length || s.branches?.length || s.businessUnits?.length || s.grades?.length
  return [
    { key: 'basics', label: 'Policy basics', done: Boolean(p.name && p.code && p.effectiveFrom && p.owner) },
    { key: 'scope', label: 'Applicability scope', done: Boolean(hasScope) },
    { key: 'flight', label: 'Flight rules', done: Boolean(p.flight?.domestic?.maxFare && p.flight?.international?.maxFare) },
    { key: 'hotel', label: 'Hotel rules', done: Boolean(p.hotel?.maxPerNight) },
    { key: 'ground', label: 'Ground transport rules', done: Boolean(p.ground?.vehicles?.length) },
    { key: 'approvals', label: 'Approval hierarchy', done: Boolean(p.approvalLevels?.length) },
    { key: 'costCentre', label: 'Cost centre requirement', done: Boolean(p.controls?.mandatoryCostCentre), warn: !p.controls?.mandatoryCostCentre },
    { key: 'projectCode', label: 'Project code requirement', done: Boolean(p.controls?.mandatoryProjectCode), warn: !p.controls?.mandatoryProjectCode },
    { key: 'justification', label: 'Out-of-policy justification', done: Boolean(p.controls?.outOfPolicyHandling) },
  ]
}

async function assignedFilter(policy) {
  const s = policy.scope || {}
  const filter = { organization: policy.organization, status: { $ne: 'inactive' } }
  if (s.companyWide) return filter
  const or = []
  if (s.departments?.length) or.push({ department: { $in: s.departments } })
  if (s.branches?.length) or.push({ branch: { $in: s.branches } })
  if (s.businessUnits?.length) or.push({ businessUnit: { $in: s.businessUnits } })
  if (!or.length && !s.grades?.length) return null
  if (or.length) filter.$or = or
  if (s.grades?.length) filter.grade = { $in: s.grades }
  return filter
}

async function assignedCount(policy) {
  const f = await assignedFilter(policy)
  return f ? Employee.countDocuments(f) : 0
}

async function assertScopeRefs(orgId, scope) {
  for (const [key, Model] of [['departments', Department], ['branches', Branch], ['businessUnits', BusinessUnit]]) {
    const ids = scope[key] || []
    if (ids.length && (await Model.countDocuments({ _id: { $in: ids }, organization: orgId })) !== ids.length) throw new HttpError(422, `Some selected ${key} were not found`)
  }
}

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const since = new Date(Date.now() - 30 * 86400000)
    const monthAgo = new Date(Date.now() - 60 * 86400000)
    const [active, activeLastMonth, policies, pendingApprovals, exceptions, prevExceptions, reviewed, outOfPolicy] = await Promise.all([
      TravelPolicy.countDocuments({ organization: org, status: 'active' }),
      TravelPolicy.countDocuments({ organization: org, status: 'active', createdAt: { $lt: since } }),
      TravelPolicy.find({ organization: org, status: 'active' }).lean(),
      PolicyException.countDocuments({ organization: org, status: 'pending' }),
      PolicyException.countDocuments({ organization: org, createdAt: { $gte: since } }),
      PolicyException.countDocuments({ organization: org, createdAt: { $gte: monthAgo, $lt: since } }),
      Booking.countDocuments({ organization: org, createdAt: { $gte: since } }),
      Booking.countDocuments({ organization: org, createdAt: { $gte: since }, policyStatus: 'out_of_policy' }),
    ])
    const counted = new Set()
    for (const p of policies) {
      const f = await assignedFilter(p)
      if (!f) continue
      for (const e of await Employee.find(f).select('_id').lean()) counted.add(String(e._id))
    }
    const partial = await PolicyException.countDocuments({ organization: org, createdAt: { $gte: since }, status: 'approved' })
    const compliant = Math.max(0, reviewed - outOfPolicy)
    res.json({
      active,
      activeDelta: active - activeLastMonth,
      assignedEmployees: counted.size,
      pendingApprovals,
      exceptions,
      exceptionsDelta: exceptions - prevExceptions,
      compliance: {
        reviewed,
        compliant,
        nonCompliant: Math.max(0, outOfPolicy - partial),
        partial: Math.min(partial, outOfPolicy),
        rate: reviewed ? Math.round((compliant / reviewed) * 1000) / 10 : 100,
      },
    })
  }),
)

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = { organization: req.orgId }
    if (req.query.search) filter.name = new RegExp(escapeRegex(String(req.query.search).slice(0, 60)), 'i')
    if (req.query.status && ['draft', 'active', 'inactive', 'archived'].includes(req.query.status)) filter.status = req.query.status
    const [items, total] = await Promise.all([TravelPolicy.find(filter).sort({ status: 1, effectiveFrom: -1 }).skip(skip).limit(limit).lean(), TravelPolicy.countDocuments(filter)])
    const rows = []
    for (const p of items) rows.push({ _id: p._id, name: p.name, code: p.code, category: p.category, status: p.status, version: p.version, effectiveFrom: p.effectiveFrom, assignedUsers: await assignedCount(p), modules: { flight: true, hotel: true, ground: Boolean(p.ground?.vehicles?.length) } })
    res.json({ items: rows, total, page, limit })
  }),
)

router.get(
  '/exceptions',
  asyncHandler(async (req, res) => {
    const items = await PolicyException.find({ organization: req.orgId }).sort({ createdAt: -1 }).limit(20).populate('employee', 'firstName lastName').populate('policy', 'name').lean()
    res.json({ items })
  }),
)

router.post(
  '/exceptions/:id/decide',
  requireRole(...MANAGE, 'approver'),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { decision } = validate(z.object({ decision: z.enum(['approved', 'rejected']) }), req.body)
    const ex = await PolicyException.findOne({ _id: req.params.id, organization: req.orgId })
    if (!ex) throw new HttpError(404, 'Exception not found')
    if (ex.status !== 'pending') throw new HttpError(409, 'This exception was already decided')
    ex.status = decision
    ex.approverName = actorName(req.user)
    ex.decidedAt = new Date()
    await ex.save()
    await audit(req, { action: `policyException.${decision}`, entityType: 'travelPolicy', entity: ex.policy, message: `${decision === 'approved' ? 'Approved' : 'Rejected'} exception: ${ex.reason}` })
    res.json(ex)
  }),
)

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const p = await TravelPolicy.findOne({ _id: req.params.id, organization: req.orgId }).populate('owner', 'firstName lastName designation').lean()
    if (!p) throw new HttpError(404, 'Policy not found')
    const [deptCount, branchCount, buCount, assigned, history, pending] = await Promise.all([
      Department.countDocuments({ organization: req.orgId }),
      Branch.countDocuments({ organization: req.orgId }),
      BusinessUnit.countDocuments({ organization: req.orgId }),
      assignedCount(p),
      AuditLog.find({ organization: req.orgId, entityType: 'travelPolicy', entity: p._id }).sort({ createdAt: -1 }).limit(10).lean(),
      ChangeRequest.countDocuments({ organization: req.orgId, entityType: 'travelPolicy', entity: p._id, status: 'pending' }),
    ])
    const s = p.scope || {}
    const empFilter = await assignedFilter(p)
    const byDept = empFilter ? await Employee.aggregate([{ $match: empFilter }, { $group: { _id: null, depts: { $addToSet: '$department' }, branches: { $addToSet: '$branch' }, bus: { $addToSet: '$businessUnit' } } }]) : []
    res.json({
      ...p,
      assignedUsers: assigned,
      totals: { departments: deptCount, branches: branchCount, businessUnits: buCount },
      scopeSummary: {
        departments: s.companyWide ? deptCount : s.departments?.length || 0,
        branches: s.companyWide ? branchCount : s.branches?.length || 0,
        businessUnits: s.companyWide ? buCount : s.businessUnits?.length || 0,
        grades: s.grades?.length ? s.grades : GRADES,
        tripTypes: s.tripTypes,
        reach: { departments: byDept[0]?.depts.filter(Boolean).length || 0, branches: byDept[0]?.branches.filter(Boolean).length || 0, businessUnits: byDept[0]?.bus.filter(Boolean).length || 0 },
      },
      checklist: checklist(p),
      history,
      pendingChanges: pending,
    })
  }),
)

async function save(req, existing) {
  const { changeSummary, ...data } = validate(policySchema, req.body)
  await assertScopeRefs(req.orgId, data.scope)
  if (data.owner && !(await Employee.exists({ _id: data.owner, organization: req.orgId }))) throw new HttpError(422, 'Policy owner not found', { owner: 'Not found' })
  const clash = await TravelPolicy.findOne({ organization: req.orgId, code: data.code, _id: { $ne: existing?._id } }).select('_id')
  if (clash) throw new HttpError(409, 'A policy with this code already exists', { code: 'Code in use' })
  data.rules = {
    flightCabin: data.flight.domestic.cabin,
    maxHotelPerNight: data.hotel.maxPerNight,
    advanceBookingDays: data.flight.domestic.advanceDays,
    approvalRequiredAbove: data.approvalLevels[0]?.maxAmount ?? 25000,
  }
  return { data, changeSummary }
}

router.post(
  '/',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    const { data, changeSummary } = await save(req)
    const publish = req.query.publish === 'true'
    if (publish) {
      const issues = checklist(data).filter((c) => !c.done && !c.warn)
      if (issues.length) throw new HttpError(422, `Complete before publishing: ${issues.map((i) => i.label).join(', ')}`)
    }
    const policy = await TravelPolicy.create({
      ...data,
      organization: req.orgId,
      status: publish ? 'active' : 'draft',
      version: 'v1.0',
      createdBy: actorName(req.user),
      updatedBy: actorName(req.user),
      appliedBy: actorName(req.user),
      versions: publish ? [{ version: 'v1.0', effectiveFrom: data.effectiveFrom, updatedBy: actorName(req.user), changes: 1, summary: changeSummary || 'Initial version' }] : [],
    })
    await audit(req, { action: publish ? 'travelPolicy.published' : 'travelPolicy.drafted', entityType: 'travelPolicy', entity: policy._id, entityName: policy.name, message: publish ? `Published ${policy.name} v1.0` : `Saved draft ${policy.name}` })
    res.status(201).json(policy)
  }),
)

router.put(
  '/:id',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const policy = await TravelPolicy.findOne({ _id: req.params.id, organization: req.orgId })
    if (!policy) throw new HttpError(404, 'Policy not found')
    const { data, changeSummary } = await save(req, policy)
    const publish = req.query.publish === 'true'
    if (publish) {
      const issues = checklist(data).filter((c) => !c.done && !c.warn)
      if (issues.length) throw new HttpError(422, `Complete before publishing: ${issues.map((i) => i.label).join(', ')}`)
    }
    const wasActive = policy.status === 'active'
    policy.set(data)
    policy.updatedBy = actorName(req.user)
    if (publish) {
      const [maj, min] = String(policy.version || 'v1.0').replace('v', '').split('.').map(Number)
      const next = wasActive || policy.versions.length ? `v${maj}.${(min || 0) + 1}` : 'v1.0'
      policy.version = next
      policy.status = 'active'
      policy.versions.unshift({ version: next, effectiveFrom: data.effectiveFrom, updatedBy: actorName(req.user), changes: Object.keys(data).length, summary: changeSummary || 'Policy updated' })
    }
    await policy.save()
    await audit(req, { action: publish ? 'travelPolicy.published' : 'travelPolicy.updated', entityType: 'travelPolicy', entity: policy._id, entityName: policy.name, message: publish ? `Published ${policy.name} (${policy.version})` : `Updated ${policy.name}` })
    res.json(policy)
  }),
)

router.post(
  '/:id/status',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { status } = validate(z.object({ status: z.enum(['active', 'inactive', 'archived']) }), req.body)
    const policy = await TravelPolicy.findOne({ _id: req.params.id, organization: req.orgId })
    if (!policy) throw new HttpError(404, 'Policy not found')
    if (status === 'active' && policy.status === 'draft') throw new HttpError(409, 'Publish the draft to activate it')
    policy.status = status
    await policy.save()
    await audit(req, { action: `travelPolicy.${status}`, entityType: 'travelPolicy', entity: policy._id, entityName: policy.name, message: `Marked ${policy.name} ${status}` })
    res.json(policy)
  }),
)

export default router

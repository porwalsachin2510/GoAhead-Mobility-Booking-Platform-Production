import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { CostCentre, Employee, Department, BusinessUnit, fiscalYearOf, fiscalRange } from '../models/Structure.js'
import { Project } from '../models/Corporate.js'
import { Booking, ChangeRequest, AuditLog } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex, paginate } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'
import { createChangeRequest } from '../utils/changeRequests.js'

const router = Router()
router.use(requireAuth)
const MANAGE = [...ADMIN_ROLES, 'finance_manager', 'travel_manager']
const SPEND = ['confirmed', 'completed', 'approved', 'pending_approval', 'ticketed']
const DONE = ['completed', 'ticketed', 'confirmed']

const optRef = z
  .union([z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference'), z.literal(''), z.null()])
  .optional()
  .transform((v) => v || null)
const optDate = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => (v ? new Date(v) : null))
  .refine((d) => d === null || !Number.isNaN(d.getTime()), 'Invalid date')

const baseSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Use 2-20 letters, numbers or dashes'),
    name: z.string().trim().min(2, 'Name is required').max(100),
    description: z.string().trim().max(500).optional().default(''),
    businessUnit: optRef,
    department: optRef,
    owner: optRef,
    costCentre: optRef,
    secondaryCostCentre: optRef,
    startDate: optDate,
    endDate: optDate,
    budget: z.coerce.number().min(0).max(1e11),
    status: z.enum(['draft', 'active', 'on_hold', 'completed', 'inactive']).default('active'),
  })
  .refine((d) => !d.startDate || !d.endDate || d.endDate >= d.startDate, { message: 'End date must be after start date', path: ['endDate'] })

async function assertRefs(orgId, data) {
  for (const [key, Model] of [['businessUnit', BusinessUnit], ['department', Department], ['owner', Employee], ['costCentre', CostCentre], ['secondaryCostCentre', CostCentre]]) {
    if (data[key] && !(await Model.exists({ _id: data[key], organization: orgId }))) throw new HttpError(422, `Selected ${key} not found`, { [key]: 'Not found' })
  }
}

async function spendMap(orgId, ids) {
  const rows = await Booking.aggregate([
    { $match: { organization: new mongoose.Types.ObjectId(String(orgId)), project: { $in: ids }, status: { $in: SPEND } } },
    { $group: { _id: '$project', total: { $sum: '$amount' } } },
  ])
  return Object.fromEntries(rows.map((r) => [String(r._id), r.total]))
}

function filterFrom(req) {
  const q = req.query
  const filter = { organization: req.orgId }
  if (q.search) {
    const rx = new RegExp(escapeRegex(String(q.search).slice(0, 60)), 'i')
    filter.$or = [{ code: rx }, { name: rx }]
  }
  if (q.status && ['draft', 'active', 'on_hold', 'completed', 'inactive', 'pending_approval'].includes(q.status)) filter.status = q.status
  for (const k of ['businessUnit', 'department', 'costCentre']) if (q[k] && mongoose.isValidObjectId(q[k])) filter[k] = q[k]
  if (q.fiscalYear) filter.fiscalYear = String(q.fiscalYear)
  return filter
}

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const org = new mongoose.Types.ObjectId(String(req.orgId))
    const fy = String(req.query.fiscalYear || fiscalYearOf(new Date()))
    const { from, to } = fiscalRange(fy)
    const [total, active, budget, uncoded] = await Promise.all([
      Project.countDocuments({ organization: org }),
      Project.countDocuments({ organization: org, status: 'active' }),
      Project.aggregate([{ $match: { organization: org, fiscalYear: fy } }, { $group: { _id: null, sum: { $sum: '$budget' } } }]),
      Booking.countDocuments({ organization: org, startDate: { $gte: from, $lt: to }, $or: [{ costCentre: null }, { project: null }] }),
    ])
    res.json({ fiscalYear: fy, total, active, activePct: total ? Math.round((active / total) * 1000) / 10 : 0, budget: budget[0]?.sum || 0, uncoded })
  }),
)

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = filterFrom(req)
    const [items, total] = await Promise.all([
      Project.find(filter).sort({ code: 1 }).skip(skip).limit(limit).populate('businessUnit', 'name').populate('department', 'name').populate('owner', 'firstName lastName').populate('costCentre', 'code name').lean(),
      Project.countDocuments(filter),
    ])
    const spend = await spendMap(req.orgId, items.map((i) => i._id))
    res.json({ items: items.map((p) => ({ ...p, utilised: spend[String(p._id)] || 0 })), total, page, limit })
  }),
)

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const p = await Project.findOne({ _id: req.params.id, organization: req.orgId })
      .populate('businessUnit', 'name code')
      .populate('department', 'name code')
      .populate('owner', 'firstName lastName email phone phoneCountryCode')
      .populate({ path: 'costCentre', select: 'code name budget status owner department', populate: [{ path: 'owner', select: 'firstName lastName' }, { path: 'department', select: 'name' }] })
      .populate('secondaryCostCentre', 'code name status')
      .populate('departmentAllocations.department', 'name')
      .lean()
    if (!p) throw new HttpError(404, 'Project not found')
    const match = { organization: p.organization, project: p._id, status: { $in: SPEND } }
    const [byType, byMonth, byDept, committed, pending, history] = await Promise.all([
      Booking.aggregate([{ $match: match }, { $group: { _id: '$type', bookings: { $sum: 1 }, amount: { $sum: '$amount' }, uncoded: { $sum: { $cond: [{ $eq: ['$costCentre', null] }, 1, 0] } } } }]),
      Booking.aggregate([{ $match: match }, { $group: { _id: { $month: '$startDate' }, spent: { $sum: '$amount' } } }]),
      Booking.aggregate([{ $match: match }, { $group: { _id: '$department', spent: { $sum: '$amount' }, travellers: { $addToSet: '$traveller' } } }]),
      Booking.aggregate([{ $match: { ...match, status: { $nin: DONE, $in: SPEND } } }, { $group: { _id: null, sum: { $sum: '$amount' } } }]),
      ChangeRequest.find({ organization: req.orgId, entityType: 'project', entity: p._id }).sort({ createdAt: -1 }).limit(10).lean(),
      AuditLog.find({ organization: req.orgId, entityType: 'project', entity: p._id }).sort({ createdAt: -1 }).limit(10).lean(),
    ])
    const employeeCounts = await Employee.aggregate([{ $match: { organization: p.organization, project: p._id } }, { $group: { _id: '$department', count: { $sum: 1 } } }])
    const utilised = byType.reduce((s, t) => s + t.amount, 0)
    const deptIds = [...new Set([...(p.departmentAllocations || []).map((a) => String(a.department?._id)), ...byDept.map((d) => String(d._id)), ...employeeCounts.map((d) => String(d._id))])].filter((x) => x && x !== 'null' && x !== 'undefined')
    const deptDocs = await Department.find({ _id: { $in: deptIds } }).select('name').lean()
    const fiscalMonths = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]
    const monthBudget = p.budget / 12
    const pct = p.budget ? (utilised / p.budget) * 100 : 0
    const alerts = []
    if (pct >= 90) alerts.push({ tone: 'danger', title: '90% Budget Utilised', message: `Project has utilised ${Math.round(pct)}% of allocated budget.` })
    else if (pct >= 75) alerts.push({ tone: 'warning', title: '75% Budget Utilised', message: `Project has utilised ${Math.round(pct)}% of allocated budget.` })
    if (p.endDate && p.startDate) {
      const elapsed = Math.min(1, Math.max(0.01, (Date.now() - new Date(p.startDate)) / (new Date(p.endDate) - new Date(p.startDate))))
      const projected = utilised / elapsed
      if (projected > p.budget && p.budget) alerts.push({ tone: 'info', title: 'Projected Overrun', message: `Projected spend may exceed budget by ${Math.round(((projected - p.budget) / p.budget) * 100)}%.` })
    }
    if (!alerts.length) alerts.push({ tone: 'success', title: 'On Track', message: 'Spend is within the approved budget limit.' })
    res.json({
      ...p,
      utilised,
      committed: committed[0]?.sum || 0,
      available: Math.max(0, p.budget - utilised),
      monthly: fiscalMonths.map((m) => {
        const spent = byMonth.find((x) => x._id === m)?.spent || 0
        return { month: m, budget: Math.round(monthBudget), spent, available: Math.max(0, Math.round(monthBudget - spent)) }
      }),
      departments: deptIds.map((id) => ({
        _id: id,
        name: deptDocs.find((d) => String(d._id) === id)?.name || 'Unassigned',
        employees: employeeCounts.find((e) => String(e._id) === id)?.count || byDept.find((d) => String(d._id) === id)?.travellers.length || 0,
        budget: (p.departmentAllocations || []).find((a) => String(a.department?._id) === id)?.budget || 0,
        utilised: byDept.find((d) => String(d._id) === id)?.spent || 0,
      })),
      bookingsByType: ['flight', 'hotel', 'ground'].map((t) => {
        const row = byType.find((x) => x._id === t)
        return { type: t, bookings: row?.bookings || 0, amount: row?.amount || 0, coding: !row ? 'none' : row.uncoded ? 'partial' : 'coded' }
      }),
      alerts,
      requests: pending,
      history,
    })
  }),
)

router.post(
  '/',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    const data = validate(baseSchema, req.body)
    await assertRefs(req.orgId, data)
    if (await Project.exists({ organization: req.orgId, code: data.code })) throw new HttpError(409, 'A project with this code already exists', { code: 'Code in use' })
    const p = await Project.create({ ...data, organization: req.orgId, fiscalYear: fiscalYearOf(data.startDate || new Date()), createdBy: actorName(req.user) })
    await audit(req, { action: 'project.created', entityType: 'project', entity: p._id, entityName: p.code, message: `Created project ${p.code}` })
    res.status(201).json(p)
  }),
)

router.patch(
  '/:id',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const data = validate(baseSchema.innerType().omit({ code: true, budget: true }).partial(), req.body)
    await assertRefs(req.orgId, data)
    const p = await Project.findOne({ _id: req.params.id, organization: req.orgId })
    if (!p) throw new HttpError(404, 'Project not found')
    const end = data.endDate !== undefined ? data.endDate : p.endDate
    const start = data.startDate !== undefined ? data.startDate : p.startDate
    if (start && end && end < start) throw new HttpError(422, 'End date must be after start date', { endDate: 'Invalid' })
    Object.assign(p, data, { updatedBy: actorName(req.user) })
    await p.save()
    await audit(req, { action: 'project.updated', entityType: 'project', entity: p._id, entityName: p.code, message: `Updated ${p.code}` })
    res.json(p)
  }),
)

const requestSchema = z.discriminatedUnion('requestType', [
  z.object({ requestType: z.literal('project_budget_increase'), amount: z.coerce.number().positive().max(1e11), reason: z.string().trim().min(5).max(300) }),
  z.object({ requestType: z.literal('change_project_owner'), owner: z.string().refine((v) => mongoose.isValidObjectId(v), 'Choose an owner'), reason: z.string().trim().min(5).max(300) }),
  z.object({ requestType: z.literal('extend_project_timeline'), endDate: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid date'), reason: z.string().trim().min(5).max(300) }),
])

router.post(
  '/:id/requests',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const data = validate(requestSchema, req.body)
    const p = await Project.findOne({ _id: req.params.id, organization: req.orgId })
    if (!p) throw new HttpError(404, 'Project not found')
    let set
    let changes
    if (data.requestType === 'project_budget_increase') {
      set = { budget: p.budget + data.amount }
      changes = [{ field: 'budget', label: 'Budget', from: p.budget, to: set.budget }]
    } else if (data.requestType === 'change_project_owner') {
      if (!(await Employee.exists({ _id: data.owner, organization: req.orgId, status: 'active' }))) throw new HttpError(422, 'Owner must be an active employee')
      set = { owner: data.owner }
      changes = [{ field: 'owner', label: 'Project Owner', from: p.owner, to: data.owner }]
    } else {
      const endDate = new Date(data.endDate)
      if (p.endDate && endDate <= p.endDate) throw new HttpError(422, 'New end date must be after the current end date')
      set = { endDate }
      changes = [{ field: 'endDate', label: 'End Date', from: p.endDate, to: endDate }]
    }
    const cr = await createChangeRequest(req, { entityType: 'project', entity: p._id, entityName: p.code, requestType: data.requestType, summary: data.reason, set, changes })
    if (data.amount) {
      cr.payload = { ...cr.payload, amount: data.amount }
      cr.markModified('payload')
      await cr.save()
    }
    await audit(req, { action: 'project.change_requested', entityType: 'project', entity: p._id, entityName: p.code, message: data.reason })
    res.status(201).json(cr)
  }),
)

export default router

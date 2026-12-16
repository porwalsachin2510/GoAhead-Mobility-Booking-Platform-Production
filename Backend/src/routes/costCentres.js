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
const MANAGE = [...ADMIN_ROLES, 'finance_manager']
const SPEND = ['confirmed', 'completed', 'approved', 'pending_approval', 'ticketed']

const optRef = z
  .union([z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference'), z.literal(''), z.null()])
  .optional()
  .transform((v) => v || null)

const baseSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Use 2-20 letters, numbers or dashes'),
  name: z.string().trim().min(2, 'Name is required').max(80),
  businessUnit: optRef,
  department: optRef,
  owner: optRef,
  category: z.enum(['operational', 'project', 'revenue', 'support', 'capital']).default('operational'),
  fiscalYear: z.string().regex(/^FY \d{4}-\d{2}$/, 'Invalid fiscal year').optional(),
  budget: z.coerce.number().min(0, 'Budget cannot be negative').max(1e11),
  description: z.string().trim().max(500).optional().default(''),
})

async function assertRefs(orgId, data) {
  for (const [key, Model] of [['businessUnit', BusinessUnit], ['department', Department], ['owner', Employee]]) {
    if (data[key] && !(await Model.exists({ _id: data[key], organization: orgId }))) throw new HttpError(422, `Selected ${key} not found`, { [key]: 'Not found' })
  }
}

async function spendByCentre(orgId, fy, ids) {
  const { from, to } = fiscalRange(fy)
  const rows = await Booking.aggregate([
    { $match: { organization: new mongoose.Types.ObjectId(String(orgId)), costCentre: { $in: ids }, startDate: { $gte: from, $lt: to }, status: { $in: SPEND } } },
    { $group: { _id: { cc: '$costCentre', done: { $in: ['$status', ['completed', 'ticketed', 'confirmed']] } }, total: { $sum: '$amount' } } },
  ])
  const map = {}
  for (const r of rows) {
    const k = String(r._id.cc)
    map[k] ||= { utilised: 0, committed: 0 }
    if (r._id.done) map[k].utilised += r.total
    else map[k].committed += r.total
  }
  return map
}

function filterFrom(req) {
  const q = req.query
  const filter = { organization: req.orgId }
  if (q.search) {
    const rx = new RegExp(escapeRegex(String(q.search).slice(0, 60)), 'i')
    filter.$or = [{ code: rx }, { name: rx }]
  }
  if (q.status && ['active', 'inactive', 'pending_approval', 'draft'].includes(q.status)) filter.status = q.status
  for (const k of ['businessUnit', 'department']) if (q[k] && mongoose.isValidObjectId(q[k])) filter[k] = q[k]
  if (q.fiscalYear) filter.fiscalYear = String(q.fiscalYear)
  return filter
}

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const fy = String(req.query.fiscalYear || fiscalYearOf(new Date()))
    const { from, to } = fiscalRange(fy)
    const [total, active, budget, unmapped, mapped] = await Promise.all([
      CostCentre.countDocuments({ organization: req.orgId }),
      CostCentre.countDocuments({ organization: req.orgId, status: 'active' }),
      CostCentre.aggregate([{ $match: { organization: new mongoose.Types.ObjectId(String(req.orgId)), fiscalYear: fy } }, { $group: { _id: null, sum: { $sum: '$budget' } } }]),
      Booking.countDocuments({ organization: req.orgId, startDate: { $gte: from, $lt: to }, costCentre: null }),
      Booking.countDocuments({ organization: req.orgId, startDate: { $gte: from, $lt: to }, costCentre: { $ne: null } }),
    ])
    const inactiveIds = (await CostCentre.find({ organization: req.orgId, status: 'inactive' }).select('_id').lean()).map((c) => c._id)
    const inactiveUsed = await Booking.countDocuments({ organization: req.orgId, startDate: { $gte: from, $lt: to }, costCentre: { $in: inactiveIds } })
    const all = mapped + unmapped
    res.json({
      fiscalYear: fy,
      total,
      active,
      activePct: total ? Math.round((active / total) * 100) : 0,
      budget: budget[0]?.sum || 0,
      coding: {
        mapped,
        unmapped,
        mappedPct: all ? Math.round((mapped / all) * 1000) / 10 : 0,
        unmappedPct: all ? Math.round((unmapped / all) * 1000) / 10 : 0,
        exceptions: unmapped + inactiveUsed,
        breakdown: [
          { label: 'Bookings without cost centre', count: unmapped },
          { label: 'Inactive cost centre used', count: inactiveUsed },
        ],
      },
    })
  }),
)

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = filterFrom(req)
    const [items, total] = await Promise.all([
      CostCentre.find(filter).sort({ code: 1 }).skip(skip).limit(limit).populate('businessUnit', 'name code').populate('department', 'name code').populate('owner', 'firstName lastName email').lean(),
      CostCentre.countDocuments(filter),
    ])
    const spend = await spendByCentre(req.orgId, req.query.fiscalYear || fiscalYearOf(new Date()), items.map((i) => i._id))
    res.json({
      items: items.map((c) => {
        const s = spend[String(c._id)] || { utilised: 0, committed: 0 }
        return { ...c, utilised: s.utilised, committed: s.committed, available: Math.max(0, c.budget - s.utilised - s.committed) }
      }),
      total,
      page,
      limit,
    })
  }),
)

router.get(
  '/export',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    const fy = req.query.fiscalYear || fiscalYearOf(new Date())
    const rows = await CostCentre.find(filterFrom(req)).sort({ code: 1 }).limit(5000).populate('businessUnit', 'name').populate('department', 'name').populate('owner', 'firstName lastName').lean()
    const spend = await spendByCentre(req.orgId, fy, rows.map((r) => r._id))
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`
    const header = ['Code', 'Name', 'Business Unit', 'Department', 'Owner', 'Category', 'Fiscal Year', 'Budget', 'Utilised', 'Committed', 'Available', 'Status']
    const lines = rows.map((c) => {
      const s = spend[String(c._id)] || { utilised: 0, committed: 0 }
      const owner = c.owner ? `${c.owner.firstName} ${c.owner.lastName}` : ''
      return [c.code, c.name, c.businessUnit?.name, c.department?.name, owner, c.category, c.fiscalYear, c.budget, s.utilised, s.committed, Math.max(0, c.budget - s.utilised - s.committed), c.status].map(esc).join(',')
    })
    await audit(req, { action: 'costCentre.exported', entityType: 'costCentre', message: `Exported ${rows.length} cost centres` })
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="cost-centres.csv"')
    res.send([header.join(','), ...lines].join('\n'))
  }),
)

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const cc = await CostCentre.findOne({ _id: req.params.id, organization: req.orgId })
      .populate('businessUnit', 'name code')
      .populate('department', 'name code')
      .populate('owner', 'firstName lastName email phone phoneCountryCode')
      .lean()
    if (!cc) throw new HttpError(404, 'Cost centre not found')
    const { from, to } = fiscalRange(cc.fiscalYear)
    const [monthly, spend, deptRows, projects, pending, history] = await Promise.all([
      Booking.aggregate([
        { $match: { organization: cc.organization, costCentre: cc._id, startDate: { $gte: from, $lt: to }, status: { $in: SPEND } } },
        { $group: { _id: { $month: '$startDate' }, spent: { $sum: '$amount' } } },
      ]),
      spendByCentre(req.orgId, cc.fiscalYear, [cc._id]),
      Employee.aggregate([
        { $match: { organization: cc.organization, costCentre: cc._id, status: { $ne: 'inactive' } } },
        { $group: { _id: '$department', employees: { $sum: 1 } } },
      ]),
      Project.find({ organization: req.orgId, $or: [{ costCentre: cc._id }, { secondaryCostCentre: cc._id }] }).select('code name budget status').lean(),
      ChangeRequest.find({ organization: req.orgId, entityType: 'costCentre', entity: cc._id, status: 'pending' }).sort({ createdAt: -1 }).lean(),
      AuditLog.find({ organization: req.orgId, entityType: 'costCentre', entity: cc._id }).sort({ createdAt: -1 }).limit(10).lean(),
    ])
    const depts = await Department.find({ _id: { $in: deptRows.map((d) => d._id).filter(Boolean) } }).populate('head', 'firstName lastName').select('name head').lean()
    const projectSpend = await Booking.aggregate([
      { $match: { organization: cc.organization, project: { $in: projects.map((p) => p._id) }, status: { $in: SPEND } } },
      { $group: { _id: '$project', spent: { $sum: '$amount' } } },
    ])
    const s = spend[String(cc._id)] || { utilised: 0, committed: 0 }
    const monthBudget = cc.budget / 12
    const fiscalMonths = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]
    res.json({
      ...cc,
      utilised: s.utilised,
      committed: s.committed,
      available: Math.max(0, cc.budget - s.utilised - s.committed),
      monthly: fiscalMonths.map((m) => {
        const spent = monthly.find((x) => x._id === m)?.spent || 0
        return { month: m, allocated: Math.round(monthBudget), committed: spent, available: Math.max(0, Math.round(monthBudget - spent)) }
      }),
      departments: deptRows.map((d) => {
        const dep = depts.find((x) => String(x._id) === String(d._id))
        return { _id: d._id, name: dep?.name || 'Unassigned', employees: d.employees, lead: dep?.head ? `${dep.head.firstName} ${dep.head.lastName}` : null }
      }),
      projects: projects.map((p) => {
        const spent = projectSpend.find((x) => String(x._id) === String(p._id))?.spent || 0
        return { ...p, utilisation: p.budget ? Math.round((spent / p.budget) * 100) : 0 }
      }),
      pendingRequests: pending,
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
    if (await CostCentre.exists({ organization: req.orgId, code: data.code })) throw new HttpError(409, 'A cost centre with this code already exists', { code: 'Code in use' })
    const cc = await CostCentre.create({ ...data, organization: req.orgId, fiscalYear: data.fiscalYear || fiscalYearOf(new Date()), createdBy: actorName(req.user) })
    await audit(req, { action: 'costCentre.created', entityType: 'costCentre', entity: cc._id, entityName: cc.code, message: `Created cost centre ${cc.code}` })
    res.status(201).json(cc)
  }),
)

router.patch(
  '/:id',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const data = validate(baseSchema.omit({ code: true, budget: true }).partial(), req.body)
    await assertRefs(req.orgId, data)
    const cc = await CostCentre.findOne({ _id: req.params.id, organization: req.orgId })
    if (!cc) throw new HttpError(404, 'Cost centre not found')
    const prevOwner = String(cc.owner || '')
    Object.assign(cc, data, { updatedBy: actorName(req.user) })
    await cc.save()
    await audit(req, {
      action: 'costCentre.updated',
      entityType: 'costCentre',
      entity: cc._id,
      entityName: cc.code,
      message: prevOwner !== String(cc.owner || '') ? 'Owner changed' : `Updated ${cc.code}`,
    })
    res.json(cc)
  }),
)

const budgetSchema = z.object({
  changeType: z.enum(['increase', 'decrease', 'transfer']),
  amount: z.coerce.number().positive('Amount must be positive').max(1e11),
  targetCostCentre: optRef,
  reason: z.string().trim().min(5, 'Add a short justification').max(300),
})

router.post(
  '/:id/budget-requests',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const data = validate(budgetSchema, req.body)
    const cc = await CostCentre.findOne({ _id: req.params.id, organization: req.orgId })
    if (!cc) throw new HttpError(404, 'Cost centre not found')
    if (data.changeType !== 'increase' && data.amount > cc.budget) throw new HttpError(422, 'Amount exceeds the current budget', { amount: 'Too high' })
    if (data.changeType === 'transfer') {
      if (!data.targetCostCentre || data.targetCostCentre === String(cc._id)) throw new HttpError(422, 'Choose a different target cost centre', { targetCostCentre: 'Required' })
      if (!(await CostCentre.exists({ _id: data.targetCostCentre, organization: req.orgId }))) throw new HttpError(422, 'Target cost centre not found')
    }
    const newBudget = data.changeType === 'increase' ? cc.budget + data.amount : cc.budget - data.amount
    const cr = await createChangeRequest(req, {
      entityType: 'costCentre',
      entity: cc._id,
      entityName: cc.code,
      requestType: `budget_${data.changeType}`,
      summary: data.reason,
      set: { budget: newBudget },
      changes: [{ field: 'budget', label: 'Annual Budget', from: cc.budget, to: newBudget }],
    })
    cr.payload = { ...cr.payload, amount: data.amount, targetCostCentre: data.targetCostCentre }
    cr.markModified('payload')
    await cr.save()
    await audit(req, { action: 'costCentre.budget_requested', entityType: 'costCentre', entity: cc._id, entityName: cc.code, message: `Requested ${data.changeType} of ${data.amount}` })
    res.status(201).json(cr)
  }),
)

router.post(
  '/:id/status',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { status, reason } = validate(z.object({ status: z.enum(['active', 'inactive']), reason: z.string().trim().max(200).optional() }), req.body)
    const cc = await CostCentre.findOne({ _id: req.params.id, organization: req.orgId })
    if (!cc) throw new HttpError(404, 'Cost centre not found')
    if (status === 'inactive') {
      const inUse = await Employee.countDocuments({ organization: req.orgId, costCentre: cc._id, status: 'active' })
      if (inUse) throw new HttpError(409, `Reassign ${inUse} active employee(s) before deactivating this cost centre`)
    }
    cc.status = status
    cc.deactivatedReason = status === 'inactive' ? reason : undefined
    await cc.save()
    await audit(req, { action: status === 'inactive' ? 'costCentre.deactivated' : 'costCentre.activated', entityType: 'costCentre', entity: cc._id, entityName: cc.code, message: `${status === 'inactive' ? 'Deactivated' : 'Activated'} ${cc.code}` })
    res.json(cc)
  }),
)

export default router

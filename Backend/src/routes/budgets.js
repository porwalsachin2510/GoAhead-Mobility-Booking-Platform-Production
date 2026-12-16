import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Branch, BusinessUnit, CostCentre, Department, Employee, TravelPolicy, fiscalRange, fiscalYearOf } from '../models/Structure.js'
import { Budget, BudgetChange, BudgetPlan, BUDGET_SCOPES, Project } from '../models/Corporate.js'
import { AuditLog, Booking } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'

const router = Router()
router.use(requireAuth)

const VIEW = [...ADMIN_ROLES, 'travel_manager', 'finance_manager']
const FINANCE = [...ADMIN_ROLES, 'finance_manager']
router.use(requireRole(...VIEW))

const SCOPE_MODELS = { business_unit: BusinessUnit, department: Department, branch: Branch, cost_centre: CostCentre, project: Project }
const SCOPE_LABELS = { business_unit: 'Business Units', department: 'Departments', branch: 'Branches', cost_centre: 'Cost Centres', project: 'Projects' }
const ACTUAL = ['confirmed', 'ticketed', 'supplier_confirmed', 'completed']
const COMMITTED = ['awaiting_approval', 'approved', 'booking_pending', 'request_received']

const objId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference')
const fyString = z.string().regex(/^FY \d{4}-\d{2}$/, 'Invalid financial year')
const money = z.coerce.number().min(0).max(1e12)

function fyOf(req) {
  const fy = String(req.query.fy || req.body?.fiscalYear || '')
  return /^FY \d{4}-\d{2}$/.test(fy) ? fy : fiscalYearOf(new Date())
}

async function getPlan(org, fy) {
  return (await BudgetPlan.findOne({ organization: org, fiscalYear: fy }).lean()) || { fiscalYear: fy, totalAmount: 0, currency: 'INR', warnAt: 70, criticalAt: 90, reconciliation: { notes: [] } }
}

function scopeKey(type, booking) {
  if (type === 'business_unit') return booking.traveller?.businessUnit
  if (type === 'department') return booking.department || booking.traveller?.department
  if (type === 'branch') return booking.branch || booking.traveller?.branch
  if (type === 'cost_centre') return booking.costCentre || booking.traveller?.costCentre
  if (type === 'project') return booking.project || booking.traveller?.project
  return null
}

async function loadBookings(org, fy) {
  const { from, to } = fiscalRange(fy)
  return Booking.find({ organization: org, startDate: { $gte: from, $lt: to }, status: { $in: [...ACTUAL, ...COMMITTED] } })
    .select('type status amount startDate department branch costCentre project traveller')
    .populate('traveller', 'businessUnit department branch costCentre project')
    .lean()
}

function spendFor(bookings, type, refId) {
  let committed = 0
  let actual = 0
  for (const b of bookings) {
    if (String(scopeKey(type, b) || '') !== String(refId)) continue
    if (ACTUAL.includes(b.status)) actual += b.amount || 0
    else committed += b.amount || 0
  }
  return { committed, actual }
}

function statusOf(util, plan) {
  if (util > 100) return 'exceeded'
  if (util >= plan.criticalAt) return 'critical'
  if (util >= plan.warnAt) return 'warning'
  return 'on_track'
}

const pct = (n, d) => (d ? Math.round((n / d) * 10000) / 100 : 0)

async function budgetRows(org, fy, type, bookings, plan) {
  const budgets = await Budget.find({ organization: org, fiscalYear: fy, scopeType: type, status: 'active' }).populate('owners', 'firstName lastName').sort({ scopeName: 1 }).lean()
  return budgets.map((b) => {
    const { committed, actual } = spendFor(bookings, type, b.scopeRef)
    const available = b.amount - committed - actual
    const utilisation = pct(committed + actual, b.amount)
    return { ...b, committed, actual, available, utilisation, health: statusOf(utilisation, plan) }
  })
}

router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const fy = fyOf(req)
    const view = BUDGET_SCOPES.includes(req.query.view) ? req.query.view : 'business_unit'
    const [plan, bookings] = await Promise.all([getPlan(org, fy), loadBookings(org, fy)])
    const rows = await budgetRows(org, fy, view, bookings, plan)

    const allocated = rows.reduce((s, r) => s + r.amount, 0)
    const committed = rows.reduce((s, r) => s + r.committed, 0)
    const actual = rows.reduce((s, r) => s + r.actual, 0)
    const available = allocated - committed - actual

    const { from } = fiscalRange(fy)
    const trend = []
    let runC = 0
    let runA = 0
    for (let i = 0; i < 12; i += 1) {
      const start = new Date(from.getFullYear(), from.getMonth() + i, 1)
      const end = new Date(from.getFullYear(), from.getMonth() + i + 1, 1)
      for (const b of bookings) {
        if (b.startDate < start || b.startDate >= end) continue
        if (ACTUAL.includes(b.status)) runA += b.amount || 0
        else runC += b.amount || 0
      }
      trend.push({ month: start.toLocaleString('en-GB', { month: 'short', year: '2-digit' }), allocated, committed: runC + runA, actual: runA })
    }

    const modules = { flight: 0, hotel: 0, ground: 0 }
    for (const b of bookings) if (ACTUAL.includes(b.status)) modules[b.type] = (modules[b.type] || 0) + (b.amount || 0)

    const thresholds = { warning: [], critical: [], exceeded: [] }
    for (const r of rows) if (thresholds[r.health]) thresholds[r.health].push({ _id: r._id, name: r.scopeName, utilisation: r.utilisation })

    const summary = []
    for (const type of BUDGET_SCOPES) {
      const [total, list] = await Promise.all([
        SCOPE_MODELS[type].countDocuments({ organization: org, status: { $ne: 'inactive' } }),
        Budget.find({ organization: org, fiscalYear: fy, scopeType: type, status: 'active' }).select('amount').lean(),
      ])
      summary.push({ type, label: SCOPE_LABELS[type], total, budgeted: list.length, allocated: list.reduce((s, b) => s + b.amount, 0) })
    }
    const deptBudgets = await Budget.find({ organization: org, fiscalYear: fy, scopeType: 'department', status: 'active' }).select('scopeRef').lean()
    const [employeesTotal, employeesCovered] = await Promise.all([
      Employee.countDocuments({ organization: org, status: { $ne: 'inactive' } }),
      Employee.countDocuments({ organization: org, status: { $ne: 'inactive' }, department: { $in: deptBudgets.map((d) => d.scopeRef) } }),
    ])
    summary.push({ type: 'employee', label: 'Employees (via dept.)', total: employeesTotal, budgeted: employeesCovered, allocated: null })

    const [deptCount, ownerless, approvalPolicies] = await Promise.all([
      Department.countDocuments({ organization: org, status: { $ne: 'inactive' } }),
      Budget.countDocuments({ organization: org, fiscalYear: fy, status: 'active', owners: { $size: 0 } }),
      TravelPolicy.countDocuments({ organization: org, status: 'active', 'approvalLevels.0': { $exists: true } }),
    ])
    const totalAllocatedAll = summary.find((s) => s.type === view)?.allocated || 0
    const checklist = [
      { key: 'scopes', label: 'All departments have assigned budgets', ok: deptCount > 0 && deptBudgets.length >= deptCount },
      { key: 'overlap', label: 'No overlapping budgets for the same scope', ok: true },
      { key: 'period', label: 'Budget period within financial year', ok: true },
      { key: 'approval', label: 'Approval route configured in travel policies', ok: approvalPolicies > 0 },
      { key: 'thresholds', label: 'Thresholds configured for critical alerts', ok: plan.warnAt < plan.criticalAt, warn: !(plan.warnAt < plan.criticalAt) },
      { key: 'owners', label: 'At least one owner assigned per budget', ok: ownerless === 0 },
      { key: 'plan', label: 'Allocations within total annual plan', ok: !plan.totalAmount || totalAllocatedAll <= plan.totalAmount, warn: !plan.totalAmount },
    ]

    res.json({
      fiscalYear: fy,
      view,
      plan,
      kpis: { total: plan.totalAmount, allocated, committed: committed + actual, openCommitments: committed, actual, available, utilisation: pct(committed + actual, allocated) },
      rows,
      trend,
      modules,
      thresholds,
      summary,
      checklist,
    })
  }),
)

router.get(
  '/scope-options',
  asyncHandler(async (req, res) => {
    const type = BUDGET_SCOPES.includes(req.query.type) ? req.query.type : 'business_unit'
    const fy = fyOf(req)
    const [items, used] = await Promise.all([
      SCOPE_MODELS[type].find({ organization: req.orgId, status: { $ne: 'inactive' } }).select('name code').sort({ name: 1 }).lean(),
      Budget.find({ organization: req.orgId, fiscalYear: fy, scopeType: type }).select('scopeRef').lean(),
    ])
    const taken = new Set(used.map((u) => String(u.scopeRef)))
    res.json({ items: items.map((i) => ({ _id: i._id, name: i.name, code: i.code, hasBudget: taken.has(String(i._id)) })) })
  }),
)

const planSchema = z.object({
  fiscalYear: fyString,
  totalAmount: money,
  warnAt: z.coerce.number().int().min(1).max(99),
  criticalAt: z.coerce.number().int().min(2).max(100),
}).refine((d) => d.warnAt < d.criticalAt, { path: ['criticalAt'], message: 'Critical must be above warning' })

router.put(
  '/plan',
  requireRole(...FINANCE),
  asyncHandler(async (req, res) => {
    const data = validate(planSchema, req.body)
    const plan = await BudgetPlan.findOneAndUpdate(
      { organization: req.orgId, fiscalYear: data.fiscalYear },
      { $set: { totalAmount: data.totalAmount, warnAt: data.warnAt, criticalAt: data.criticalAt, updatedBy: actorName(req.user) } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    )
    await audit(req, { action: 'budget.plan_updated', entityType: 'budget', entity: plan._id, entityName: data.fiscalYear, message: `Set ${data.fiscalYear} annual plan`, meta: { amount: data.totalAmount } })
    res.json(plan)
  }),
)

const reconSchema = z.object({
  fiscalYear: fyString,
  periodFrom: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date'),
  periodTo: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date'),
  notes: z.array(z.object({ text: z.string().trim().min(1).max(240), done: z.boolean() })).max(20),
})

router.put(
  '/plan/reconciliation',
  requireRole(...FINANCE),
  asyncHandler(async (req, res) => {
    const data = validate(reconSchema, req.body)
    if (new Date(data.periodTo) < new Date(data.periodFrom)) throw new HttpError(422, 'Period end must be after start', { periodTo: 'Invalid' })
    const plan = await BudgetPlan.findOneAndUpdate(
      { organization: req.orgId, fiscalYear: data.fiscalYear },
      { $set: { reconciliation: { periodFrom: data.periodFrom, periodTo: data.periodTo, notes: data.notes, updatedBy: actorName(req.user), updatedAt: new Date() } } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    )
    await audit(req, { action: 'budget.reconciliation_updated', entityType: 'budget', entity: plan._id, entityName: data.fiscalYear, message: 'Updated reconciliation notes' })
    res.json(plan)
  }),
)

const allocationSchema = z.object({
  fiscalYear: fyString,
  scopeType: z.enum(BUDGET_SCOPES),
  scopeRef: objId,
  amount: z.coerce.number().min(1, 'Enter an amount').max(1e12),
  currency: z.enum(['INR', 'USD', 'AED', 'EUR']).default('INR'),
  owners: z.array(objId).min(1, 'Choose at least one owner').max(10),
  notes: z.string().trim().max(250).optional().default(''),
})

router.post(
  '/',
  requireRole(...FINANCE),
  asyncHandler(async (req, res) => {
    const data = validate(allocationSchema, req.body)
    const scope = await SCOPE_MODELS[data.scopeType].findOne({ _id: data.scopeRef, organization: req.orgId }).select('name').lean()
    if (!scope) throw new HttpError(422, 'Selected scope was not found', { scopeRef: 'Not found' })
    if ((await Employee.countDocuments({ _id: { $in: data.owners }, organization: req.orgId })) !== data.owners.length) throw new HttpError(422, 'Some owners were not found', { owners: 'Not found' })
    if (await Budget.exists({ organization: req.orgId, fiscalYear: data.fiscalYear, scopeType: data.scopeType, scopeRef: data.scopeRef })) {
      throw new HttpError(409, `${scope.name} already has a budget for ${data.fiscalYear}. Request a budget change instead.`, { scopeRef: 'Already budgeted' })
    }
    const plan = await getPlan(req.orgId, data.fiscalYear)
    if (plan.totalAmount) {
      const existing = await Budget.aggregate([{ $match: { organization: new mongoose.Types.ObjectId(String(req.orgId)), fiscalYear: data.fiscalYear, scopeType: data.scopeType, status: 'active' } }, { $group: { _id: null, sum: { $sum: '$amount' } } }])
      const remaining = plan.totalAmount - (existing[0]?.sum || 0)
      if (data.amount > remaining) throw new HttpError(422, `Only ${Math.max(0, remaining).toLocaleString('en-IN')} remains unallocated in the annual plan for this view`, { amount: 'Exceeds plan' })
    }
    const budget = await Budget.create({ ...data, organization: req.orgId, scopeName: scope.name, createdBy: actorName(req.user), updatedBy: actorName(req.user) })
    await audit(req, { action: 'budget.allocated', entityType: 'budget', entity: budget._id, entityName: scope.name, message: `Budget allocation created for ${scope.name}`, meta: { amount: data.amount } })
    res.status(201).json(budget)
  }),
)

router.patch(
  '/:id',
  requireRole(...FINANCE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const data = validate(z.object({ owners: z.array(objId).min(1).max(10).optional(), notes: z.string().trim().max(250).optional(), status: z.enum(['active', 'inactive']).optional() }), req.body)
    const budget = await Budget.findOne({ _id: req.params.id, organization: req.orgId })
    if (!budget) throw new HttpError(404, 'Budget not found')
    if (data.owners && (await Employee.countDocuments({ _id: { $in: data.owners }, organization: req.orgId })) !== data.owners.length) throw new HttpError(422, 'Some owners were not found')
    budget.set(data)
    budget.updatedBy = actorName(req.user)
    await budget.save()
    await audit(req, { action: 'budget.updated', entityType: 'budget', entity: budget._id, entityName: budget.scopeName, message: `Updated budget for ${budget.scopeName}` })
    res.json(budget)
  }),
)

router.get(
  '/changes',
  asyncHandler(async (req, res) => {
    const filter = { organization: req.orgId }
    if (['pending', 'approved', 'rejected'].includes(req.query.status)) filter.status = req.query.status
    if (req.query.kind === 'transfer') filter.kind = 'transfer'
    const items = await BudgetChange.find(filter).sort({ createdAt: -1 }).limit(Math.min(50, Number(req.query.limit) || 10)).populate('budget', 'scopeName scopeType').populate('targetBudget', 'scopeName scopeType').lean()
    res.json({ items })
  }),
)

const changeSchema = z
  .object({
    kind: z.enum(['increase', 'decrease', 'transfer']),
    budget: objId,
    targetBudget: objId.optional().nullable(),
    amount: z.coerce.number().min(1, 'Enter an amount').max(1e12),
    reason: z.string().trim().min(5, 'Add a justification').max(300),
  })
  .refine((d) => d.kind !== 'transfer' || (d.targetBudget && d.targetBudget !== d.budget), { path: ['targetBudget'], message: 'Choose a different target budget' })

async function nextRef(org, prefix) {
  const year = new Date().getFullYear()
  const count = await BudgetChange.countDocuments({ organization: org, reference: new RegExp(`^${prefix}-${year}-`) })
  return `${prefix}-${year}-${String(count + 1).padStart(3, '0')}`
}

async function availableOf(budget) {
  const bookings = await loadBookings(budget.organization, budget.fiscalYear)
  const { committed, actual } = spendFor(bookings, budget.scopeType, budget.scopeRef)
  return budget.amount - committed - actual
}

router.post(
  '/changes',
  requireRole(...VIEW),
  asyncHandler(async (req, res) => {
    const data = validate(changeSchema, req.body)
    const budget = await Budget.findOne({ _id: data.budget, organization: req.orgId, status: 'active' })
    if (!budget) throw new HttpError(422, 'Budget not found', { budget: 'Not found' })
    let target = null
    if (data.kind === 'transfer') {
      target = await Budget.findOne({ _id: data.targetBudget, organization: req.orgId, fiscalYear: budget.fiscalYear, status: 'active' })
      if (!target) throw new HttpError(422, 'Target budget not found in the same financial year', { targetBudget: 'Not found' })
    }
    if (data.kind !== 'increase' && data.amount > (await availableOf(budget))) throw new HttpError(422, 'Amount exceeds the available balance of this budget', { amount: 'Too high' })
    const ratio = data.amount / Math.max(1, budget.amount)
    const change = await BudgetChange.create({
      ...data,
      targetBudget: target?._id,
      organization: req.orgId,
      reference: await nextRef(req.orgId, data.kind === 'transfer' ? 'TRF' : 'BCR'),
      priority: ratio >= 0.15 ? 'high' : ratio >= 0.05 ? 'medium' : 'low',
      requestedBy: req.user._id,
      requestedByName: actorName(req.user),
    })
    await audit(req, { action: data.kind === 'transfer' ? 'budget.transfer_requested' : 'budget.change_requested', entityType: 'budget', entity: budget._id, entityName: budget.scopeName, message: `${change.reference}: ${data.kind} of ${data.amount} requested`, meta: { amount: data.amount } })
    res.status(201).json(change)
  }),
)

router.post(
  '/changes/:id/decide',
  requireRole(...FINANCE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { decision, comment } = validate(z.object({ decision: z.enum(['approved', 'rejected']), comment: z.string().trim().max(300).optional() }), req.body)
    const change = await BudgetChange.findOne({ _id: req.params.id, organization: req.orgId })
    if (!change) throw new HttpError(404, 'Request not found')
    if (change.status !== 'pending') throw new HttpError(409, 'This request was already decided')
    if (String(change.requestedBy) === String(req.user._id) && req.user.role !== 'company_owner') throw new HttpError(403, 'You cannot approve your own budget request')
    const budget = await Budget.findOne({ _id: change.budget, organization: req.orgId })
    if (!budget) throw new HttpError(409, 'The budget no longer exists')
    if (decision === 'approved') {
      if (change.kind !== 'increase' && change.amount > (await availableOf(budget))) throw new HttpError(409, 'The budget no longer has enough available balance')
      if (change.kind === 'increase') budget.amount += change.amount
      else budget.amount -= change.amount
      budget.updatedBy = actorName(req.user)
      if (change.kind === 'transfer') {
        const target = await Budget.findOne({ _id: change.targetBudget, organization: req.orgId })
        if (!target) throw new HttpError(409, 'The target budget no longer exists')
        target.amount += change.amount
        target.updatedBy = actorName(req.user)
        await target.save()
      }
      await budget.save()
    }
    change.status = decision
    change.decidedBy = actorName(req.user)
    change.decidedAt = new Date()
    change.comment = comment
    await change.save()
    await audit(req, { action: `budget.change_${decision}`, entityType: 'budget', entity: budget._id, entityName: budget.scopeName, message: `${change.reference} ${decision}`, meta: { amount: change.amount } })
    res.json(change)
  }),
)

router.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const items = await AuditLog.find({ organization: req.orgId, entityType: 'budget' }).sort({ createdAt: -1 }).limit(Math.min(50, Number(req.query.limit) || 8)).lean()
    res.json({ items })
  }),
)

export default router

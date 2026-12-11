import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Department, Employee, CostCentre, Branch, BusinessUnit, TravelPolicy } from '../models/Structure.js'
import { Booking, AuditLog, ChangeRequest } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex, paginate } from '../utils/http.js'
import { audit, actorName, diffFields } from '../utils/audit.js'
import { createChangeRequest } from '../utils/changeRequests.js'

const router = Router()
router.use(requireAuth)

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid selection')
const optionalId = objectId.optional().or(z.literal('').transform(() => undefined)).or(z.null().transform(() => undefined))

const deptSchema = z.object({
  name: z.string().trim().min(2, 'Department name is required').max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Use 2–20 letters, numbers or dashes'),
  branch: objectId,
  businessUnit: optionalId,
  head: optionalId,
  assistantManager: optionalId,
  backupApprover: optionalId,
  travelPolicy: optionalId,
  description: z.string().trim().max(1000).optional().default(''),
  budgetAllocated: z.coerce.number().min(0).max(1e11).optional().default(0),
})

async function assertRefs(orgId, data) {
  const checks = [
    ['branch', Branch],
    ['businessUnit', BusinessUnit],
    ['head', Employee],
    ['assistantManager', Employee],
    ['backupApprover', Employee],
    ['travelPolicy', TravelPolicy],
  ]
  for (const [field, Model] of checks) {
    if (data[field] && !(await Model.exists({ _id: data[field], organization: orgId }))) {
      throw new HttpError(422, 'Invalid selection', { [field]: 'Select a valid option' })
    }
  }
}

const populateDept = (q) =>
  q
    .populate('branch', 'name code city')
    .populate('businessUnit', 'name code')
    .populate('head', 'firstName lastName designation email phone phoneCountryCode')
    .populate('assistantManager', 'firstName lastName')
    .populate('backupApprover', 'firstName lastName')
    .populate('travelPolicy', 'name version effectiveFrom appliedBy')

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = { organization: req.orgId }
    if (req.query.search) {
      const rx = new RegExp(escapeRegex(req.query.search), 'i')
      filter.$or = [{ name: rx }, { code: rx }]
    }
    for (const key of ['branch', 'businessUnit', 'head']) {
      if (req.query[key] && mongoose.isValidObjectId(req.query[key])) filter[key] = req.query[key]
    }
    if (req.query.status) filter.status = req.query.status
    const [items, total] = await Promise.all([
      populateDept(Department.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit)).lean(),
      Department.countDocuments(filter),
    ])
    const ids = items.map((d) => d._id)
    const [emp, cc] = await Promise.all([
      Employee.aggregate([{ $match: { department: { $in: ids } } }, { $group: { _id: '$department', n: { $sum: 1 } } }]),
      CostCentre.find({ department: { $in: ids } }).select('code department type').lean(),
    ])
    const empMap = Object.fromEntries(emp.map((x) => [String(x._id), x.n]))
    res.json({
      items: items.map((d) => {
        const ccs = cc.filter((c) => String(c.department) === String(d._id))
        return { ...d, employees: empMap[d._id] || 0, costCentres: ccs.length, primaryCostCentre: ccs.find((c) => c.type === 'primary')?.code || ccs[0]?.code || '' }
      }),
      total,
      page,
      limit,
    })
  }),
)

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const [total, active, employees, pending, branches] = await Promise.all([
      Department.countDocuments({ organization: org }),
      Department.countDocuments({ organization: org, status: 'active' }),
      Employee.countDocuments({ organization: org, department: { $ne: null } }),
      ChangeRequest.countDocuments({ organization: org, entityType: 'department', status: 'pending' }),
      Department.distinct('branch', { organization: org }),
    ])
    res.json({ total, active, employees, pending, branches: branches.filter(Boolean).length })
  }),
)

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const dept = await populateDept(Department.findOne({ _id: req.params.id, organization: req.orgId })).lean()
    if (!dept) throw new HttpError(404, 'Department not found')
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    const [employees, costCentres, activeBookings, gradeAgg, spendAgg] = await Promise.all([
      Employee.find({ department: dept._id }).select('firstName lastName designation grade email branch').populate('branch', 'name').sort({ grade: 1 }).lean(),
      CostCentre.find({ department: dept._id }).select('code name type status').lean(),
      Booking.countDocuments({ department: dept._id, createdAt: { $gte: monthStart } }),
      Employee.aggregate([{ $match: { department: dept._id } }, { $group: { _id: '$grade', n: { $sum: 1 } } }]),
      Booking.aggregate([{ $match: { department: dept._id, status: { $nin: ['rejected', 'cancelled', 'failed', 'draft'] } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    ])
    res.json({
      ...dept,
      employeesList: employees,
      costCentresList: costCentres,
      summary: { employees: employees.length, costCentres: costCentres.length, activeBookings, ytdSpend: spendAgg[0]?.total || 0 },
      gradeBreakdown: gradeAgg.map((g) => ({ grade: g._id, count: g.n })),
    })
  }),
)

router.post(
  '/',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const { budgetAllocated, ...data } = validate(deptSchema, req.body)
    await assertRefs(req.orgId, data)
    if (await Department.exists({ organization: req.orgId, code: data.code })) throw new HttpError(409, 'Department code already exists', { code: 'Code must be unique' })
    const dept = await Department.create({
      ...data,
      organization: req.orgId,
      budget: { allocated: budgetAllocated, utilised: 0 },
      status: 'active',
      createdBy: actorName(req.user),
      updatedBy: actorName(req.user),
    })
    if (data.head) await Employee.updateOne({ _id: data.head, organization: req.orgId }, { $set: { department: dept._id, branch: data.branch } })
    await audit(req, { action: 'department.created', entityType: 'department', entity: dept._id, entityName: dept.name, message: `Department '${dept.name}' created` })
    res.status(201).json(dept)
  }),
)

router.put(
  '/:id',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { budgetAllocated, ...data } = validate(deptSchema, req.body)
    await assertRefs(req.orgId, data)
    const dept = await Department.findOne({ _id: req.params.id, organization: req.orgId })
    if (!dept) throw new HttpError(404, 'Department not found')
    if (data.code !== dept.code && (await Department.exists({ organization: req.orgId, code: data.code }))) throw new HttpError(409, 'Department code already exists', { code: 'Code must be unique' })
    const asStr = (v) => (v ? String(v) : '')
    const before = { ...dept.toObject(), head: asStr(dept.head), branch: asStr(dept.branch), businessUnit: asStr(dept.businessUnit), assistantManager: asStr(dept.assistantManager), backupApprover: asStr(dept.backupApprover), travelPolicy: asStr(dept.travelPolicy) }
    const next = { ...data, head: data.head || '', businessUnit: data.businessUnit || '', assistantManager: data.assistantManager || '', backupApprover: data.backupApprover || '', travelPolicy: data.travelPolicy || '' }
    const changes = diffFields(before, next)
    const headChanged = changes.some((c) => c.field === 'head')
    const { head, ...rest } = data
    dept.set({ ...rest, businessUnit: data.businessUnit || null, assistantManager: data.assistantManager || null, backupApprover: data.backupApprover || null, travelPolicy: data.travelPolicy || null, updatedBy: actorName(req.user) })
    dept.budget.allocated = budgetAllocated
    let changeRequest
    if (headChanged && dept.head) {
      const [fromEmp, toEmp] = await Promise.all([Employee.findById(dept.head).select('firstName lastName'), head ? Employee.findById(head).select('firstName lastName') : null])
      const n = (e) => (e ? `${e.firstName} ${e.lastName}` : 'None')
      changeRequest = await createChangeRequest(req, {
        entityType: 'department',
        entity: dept._id,
        entityName: dept.name,
        requestType: 'change_department_head',
        summary: `Change head from ${n(fromEmp)} to ${n(toEmp)}`,
        set: { head: head || null },
        changes: [{ field: 'head', label: 'Department head', from: n(fromEmp), to: n(toEmp) }],
      })
    } else if (headChanged) {
      dept.head = head
    }
    await dept.save()
    await audit(req, { action: 'department.updated', entityType: 'department', entity: dept._id, entityName: dept.name, message: `Department '${dept.name}' updated`, meta: { fields: changes.map((c) => c.field) } })
    res.json({ department: dept, changeRequest })
  }),
)

router.post(
  '/:id/status',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { status, reason } = validate(z.object({ status: z.enum(['active', 'inactive']), reason: z.string().trim().min(5, 'Provide a reason').max(500) }), req.body)
    const dept = await Department.findOne({ _id: req.params.id, organization: req.orgId })
    if (!dept) throw new HttpError(404, 'Department not found')
    if (dept.status === status) throw new HttpError(409, `Department is already ${status}`)
    if (!['active', 'inactive'].includes(dept.status)) throw new HttpError(409, 'Department is awaiting approval')
    dept.status = status
    dept.updatedBy = actorName(req.user)
    await dept.save()
    await audit(req, { action: `department.${status === 'active' ? 'activated' : 'deactivated'}`, entityType: 'department', entity: dept._id, entityName: dept.name, message: `Department '${dept.name}' ${status === 'active' ? 'activated' : 'deactivated'}`, meta: { reason } })
    res.json(dept)
  }),
)

router.post(
  '/:id/cost-centres',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const data = validate(
      z.object({
        code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,24}$/, 'Use 3–24 letters, numbers or dashes'),
        name: z.string().trim().min(2, 'Name is required').max(120),
        type: z.enum(['primary', 'secondary']).default('secondary'),
      }),
      req.body,
    )
    const dept = await Department.findOne({ _id: req.params.id, organization: req.orgId })
    if (!dept) throw new HttpError(404, 'Department not found')
    if (await CostCentre.exists({ organization: req.orgId, code: data.code })) throw new HttpError(409, 'Cost centre code already exists', { code: 'Code must be unique' })
    const cc = await CostCentre.create({ ...data, organization: req.orgId, department: dept._id, branch: dept.branch, businessUnit: dept.businessUnit, owner: dept.head, status: 'pending_approval' })
    const changeRequest = await createChangeRequest(req, { entityType: 'costCentre', entity: cc._id, entityName: `${cc.code} – ${cc.name}`, requestType: 'add_cost_centre', summary: `Add cost centre ${cc.code} to ${dept.name}`, createdEntity: true })
    await audit(req, { action: 'costCentre.requested', entityType: 'department', entity: dept._id, entityName: dept.name, message: `Cost centre ${cc.code} requested`, meta: { costCentre: cc._id } })
    res.status(201).json({ costCentre: cc, changeRequest })
  }),
)

router.get(
  '/:id/audit',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const items = await AuditLog.find({ organization: req.orgId, entityType: 'department', entity: req.params.id }).sort({ createdAt: -1 }).limit(20)
    res.json({ items })
  }),
)

export default router

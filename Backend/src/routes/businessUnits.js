import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { BusinessUnit, Department, Employee, CostCentre, Branch, TravelPolicy } from '../models/Structure.js'
import { Booking, AuditLog, ChangeRequest } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex, paginate } from '../utils/http.js'
import { audit, actorName, diffFields } from '../utils/audit.js'
import { createChangeRequest } from '../utils/changeRequests.js'

const router = Router()
router.use(requireAuth)

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid selection')
const optionalId = objectId.optional().or(z.literal('').transform(() => undefined)).or(z.null().transform(() => undefined))

function buSchema(strict) {
  return z.object({
    name: z.string().trim().min(2, 'Business unit name is required').max(120),
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Use 2–20 letters, numbers or dashes (e.g. BU-TECH)'),
    parent: strict ? objectId : optionalId,
    owner: strict ? objectId : optionalId,
    assistantOwner: optionalId,
    branches: strict ? z.array(objectId).min(1, 'Select at least one branch') : z.array(objectId).default([]),
    departments: strict ? z.array(objectId).min(1, 'Select at least one department') : z.array(objectId).default([]),
    primaryCostCentre: strict ? objectId : optionalId,
    secondaryCostCentres: z.array(objectId).default([]),
    travelPolicy: strict ? objectId : optionalId,
    effectiveFrom: strict ? z.coerce.date({ message: 'Effective date is required' }) : z.coerce.date().optional().or(z.literal('').transform(() => undefined)),
    description: z.string().trim().max(1000).optional().default(''),
  })
}

async function assertRefs(orgId, data, selfId) {
  const single = [['parent', BusinessUnit], ['owner', Employee], ['assistantOwner', Employee], ['primaryCostCentre', CostCentre], ['travelPolicy', TravelPolicy]]
  for (const [field, Model] of single) {
    if (data[field] && !(await Model.exists({ _id: data[field], organization: orgId }))) throw new HttpError(422, 'Invalid selection', { [field]: 'Select a valid option' })
  }
  const multi = [['branches', Branch], ['departments', Department], ['secondaryCostCentres', CostCentre]]
  for (const [field, Model] of multi) {
    if (data[field]?.length && (await Model.countDocuments({ _id: { $in: data[field] }, organization: orgId })) !== new Set(data[field]).size) {
      throw new HttpError(422, 'Invalid selection', { [field]: 'One or more selections are invalid' })
    }
  }
  if (selfId && data.parent) {
    let cursor = data.parent
    for (let i = 0; i < 10 && cursor; i += 1) {
      if (String(cursor) === String(selfId)) throw new HttpError(422, 'A unit cannot be nested under itself', { parent: 'Creates a cycle' })
      cursor = (await BusinessUnit.findById(cursor).select('parent'))?.parent
    }
  }
}

async function computeLevel(parentId) {
  if (!parentId) return 1
  const parent = await BusinessUnit.findById(parentId).select('level')
  return (parent?.level || 1) + 1
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = { organization: req.orgId }
    if (req.query.search) {
      const rx = new RegExp(escapeRegex(req.query.search), 'i')
      filter.$or = [{ name: rx }, { code: rx }]
    }
    for (const key of ['parent', 'owner']) if (req.query[key] && mongoose.isValidObjectId(req.query[key])) filter[key] = req.query[key]
    if (req.query.status) filter.status = req.query.status
    const [items, total] = await Promise.all([
      BusinessUnit.find(filter).sort({ level: 1, createdAt: 1 }).skip(skip).limit(limit).populate('parent', 'name code').populate('owner', 'firstName lastName designation').populate('primaryCostCentre', 'code').lean(),
      BusinessUnit.countDocuments(filter),
    ])
    const ids = items.map((b) => b._id)
    const emp = await Employee.aggregate([{ $match: { businessUnit: { $in: ids } } }, { $group: { _id: '$businessUnit', n: { $sum: 1 } } }])
    const empMap = Object.fromEntries(emp.map((x) => [String(x._id), x.n]))
    res.json({ items: items.map((b) => ({ ...b, employees: empMap[b._id] || 0, branchCount: b.branches?.length || 0 })), total, page, limit })
  }),
)

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const [total, active, employees, pending, levels] = await Promise.all([
      BusinessUnit.countDocuments({ organization: org }),
      BusinessUnit.countDocuments({ organization: org, status: 'active' }),
      Employee.countDocuments({ organization: org, businessUnit: { $ne: null } }),
      ChangeRequest.countDocuments({ organization: org, entityType: 'businessUnit', status: 'pending' }),
      BusinessUnit.distinct('level', { organization: org }),
    ])
    res.json({ total, active, employees, pending, levels: levels.length })
  }),
)

router.get(
  '/hierarchy',
  asyncHandler(async (req, res) => {
    const units = await BusinessUnit.find({ organization: req.orgId, status: { $ne: 'rejected' } }).select('name code parent level status').lean()
    const depts = await Department.find({ organization: req.orgId }).select('name code businessUnit').lean()
    const build = (parentId) =>
      units
        .filter((u) => String(u.parent || '') === String(parentId || ''))
        .map((u) => ({ ...u, children: build(u._id), departments: depts.filter((d) => String(d.businessUnit) === String(u._id)) }))
    res.json({ tree: build(null) })
  }),
)

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const bu = await BusinessUnit.findOne({ _id: req.params.id, organization: req.orgId })
      .populate('parent', 'name code')
      .populate('owner', 'firstName lastName designation email')
      .populate('assistantOwner', 'firstName lastName')
      .populate('branches', 'name code city')
      .populate('primaryCostCentre', 'code name type status')
      .populate('secondaryCostCentres', 'code name type status')
      .populate('travelPolicy', 'name version effectiveFrom appliedBy')
      .lean()
    if (!bu) throw new HttpError(404, 'Business unit not found')
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    const [departments, employees, employeeCount, activeBookings, children] = await Promise.all([
      Department.find({ businessUnit: bu._id }).select('name code branch status').lean(),
      Employee.find({ businessUnit: bu._id }).select('firstName lastName designation department branch').populate('department', 'name').populate('branch', 'name').limit(5).lean(),
      Employee.countDocuments({ businessUnit: bu._id }),
      Booking.countDocuments({ department: { $in: (await Department.find({ businessUnit: bu._id }).select('_id')).map((d) => d._id) }, createdAt: { $gte: monthStart } }),
      BusinessUnit.find({ parent: bu._id }).select('name code').lean(),
    ])
    const mapping = (bu.branches || []).map((b) => ({
      branch: { _id: b._id, name: b.name },
      departments: departments.map((d) => ({ _id: d._id, name: d.name, mapped: String(d.branch) === String(b._id) })),
    }))
    const costCentres = [bu.primaryCostCentre, ...(bu.secondaryCostCentres || [])].filter(Boolean)
    res.json({
      ...bu,
      departmentsList: departments,
      employeesPreview: employees,
      children,
      mapping,
      costCentresList: costCentres,
      summary: {
        branches: bu.branches?.length || 0,
        employees: employeeCount,
        activeBookings,
        primaryCostCentres: bu.primaryCostCentre ? 1 : 0,
        secondaryCostCentres: bu.secondaryCostCentres?.length || 0,
      },
    })
  }),
)

async function syncDepartments(orgId, buId, departmentIds) {
  await Department.updateMany({ organization: orgId, businessUnit: buId, _id: { $nin: departmentIds } }, { $unset: { businessUnit: '' } })
  if (departmentIds.length) await Department.updateMany({ organization: orgId, _id: { $in: departmentIds } }, { $set: { businessUnit: buId } })
}

router.post(
  '/',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const submit = req.body?.submit === true
    const { departments, ...data } = validate(buSchema(submit), req.body)
    await assertRefs(req.orgId, { ...data, departments })
    if (await BusinessUnit.exists({ organization: req.orgId, code: data.code })) throw new HttpError(409, 'Business unit code already exists', { code: 'Code must be unique' })
    const bu = await BusinessUnit.create({
      ...data,
      organization: req.orgId,
      level: await computeLevel(data.parent),
      status: submit ? 'pending_approval' : 'draft',
      createdBy: actorName(req.user),
      updatedBy: actorName(req.user),
    })
    await syncDepartments(req.orgId, bu._id, departments)
    let changeRequest
    if (submit) {
      changeRequest = await createChangeRequest(req, { entityType: 'businessUnit', entity: bu._id, entityName: bu.name, requestType: 'create_business_unit', summary: `Create business unit ${bu.code}`, createdEntity: true })
    }
    await audit(req, { action: submit ? 'businessUnit.submitted' : 'businessUnit.draft_saved', entityType: 'businessUnit', entity: bu._id, entityName: bu.name, message: `Business unit '${bu.name}' ${submit ? 'submitted for approval' : 'saved as draft'}` })
    res.status(201).json({ businessUnit: bu, changeRequest })
  }),
)

router.put(
  '/:id',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const bu = await BusinessUnit.findOne({ _id: req.params.id, organization: req.orgId })
    if (!bu) throw new HttpError(404, 'Business unit not found')
    const submit = req.body?.submit === true || bu.status === 'active'
    const { departments, ...data } = validate(buSchema(submit), req.body)
    await assertRefs(req.orgId, { ...data, departments }, bu._id)
    if (data.code !== bu.code && (await BusinessUnit.exists({ organization: req.orgId, code: data.code }))) throw new HttpError(409, 'Business unit code already exists', { code: 'Code must be unique' })
    const ownerChanged = String(bu.owner || '') !== String(data.owner || '')
    const changes = diffFields({ name: bu.name, code: bu.code, description: bu.description }, { name: data.name, code: data.code, description: data.description }, { name: 'Name', code: 'Code', description: 'Description' })
    const { owner, ...rest } = data
    bu.set({ ...rest, level: await computeLevel(data.parent), updatedBy: actorName(req.user) })
    let changeRequest
    if (ownerChanged && bu.status === 'active' && bu.owner) {
      const [fromEmp, toEmp] = await Promise.all([Employee.findById(bu.owner).select('firstName lastName'), owner ? Employee.findById(owner).select('firstName lastName') : null])
      const n = (e) => (e ? `${e.firstName} ${e.lastName}` : 'None')
      changeRequest = await createChangeRequest(req, {
        entityType: 'businessUnit',
        entity: bu._id,
        entityName: bu.name,
        requestType: 'change_business_unit_owner',
        summary: `${n(fromEmp)} to ${n(toEmp)}`,
        set: { owner: owner || null },
        changes: [{ field: 'owner', label: 'Business unit head', from: n(fromEmp), to: n(toEmp) }],
      })
    } else {
      bu.owner = owner
    }
    if (req.body?.submit === true && bu.status === 'draft') {
      bu.status = 'pending_approval'
      changeRequest = await createChangeRequest(req, { entityType: 'businessUnit', entity: bu._id, entityName: bu.name, requestType: 'create_business_unit', summary: `Create business unit ${bu.code}`, createdEntity: true })
    }
    await bu.save()
    await syncDepartments(req.orgId, bu._id, departments)
    await audit(req, { action: 'businessUnit.updated', entityType: 'businessUnit', entity: bu._id, entityName: bu.name, message: `Business unit '${bu.name}' updated`, meta: { fields: changes.map((c) => c.field) } })
    res.json({ businessUnit: bu, changeRequest })
  }),
)

router.get(
  '/:id/audit',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const items = await AuditLog.find({ organization: req.orgId, entityType: 'businessUnit', entity: req.params.id }).sort({ createdAt: -1 }).limit(20)
    res.json({ items })
  }),
)

export default router

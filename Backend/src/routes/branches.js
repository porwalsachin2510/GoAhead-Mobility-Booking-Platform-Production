import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Branch, Department, Employee, CostCentre, TravelPolicy } from '../models/Structure.js'
import { Booking, AuditLog, ChangeRequest, Document } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex, paginate } from '../utils/http.js'
import { audit, actorName, diffFields } from '../utils/audit.js'
import { createChangeRequest } from '../utils/changeRequests.js'

const router = Router()
router.use(requireAuth)

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid selection')
const optionalId = objectId.optional().or(z.literal('').transform(() => undefined)).or(z.null().transform(() => undefined))

const branchSchema = z.object({
  name: z.string().trim().min(2, 'Branch name is required').max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/, 'Use 3–20 letters, numbers or dashes'),
  type: z.enum(['head_office', 'regional_office', 'branch_office', 'sales_office', 'operations_centre'], { message: 'Select branch type' }),
  country: z.string().trim().min(1, 'Country is required'),
  city: z.string().trim().min(1, 'City is required').max(80),
  state: z.string().trim().min(1, 'State / Province is required').max(80),
  postalCode: z.string().trim().min(3, 'Postal / ZIP code is required').max(12),
  addressLine1: z.string().trim().min(3, 'Address line 1 is required').max(200),
  addressLine2: z.string().trim().max(200).optional().default(''),
  timezone: z.string().trim().min(1, 'Time zone is required'),
  phoneCountryCode: z.string().regex(/^\+\d{1,4}$/).default('+91'),
  phone: z.string().trim().regex(/^[\d ]{6,16}$/, 'Enter a valid phone number'),
  email: z.string().trim().toLowerCase().email('Enter a valid email').or(z.literal('')).optional().default(''),
  manager: optionalId,
  parentBranch: optionalId,
  status: z.enum(['active', 'inactive']).default('active'),
  lat: z.coerce.number().min(-90).max(90).optional().or(z.literal('').transform(() => undefined)),
  lng: z.coerce.number().min(-180).max(180).optional().or(z.literal('').transform(() => undefined)),
})

async function assertRefs(orgId, data) {
  if (data.manager && !(await Employee.exists({ _id: data.manager, organization: orgId }))) throw new HttpError(422, 'Invalid branch manager', { manager: 'Select a valid manager' })
  if (data.parentBranch && !(await Branch.exists({ _id: data.parentBranch, organization: orgId }))) throw new HttpError(422, 'Invalid parent branch', { parentBranch: 'Select a valid branch' })
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = { organization: req.orgId }
    if (req.query.search) {
      const rx = new RegExp(escapeRegex(req.query.search), 'i')
      filter.$or = [{ name: rx }, { code: rx }, { city: rx }]
    }
    if (req.query.country) filter.country = req.query.country
    if (req.query.city) filter.city = req.query.city
    if (req.query.status) filter.status = req.query.status
    if (req.query.manager && mongoose.isValidObjectId(req.query.manager)) filter.manager = req.query.manager
    const [items, total] = await Promise.all([
      Branch.find(filter).sort({ type: 1, createdAt: 1 }).skip(skip).limit(limit).populate('manager', 'firstName lastName designation email').lean(),
      Branch.countDocuments(filter),
    ])
    const ids = items.map((b) => b._id)
    const [deptCounts, empCounts, ccCounts] = await Promise.all([
      Department.aggregate([{ $match: { branch: { $in: ids } } }, { $group: { _id: '$branch', n: { $sum: 1 } } }]),
      Employee.aggregate([{ $match: { branch: { $in: ids } } }, { $group: { _id: '$branch', n: { $sum: 1 } } }]),
      CostCentre.aggregate([{ $match: { branch: { $in: ids } } }, { $group: { _id: '$branch', n: { $sum: 1 } } }]),
    ])
    const toMap = (arr) => Object.fromEntries(arr.map((x) => [String(x._id), x.n]))
    const d = toMap(deptCounts)
    const e = toMap(empCounts)
    const c = toMap(ccCounts)
    res.json({
      items: items.map((b) => ({ ...b, departments: d[b._id] || 0, employees: e[b._id] || 0, costCentres: c[b._id] || 0 })),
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
    const [total, active, countries, pending, departments, employees, employeesThisMonth] = await Promise.all([
      Branch.countDocuments({ organization: org }),
      Branch.countDocuments({ organization: org, status: 'active' }),
      Branch.distinct('country', { organization: org }),
      ChangeRequest.countDocuments({ organization: org, entityType: 'branch', status: 'pending' }),
      Department.countDocuments({ organization: org, branch: { $ne: null } }),
      Employee.countDocuments({ organization: org, branch: { $ne: null } }),
      Employee.countDocuments({ organization: org, createdAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } }),
    ])
    const locations = await Branch.find({ organization: org, 'location.lat': { $ne: null } }).select('name city country location status type').lean()
    res.json({ total, active, countries: countries.length, pending, departments, employees, employeesThisMonth, locations })
  }),
)

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const branch = await Branch.findOne({ _id: req.params.id, organization: req.orgId })
      .populate('manager', 'firstName lastName designation email phone phoneCountryCode')
      .populate('parentBranch', 'name code')
      .populate('travelPolicy', 'name version')
      .lean()
    if (!branch) throw new HttpError(404, 'Branch not found')
    const [departments, employees, costCentres, activeBookings, documents] = await Promise.all([
      Department.find({ branch: branch._id }).select('name code status').lean(),
      Employee.countDocuments({ branch: branch._id }),
      CostCentre.find({ branch: branch._id }).select('code name').lean(),
      Booking.countDocuments({ branch: branch._id, status: { $in: ['confirmed', 'ticketed', 'approved', 'booking_pending', 'supplier_confirmed'] } }),
      Document.countDocuments({ entityType: 'branch', entity: branch._id }),
    ])
    const empByDept = await Employee.aggregate([{ $match: { branch: branch._id } }, { $group: { _id: '$department', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 5 }])
    const deptNames = Object.fromEntries(departments.map((d) => [String(d._id), d.name]))
    const checklist = [
      { key: 'basic', label: 'Basic Information', done: Boolean(branch.name && branch.code && branch.type) },
      { key: 'address', label: 'Address & Contact Details', done: Boolean(branch.addressLine1 && branch.phone) },
      { key: 'manager', label: 'Branch Manager', done: Boolean(branch.manager) },
      { key: 'departments', label: 'Departments Mapping', done: departments.length > 0 },
      { key: 'employees', label: 'Employees Assigned', done: employees > 0 },
      { key: 'costCentres', label: 'Cost Centre Mapping', done: costCentres.length > 0 },
      { key: 'policy', label: 'Travel Policy Configuration', done: Boolean(branch.travelPolicy), inProgress: !branch.travelPolicy && departments.length > 0 },
      { key: 'documents', label: 'Documents Uploaded', done: documents > 0 },
    ]
    res.json({
      ...branch,
      summary: { departments: departments.length, employees, costCentres: costCentres.length, activeBookings },
      topDepartments: empByDept.filter((x) => x._id).map((x) => ({ name: deptNames[String(x._id)] || 'Unassigned', employees: x.n })),
      topCostCentres: costCentres.slice(0, 5),
      departmentsList: departments,
      checklist,
      completeness: Math.round((checklist.filter((c) => c.done).length / checklist.length) * 100),
    })
  }),
)

router.post(
  '/',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const { lat, lng, ...data } = validate(branchSchema, req.body)
    await assertRefs(req.orgId, data)
    if (await Branch.exists({ organization: req.orgId, code: data.code })) throw new HttpError(409, 'Branch code already exists', { code: 'Code must be unique' })
    if (data.type === 'head_office' && (await Branch.exists({ organization: req.orgId, type: 'head_office' }))) {
      throw new HttpError(409, 'Only one head office is allowed', { type: 'A head office already exists' })
    }
    const needsApproval = req.body.submitForApproval === true
    const policy = await TravelPolicy.findOne({ organization: req.orgId, status: 'active' }).select('_id')
    const branch = await Branch.create({
      ...data,
      organization: req.orgId,
      location: lat !== undefined && lng !== undefined ? { lat, lng } : undefined,
      travelPolicy: policy?._id,
      status: needsApproval ? 'pending_approval' : data.status,
      establishedOn: new Date(),
      createdBy: actorName(req.user),
      updatedBy: actorName(req.user),
    })
    if (needsApproval) {
      await createChangeRequest(req, { entityType: 'branch', entity: branch._id, entityName: branch.name, requestType: 'create_branch', summary: 'New branch setup request', createdEntity: true, set: { status: data.status } })
    }
    await audit(req, { action: 'branch.created', entityType: 'branch', entity: branch._id, entityName: branch.name, message: `${branch.name} created` })
    res.status(201).json(branch)
  }),
)

router.put(
  '/:id',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { lat, lng, ...data } = validate(branchSchema, req.body)
    await assertRefs(req.orgId, data)
    const branch = await Branch.findOne({ _id: req.params.id, organization: req.orgId })
    if (!branch) throw new HttpError(404, 'Branch not found')
    if (String(data.parentBranch || '') === String(branch._id)) throw new HttpError(422, 'A branch cannot report to itself', { parentBranch: 'Choose another branch' })
    if (data.code !== branch.code && (await Branch.exists({ organization: req.orgId, code: data.code }))) throw new HttpError(409, 'Branch code already exists', { code: 'Code must be unique' })
    if (data.type === 'head_office' && branch.type !== 'head_office' && (await Branch.exists({ organization: req.orgId, type: 'head_office' }))) {
      throw new HttpError(409, 'Only one head office is allowed', { type: 'A head office already exists' })
    }
    const before = { ...branch.toObject(), manager: branch.manager ? String(branch.manager) : '' }
    const changes = diffFields(before, { ...data, manager: data.manager || '' })
    const managerChanged = changes.some((c) => c.field === 'manager')
    const { manager, ...rest } = data
    if (data.status === 'inactive' && branch.status !== 'inactive') throw new HttpError(422, 'Use Deactivate Branch to deactivate', { status: 'Use the deactivate action' })
    branch.set({ ...rest, status: branch.status === 'pending_approval' ? branch.status : data.status, updatedBy: actorName(req.user) })
    if (lat !== undefined && lng !== undefined) branch.location = { lat, lng }
    let changeRequest
    if (managerChanged && branch.manager) {
      const managerEmp = manager ? await Employee.findById(manager).select('firstName lastName') : null
      changeRequest = await createChangeRequest(req, {
        entityType: 'branch',
        entity: branch._id,
        entityName: branch.name,
        requestType: 'change_branch_manager',
        summary: `New manager assignment${managerEmp ? `: ${managerEmp.firstName} ${managerEmp.lastName}` : ''}`,
        set: { manager: manager || null },
        changes: changes.filter((c) => c.field === 'manager'),
      })
    } else if (managerChanged) {
      branch.manager = manager
    }
    await branch.save()
    await audit(req, { action: 'branch.updated', entityType: 'branch', entity: branch._id, entityName: branch.name, message: `${branch.name} details updated`, meta: { fields: changes.map((c) => c.field) } })
    res.json({ branch, changeRequest })
  }),
)

router.post(
  '/:id/deactivate',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { reason } = validate(z.object({ reason: z.string().trim().min(5, 'Provide a reason (min 5 characters)').max(500) }), req.body)
    const branch = await Branch.findOne({ _id: req.params.id, organization: req.orgId })
    if (!branch) throw new HttpError(404, 'Branch not found')
    if (branch.type === 'head_office') throw new HttpError(422, 'The head office cannot be deactivated')
    if (branch.status === 'inactive') throw new HttpError(409, 'Branch is already inactive')
    const upcoming = await Booking.countDocuments({ branch: branch._id, startDate: { $gte: new Date() }, status: { $in: ['confirmed', 'ticketed', 'approved'] } })
    branch.status = 'inactive'
    branch.deactivatedReason = reason
    branch.updatedBy = actorName(req.user)
    await branch.save()
    await audit(req, { action: 'branch.deactivated', entityType: 'branch', entity: branch._id, entityName: branch.name, message: `${branch.name} deactivated`, meta: { reason, upcomingBookings: upcoming } })
    res.json({ branch, upcomingBookings: upcoming })
  }),
)

router.post(
  '/:id/activate',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const branch = await Branch.findOne({ _id: req.params.id, organization: req.orgId })
    if (!branch) throw new HttpError(404, 'Branch not found')
    if (branch.status !== 'inactive') throw new HttpError(409, 'Only inactive branches can be reactivated')
    branch.status = 'active'
    branch.deactivatedReason = undefined
    await branch.save()
    await audit(req, { action: 'branch.activated', entityType: 'branch', entity: branch._id, entityName: branch.name, message: `${branch.name} activated` })
    res.json({ branch })
  }),
)

router.get(
  '/:id/audit',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const items = await AuditLog.find({ organization: req.orgId, entityType: 'branch', entity: req.params.id }).sort({ createdAt: -1 }).limit(20)
    res.json({ items })
  }),
)

export default router

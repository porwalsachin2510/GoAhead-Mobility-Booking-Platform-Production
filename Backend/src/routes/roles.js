import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Role, PERMISSION_GROUPS, PERMISSION_ACTIONS } from '../models/Corporate.js'
import { Employee } from '../models/Structure.js'
import { User } from '../models/User.js'
import { AuditLog, ChangeRequest } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex, paginate } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'
import { createChangeRequest, applyChangeRequest } from '../utils/changeRequests.js'
import { ensureSystemRoles } from '../utils/systemRoles.js'

const router = Router()
router.use(requireAuth)
router.use(asyncHandler(async (req, _res, next) => {
  if (req.orgId) await ensureSystemRoles(req.orgId)
  next()
}))

const permSchema = z.object(Object.fromEntries(PERMISSION_GROUPS.map((g) => [g, z.object(Object.fromEntries(PERMISSION_ACTIONS.map((a) => [a, z.boolean()])))])))
const roleSchema = z.object({
  name: z.string().trim().min(3, 'Role name is required').max(60),
  code: z.string().trim().toUpperCase().regex(/^ROLE_[A-Z0-9_]{2,40}$/, 'Code must look like ROLE_NAME'),
  description: z.string().trim().max(300).optional().default(''),
  scope: z.enum(['full_tenant', 'multi_unit', 'department', 'project', 'self']).default('self'),
  status: z.enum(['active', 'inactive']).default('active'),
  permissions: permSchema.optional(),
  bookingScope: z.enum(['self', 'self_department', 'department_tree', 'organisation']).default('self'),
  canBookFor: z.string().trim().max(60).optional(),
  perTripLimit: z.coerce.number().min(0).max(1e9).default(0),
  dailyLimit: z.coerce.number().min(0).max(1e9).default(0),
  template: z.string().trim().max(60).optional(),
})

async function usersFor(role) {
  const filter = { organization: role.organization, status: { $ne: 'inactive' } }
  if (role.systemKey === 'employee') return Employee.countDocuments({ ...filter, role: { $in: ['employee', null, ''] } })
  if (role.systemKey) return Employee.countDocuments({ ...filter, role: role.systemKey })
  return Employee.countDocuments({ ...filter, role: role.code })
}

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const [total, custom, inactive, pending, activeUsers] = await Promise.all([
      Role.countDocuments({ organization: org }),
      Role.countDocuments({ organization: org, type: 'custom' }),
      Role.countDocuments({ organization: org, status: { $in: ['inactive', 'deprecated'] } }),
      ChangeRequest.countDocuments({ organization: org, entityType: 'role', status: 'pending' }),
      User.countDocuments({ organization: org, status: 'active' }),
    ])
    res.json({ total, custom, inactive, pending, activeUsers })
  }),
)

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = { organization: req.orgId }
    if (req.query.search) filter.name = new RegExp(escapeRegex(String(req.query.search).slice(0, 60)), 'i')
    const [items, total] = await Promise.all([Role.find(filter).sort({ type: -1, createdAt: 1 }).skip(skip).limit(limit).lean(), Role.countDocuments(filter)])
    const rows = await Promise.all(items.map(async (r) => ({ ...r, assignedUsers: await usersFor(r) })))
    res.json({ items: rows, total, page, limit, groups: PERMISSION_GROUPS, actions: PERMISSION_ACTIONS })
  }),
)

router.get(
  '/requests',
  asyncHandler(async (req, res) => {
    const items = await ChangeRequest.find({ organization: req.orgId, entityType: { $in: ['role', 'employee'] }, requestType: { $in: ['create_role', 'role_permission_update', 'role_assignment', 'approval_limit_change', 'scope_change', 'cost_centre_update', 'project_assignment'] } })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean()
    res.json({ items })
  }),
)

router.get(
  '/audit',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = { organization: req.orgId, action: { $regex: /^(role\.|employee\.access|employee\.role)/ } }
    if (req.query.search) filter.message = new RegExp(escapeRegex(String(req.query.search).slice(0, 60)), 'i')
    if (req.query.from) filter.createdAt = { $gte: new Date(req.query.from) }
    if (req.query.to) filter.createdAt = { ...(filter.createdAt || {}), $lte: new Date(new Date(req.query.to).getTime() + 86400000) }
    const [items, total] = await Promise.all([AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(), AuditLog.countDocuments(filter)])
    res.json({ items, total, page, limit })
  }),
)

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const role = await Role.findOne({ _id: req.params.id, organization: req.orgId }).populate('inheritedFrom', 'name').lean()
    if (!role) throw new HttpError(404, 'Role not found')
    const key = role.systemKey || role.code
    const [users, count, history] = await Promise.all([
      Employee.find({ organization: req.orgId, role: key, status: { $ne: 'inactive' } }).select('firstName lastName designation').limit(8).lean(),
      usersFor(role),
      AuditLog.find({ organization: req.orgId, entityType: 'role', entity: role._id }).sort({ createdAt: -1 }).limit(10).lean(),
    ])
    const enabled = PERMISSION_GROUPS.reduce((s, g) => s + PERMISSION_ACTIONS.filter((a) => role.permissions?.[g]?.[a]).length, 0)
    res.json({ ...role, assignedUsers: count, users, history, permissionCount: enabled })
  }),
)

router.post(
  '/',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const data = validate(roleSchema, req.body)
    if (await Role.exists({ organization: req.orgId, code: data.code })) throw new HttpError(409, 'A role with this code already exists', { code: 'Code in use' })
    const role = await Role.create({ ...data, organization: req.orgId, type: 'custom', status: 'pending_approval', createdBy: actorName(req.user) })
    await createChangeRequest(req, { entityType: 'role', entity: role._id, entityName: role.name, requestType: 'create_role', summary: `Create custom role ${role.name}`, createdEntity: true })
    await audit(req, { action: 'role.created', entityType: 'role', entity: role._id, entityName: role.name, message: `Requested custom role ${role.name}` })
    res.status(201).json(role)
  }),
)

router.patch(
  '/:id',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const data = validate(roleSchema.partial().omit({ code: true }), req.body)
    const role = await Role.findOne({ _id: req.params.id, organization: req.orgId })
    if (!role) throw new HttpError(404, 'Role not found')
    if (role.systemKey === 'company_owner') throw new HttpError(403, 'The Company Owner role cannot be modified')
    if (role.type === 'system' && (data.name || data.status)) throw new HttpError(403, 'System role names and status cannot be changed')
    const changes = []
    const set = {}
    if (data.permissions) {
      for (const g of PERMISSION_GROUPS)
        for (const a of PERMISSION_ACTIONS) {
          const before = Boolean(role.permissions?.[g]?.[a])
          const after = Boolean(data.permissions[g][a])
          if (before !== after) {
            changes.push({ field: `permissions.${g}.${a}`, label: `${g} ${a}`, from: before ? 'Allowed' : 'Not Allowed', to: after ? 'Allowed' : 'Not Allowed' })
            set[`permissions.${g}.${a}`] = after
          }
        }
    }
    for (const k of ['perTripLimit', 'dailyLimit', 'bookingScope', 'scope']) {
      if (data[k] !== undefined && data[k] !== role[k]) {
        changes.push({ field: k, label: k, from: role[k], to: data[k] })
        set[k] = data[k]
      }
    }
    const direct = {}
    for (const k of ['description', 'canBookFor', 'name', 'status']) if (data[k] !== undefined) direct[k] = data[k]
    if (Object.keys(direct).length) {
      role.set({ ...direct, updatedBy: actorName(req.user) })
      await role.save()
    }
    let request = null
    if (changes.length) {
      request = await createChangeRequest(req, {
        entityType: 'role',
        entity: role._id,
        entityName: role.name,
        requestType: set.perTripLimit !== undefined || set.dailyLimit !== undefined ? 'approval_limit_change' : set.scope || set.bookingScope ? 'scope_change' : 'role_permission_update',
        summary: `${changes.length} change(s) to ${role.name}`,
        set,
        changes,
      })
    }
    await audit(req, { action: 'role.change_requested', entityType: 'role', entity: role._id, entityName: role.name, message: changes.length ? changes.map((c) => `${c.label}: ${c.from} -> ${c.to}`).join('; ').slice(0, 300) : 'Updated role details' })
    res.json({ ok: true, role, request })
  }),
)

router.post(
  '/requests/:id/decide',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { decision, comment } = validate(z.object({ decision: z.enum(['approved', 'rejected']), comment: z.string().trim().max(300).optional() }), req.body)
    const cr = await ChangeRequest.findOne({ _id: req.params.id, organization: req.orgId, entityType: { $in: ['role', 'employee'] } })
    if (!cr) throw new HttpError(404, 'Request not found')
    if (cr.status !== 'pending') throw new HttpError(409, 'This request was already decided')
    if (String(cr.requestedBy) === String(req.user._id) && req.user.role !== 'company_owner') throw new HttpError(403, 'You cannot approve your own request')
    await applyChangeRequest(cr, decision === 'approved')
    cr.status = decision
    cr.decidedBy = actorName(req.user)
    cr.decidedAt = new Date()
    cr.decisionComment = comment
    await cr.save()
    await audit(req, { action: `role.request_${decision}`, entityType: cr.entityType, entity: cr.entity, entityName: cr.entityName, message: `${decision === 'approved' ? 'Approved' : 'Rejected'}: ${cr.summary}` })
    res.json(cr)
  }),
)

export default router

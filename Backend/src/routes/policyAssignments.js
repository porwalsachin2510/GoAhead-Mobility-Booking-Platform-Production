import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Branch, BusinessUnit, Department, Employee, TravelPolicy } from '../models/Structure.js'
import { PolicyAssignment, PolicyOverride, ASSIGNMENT_PRIORITIES } from '../models/Corporate.js'
import { AuditLog } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex, paginate } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'
import { compare, loadRules, matches, resolve, specificityOf, SOURCE_LABELS } from '../utils/policyResolution.js'

const router = Router()
router.use(requireAuth)
const MANAGE = [...ADMIN_ROLES, 'travel_manager']
router.use(requireRole(...MANAGE, 'finance_manager'))

const GRADES = ['manager', 'senior', 'staff', 'support', 'executive']
const objId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference')
const dateStr = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date')
const EMP_FIELDS = 'firstName lastName email designation grade department branch businessUnit status createdAt'

const assignmentSchema = z
  .object({
    policy: objId,
    applyTo: z.enum(['company', 'group', 'employees']),
    departments: z.array(objId).max(200).default([]),
    branches: z.array(objId).max(200).default([]),
    businessUnits: z.array(objId).max(200).default([]),
    grades: z.array(z.enum(GRADES)).default([]),
    employees: z.array(objId).max(500).default([]),
    effectiveFrom: dateStr,
    effectiveTo: z.union([dateStr, z.null()]).optional(),
    priority: z.coerce.number().int().min(1).max(5),
    notes: z.string().trim().max(250).optional().default(''),
  })
  .superRefine((d, ctx) => {
    if (d.effectiveTo && new Date(d.effectiveTo) < new Date(d.effectiveFrom)) ctx.addIssue({ code: 'custom', path: ['effectiveTo'], message: 'Must be after effective from' })
    if (d.applyTo === 'group' && !d.departments.length && !d.branches.length && !d.businessUnits.length && !d.grades.length) ctx.addIssue({ code: 'custom', path: ['departments'], message: 'Select at least one scope target' })
    if (d.applyTo === 'employees' && !d.employees.length) ctx.addIssue({ code: 'custom', path: ['employees'], message: 'Select at least one employee' })
  })

function normalise(d) {
  const out = { ...d, effectiveFrom: new Date(d.effectiveFrom), effectiveTo: d.effectiveTo ? new Date(d.effectiveTo) : null }
  if (d.applyTo !== 'group') Object.assign(out, { departments: [], branches: [], businessUnits: [], grades: [] })
  if (d.applyTo !== 'employees') out.employees = []
  return out
}

async function assertRefs(org, d) {
  for (const [key, Model] of [['departments', Department], ['branches', Branch], ['businessUnits', BusinessUnit], ['employees', Employee]]) {
    const list = d[key] || []
    if (list.length && (await Model.countDocuments({ _id: { $in: list }, organization: org })) !== list.length) throw new HttpError(422, `Some selected ${key} were not found`, { [key]: 'Not found' })
  }
  const policy = await TravelPolicy.findOne({ _id: d.policy, organization: org }).select('name code status approvalLevels').lean()
  if (!policy) throw new HttpError(422, 'Policy not found', { policy: 'Not found' })
  return policy
}

const activeEmployees = (org) => Employee.find({ organization: org, status: { $ne: 'inactive' } }).select(EMP_FIELDS).lean()

function overlaps(a, b) {
  const aEnd = a.effectiveTo ? new Date(a.effectiveTo) : new Date(8.64e15)
  const bEnd = b.effectiveTo ? new Date(b.effectiveTo) : new Date(8.64e15)
  return new Date(a.effectiveFrom) <= bEnd && new Date(b.effectiveFrom) <= aEnd
}

async function analyse(org, draft, policy, excludeId) {
  const [employees, others] = await Promise.all([
    activeEmployees(org),
    PolicyAssignment.find({ organization: org, status: { $in: ['active', 'pending_approval'] }, ...(excludeId && { _id: { $ne: excludeId } }) }).populate('policy', 'name code').lean(),
  ])
  const matched = employees.filter((e) => matches(draft, e))
  const conflicts = []
  for (const o of others) {
    if (o.priority !== draft.priority || specificityOf(o) !== specificityOf(draft) || String(o.policy?._id) === String(draft.policy) || !overlaps(o, draft)) continue
    const shared = matched.filter((e) => matches(o, e)).length
    if (shared) conflicts.push({ _id: o._id, policy: o.policy?.name, employees: shared })
  }
  const checklist = [
    { key: 'dates', label: 'Policy has a valid effective date range', ok: !draft.effectiveTo || new Date(draft.effectiveTo) >= new Date(draft.effectiveFrom) },
    { key: 'scope', label: 'At least one scope target is selected', ok: matched.length > 0 },
    { key: 'conflicts', label: 'No conflicting assignments with same precedence', ok: conflicts.length === 0, warn: conflicts.length > 0 },
    { key: 'approval', label: 'Approval hierarchy is defined in policy', ok: Boolean(policy?.approvalLevels?.length) },
    { key: 'status', label: 'Selected policy is active', ok: policy?.status === 'active' },
    { key: 'required', label: 'Required fields are completed', ok: Boolean(draft.policy && draft.effectiveFrom && draft.priority) },
  ]
  return { matched: matched.length, conflicts, checklist }
}

function scopeLabel(a, names) {
  if (a.applyTo === 'company') return { type: 'Global', target: 'Company Wide' }
  if (a.applyTo === 'employees') return { type: 'Employees', target: `${a.employees.length} selected employee${a.employees.length === 1 ? '' : 's'}` }
  const parts = [...a.departments.map((d) => names[d]), ...a.businessUnits.map((d) => names[d]), ...a.branches.map((d) => names[d]), ...a.grades.map((g) => g[0].toUpperCase() + g.slice(1))].filter(Boolean)
  const type = SOURCE_LABELS[specificityOf(a)].replace(' Assignment', '')
  return { type, target: parts.length > 3 ? `${parts.slice(0, 3).join(', ')} +${parts.length - 3}` : parts.join(', ') }
}

async function nameMap(org) {
  const [d, b, u] = await Promise.all([Department.find({ organization: org }).select('name').lean(), Branch.find({ organization: org }).select('name').lean(), BusinessUnit.find({ organization: org }).select('name').lean()])
  return Object.fromEntries([...d, ...b, ...u].map((x) => [String(x._id), x.name]))
}

router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const monthAgo = new Date(Date.now() - 30 * 86400000)
    const [rules, oldRules, employees, active, activeOld, pendingAssignments, pendingOverrides, departments, branches, businessUnits] = await Promise.all([
      loadRules(org),
      loadRules(org, { at: monthAgo, createdBefore: monthAgo }),
      activeEmployees(org),
      PolicyAssignment.countDocuments({ organization: org, status: 'active' }),
      PolicyAssignment.countDocuments({ organization: org, status: 'active', createdAt: { $lte: monthAgo } }),
      PolicyAssignment.find({ organization: org, status: 'pending_approval' }).sort({ createdAt: -1 }).limit(10).populate('policy', 'name code').lean(),
      PolicyOverride.find({ organization: org, status: 'pending' }).sort({ createdAt: -1 }).limit(10).populate('employee', 'firstName lastName').populate('requestedPolicy', 'name code').lean(),
      Department.find({ organization: org, status: { $ne: 'inactive' } }).select('name').lean(),
      Branch.find({ organization: org, status: { $ne: 'inactive' } }).select('name').lean(),
      BusinessUnit.find({ organization: org, status: { $ne: 'inactive' } }).select('name').lean(),
    ])
    let covered = 0
    let coveredOld = 0
    let unassignedOld = 0
    const conflictEmployees = []
    const resolved = new Map()
    for (const e of employees) {
      const r = resolve(e, rules)
      resolved.set(String(e._id), Boolean(r))
      if (r) covered += 1
      if (r?.conflict) conflictEmployees.push({ e, r })
      if (new Date(e.createdAt) <= monthAgo) {
        if (resolve(e, oldRules)) coveredOld += 1
        else unassignedOld += 1
      }
    }
    const unassigned = employees.length - covered
    const coverage = {}
    for (const [key, field, list] of [['department', 'department', departments], ['branch', 'branch', branches], ['businessUnit', 'businessUnit', businessUnits]]) {
      coverage[key] = list
        .map((x) => {
          const members = employees.filter((e) => String(e[field] || '') === String(x._id))
          const c = members.filter((e) => resolved.get(String(e._id))).length
          return { _id: x._id, name: x.name, total: members.length, covered: c, unassigned: members.length - c, assignments: rules.assignments.filter((a) => members.some((e) => matches(a, e))).length }
        })
        .filter((x) => x.total > 0)
        .sort((a, b) => b.total - a.total)
    }
    const deptNames = Object.fromEntries(departments.map((d) => [String(d._id), d.name]))
    const conflictDepts = [...new Set(conflictEmployees.map(({ e }) => deptNames[String(e.department)]).filter(Boolean))]
    const conflictPolicies = new Set(conflictEmployees.flatMap(({ r }) => [String(r.policy._id), String(r.conflictWith.policy._id)]))
    res.json({
      kpis: {
        active,
        activeDelta: active - activeOld,
        covered,
        coveredDelta: covered - coveredOld,
        pending: pendingAssignments.length + pendingOverrides.length,
        unassigned,
        unassignedDelta: unassigned - unassignedOld,
        totalEmployees: employees.length,
      },
      conflicts: { employees: conflictEmployees.length, policies: conflictPolicies.size, departments: conflictDepts },
      coverage,
      pending: [
        ...pendingAssignments.map((a) => ({ _id: a._id, kind: 'assignment', label: 'New Assignment', title: a.policy?.name, sub: a.policy?.code, requestedBy: a.createdBy, at: a.createdAt, priority: a.priority >= 4 ? 'high' : a.priority >= 2 ? 'medium' : 'low' })),
        ...pendingOverrides.map((o) => ({ _id: o._id, kind: 'override', label: 'Policy Override Request', title: `${o.employee?.firstName || ''} ${o.employee?.lastName || ''}`.trim(), sub: o.requestedPolicy?.name, requestedBy: o.requestedByName, at: o.createdAt, priority: 'medium' })),
      ].sort((a, b) => new Date(b.at) - new Date(a.at)),
      priorities: ASSIGNMENT_PRIORITIES,
    })
  }),
)

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const org = req.orgId
    const filter = { organization: org }
    const q = req.query
    if (q.policy && mongoose.isValidObjectId(q.policy)) filter.policy = q.policy
    if (['draft', 'pending_approval', 'active', 'inactive', 'rejected'].includes(q.status)) filter.status = q.status
    for (const key of ['department', 'branch', 'businessUnit']) {
      if (q[key] && mongoose.isValidObjectId(q[key])) filter.$and = [...(filter.$and || []), { $or: [{ applyTo: 'company' }, { [`${key === 'branch' ? 'branches' : `${key}s`}`]: q[key] }] }]
    }
    if (GRADES.includes(q.grade)) filter.$and = [...(filter.$and || []), { $or: [{ applyTo: 'company' }, { grades: q.grade }, { grades: { $size: 0 } }] }]
    if (q.from && !Number.isNaN(Date.parse(q.from))) filter.effectiveFrom = { $gte: new Date(q.from) }
    if (q.to && !Number.isNaN(Date.parse(q.to))) filter.effectiveFrom = { ...(filter.effectiveFrom || {}), $lte: new Date(q.to) }
    if (q.search) {
      const rx = new RegExp(escapeRegex(String(q.search).slice(0, 60)), 'i')
      const pols = await TravelPolicy.find({ organization: org, $or: [{ name: rx }, { code: rx }] }).select('_id').lean()
      filter.policy = { $in: pols.map((p) => p._id) }
    }
    const [items, total, names, employees] = await Promise.all([
      PolicyAssignment.find(filter).sort({ status: 1, priority: -1, effectiveFrom: -1 }).skip(skip).limit(limit).populate('policy', 'name code').lean(),
      PolicyAssignment.countDocuments(filter),
      nameMap(org),
      activeEmployees(org),
    ])
    res.json({
      items: items.map((a) => ({ ...a, ...scopeLabel(a, names), assignedEmployees: employees.filter((e) => matches(a, e)).length, priorityLabel: ASSIGNMENT_PRIORITIES[a.priority] })),
      total,
      page,
      limit,
    })
  }),
)

router.get(
  '/employees',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = { organization: req.orgId, status: { $ne: 'inactive' } }
    if (req.query.search) {
      const rx = new RegExp(escapeRegex(String(req.query.search).slice(0, 60)), 'i')
      filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }]
    }
    for (const key of ['department', 'branch', 'businessUnit']) if (req.query[key] && mongoose.isValidObjectId(req.query[key])) filter[key] = req.query[key]
    if (GRADES.includes(req.query.grade)) filter.grade = req.query.grade
    const [rules, items, total] = await Promise.all([
      loadRules(req.orgId),
      Employee.find(filter).sort({ firstName: 1 }).skip(skip).limit(limit).select(EMP_FIELDS).populate('department', 'name').lean(),
      Employee.countDocuments(filter),
    ])
    res.json({
      items: items.map((e) => {
        const r = resolve(e, rules)
        return { _id: e._id, firstName: e.firstName, lastName: e.lastName, email: e.email, designation: e.designation, grade: e.grade, department: e.department, policy: r?.policy ? { _id: r.policy._id, name: r.policy.name, code: r.policy.code } : null, source: r?.source || 'Unassigned', since: r?.since, conflict: Boolean(r?.conflict) }
      }),
      total,
      page,
      limit,
    })
  }),
)

router.post(
  '/validate',
  asyncHandler(async (req, res) => {
    const parsed = assignmentSchema.safeParse(req.body)
    const draft = parsed.success ? normalise(parsed.data) : null
    if (!draft) {
      return res.json({ matched: 0, conflicts: [], checklist: [{ key: 'required', label: 'Required fields are completed', ok: false }], errors: parsed.error.issues.map((i) => i.message) })
    }
    const policy = await assertRefs(req.orgId, draft)
    res.json(await analyse(req.orgId, draft, policy))
  }),
)

router.post(
  '/',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    const draft = normalise(validate(assignmentSchema, req.body))
    const policy = await assertRefs(req.orgId, draft)
    const submit = req.query.submit === 'true'
    if (submit) {
      const { checklist, conflicts } = await analyse(req.orgId, draft, policy)
      const blocking = checklist.filter((c) => !c.ok && !c.warn)
      if (blocking.length) throw new HttpError(422, `Fix before submitting: ${blocking.map((c) => c.label).join('; ')}`)
      if (conflicts.length) throw new HttpError(409, `Conflicts with ${conflicts.map((c) => c.policy).join(', ')} at the same precedence. Change the priority or scope.`)
    }
    const isAdmin = ADMIN_ROLES.includes(req.user.role)
    const status = !submit ? 'draft' : isAdmin ? 'active' : 'pending_approval'
    const a = await PolicyAssignment.create({ ...draft, organization: req.orgId, status, createdBy: actorName(req.user), createdByUser: req.user._id, ...(status === 'active' && { decidedBy: actorName(req.user), decidedAt: new Date() }) })
    await audit(req, { action: `policyAssignment.${status}`, entityType: 'policyAssignment', entity: a._id, entityName: policy.name, message: status === 'active' ? `Assigned ${policy.name}` : status === 'draft' ? `Saved draft assignment for ${policy.name}` : `Submitted ${policy.name} assignment for approval` })
    res.status(201).json(a)
  }),
)

router.post(
  '/:id/submit',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const a = await PolicyAssignment.findOne({ _id: req.params.id, organization: req.orgId })
    if (!a) throw new HttpError(404, 'Assignment not found')
    if (a.status !== 'draft') throw new HttpError(409, 'Only drafts can be submitted')
    const policy = await assertRefs(req.orgId, a.toObject())
    const { checklist, conflicts } = await analyse(req.orgId, a.toObject(), policy, a._id)
    const blocking = checklist.filter((c) => !c.ok && !c.warn)
    if (blocking.length) throw new HttpError(422, `Fix before submitting: ${blocking.map((c) => c.label).join('; ')}`)
    if (conflicts.length) throw new HttpError(409, `Conflicts with ${conflicts.map((c) => c.policy).join(', ')} at the same precedence`)
    a.status = ADMIN_ROLES.includes(req.user.role) ? 'active' : 'pending_approval'
    await a.save()
    await audit(req, { action: `policyAssignment.${a.status}`, entityType: 'policyAssignment', entity: a._id, entityName: policy.name, message: `Submitted ${policy.name} assignment` })
    res.json(a)
  }),
)

router.post(
  '/:id/decide',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { decision } = validate(z.object({ decision: z.enum(['approved', 'rejected']) }), req.body)
    const a = await PolicyAssignment.findOne({ _id: req.params.id, organization: req.orgId }).populate('policy', 'name')
    if (!a) throw new HttpError(404, 'Assignment not found')
    if (a.status !== 'pending_approval') throw new HttpError(409, 'This assignment is not awaiting approval')
    if (String(a.createdByUser) === String(req.user._id) && req.user.role !== 'company_owner') throw new HttpError(403, 'You cannot approve your own assignment')
    a.status = decision === 'approved' ? 'active' : 'rejected'
    a.decidedBy = actorName(req.user)
    a.decidedAt = new Date()
    await a.save()
    await audit(req, { action: `policyAssignment.${decision}`, entityType: 'policyAssignment', entity: a._id, entityName: a.policy?.name, message: `${decision === 'approved' ? 'Approved' : 'Rejected'} assignment of ${a.policy?.name}` })
    res.json(a)
  }),
)

router.post(
  '/:id/status',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { status } = validate(z.object({ status: z.enum(['inactive']) }), req.body)
    const a = await PolicyAssignment.findOne({ _id: req.params.id, organization: req.orgId }).populate('policy', 'name')
    if (!a) throw new HttpError(404, 'Assignment not found')
    a.status = status
    await a.save()
    await audit(req, { action: 'policyAssignment.removed', entityType: 'policyAssignment', entity: a._id, entityName: a.policy?.name, message: `Removed assignment of ${a.policy?.name}` })
    res.json(a)
  }),
)

router.get(
  '/overrides',
  asyncHandler(async (req, res) => {
    const items = await PolicyOverride.find({ organization: req.orgId }).sort({ status: -1, createdAt: -1 }).limit(Math.min(50, Number(req.query.limit) || 6)).populate('employee', 'firstName lastName').populate('basePolicy', 'name code').populate('requestedPolicy', 'name code').lean()
    res.json({ items: items.sort((a, b) => (a.status === 'pending' ? -1 : 0) - (b.status === 'pending' ? -1 : 0)) })
  }),
)

router.post(
  '/overrides',
  requireRole(...MANAGE),
  asyncHandler(async (req, res) => {
    const data = validate(z.object({ employee: objId, requestedPolicy: objId, reason: z.string().trim().min(5, 'Add a reason').max(200), effectiveTo: z.union([dateStr, z.null()]).optional() }), req.body)
    const [emp, policy] = await Promise.all([
      Employee.findOne({ _id: data.employee, organization: req.orgId }).select(EMP_FIELDS + ' approver').populate('approver', 'firstName lastName').lean(),
      TravelPolicy.findOne({ _id: data.requestedPolicy, organization: req.orgId, status: 'active' }).select('name').lean(),
    ])
    if (!emp) throw new HttpError(422, 'Employee not found', { employee: 'Not found' })
    if (!policy) throw new HttpError(422, 'Choose an active policy', { requestedPolicy: 'Not found' })
    if (await PolicyOverride.exists({ organization: req.orgId, employee: emp._id, status: 'pending' })) throw new HttpError(409, 'This employee already has a pending override request')
    const current = resolve(emp, await loadRules(req.orgId))
    if (current && String(current.policy._id) === data.requestedPolicy) throw new HttpError(422, 'The employee is already on this policy', { requestedPolicy: 'Same as current' })
    const o = await PolicyOverride.create({
      ...data,
      effectiveTo: data.effectiveTo ? new Date(data.effectiveTo) : null,
      organization: req.orgId,
      basePolicy: current?.policy?._id,
      approverName: emp.approver ? `${emp.approver.firstName} ${emp.approver.lastName}` : 'Corporate Admin',
      requestedBy: req.user._id,
      requestedByName: actorName(req.user),
    })
    await audit(req, { action: 'policyOverride.requested', entityType: 'policyAssignment', entity: o._id, entityName: `${emp.firstName} ${emp.lastName}`, message: `Override to ${policy.name} requested for ${emp.firstName} ${emp.lastName}` })
    res.status(201).json(o)
  }),
)

router.post(
  '/overrides/:id/decide',
  requireRole(...ADMIN_ROLES, 'travel_manager'),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { decision } = validate(z.object({ decision: z.enum(['approved', 'rejected']) }), req.body)
    const o = await PolicyOverride.findOne({ _id: req.params.id, organization: req.orgId }).populate('employee', 'firstName lastName').populate('requestedPolicy', 'name')
    if (!o) throw new HttpError(404, 'Override not found')
    if (o.status !== 'pending') throw new HttpError(409, 'This request was already decided')
    if (String(o.requestedBy) === String(req.user._id) && req.user.role !== 'company_owner') throw new HttpError(403, 'You cannot approve your own request')
    o.status = decision
    o.decidedBy = actorName(req.user)
    o.decidedAt = new Date()
    await o.save()
    const who = `${o.employee?.firstName || ''} ${o.employee?.lastName || ''}`.trim()
    await audit(req, { action: `policyOverride.${decision}`, entityType: 'policyAssignment', entity: o._id, entityName: who, message: `Policy override ${decision} for ${who}` })
    res.json(o)
  }),
)

router.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const items = await AuditLog.find({ organization: req.orgId, entityType: 'policyAssignment' }).sort({ createdAt: -1 }).limit(8).lean()
    res.json({ items })
  }),
)

export { compare }
export default router

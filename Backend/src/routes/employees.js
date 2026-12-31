import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Employee, Department, Branch, BusinessUnit, CostCentre } from '../models/Structure.js'
import { Project, Role } from '../models/Corporate.js'
import { User, Invitation, PasswordReset, ROLES } from '../models/User.js'
import { AuditLog, ChangeRequest, Document, Booking } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, escapeRegex, paginate, sha256, randomToken, appLink } from '../utils/http.js'
import { audit, actorName, diffFields } from '../utils/audit.js'
import { createChangeRequest, REQUEST_LABELS } from '../utils/changeRequests.js'
import { STAFF_ROLES, employeeRow, travellerReadiness, passportValidity, maskMiddle, maskPhone, maskAadhaar, maskDob, fullName } from '../utils/employees.js'
import { mail } from '../utils/mailer.js'
import { env } from '../config/env.js'

const router = Router()
router.use(requireAuth)

const POP = [
  ['department', 'name code'],
  ['branch', 'name city code'],
  ['businessUnit', 'name code'],
  ['costCentre', 'code name'],
  ['manager', 'firstName lastName email designation phone'],
  ['approver', 'firstName lastName email designation phone'],
  ['backupApprover', 'firstName lastName email designation phone'],
  ['project', 'code name'],
]
const populateAll = (q) => POP.reduce((acc, [path, select]) => acc.populate(path, select), q)

const isSelf = (req, id) => req.user.employee && String(req.user.employee) === String(id)

function assertCanView(req, id) {
  if (STAFF_ROLES.includes(req.user.role) || isSelf(req, id)) return
  throw new HttpError(403, 'You do not have permission to view this employee')
}

function assertCanEditTraveller(req, id) {
  if (ADMIN_ROLES.includes(req.user.role) || isSelf(req, id)) return
  throw new HttpError(403, 'You do not have permission to edit this traveller profile')
}

const optId = z
  .union([z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference'), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null))
const optDate = z
  .union([z.coerce.date(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v instanceof Date ? v : null))
const str = (max = 120) => z.string().trim().max(max).optional()

async function assertRefs(orgId, refs) {
  const checks = [
    ['department', Department],
    ['branch', Branch],
    ['businessUnit', BusinessUnit],
    ['costCentre', CostCentre],
    ['project', Project],
    ['manager', Employee],
    ['approver', Employee],
    ['backupApprover', Employee],
  ]
  for (const [key, Model] of checks) {
    if (refs[key] && !(await Model.exists({ _id: refs[key], organization: orgId }))) throw new HttpError(422, `Selected ${key} was not found`, { [key]: 'Not found in your organisation' })
  }
}

async function nextEmployeeCode(orgId) {
  const last = await Employee.find({ organization: orgId, employeeCode: /^EMP-\d+$/ }).sort({ employeeCode: -1 }).limit(1).select('employeeCode').lean()
  const n = last[0] ? Number(last[0].employeeCode.split('-')[1]) + 1 : 1001
  return `EMP-${String(n).padStart(4, '0')}`
}

function buildFilter(req) {
  const filter = { organization: req.orgId }
  const q = req.query
  if (q.search) {
    const rx = new RegExp(escapeRegex(String(q.search).slice(0, 80)), 'i')
    filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }, { employeeCode: rx }, { phone: rx }, { designation: rx }]
  }
  for (const key of ['department', 'branch', 'businessUnit', 'costCentre', 'project', 'manager']) if (q[key] && mongoose.isValidObjectId(q[key])) filter[key] = q[key]
  if (q.role && typeof q.role === 'string') filter.role = q.role
  if (q.status && ['active', 'invited', 'suspended', 'inactive'].includes(q.status)) filter.status = q.status
  return filter
}

router.get(
  '/stats',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const [total, active, invitationsPending, all] = await Promise.all([
      Employee.countDocuments({ organization: org }),
      Employee.countDocuments({ organization: org, status: 'active' }),
      Invitation.countDocuments({ organization: org, status: { $in: ['pending', 'email_verified'] }, expiresAt: { $gt: new Date() } }),
      Employee.find({ organization: org }).select('traveller dateOfBirth nationality emergencyContact').lean(),
    ])
    const incomplete = all.filter((e) => !travellerReadiness(e).complete).length
    res.json({ total, active, activePercent: total ? Math.round((active / total) * 1000) / 10 : 0, invitationsPending, profilesIncomplete: incomplete })
  }),
)

router.get(
  '/',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = buildFilter(req)
    const profile = req.query.profile
    let items
    let total
    if (profile === 'complete' || profile === 'incomplete') {
      const all = await populateAll(Employee.find(filter).sort({ firstName: 1, lastName: 1 })).lean()
      const rows = all.filter((e) => travellerReadiness(e).complete === (profile === 'complete'))
      total = rows.length
      items = rows.slice(skip, skip + limit)
    } else {
      ;[items, total] = await Promise.all([populateAll(Employee.find(filter).sort({ firstName: 1, lastName: 1 }).skip(skip).limit(limit)).lean(), Employee.countDocuments(filter)])
    }
    res.json({ items: items.map(employeeRow), total, page, limit })
  }),
)

router.get(
  '/export',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    const rows = await populateAll(Employee.find(buildFilter(req)).sort({ firstName: 1 }).limit(5000)).lean()
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`
    const header = ['Employee ID', 'Name', 'Email', 'Department', 'Branch', 'Business Unit', 'Role', 'Manager', 'Cost Centre', 'Status', 'Traveller Profile %']
    const lines = rows.map((e) => {
      const r = employeeRow(e)
      return [r.employeeCode, r.name, r.email, r.department?.name, r.branch?.name, r.businessUnit?.name, r.role, r.manager?.name, r.costCentre?.code, r.status, r.readiness].map(esc).join(',')
    })
    await audit(req, { action: 'employee.exported', entityType: 'employee', message: `Exported ${rows.length} employees` })
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="employees.csv"')
    res.send([header.join(','), ...lines].join('\n'))
  }),
)

const createSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required').max(60),
  lastName: z.string().trim().min(1, 'Last name is required').max(60),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  phone: z.string().trim().max(20).optional(),
  designation: str(80),
  department: optId,
  branch: optId,
  businessUnit: optId,
  costCentre: optId,
  project: optId,
  manager: optId,
  role: z.string().trim().max(60).default('employee'),
  employmentType: z.enum(['permanent', 'contract', 'intern', 'consultant']).default('permanent'),
  joinedAt: optDate,
})

router.post(
  '/',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const data = validate(createSchema, req.body)
    await assertRefs(req.orgId, data)
    if (await Employee.exists({ organization: req.orgId, email: data.email })) throw new HttpError(409, 'An employee with this email already exists', { email: 'Already exists' })
    const emp = await Employee.create({ ...data, organization: req.orgId, employeeCode: await nextEmployeeCode(req.orgId), status: 'active', joinedAt: data.joinedAt || new Date() })
    await audit(req, { action: 'employee.created', entityType: 'employee', entity: emp._id, entityName: fullName(emp), message: `Employee ${fullName(emp)} created` })
    res.status(201).json({ _id: emp._id, employeeCode: emp.employeeCode })
  }),
)

async function loadEmployee(req) {
  assertObjectId(req.params.id)
  const emp = await populateAll(Employee.findOne({ _id: req.params.id, organization: req.orgId }))
  if (!emp) throw new HttpError(404, 'Employee not found')
  return emp
}

const person = (p) => (p ? { _id: p._id, name: fullName(p), email: p.email, designation: p.designation, phone: maskPhone(p.phone) } : null)

function detailView(e, { user, invitation, roleDoc }) {
  const t = e.traveller || {}
  const readiness = travellerReadiness(e)
  return {
    _id: e._id,
    employeeCode: e.employeeCode,
    firstName: e.firstName,
    lastName: e.lastName,
    name: fullName(e),
    preferredName: e.preferredName || e.firstName,
    email: e.email,
    workEmailVerified: e.workEmailVerified,
    phone: maskPhone(e.phone),
    phoneCountryCode: e.phoneCountryCode || '+91',
    workPhoneVerified: e.workPhoneVerified,
    alternatePhone: maskPhone(e.alternatePhone),
    personalEmail: e.personalEmail ? maskMiddle(e.personalEmail.split('@')[0], 5, 0) + '@' + e.personalEmail.split('@')[1] : '',
    address: e.address,
    preferredLanguage: e.preferredLanguage,
    gender: e.gender,
    dateOfBirth: maskDob(e.dateOfBirth),
    hasDateOfBirth: Boolean(e.dateOfBirth),
    nationality: e.nationality,
    designation: e.designation,
    grade: e.grade,
    status: e.status,
    employmentType: e.employmentType,
    workType: e.workType,
    workLocation: e.workLocation || (e.branch ? `${e.branch.city || e.branch.name}` : ''),
    joinedAt: e.joinedAt,
    confirmationDate: e.confirmationDate,
    probationStatus: e.probationStatus,
    exitDate: e.exitDate,
    department: e.department,
    branch: e.branch,
    businessUnit: e.businessUnit,
    costCentre: e.costCentre,
    project: e.project,
    manager: person(e.manager),
    approver: person(e.approver),
    backupApprover: person(e.backupApprover),
    role: e.role,
    roleName: roleDoc?.name || e.role,
    roleDescription: roleDoc?.description || '',
    permissions: e.permissions,
    bookingScope: e.bookingScope,
    approvalLimit: e.approvalLimit,
    dailyApprovalLimit: e.dailyApprovalLimit,
    approvalScope: e.approvalScope,
    currency: e.currency,
    delegationEnabled: e.delegationEnabled,
    roleReviewDueOn: e.roleReviewDueOn,
    identity: {
      pan: e.identity?.pan ? maskMiddle(e.identity.pan, 3, 1) : '',
      aadhaar: maskAadhaar(e.identity?.aadhaar),
      panVerified: e.identity?.panVerified,
      aadhaarVerified: e.identity?.aadhaarVerified,
    },
    traveller: {
      legalName: t.legalName,
      legalNameMasked: t.legalName ? t.legalName.split(' ').map((w) => maskMiddle(w, 1, 1)).join(' ') : '',
      nameVerifiedAt: t.nameVerifiedAt,
      passport: t.passport?.number
        ? {
            number: maskMiddle(t.passport.number, 2, 2),
            issuingCountry: t.passport.issuingCountry,
            issueDate: t.passport.issueDate,
            expiryDate: t.passport.expiryDate,
            placeOfIssue: t.passport.placeOfIssue,
            verified: t.passport.verified,
            validity: passportValidity(t.passport.expiryDate),
          }
        : null,
      visas: (t.visas || []).map((v) => ({ _id: v._id, country: v.country, visaType: v.visaType, number: maskMiddle(v.number, 3, 2), issueDate: v.issueDate, expiryDate: v.expiryDate, valid: v.expiryDate ? new Date(v.expiryDate) > new Date() : false })),
      preferences: t.preferences || {},
      frequentFlyerMasked: t.preferences?.frequentFlyer ? maskMiddle(t.preferences.frequentFlyer, 4, 2) : '',
      consentAt: t.consentAt,
      updatedAt: t.updatedAt || e.updatedAt,
      updatedBy: t.updatedBy,
    },
    emergencyContact: e.emergencyContact
      ? {
          name: e.emergencyContact.name,
          nameMasked: e.emergencyContact.name ? e.emergencyContact.name.split(' ').map((w) => maskMiddle(w, 1, 0)).join(' ') : '',
          relationship: e.emergencyContact.relationship,
          phone: maskPhone(e.emergencyContact.phone),
          alternatePhone: maskPhone(e.emergencyContact.alternatePhone),
          email: e.emergencyContact.email,
          address: e.emergencyContact.address,
          bloodGroup: e.emergencyContact.bloodGroup,
          medicalInfo: e.emergencyContact.medicalInfo,
        }
      : {},
    notes: (e.notes || []).slice(-10).reverse(),
    readiness,
    account: user
      ? { exists: true, status: user.status, lastLoginAt: user.lastLoginAt, passwordChangedAt: user.passwordChangedAt, createdAt: user.createdAt, mfaEnabled: e.mfaEnabled, systemRole: user.role }
      : { exists: false, mfaEnabled: e.mfaEnabled },
    invitation: invitation ? { _id: invitation._id, email: invitation.email, status: invitation.status, createdAt: invitation.createdAt, acceptedAt: invitation.acceptedAt, expiresAt: invitation.expiresAt, deliveryStatus: invitation.deliveryStatus } : null,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  }
}

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    assertCanView(req, req.params.id)
    const emp = await loadEmployee(req)
    const [user, invitation, roleDoc] = await Promise.all([
      User.findOne({ organization: req.orgId, $or: [{ employee: emp._id }, { email: emp.email }] }).lean(),
      Invitation.findOne({ organization: req.orgId, email: emp.email }).sort({ createdAt: -1 }).lean(),
      Role.findOne({ organization: req.orgId, $or: [{ systemKey: emp.role }, { code: String(emp.role).toUpperCase() }] }).lean(),
    ])
    res.json(detailView(emp, { user, invitation, roleDoc }))
  }),
)

router.get(
  '/:id/activity',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    assertCanView(req, req.params.id)
    const { page, limit, skip } = paginate(req.query)
    const emp = await Employee.findOne({ _id: req.params.id, organization: req.orgId }).select('email').lean()
    if (!emp) throw new HttpError(404, 'Employee not found')
    const user = await User.findOne({ organization: req.orgId, email: emp.email }).select('_id').lean()
    const filter = { organization: req.orgId, $or: [{ entityType: 'employee', entity: emp._id }, ...(user ? [{ entity: user._id }, { actor: user._id, action: /^auth\./ }] : [])] }
    if (req.query.section) filter.action = new RegExp(`^employee\\.${escapeRegex(req.query.section)}`)
    const [items, total] = await Promise.all([AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(), AuditLog.countDocuments(filter)])
    res.json({ items: items.map((a) => ({ ...a, ip: a.ip ? a.ip.replace(/(\d+\.\d+)\.\d+\.\d+$/, '$1.***.**') : '' })), total, page, limit })
  }),
)

router.get(
  '/:id/change-requests',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const items = await ChangeRequest.find({ organization: req.orgId, entityType: 'employee', entity: req.params.id }).sort({ createdAt: -1 }).limit(20).lean()
    res.json({ items: items.map((c) => ({ ...c, label: REQUEST_LABELS[c.requestType] || c.requestType })) })
  }),
)

router.get(
  '/:id/bookings',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    assertCanView(req, req.params.id)
    const items = await Booking.find({ organization: req.orgId, traveller: req.params.id }).sort({ startDate: -1 }).limit(20).select('reference type origin destination startDate amount status policyStatus').lean()
    res.json({ items })
  }),
)

const SECTIONS = {
  personal: {
    schema: z.object({
      firstName: z.string().trim().min(1).max(60).optional(),
      lastName: z.string().trim().min(1).max(60).optional(),
      preferredName: str(60),
      gender: z.enum(['female', 'male', 'non_binary', 'undisclosed', '']).optional(),
      dateOfBirth: optDate,
      nationality: str(60),
      personalEmail: z.union([z.string().trim().toLowerCase().email('Enter a valid email'), z.literal('')]).optional(),
      phone: z.string().trim().regex(/^[\d\s]{6,16}$/, 'Enter a valid phone number').optional(),
      alternatePhone: z.union([z.string().trim().regex(/^[\d\s]{6,16}$/, 'Enter a valid phone number'), z.literal('')]).optional(),
      address: str(240),
      preferredLanguage: str(40),
    }),
    traveller: true,
  },
  employment: {
    schema: z.object({
      designation: str(80),
      employmentType: z.enum(['permanent', 'contract', 'intern', 'consultant']).optional(),
      workType: z.enum(['onsite', 'hybrid', 'remote']).optional(),
      workLocation: str(80),
      joinedAt: optDate,
      confirmationDate: optDate,
      probationStatus: z.enum(['in_probation', 'completed', 'extended', 'not_applicable']).optional(),
      exitDate: optDate,
      grade: z.enum(['executive', 'manager', 'senior', 'staff', 'support']).optional(),
    }),
  },
  organisation: {
    schema: z.object({ department: optId, branch: optId, businessUnit: optId, costCentre: optId, project: optId, manager: optId, approver: optId, backupApprover: optId }),
    refs: true,
  },
  emergency: {
    schema: z.object({
      name: str(80),
      relationship: str(40),
      phone: z.union([z.string().trim().regex(/^[\d\s+]{6,18}$/, 'Enter a valid phone number'), z.literal('')]).optional(),
      alternatePhone: z.union([z.string().trim().regex(/^[\d\s+]{6,18}$/, 'Enter a valid phone number'), z.literal('')]).optional(),
      email: z.union([z.string().trim().toLowerCase().email('Enter a valid email'), z.literal('')]).optional(),
      address: str(240),
      bloodGroup: str(5),
      medicalInfo: str(240),
    }),
    prefix: 'emergencyContact',
    traveller: true,
  },
  identity: {
    schema: z.object({
      legalName: str(120),
      passportNumber: z.union([z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,12}$/, 'Enter a valid passport number'), z.literal('')]).optional(),
      issuingCountry: str(60),
      issueDate: optDate,
      expiryDate: optDate,
      placeOfIssue: str(80),
      pan: z.union([z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid PAN'), z.literal('')]).optional(),
      aadhaar: z.union([z.string().trim().regex(/^\d{12}$/, 'Enter a 12-digit Aadhaar number'), z.literal('')]).optional(),
    }),
    traveller: true,
  },
  preferences: {
    schema: z.object({
      seat: str(40),
      meal: str(40),
      frequentFlyer: str(60),
      hotel: str(60),
      dietary: str(120),
      specialAssistance: str(120),
      loyalty: str(60),
      contactChannel: str(20),
      remarks: str(240),
      preferredLanguage: str(40),
    }),
    prefix: 'traveller.preferences',
    traveller: true,
  },
  access: {
    schema: z.object({
      role: z.string().trim().min(1).max(60).optional(),
      bookingScope: z.enum(['self', 'self_department', 'department_tree', 'organisation']).optional(),
      approvalLimit: z.coerce.number().min(0).max(100000000).optional(),
      dailyApprovalLimit: z.coerce.number().min(0).max(1000000000).optional(),
      approvalScope: z.enum(['none', 'direct_reports', 'department', 'department_and_below', 'organisation']).optional(),
      currency: z.enum(['INR', 'USD', 'EUR', 'AED', 'GBP', 'SGD']).optional(),
      delegationEnabled: z.boolean().optional(),
      mfaEnabled: z.boolean().optional(),
      roleReviewDueOn: optDate,
      permissions: z
        .object({ bookSelf: z.boolean(), bookOthers: z.boolean(), cabRequests: z.boolean(), policyOverride: z.boolean(), amendCancel: z.boolean(), canApprove: z.boolean() })
        .partial()
        .optional(),
    }),
    adminOnly: true,
  },
}

const LABELS = {
  department: 'Department', branch: 'Branch', businessUnit: 'Business Unit', costCentre: 'Cost Centre', project: 'Project', manager: 'Reporting Manager', approver: 'Approver', backupApprover: 'Backup Approver',
  role: 'Role', approvalLimit: 'Per Trip Approval Limit', dailyApprovalLimit: 'Daily Approval Limit', bookingScope: 'Booking Scope', approvalScope: 'Approval Scope',
}

async function applySection(req, emp, section, data) {
  const set = {}
  if (section === 'identity') {
    if (data.legalName !== undefined) set['traveller.legalName'] = data.legalName
    for (const [k, path] of [['passportNumber', 'number'], ['issuingCountry', 'issuingCountry'], ['issueDate', 'issueDate'], ['expiryDate', 'expiryDate'], ['placeOfIssue', 'placeOfIssue']]) {
      if (k in req.body) set[`traveller.passport.${path}`] = data[k]
    }
    if (data.passportNumber !== undefined && data.passportNumber !== emp.traveller?.passport?.number) set['traveller.passport.verified'] = false
    if (data.pan !== undefined) {
      set['identity.pan'] = data.pan
      if (data.pan !== emp.identity?.pan) set['identity.panVerified'] = false
    }
    if (data.aadhaar !== undefined) {
      set['identity.aadhaar'] = data.aadhaar
      if (data.aadhaar !== emp.identity?.aadhaar) set['identity.aadhaarVerified'] = false
    }
  } else {
    const prefix = SECTIONS[section].prefix
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue
      if (key in req.body === false) continue
      if (section === 'preferences' && key === 'preferredLanguage') {
        set.preferredLanguage = value
        continue
      }
      if (key === 'permissions') {
        for (const [p, v] of Object.entries(value)) set[`permissions.${p}`] = v
        continue
      }
      set[prefix ? `${prefix}.${key}` : key] = value
    }
  }
  if (SECTIONS[section].traveller) {
    set['traveller.updatedAt'] = new Date()
    set['traveller.updatedBy'] = actorName(req.user)
  }
  return set
}

router.patch(
  '/:id/:section',
  asyncHandler(async (req, res, next) => {
    const section = req.params.section
    if (!SECTIONS[section]) return next()
    assertObjectId(req.params.id)
    const def = SECTIONS[section]
    if (def.adminOnly || ['employment', 'organisation'].includes(section)) {
      if (!ADMIN_ROLES.includes(req.user.role)) throw new HttpError(403, 'Only administrators can change this section')
    } else {
      assertCanEditTraveller(req, req.params.id)
    }
    const data = validate(def.schema, req.body)
    const emp = await Employee.findOne({ _id: req.params.id, organization: req.orgId })
    if (!emp) throw new HttpError(404, 'Employee not found')
    if (def.refs) {
      await assertRefs(req.orgId, data)
      if (data.manager && String(data.manager) === String(emp._id)) throw new HttpError(422, 'An employee cannot report to themselves', { manager: 'Choose a different manager' })
    }
    if (section === 'access' && data.role) {
      const roleOk = ROLES.includes(data.role) || (await Role.exists({ organization: req.orgId, $or: [{ systemKey: data.role }, { code: data.role.toUpperCase() }], status: 'active' }))
      if (!roleOk) throw new HttpError(422, 'Select a valid active role', { role: 'Unknown role' })
      if (data.role === 'company_owner' && req.user.role !== 'company_owner') throw new HttpError(403, 'Only the company owner can assign the Company Owner role')
    }
    const set = await applySection(req, emp, section, data)
    const before = emp.toObject()
    const tracked = Object.keys(set).filter((k) => !k.startsWith('traveller.updated'))
    const changes = diffFields(
      Object.fromEntries(tracked.map((k) => [k, k.split('.').reduce((o, p) => o?.[p], before)])),
      Object.fromEntries(tracked.map((k) => [k, set[k] instanceof Date ? set[k] : set[k]])),
      LABELS,
    ).map((c) => (/(pan|aadhaar|passport\.number|dateOfBirth|phone)/i.test(c.field) ? { ...c, from: c.from ? '••••' : '', to: c.to ? '••••' : '' } : c))
    emp.set(set)
    await emp.save()

    if (section === 'access' && data.role && ROLES.includes(data.role)) {
      await User.updateOne({ organization: req.orgId, employee: emp._id, role: { $ne: 'company_owner' } }, { $set: { role: data.role } })
    }
    if (changes.length) {
      await audit(req, { action: `employee.${section}_updated`, entityType: 'employee', entity: emp._id, entityName: fullName(emp), message: `Updated ${section} details`, meta: { section, changes } })
    }
    res.json({ ok: true, changes: changes.length })
  }),
)

router.post(
  '/:id/access-requests',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const data = validate(SECTIONS.access.schema.merge(SECTIONS.organisation.schema.partial()).extend({ reason: str(240) }), req.body)
    const emp = await Employee.findOne({ _id: req.params.id, organization: req.orgId })
    if (!emp) throw new HttpError(404, 'Employee not found')
    await assertRefs(req.orgId, data)
    const { reason, permissions, ...rest } = data
    const set = {}
    for (const [k, v] of Object.entries(rest)) if (v !== undefined && k in req.body) set[k] = v
    if (permissions) for (const [p, v] of Object.entries(permissions)) set[`permissions.${p}`] = v
    const before = emp.toObject()
    const changes = diffFields(Object.fromEntries(Object.keys(set).map((k) => [k, k.split('.').reduce((o, p) => o?.[p], before)])), set, LABELS)
    if (!changes.length) throw new HttpError(422, 'No changes to submit')
    const requestType = set.role ? 'role_assignment' : set.approvalLimit !== undefined || set.dailyApprovalLimit !== undefined ? 'approval_limit_change' : set.costCentre ? 'cost_centre_update' : set.project ? 'project_assignment' : 'scope_change'
    const cr = await createChangeRequest(req, { entityType: 'employee', entity: emp._id, entityName: fullName(emp), requestType, summary: reason || REQUEST_LABELS[requestType], set, changes })
    await audit(req, { action: 'employee.access_change_requested', entityType: 'employee', entity: emp._id, entityName: fullName(emp), message: `${REQUEST_LABELS[requestType]} requested`, meta: { changes } })
    res.status(201).json({ ok: true, id: cr._id })
  }),
)

router.post(
  '/:id/notes',
  requireRole(...STAFF_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { text } = validate(z.object({ text: z.string().trim().min(1, 'Write a note first').max(1000) }), req.body)
    const emp = await Employee.findOneAndUpdate({ _id: req.params.id, organization: req.orgId }, { $push: { notes: { text, author: actorName(req.user), at: new Date() } } }, { new: true })
    if (!emp) throw new HttpError(404, 'Employee not found')
    await audit(req, { action: 'employee.note_added', entityType: 'employee', entity: emp._id, entityName: fullName(emp), message: 'Note added' })
    res.status(201).json({ notes: emp.notes.slice(-10).reverse() })
  }),
)

const visaSchema = z.object({
  country: z.string().trim().min(2, 'Country is required').max(60),
  visaType: z.string().trim().min(2, 'Visa type is required').max(60),
  number: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,20}$/, 'Enter a valid visa number'),
  issueDate: z.coerce.date({ message: 'Issue date is required' }),
  expiryDate: z.coerce.date({ message: 'Expiry date is required' }),
}).refine((v) => v.expiryDate > v.issueDate, { message: 'Expiry must be after issue date', path: ['expiryDate'] })

router.post(
  '/:id/visas',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    assertCanEditTraveller(req, req.params.id)
    const data = validate(visaSchema, req.body)
    const emp = await Employee.findOneAndUpdate(
      { _id: req.params.id, organization: req.orgId },
      { $push: { 'traveller.visas': data }, $set: { 'traveller.updatedAt': new Date(), 'traveller.updatedBy': actorName(req.user) } },
      { new: true },
    )
    if (!emp) throw new HttpError(404, 'Employee not found')
    await audit(req, { action: 'employee.visa_added', entityType: 'employee', entity: emp._id, entityName: fullName(emp), message: `Visa added for ${data.country}` })
    res.status(201).json({ ok: true })
  }),
)

router.delete(
  '/:id/visas/:visaId',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    assertObjectId(req.params.visaId)
    assertCanEditTraveller(req, req.params.id)
    const r = await Employee.updateOne({ _id: req.params.id, organization: req.orgId }, { $pull: { 'traveller.visas': { _id: req.params.visaId } } })
    if (!r.matchedCount) throw new HttpError(404, 'Employee not found')
    await audit(req, { action: 'employee.visa_removed', entityType: 'employee', entity: req.params.id, message: 'Visa removed' })
    res.json({ ok: true })
  }),
)

router.post(
  '/:id/consent',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    if (!isSelf(req, req.params.id)) throw new HttpError(403, 'Only the employee can record their own consent')
    await Employee.updateOne({ _id: req.params.id, organization: req.orgId }, { $set: { 'traveller.consentAt': new Date() } })
    await audit(req, { action: 'employee.consent_given', entityType: 'employee', entity: req.params.id, message: 'Document consent recorded' })
    res.json({ ok: true })
  }),
)

router.post(
  '/:id/verify',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { field } = validate(z.object({ field: z.enum(['legalName', 'passport', 'pan', 'aadhaar']) }), req.body)
    const emp = await Employee.findOne({ _id: req.params.id, organization: req.orgId })
    if (!emp) throw new HttpError(404, 'Employee not found')
    const map = { legalName: ['traveller.legalName', 'traveller.nameVerifiedAt', new Date()], passport: ['traveller.passport.number', 'traveller.passport.verified', true], pan: ['identity.pan', 'identity.panVerified', true], aadhaar: ['identity.aadhaar', 'identity.aadhaarVerified', true] }
    const [source, target, value] = map[field]
    if (!source.split('.').reduce((o, p) => o?.[p], emp)) throw new HttpError(422, 'Add this information before verifying it')
    emp.set(target, value)
    await emp.save()
    await audit(req, { action: 'employee.verified', entityType: 'employee', entity: emp._id, entityName: fullName(emp), message: `${field} verified` })
    res.json({ ok: true })
  }),
)

router.post(
  '/:id/status',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { action, reason } = validate(z.object({ action: z.enum(['suspend', 'reactivate', 'deactivate']), reason: str(240) }), req.body)
    const emp = await Employee.findOne({ _id: req.params.id, organization: req.orgId })
    if (!emp) throw new HttpError(404, 'Employee not found')
    if (isSelf(req, emp._id)) throw new HttpError(422, 'You cannot change the status of your own account')
    const user = await User.findOne({ organization: req.orgId, employee: emp._id })
    if (user?.role === 'company_owner') throw new HttpError(403, 'The company owner account cannot be suspended or deactivated')
    const status = { suspend: 'suspended', reactivate: 'active', deactivate: 'inactive' }[action]
    emp.status = status
    if (action === 'deactivate') emp.exitDate = emp.exitDate || new Date()
    await emp.save()
    if (user) {
      user.status = action === 'reactivate' ? 'active' : action === 'suspend' ? 'locked' : 'disabled'
      if (action !== 'reactivate') user.passwordChangedAt = new Date()
      await user.save()
    }
    await audit(req, { action: { suspend: 'employee.suspended', reactivate: 'employee.reactivated', deactivate: 'employee.deactivated' }[action], entityType: 'employee', entity: emp._id, entityName: fullName(emp), message: `Account ${status}${reason ? `: ${reason}` : ''}` })
    res.json({ ok: true, status })
  }),
)

router.post(
  '/:id/reset-password',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const emp = await Employee.findOne({ _id: req.params.id, organization: req.orgId }).select('email firstName lastName')
    if (!emp) throw new HttpError(404, 'Employee not found')
    const user = await User.findOne({ organization: req.orgId, employee: emp._id, status: { $ne: 'disabled' } })
    if (!user) throw new HttpError(409, 'This employee has not activated an account yet')
    await PasswordReset.updateMany({ user: user._id, usedAt: null }, { $set: { usedAt: new Date() } })
    const token = randomToken()
    await PasswordReset.create({ user: user._id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60000), requestIp: req.ip })
    const delivery = await mail.passwordReset({ to: user.email, url: await appLink(req, `/reset-password?token=${token}`) })
    await audit(req, { action: 'employee.password_reset_sent', entityType: 'employee', entity: emp._id, entityName: fullName(emp), message: 'Password reset link sent by administrator' })
    const body = { ok: true, emailSent: delivery.sent }
    if (env.exposeDevSecrets || (!delivery.sent && env.shareLinksWhenEmailFails)) body.devResetUrl = `/reset-password?token=${token}`
    res.json(body)
  }),
)

router.get(
  '/:id/documents',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    assertCanView(req, req.params.id)
    const items = await Document.find({ organization: req.orgId, entityType: 'employee', entity: req.params.id }).sort({ createdAt: -1 }).lean()
    res.json({ items })
  }),
)

export default router

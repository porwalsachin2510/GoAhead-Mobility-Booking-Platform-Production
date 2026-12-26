import { Router } from 'express'
import { z } from 'zod'
import { allow, platformAudit, requireReason } from '../../middleware/platform.js'
import { AuditLog } from '../../models/Operations.js'
import { CostCentre, Department, Employee } from '../../models/Structure.js'
import { Invitation, User } from '../../models/User.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { daysAgo, eq, listPage, oid, orgFilter, textFilter } from './common.js'

const router = Router()

const COMPLETENESS_FIELDS = [
  (e) => e.phone, (e) => e.designation, (e) => e.department, (e) => e.costCentre, (e) => e.manager || e.approver,
  (e) => e.dateOfBirth, (e) => e.nationality, (e) => e.traveller?.legalName, (e) => e.traveller?.passport?.number, (e) => e.emergencyContact?.name,
]
const completeness = (e) => Math.round((COMPLETENESS_FIELDS.filter((f) => Boolean(f(e))).length / COMPLETENESS_FIELDS.length) * 100)
const mask = (v) => (v ? `••••${String(v).slice(-4)}` : null)
const fullName = (e) => (e ? `${e.firstName} ${e.lastName}` : null)

const populate = [
  { path: 'organization', select: 'legalName tradingName' },
  { path: 'department', select: 'name' },
  { path: 'costCentre', select: 'name code' },
  { path: 'manager', select: 'firstName lastName designation' },
  { path: 'approver', select: 'firstName lastName designation' },
]

const row = (e, lastLogin) => ({
  id: e._id, name: fullName(e), email: e.email, employeeCode: e.employeeCode, designation: e.designation,
  organisation: e.organization?.tradingName || e.organization?.legalName, organisationId: e.organization?._id,
  department: e.department?.name, costCentre: e.costCentre?.code || e.costCentre?.name, role: e.role, grade: e.grade,
  manager: fullName(e.manager), managerTitle: e.manager?.designation, status: e.status, completeness: completeness(e),
  mfaEnabled: e.mfaEnabled, lastActive: lastLogin ?? null,
})

async function lastLogins(ids) {
  const users = await User.find({ employee: { $in: ids } }).select('employee lastLoginAt mfaEnabled').lean()
  return Object.fromEntries(users.map((u) => [String(u.employee), u]))
}

function filters(req) {
  const q = req.query
  const f = { ...orgFilter(req), ...eq(q.status, 'status'), ...eq(q.role, 'role'), ...textFilter(q.q, ['firstName', 'lastName', 'email', 'employeeCode']) }
  if (q.department && q.department !== 'all') f.department = oid(q.department, 'department')
  if (q.costCentre && q.costCentre !== 'all') f.costCentre = oid(q.costCentre, 'cost centre')
  return f
}

router.get('/', allow('bookings'), asyncHandler(async (req, res) => {
  const base = filters(req)
  const band = req.query.completeness
  if (band && band !== 'all') {
    // Completeness is derived, so filter after fetching a bounded set.
    const all = await Employee.find(base).sort({ createdAt: -1 }).limit(2000).populate(populate).lean()
    const ok = all.filter((e) => { const c = completeness(e); return band === 'complete' ? c >= 90 : band === 'partial' ? c >= 60 && c < 90 : c < 60 })
    const page = Math.max(1, Number(req.query.page) || 1)
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10))
    const slice = ok.slice((page - 1) * limit, page * limit)
    const logins = await lastLogins(slice.map((e) => e._id))
    return res.json({ items: slice.map((e) => row(e, logins[String(e._id)]?.lastLoginAt)), total: ok.length, page, limit, pages: Math.max(1, Math.ceil(ok.length / limit)) })
  }
  const result = await listPage(Employee, base, req, { populate })
  const logins = await lastLogins(result.items.map((e) => e._id))
  res.json({ ...result, items: result.items.map((e) => row(e, logins[String(e._id)]?.lastLoginAt)) })
}))

router.get('/summary', allow('bookings'), asyncHandler(async (req, res) => {
  const org = orgFilter(req)
  const month = daysAgo(30)
  const week = daysAgo(7)
  const [total, newThisMonth, active, activeNew, pendingInv, pendingInvWeek, sample, invFunnel, users, departments, costCentres, activity] = await Promise.all([
    Employee.countDocuments(org),
    Employee.countDocuments({ ...org, createdAt: { $gte: month } }),
    Employee.countDocuments({ ...org, status: 'active' }),
    Employee.countDocuments({ ...org, status: 'active', createdAt: { $gte: month } }),
    Invitation.countDocuments({ ...org, status: { $in: ['pending', 'email_verified'] } }),
    Invitation.countDocuments({ ...org, status: { $in: ['pending', 'email_verified'] }, createdAt: { $gte: week } }),
    Employee.find(org).select('phone designation department costCentre manager approver dateOfBirth nationality traveller.legalName traveller.passport.number emergencyContact.name').limit(5000).lean(),
    Invitation.aggregate([{ $match: org }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.aggregate([{ $match: { ...org, employee: { $exists: true } } }, { $group: { _id: null, total: { $sum: 1 }, mfa: { $sum: { $cond: ['$mfaEnabled', 1, 0] } }, locked: { $sum: { $cond: [{ $in: ['$status', ['locked', 'disabled']] }, 1, 0] } }, recent: { $sum: { $cond: [{ $gte: ['$lastLoginAt', week] }, 1, 0] } } } }]),
    Department.find(org).select('name organization').limit(200).lean(),
    CostCentre.find(org).select('name code organization').limit(200).lean(),
    AuditLog.find({ entityType: { $in: ['Employee', 'employee', 'Invitation'] }, ...(org.organization ? { $or: [{ organization: org.organization }, { targetOrganization: org.organization }] } : {}) }).sort({ createdAt: -1 }).limit(8).select('actorName action entityName message createdAt').lean(),
  ])
  const needsReview = sample.filter((e) => completeness(e) < 70).length
  const funnel = Object.fromEntries(invFunnel.map((r) => [r._id, r.count]))
  const invited = invFunnel.reduce((s, r) => s + r.count, 0)
  const deptCounts = await Employee.aggregate([{ $match: { ...org, department: { $exists: true } } }, { $group: { _id: '$department', count: { $sum: 1 } } }])
  const byDept = Object.fromEntries(deptCounts.map((r) => [String(r._id), r.count]))
  const u = users[0] || { total: 0, mfa: 0, locked: 0, recent: 0 }
  res.json({
    kpis: { total, newThisMonth, active, activeNew, pendingInvitations: pendingInv, pendingInvitationsWeek: pendingInvWeek, needsReview },
    invitations: { invited, emailVerified: (funnel.email_verified || 0) + (funnel.accepted || 0), accepted: funnel.accepted || 0, expired: funnel.expired || 0, revoked: funnel.revoked || 0 },
    access: { accounts: u.total, mfa: u.mfa, locked: u.locked, activeThisWeek: u.recent },
    structure: departments.map((dep) => ({ id: dep._id, name: dep.name, employees: byDept[String(dep._id)] || 0 })).sort((a, b) => b.employees - a.employees).slice(0, 6),
    filters: { departments: departments.map((x) => ({ id: x._id, name: x.name })), costCentres: costCentres.map((x) => ({ id: x._id, name: x.code ? `${x.code} – ${x.name}` : x.name })) },
    activity: activity.map((a) => ({ id: a._id, actor: a.actorName, action: a.action, entity: a.entityName, message: a.message, at: a.createdAt })),
  })
}))

router.get('/:id', allow('bookings'), asyncHandler(async (req, res) => {
  const e = await Employee.findById(oid(req.params.id)).populate(populate).lean()
  if (!e) throw new HttpError(404, 'Employee not found')
  const [user, activity] = await Promise.all([
    User.findOne({ employee: e._id }).select('lastLoginAt mfaEnabled status role').lean(),
    AuditLog.find({ entity: e._id }).sort({ createdAt: -1 }).limit(10).select('actorName action message createdAt').lean(),
  ])
  const p = e.traveller?.passport || {}
  await platformAudit(req, { action: 'traveller_profile_viewed', category: 'data_access', entityType: 'Employee', entity: e._id, entityName: fullName(e), targetOrganization: e.organization?._id })
  res.json({
    employee: {
      ...row(e, user?.lastLoginAt),
      phone: e.phone ? `${e.phoneCountryCode || ''} ${mask(e.phone)}` : null,
      approver: fullName(e.approver), preferredLanguage: e.preferredLanguage, employmentType: e.employmentType, workLocation: e.workLocation,
      permissions: e.permissions, bookingScope: e.bookingScope, approvalLimit: e.approvalLimit, currency: e.currency,
      identity: {
        legalName: e.traveller?.legalName, dateOfBirth: e.dateOfBirth, nationality: e.nationality,
        passportNumber: mask(p.number), passportExpiry: p.expiryDate, passportVerified: Boolean(p.verified),
        visas: (e.traveller?.visas || []).map((v) => ({ country: v.country, type: v.visaType, expiry: v.expiryDate })),
      },
      preferences: e.traveller?.preferences || {},
      emergencyContact: e.emergencyContact?.name ? { name: e.emergencyContact.name, relationship: e.emergencyContact.relationship } : null,
      account: user ? { status: user.status, mfaEnabled: user.mfaEnabled, lastLoginAt: user.lastLoginAt, role: user.role } : null,
    },
    activity: activity.map((a) => ({ id: a._id, actor: a.actorName, action: a.action, message: a.message, at: a.createdAt })),
  })
}))

router.patch('/:id/status', allow('bookings', 'write'), asyncHandler(async (req, res) => {
  const { status } = validate(z.object({ status: z.enum(['active', 'suspended', 'inactive']) }), req.body)
  const reason = requireReason(req.body)
  const e = await Employee.findById(oid(req.params.id))
  if (!e) throw new HttpError(404, 'Employee not found')
  const from = e.status
  if (from === status) throw new HttpError(409, `Employee is already ${status}`)
  e.status = status
  await e.save()
  // Suspended/inactive employees must not keep a working login.
  await User.updateOne({ employee: e._id }, { $set: { status: status === 'active' ? 'active' : 'disabled' } })
  await platformAudit(req, { action: 'traveller_status_changed', category: 'user', entityType: 'Employee', entity: e._id, entityName: fullName(e), reason, privileged: true, targetOrganization: e.organization, changes: [{ field: 'status', from, to: status }] })
  res.json({ ok: true, status })
}))

export default router

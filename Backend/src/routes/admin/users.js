import { Router } from 'express'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { ADMIN_MODULES, allow, PLATFORM_PERMISSIONS, PLATFORM_ROLE_META, platformAudit, requireReason } from '../../middleware/platform.js'
import { AuditLog } from '../../models/Operations.js'
import { Organization } from '../../models/Organization.js'
import { GovernanceReview } from '../../models/Platform.js'
import { Invitation, PLATFORM_ROLES, ROLES, User } from '../../models/User.js'
import { asyncHandler, HttpError, randomToken, sha256, validate } from '../../utils/http.js'
import { mail } from '../../utils/mailer.js'
import { eq, listPage, oid, textFilter } from './common.js'

const router = Router()

const CORPORATE_ROLE_META = {
  company_owner: { label: 'Company Owner', description: 'Owner of a corporate tenant' },
  corporate_admin: { label: 'Corporate Admin', description: 'Manage company setup, users and policy' },
  travel_manager: { label: 'Travel Manager', description: 'Manage bookings and travellers' },
  finance_manager: { label: 'Finance Manager (Corporate)', description: 'Invoices and budgets' },
  approver: { label: 'Approver', description: 'Approve travel requests' },
  employee: { label: 'Traveller / Employee', description: 'Book own travel' },
}

const userRow = (u) => ({ id: u._id, name: `${u.firstName} ${u.lastName}`, email: u.email, role: u.role, organisation: u.organization?.legalName || u.organization?.tradingName, organisationId: u.organization?._id, department: u.department, mfaEnabled: u.mfaEnabled, lastLoginAt: u.lastLoginAt, status: u.status })

router.get('/', allow('users'), asyncHandler(async (req, res) => {
  const q = req.query
  const f = { ...textFilter(q.q, ['firstName', 'lastName', 'email']), ...eq(q.role, 'role'), ...eq(q.status, 'status') }
  if (q.organization && q.organization !== 'all') f.organization = oid(q.organization)
  if (q.mfa === 'on') f.mfaEnabled = true
  if (q.mfa === 'off') f.mfaEnabled = false
  if (q.scope === 'platform') f.role = { $in: PLATFORM_ROLES }
  if (q.scope === 'corporate') f.role = { $nin: PLATFORM_ROLES }
  const page = await listPage(User, f, req, { sort: { lastLoginAt: -1 }, populate: { path: 'organization', select: 'legalName tradingName' }, map: userRow })
  const [active, pendingInvites, reviewsDue, byRole] = await Promise.all([
    User.countDocuments({ status: 'active' }),
    Invitation.countDocuments({ status: 'pending' }),
    GovernanceReview.countDocuments({ kind: 'access_review', status: { $in: ['not_started', 'in_progress'] } }),
    User.aggregate([{ $group: { _id: '$role', n: { $sum: 1 }, mfa: { $sum: { $cond: ['$mfaEnabled', 1, 0] } } } }]),
  ])
  res.json({ ...page, kpis: { active, roles: ROLES.length, pendingInvites, reviewsDue }, byRole })
}))

router.get('/roles', allow('users'), asyncHandler(async (_req, res) => {
  const counts = Object.fromEntries((await User.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }])).map((r) => [r._id, r.n]))
  const members = await User.find({ role: 'platform_super_admin' }).select('firstName lastName email status').limit(10).lean()
  res.json({
    modules: ADMIN_MODULES,
    roles: [
      ...PLATFORM_ROLES.map((r) => ({ key: r, scope: 'Global', platform: true, ...PLATFORM_ROLE_META[r], permissions: PLATFORM_PERMISSIONS[r], users: counts[r] || 0 })),
      ...Object.entries(CORPORATE_ROLE_META).map(([k, m]) => ({ key: k, scope: 'Own organisation', platform: false, mfa: 'recommended', ...m, permissions: {}, users: counts[k] || 0 })),
    ],
    superAdmins: members.map((m) => ({ id: m._id, name: `${m.firstName} ${m.lastName}`, email: m.email, status: m.status })),
  })
}))

router.get('/governance', allow('users'), asyncHandler(async (_req, res) => {
  const [reviews, roleChanges, history] = await Promise.all([
    GovernanceReview.find({ kind: 'access_review' }).sort({ dueAt: 1 }).limit(10).populate('organization', 'legalName').lean(),
    GovernanceReview.find({ kind: 'role_change' }).sort({ createdAt: -1 }).limit(10).lean(),
    AuditLog.find({ category: { $in: ['user_management', 'security'] } }).sort({ createdAt: -1 }).limit(10).lean(),
  ])
  res.json({ reviews, roleChanges, history: history.map((h) => ({ at: h.createdAt, actor: h.actorName, action: h.action, message: h.message, reason: h.reason, outcome: h.outcome })) })
}))

const inviteSchema = z.object({
  email: z.string().email().toLowerCase(), firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60),
  role: z.enum(ROLES), organization: z.string().optional(),
})

router.post('/invite', allow('users', 'write'), asyncHandler(async (req, res) => {
  const d = validate(inviteSchema, req.body)
  const platformRole = PLATFORM_ROLES.includes(d.role)
  if (d.role === 'platform_super_admin' && req.user.role !== 'platform_super_admin') throw new HttpError(403, 'Only a Super Admin can invite a Super Admin')
  const org = platformRole ? await Organization.findOne({ kind: 'platform' }) : await Organization.findById(oid(d.organization || '', 'organisation'))
  if (!org) throw new HttpError(422, 'Organisation not found')
  if (await User.exists({ email: d.email })) throw new HttpError(409, 'A user with this email already exists')
  const token = randomToken()
  const invite = await Invitation.create({ organization: org._id, email: d.email, firstName: d.firstName, lastName: d.lastName, role: d.role, invitedBy: req.user._id, invitedByName: `${req.user.firstName} ${req.user.lastName}`, invitedByEmail: req.user.email, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 7 * 86400000) })
  const url = `${env.frontendUrl}/activate?token=${token}`
  let delivered = false
  try {
    await mail.invitation({ to: d.email, inviteeName: d.firstName, organizationName: org.legalName, invitedBy: invite.invitedByName, role: d.role, url, expiresAt: invite.expiresAt })
    delivered = true
  } catch { delivered = false }
  invite.deliveryStatus = delivered ? 'delivered' : 'failed'
  await invite.save()
  await platformAudit(req, { action: 'user_invited', category: 'user_management', entityType: 'Invitation', entity: invite._id, entityName: d.email, targetOrganization: org._id, privileged: platformRole, message: `Role ${d.role}` })
  res.status(201).json({ invitation: { id: invite._id, email: d.email, role: d.role, delivered }, ...(env.exposeDevSecrets || (!delivered && env.shareLinksWhenEmailFails) ? { devInviteUrl: url } : {}) })
}))

const updateSchema = z.object({ role: z.enum(ROLES), status: z.enum(['active', 'locked', 'disabled']), mfaEnabled: z.boolean(), reason: z.string() }).partial()

router.patch('/:id', allow('users', 'write'), asyncHandler(async (req, res) => {
  const d = validate(updateSchema, req.body)
  const reason = requireReason(req.body)
  const user = await User.findById(oid(req.params.id))
  if (!user) throw new HttpError(404, 'User not found')
  if (String(user._id) === String(req.user._id) && (d.role || d.status)) throw new HttpError(422, 'You cannot change your own role or status')
  const touchesSuper = user.role === 'platform_super_admin' || d.role === 'platform_super_admin'
  if (touchesSuper && req.user.role !== 'platform_super_admin') throw new HttpError(403, 'Only a Super Admin can change Super Admin access')
  if (user.role === 'platform_super_admin' && (d.role && d.role !== 'platform_super_admin' || d.status && d.status !== 'active')) {
    const others = await User.countDocuments({ role: 'platform_super_admin', status: 'active', _id: { $ne: user._id } })
    if (!others) throw new HttpError(422, 'At least one active Super Admin must remain')
  }
  if (d.role && PLATFORM_ROLES.includes(d.role) !== PLATFORM_ROLES.includes(user.role)) throw new HttpError(422, 'Cannot move a user between platform and corporate roles')
  const changes = []
  for (const k of ['role', 'status', 'mfaEnabled']) if (d[k] !== undefined && user[k] !== d[k]) { changes.push({ field: k, from: user[k], to: d[k] }); user[k] = d[k] }
  if (d.status === 'active') { user.failedLoginAttempts = 0; user.lockUntil = undefined }
  await user.save()
  if (d.role) await GovernanceReview.create({ kind: 'role_change', title: `${user.email}`, entity: String(user._id), actor: `${req.user.firstName} ${req.user.lastName}`, reason, payload: { from: changes.find((c) => c.field === 'role')?.from, to: d.role }, status: 'approved', decidedBy: `${req.user.firstName} ${req.user.lastName}`, decidedAt: new Date() })
  await platformAudit(req, { action: 'user_updated', category: 'user_management', entityType: 'User', entity: user._id, entityName: user.email, changes, reason, privileged: Boolean(d.role), targetOrganization: user.organization })
  res.json({ user: user.toSafeJSON(), changes })
}))

router.post('/reviews', allow('users', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ organization: z.string().optional(), scope: z.string().max(80).default('All users'), dueAt: z.coerce.date() }), req.body)
  const review = await GovernanceReview.create({ kind: 'access_review', title: d.scope, organization: d.organization ? oid(d.organization) : undefined, actor: `${req.user.firstName} ${req.user.lastName}`, status: 'not_started', dueAt: d.dueAt })
  await platformAudit(req, { action: 'access_review_created', category: 'user_management', entityType: 'GovernanceReview', entity: review._id })
  res.status(201).json({ review })
}))

router.patch('/reviews/:id', allow('users', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ progress: z.number().min(0).max(100) }), req.body)
  const review = await GovernanceReview.findOneAndUpdate({ _id: oid(req.params.id), kind: 'access_review' }, { progress: d.progress, status: d.progress >= 100 ? 'completed' : 'in_progress', ...(d.progress >= 100 ? { decidedBy: `${req.user.firstName} ${req.user.lastName}`, decidedAt: new Date() } : {}) }, { new: true })
  if (!review) throw new HttpError(404, 'Review not found')
  res.json({ review })
}))

export default router

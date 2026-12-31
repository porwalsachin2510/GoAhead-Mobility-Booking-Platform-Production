import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { env } from '../config/env.js'
import { Invitation, User, ROLES } from '../models/User.js'
import { Organization } from '../models/Organization.js'
import mongoose from 'mongoose'
import { Employee, Department, Branch, CostCentre } from '../models/Structure.js'
import { AuditLog } from '../models/Operations.js'
import { requireAuth, requireRole, setSessionCookie, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, sha256, randomToken, randomCode, maskEmail, appLink, assertObjectId, escapeRegex, paginate } from '../utils/http.js'
import { mail } from '../utils/mailer.js'

const ROLE_LABELS = { company_owner: 'Company Owner', corporate_admin: 'Corporate Admin', travel_manager: 'Travel Manager', finance_admin: 'Finance Admin', approver: 'Approver', employee: 'Employee' }

async function sendInvitationEmail(req, invitation, token) {
  const org = await Organization.findById(invitation.organization).select('legalName')
  return mail.invitation({
    to: invitation.email,
    inviteeName: invitation.firstName,
    organizationName: org?.legalName || 'your organisation',
    invitedBy: invitation.invitedByName || 'Your administrator',
    role: ROLE_LABELS[invitation.role] || invitation.role,
    url: await appLink(req, `/activate?token=${token}`),
    expiresAt: invitation.expiresAt,
  })
}
import { passwordSchema } from '../utils/password.js'
import { audit } from '../utils/audit.js'

const router = Router()
const CODE_MINUTES = 10
const RESEND_SECONDS = 45
const MAX_CODE_ATTEMPTS = 5
const INVITE_DAYS = 7

router.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 80, standardHeaders: true, legacyHeaders: false }))

async function loadByToken(token) {
  const invitation = await Invitation.findOne({ tokenHash: sha256(token) })
  if (!invitation) throw new HttpError(404, 'This invitation link is invalid. Request a new invitation from your administrator.')
  if (invitation.status === 'revoked') throw new HttpError(410, 'This invitation has been revoked.')
  if (invitation.status === 'accepted') throw new HttpError(409, 'This invitation has already been used. Please sign in.')
  if (invitation.expiresAt < new Date()) {
    if (invitation.status !== 'expired') {
      invitation.status = 'expired'
      await invitation.save()
    }
    throw new HttpError(410, 'This invitation has expired. Request a new invitation.')
  }
  return invitation
}

async function invitationView(invitation) {
  const org = await Organization.findById(invitation.organization).select('legalName slug domain.name')
  return {
    maskedEmail: maskEmail(invitation.email),
    role: invitation.role,
    status: invitation.status,
    organization: { name: org?.legalName, portal: `${org?.slug}.goahead.com` },
    invitedBy: { name: invitation.invitedByName, email: invitation.invitedByEmail },
    expiresAt: invitation.expiresAt,
    emailVerified: Boolean(invitation.emailVerifiedAt),
    codeSentAt: invitation.codeSentAt,
    resendAvailableAt: invitation.codeSentAt ? new Date(invitation.codeSentAt.getTime() + RESEND_SECONDS * 1000) : null,
  }
}

router.get(
  '/token/:token',
  asyncHandler(async (req, res) => {
    const invitation = await loadByToken(req.params.token)
    res.json(await invitationView(invitation))
  }),
)

router.post(
  '/token/:token/send-code',
  asyncHandler(async (req, res) => {
    const invitation = await loadByToken(req.params.token)
    if (invitation.codeSentAt && Date.now() - invitation.codeSentAt.getTime() < RESEND_SECONDS * 1000) {
      const wait = Math.ceil((RESEND_SECONDS * 1000 - (Date.now() - invitation.codeSentAt.getTime())) / 1000)
      throw new HttpError(429, `Please wait ${wait}s before requesting a new code.`)
    }
    const code = randomCode()
    invitation.codeHash = sha256(code)
    invitation.codeExpiresAt = new Date(Date.now() + CODE_MINUTES * 60000)
    invitation.codeSentAt = new Date()
    invitation.codeAttempts = 0
    await invitation.save()
    const view = await invitationView(invitation)
    const delivery = await mail.verificationCode({ to: invitation.email, code, organizationName: view.organization.name })
    const body = { ok: true, ...view, codeExpiresAt: invitation.codeExpiresAt, emailSent: delivery.sent }
    if (env.exposeDevSecrets || (!delivery.sent && env.shareLinksWhenEmailFails)) body.devCode = code
    res.json(body)
  }),
)

router.post(
  '/token/:token/verify',
  asyncHandler(async (req, res) => {
    const { code } = validate(z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') }), req.body)
    const invitation = await loadByToken(req.params.token)
    if (!invitation.codeHash || !invitation.codeExpiresAt || invitation.codeExpiresAt < new Date()) {
      throw new HttpError(410, 'The code has expired. Request a new code.')
    }
    if (invitation.codeAttempts >= MAX_CODE_ATTEMPTS) {
      throw new HttpError(429, 'Too many incorrect attempts. Request a new code.')
    }
    if (sha256(code) !== invitation.codeHash) {
      invitation.codeAttempts += 1
      await invitation.save()
      const left = MAX_CODE_ATTEMPTS - invitation.codeAttempts
      throw new HttpError(400, left > 0 ? `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many incorrect attempts. Request a new code.')
    }
    invitation.status = 'email_verified'
    invitation.emailVerifiedAt = new Date()
    invitation.codeHash = undefined
    await invitation.save()
    const ticket = jwt.sign({ inv: String(invitation._id), purpose: 'activation' }, env.jwtSecret, { expiresIn: '30m' })
    res.json({ ok: true, ticket, ...(await invitationView(invitation)) })
  }),
)

const acceptSchema = z
  .object({
    ticket: z.string().min(10),
    firstName: z.string().trim().min(1, 'First name is required').max(60),
    lastName: z.string().trim().min(1, 'Last name is required').max(60),
    phoneCountryCode: z.string().regex(/^\+\d{1,4}$/).default('+91'),
    phone: z.string().trim().regex(/^\d{6,14}$/, 'Enter a valid mobile number'),
    password: passwordSchema,
    confirmPassword: z.string(),
    acceptTerms: z.literal(true, { message: 'You must accept the Terms of Use and Privacy Notice' }),
    marketingOptIn: z.boolean().optional().default(false),
  })
  .refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] })

router.post(
  '/token/:token/accept',
  asyncHandler(async (req, res) => {
    const data = validate(acceptSchema, req.body)
    const invitation = await loadByToken(req.params.token)
    let ticket
    try {
      ticket = jwt.verify(data.ticket, env.jwtSecret)
    } catch {
      throw new HttpError(401, 'Your verification has expired. Verify your email again.')
    }
    if (ticket.purpose !== 'activation' || ticket.inv !== String(invitation._id) || invitation.status !== 'email_verified') {
      throw new HttpError(401, 'Please verify your email before setting up your account.')
    }
    if (await User.exists({ email: invitation.email })) throw new HttpError(409, 'An account already exists for this email. Please sign in.')

    let employee = await Employee.findOne({ organization: invitation.organization, email: invitation.email })
    if (!employee) {
      employee = await Employee.create({
        organization: invitation.organization,
        firstName: data.firstName,
        lastName: data.lastName,
        email: invitation.email,
        phone: data.phone,
        phoneCountryCode: data.phoneCountryCode,
        designation: invitation.role === 'company_owner' ? 'Company Owner' : undefined,
        grade: invitation.role === 'company_owner' ? 'executive' : 'staff',
        joinedAt: new Date(),
      })
    }

    const user = await User.create({
      organization: invitation.organization,
      employee: employee._id,
      email: invitation.email,
      passwordHash: await bcrypt.hash(data.password, 12),
      firstName: data.firstName,
      lastName: data.lastName,
      phone: data.phone,
      phoneCountryCode: data.phoneCountryCode,
      role: invitation.role,
      termsAcceptedAt: new Date(),
      marketingOptIn: data.marketingOptIn,
      lastLoginAt: new Date(),
    })
    invitation.status = 'accepted'
    invitation.acceptedAt = new Date()
    await invitation.save()

    if (invitation.role === 'company_owner') {
      await Organization.updateOne(
        { _id: invitation.organization },
        { $set: { 'owner.fullName': `${data.firstName} ${data.lastName}`, 'owner.email': invitation.email } },
      )
    }

    await AuditLog.create({ organization: user.organization, actor: user._id, actorName: user.fullName, action: 'user.activated', entityType: 'user', entity: user._id, message: `${user.fullName} activated their account`, ip: req.ip })
    setSessionCookie(res, user, false)
    const org = await Organization.findById(user.organization).select('onboarding.status')
    res.json({ ok: true, user: user.toSafeJSON(), needsOnboarding: user.role === 'company_owner' && org?.onboarding?.status === 'draft' })
  }),
)

router.post(
  '/resend',
  asyncHandler(async (req, res) => {
    const { email } = validate(z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email address') }), req.body)
    const response = { ok: true, message: 'If an invitation exists for this email, a new invitation link has been sent.' }
    const invitation = await Invitation.findOne({ email, status: { $in: ['pending', 'email_verified', 'expired'] } }).sort({ createdAt: -1 })
    if (invitation && !(await User.exists({ email }))) {
      const token = randomToken()
      invitation.tokenHash = sha256(token)
      invitation.status = 'pending'
      invitation.expiresAt = new Date(Date.now() + INVITE_DAYS * 86400000)
      invitation.codeHash = undefined
      invitation.codeSentAt = undefined
      invitation.emailVerifiedAt = undefined
      await invitation.save()
      await sendInvitationEmail(req, invitation, token)
      if (env.exposeDevSecrets) response.devActivationUrl = `/activate?token=${token}`
    }
    res.json(response)
  }),
)

const optRef = z
  .union([z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference'), z.literal(''), z.null()])
  .optional()
  .transform((v) => v || undefined)

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  fullName: z.string().trim().max(120).optional(),
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  role: z.enum(ROLES.filter((r) => r !== 'company_owner')).default('employee'),
  designation: z.string().trim().max(80).optional(),
  department: optRef,
  branch: optRef,
  costCentre: optRef,
  manager: optRef,
  message: z.string().trim().max(250).optional(),
  expiryDays: z.coerce.number().int().refine((n) => [3, 7, 14, 30].includes(n), 'Choose a valid expiry').default(INVITE_DAYS),
})

const ACTIVE_STATES = ['pending', 'email_verified']
const adminOnly = [requireAuth, requireRole(...ADMIN_ROLES)]

function splitName(data) {
  if (data.firstName || !data.fullName) return { firstName: data.firstName, lastName: data.lastName }
  const [first, ...rest] = data.fullName.split(/\s+/)
  return { firstName: first, lastName: rest.join(' ') }
}

async function recordDelivery(invitation, delivery, event = 'Email Sent') {
  const ok = delivery.sent
  invitation.deliveryStatus = ok ? 'delivered' : delivery.error ? 'failed' : 'queued'
  invitation.deliveryEvents.push({
    event,
    status: ok ? 'success' : delivery.error ? 'failed' : 'skipped',
    provider: env.mail.host ? 'SMTP' : 'Not configured',
    reason: ok ? '' : delivery.error || 'Email transport not configured',
    retryCount: invitation.deliveryEvents.filter((e) => e.event === event).length,
    providerRef: ok ? `GA-${randomCode()}` : '',
  })
  await invitation.save()
}

async function issueInvitation(req, data, org, source = 'single') {
  if (org.domain?.name && !data.email.endsWith(`@${org.domain.name}`)) {
    throw new HttpError(422, `Invitations must use your corporate domain @${org.domain.name}`, { email: `Use an @${org.domain.name} address` })
  }
  if (await User.exists({ email: data.email })) throw new HttpError(409, 'A user with this email already exists', { email: 'Already registered' })
  for (const [key, Model] of [['department', Department], ['branch', Branch], ['costCentre', CostCentre], ['manager', Employee]]) {
    if (data[key] && !(await Model.exists({ _id: data[key], organization: req.orgId }))) throw new HttpError(422, `Selected ${key} was not found`, { [key]: 'Not found' })
  }
  const { firstName, lastName } = splitName(data)
  await Invitation.updateMany({ organization: req.orgId, email: data.email, status: { $in: ACTIVE_STATES } }, { $set: { status: 'revoked', revokedAt: new Date() } })

  let employee = await Employee.findOne({ organization: req.orgId, email: data.email })
  if (!employee && firstName) {
    const last = await Employee.find({ organization: req.orgId, employeeCode: /^EMP-\d+$/ }).sort({ employeeCode: -1 }).limit(1).select('employeeCode').lean()
    employee = await Employee.create({
      organization: req.orgId,
      employeeCode: `EMP-${String(last[0] ? Number(last[0].employeeCode.split('-')[1]) + 1 : 1001).padStart(4, '0')}`,
      firstName,
      lastName: lastName || '-',
      email: data.email,
      designation: data.designation,
      role: data.role,
      department: data.department,
      branch: data.branch,
      costCentre: data.costCentre,
      manager: data.manager,
      status: 'invited',
    })
  }

  const token = randomToken()
  const invitation = await Invitation.create({
    organization: req.orgId,
    email: data.email,
    firstName,
    lastName,
    role: data.role,
    designation: data.designation,
    department: data.department,
    branch: data.branch,
    costCentre: data.costCentre,
    manager: data.manager,
    employee: employee?._id,
    message: data.message,
    source,
    invitedBy: req.user._id,
    invitedByName: req.user.fullName,
    invitedByEmail: req.user.email,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + (data.expiryDays || INVITE_DAYS) * 86400000),
  })
  await audit(req, { action: 'invitation.created', entityType: 'invitation', entity: invitation._id, entityName: data.email, message: `Invitation sent to ${data.email}`, meta: { role: data.role } })
  const delivery = await sendInvitationEmail(req, invitation, token)
  await recordDelivery(invitation, delivery)
  return { invitation, token, delivery }
}

function effectiveStatus(inv) {
  if (ACTIVE_STATES.includes(inv.status) && inv.expiresAt < new Date()) return 'expired'
  return inv.status
}

function listFilter(req) {
  const q = req.query
  const filter = { organization: req.orgId }
  if (q.search) {
    const rx = new RegExp(escapeRegex(String(q.search).slice(0, 80)), 'i')
    filter.$or = [{ email: rx }, { firstName: rx }, { lastName: rx }]
  }
  if (q.role && ROLES.includes(q.role)) filter.role = q.role
  for (const key of ['department', 'branch']) if (q[key] && mongoose.isValidObjectId(q[key])) filter[key] = q[key]
  if (q.from || q.to) {
    filter.createdAt = {}
    if (q.from) filter.createdAt.$gte = new Date(q.from)
    if (q.to) filter.createdAt.$lte = new Date(new Date(q.to).getTime() + 86400000)
  }
  const now = new Date()
  if (q.status === 'pending') Object.assign(filter, { status: { $in: ACTIVE_STATES }, expiresAt: { $gt: now } })
  else if (q.status === 'expired') filter.$and = [{ $or: [{ status: 'expired' }, { status: { $in: ACTIVE_STATES }, expiresAt: { $lte: now } }] }]
  else if (q.status === 'failed') filter.deliveryStatus = 'failed'
  else if (['accepted', 'revoked'].includes(q.status)) filter.status = q.status
  return filter
}

function rowView(inv) {
  return {
    _id: inv._id,
    name: [inv.firstName, inv.lastName].filter(Boolean).join(' ') || inv.email.split('@')[0],
    email: inv.email,
    role: inv.role,
    designation: inv.designation,
    department: inv.department ? { _id: inv.department._id, name: inv.department.name } : null,
    branch: inv.branch ? { _id: inv.branch._id, name: inv.branch.name } : null,
    invitedBy: inv.invitedByName,
    sentOn: inv.createdAt,
    expiresAt: inv.expiresAt,
    status: effectiveStatus(inv),
    deliveryStatus: inv.deliveryStatus,
    source: inv.source,
  }
}

router.get(
  '/admin/stats',
  ...adminOnly,
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const now = new Date()
    const [total, pending, accepted, expired, failed] = await Promise.all([
      Invitation.countDocuments({ organization: org }),
      Invitation.countDocuments({ organization: org, status: { $in: ACTIVE_STATES }, expiresAt: { $gt: now } }),
      Invitation.countDocuments({ organization: org, status: 'accepted' }),
      Invitation.countDocuments({ organization: org, $or: [{ status: 'expired' }, { status: { $in: ACTIVE_STATES }, expiresAt: { $lte: now } }] }),
      Invitation.countDocuments({ organization: org, deliveryStatus: 'failed' }),
    ])
    const pct = (n) => (total ? Math.round((n / total) * 1000) / 10 : 0)
    const days = Math.min(30, Math.max(7, Number(req.query.days) || 7))
    const since = new Date(now.getTime() - (days - 1) * 86400000)
    since.setHours(0, 0, 0, 0)
    const recent = await Invitation.find({ organization: org, createdAt: { $gte: since } }).select('createdAt status acceptedAt expiresAt deliveryStatus').lean()
    const series = Array.from({ length: days }, (_, i) => {
      const d = new Date(since.getTime() + i * 86400000)
      const key = d.toISOString().slice(0, 10)
      const sameDay = (x) => x && new Date(x).toISOString().slice(0, 10) === key
      return {
        date: key,
        sent: recent.filter((r) => sameDay(r.createdAt)).length,
        accepted: recent.filter((r) => sameDay(r.acceptedAt)).length,
        expired: recent.filter((r) => r.status !== 'accepted' && sameDay(r.expiresAt) && new Date(r.expiresAt) <= now).length,
        failed: recent.filter((r) => sameDay(r.createdAt) && r.deliveryStatus === 'failed').length,
      }
    })
    res.json({ total, pending, accepted, expired, failed, percent: { pending: pct(pending), accepted: pct(accepted), expired: pct(expired), failed: pct(failed) }, series })
  }),
)

router.get(
  '/',
  ...adminOnly,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate(req.query)
    const filter = listFilter(req)
    const [items, total] = await Promise.all([
      Invitation.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('department', 'name').populate('branch', 'name').select('-tokenHash -codeHash').lean(),
      Invitation.countDocuments(filter),
    ])
    res.json({ items: items.map(rowView), total, page, limit })
  }),
)

router.get(
  '/export',
  ...adminOnly,
  asyncHandler(async (req, res) => {
    const items = await Invitation.find(listFilter(req)).sort({ createdAt: -1 }).limit(5000).populate('department', 'name').populate('branch', 'name').lean()
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`
    const lines = items.map(rowView).map((r) => [r.name, r.email, r.department?.name, r.role, r.invitedBy, r.sentOn?.toISOString?.() || r.sentOn, r.expiresAt?.toISOString?.() || r.expiresAt, r.deliveryStatus, r.status].map(esc).join(','))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="invitations.csv"')
    res.send([['Name', 'Email', 'Department', 'Role', 'Invited By', 'Sent On', 'Expires On', 'Delivery', 'Status'].join(','), ...lines].join('\n'))
  }),
)

router.get(
  '/:id/detail',
  ...adminOnly,
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const inv = await Invitation.findOne({ _id: req.params.id, organization: req.orgId }).populate('department', 'name').populate('branch', 'name city').populate('costCentre', 'code name').select('-tokenHash -codeHash').lean()
    if (!inv) throw new HttpError(404, 'Invitation not found')
    const [user, logs] = await Promise.all([
      User.findOne({ organization: req.orgId, email: inv.email }).select('status lastLoginAt createdAt').lean(),
      AuditLog.find({ organization: req.orgId, entity: inv._id }).sort({ createdAt: -1 }).limit(20).lean(),
    ])
    const status = effectiveStatus(inv)
    res.json({
      ...rowView(inv),
      costCentre: inv.costCentre,
      message: inv.message,
      emailVerifiedAt: inv.emailVerifiedAt,
      acceptedAt: inv.acceptedAt,
      revokedAt: inv.revokedAt,
      deliveryEvents: inv.deliveryEvents || [],
      accountStatus: user ? user.status : status === 'accepted' ? 'active' : 'pending',
      lifecycle: [
        { key: 'invited', label: 'Invited', at: inv.createdAt, done: true },
        { key: 'verified', label: 'Email Verified', at: inv.emailVerifiedAt, done: Boolean(inv.emailVerifiedAt) },
        { key: 'activated', label: 'Activated', at: inv.acceptedAt, done: Boolean(inv.acceptedAt) },
        { key: 'active', label: 'Active', at: user?.lastLoginAt, done: user?.status === 'active' },
      ],
      audit: logs,
    })
  }),
)

router.post(
  '/:id/resend',
  ...adminOnly,
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const invitation = await Invitation.findOne({ _id: req.params.id, organization: req.orgId })
    if (!invitation) throw new HttpError(404, 'Invitation not found')
    if (['accepted', 'revoked'].includes(invitation.status)) throw new HttpError(409, `This invitation was ${invitation.status} and cannot be resent`)
    if (await User.exists({ email: invitation.email })) throw new HttpError(409, 'This user has already activated their account')
    const token = randomToken()
    invitation.tokenHash = sha256(token)
    invitation.status = 'pending'
    invitation.expiresAt = new Date(Date.now() + INVITE_DAYS * 86400000)
    invitation.codeHash = undefined
    invitation.codeSentAt = undefined
    invitation.emailVerifiedAt = undefined
    await invitation.save()
    const delivery = await sendInvitationEmail(req, invitation, token)
    await recordDelivery(invitation, delivery, 'Email Resent')
    await audit(req, { action: 'invitation.resent', entityType: 'invitation', entity: invitation._id, entityName: invitation.email, message: `Invitation resent to ${invitation.email}` })
    const body = { ok: true, emailSent: delivery.sent, expiresAt: invitation.expiresAt }
    if (env.exposeDevSecrets || (!delivery.sent && env.shareLinksWhenEmailFails)) body.devActivationUrl = `/activate?token=${token}`
    res.json(body)
  }),
)

router.post(
  '/:id/revoke',
  ...adminOnly,
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const invitation = await Invitation.findOne({ _id: req.params.id, organization: req.orgId })
    if (!invitation) throw new HttpError(404, 'Invitation not found')
    if (invitation.status === 'accepted') throw new HttpError(409, 'Accepted invitations cannot be revoked. Deactivate the employee instead.')
    invitation.status = 'revoked'
    invitation.revokedAt = new Date()
    invitation.tokenHash = sha256(randomToken())
    await invitation.save()
    await Employee.updateOne({ organization: req.orgId, email: invitation.email, status: 'invited' }, { $set: { status: 'inactive' } })
    await audit(req, { action: 'invitation.revoked', entityType: 'invitation', entity: invitation._id, entityName: invitation.email, message: `Invitation revoked for ${invitation.email}` })
    res.json({ ok: true })
  }),
)

const bulkRowSchema = z.object({
  fullName: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().toLowerCase().email('Invalid email format'),
  department: z.string().trim().max(80).optional(),
  role: z.string().trim().max(40).optional(),
})

async function analyseBulk(req, rows) {
  const [departments, existingUsers, pendingInvites] = await Promise.all([
    Department.find({ organization: req.orgId }).select('name').lean(),
    User.find({ email: { $in: rows.map((r) => String(r.email || '').toLowerCase()) } }).select('email').lean(),
    Invitation.find({ organization: req.orgId, status: { $in: ACTIVE_STATES }, expiresAt: { $gt: new Date() } }).select('email').lean(),
  ])
  const taken = new Set([...existingUsers.map((u) => u.email), ...pendingInvites.map((i) => i.email)])
  const seen = new Set()
  const roleMap = Object.fromEntries(ROLES.map((r) => [r.replace(/_/g, ' '), r]))
  return rows.slice(0, 500).map((raw, i) => {
    const parsed = bulkRowSchema.safeParse(raw)
    if (!parsed.success) return { row: i + 1, ...raw, status: 'invalid', error: parsed.error.issues[0].message }
    const r = parsed.data
    if (seen.has(r.email) || taken.has(r.email)) return { row: i + 1, ...r, status: 'duplicate', error: taken.has(r.email) ? 'Already invited or registered' : 'Duplicate in file' }
    seen.add(r.email)
    const role = roleMap[String(r.role || 'employee').toLowerCase()] || (ROLES.includes(r.role) ? r.role : 'employee')
    if (role === 'company_owner') return { row: i + 1, ...r, status: 'invalid', error: 'Company Owner cannot be invited' }
    const dept = departments.find((d) => d.name.toLowerCase() === String(r.department || '').toLowerCase())
    return { row: i + 1, ...r, role, departmentId: dept?._id, status: 'valid' }
  })
}

router.post(
  '/bulk/preview',
  ...adminOnly,
  asyncHandler(async (req, res) => {
    const { rows } = validate(z.object({ rows: z.array(z.record(z.string(), z.any())).min(1, 'The file has no rows').max(500, 'Up to 500 rows per import') }), req.body)
    const analysed = await analyseBulk(req, rows)
    res.json({
      total: analysed.length,
      valid: analysed.filter((r) => r.status === 'valid').length,
      duplicates: analysed.filter((r) => r.status === 'duplicate').length,
      invalid: analysed.filter((r) => r.status === 'invalid').length,
      rows: analysed,
    })
  }),
)

router.post(
  '/bulk',
  ...adminOnly,
  asyncHandler(async (req, res) => {
    const { rows } = validate(z.object({ rows: z.array(z.record(z.string(), z.any())).min(1).max(500) }), req.body)
    const analysed = await analyseBulk(req, rows)
    const org = await Organization.findById(req.orgId)
    const results = { sent: 0, failed: [] }
    for (const r of analysed.filter((x) => x.status === 'valid')) {
      try {
        await issueInvitation(req, { email: r.email, fullName: r.fullName, role: r.role, department: r.departmentId ? String(r.departmentId) : undefined, expiryDays: INVITE_DAYS }, org, 'bulk_csv')
        results.sent += 1
      } catch (err) {
        results.failed.push({ email: r.email, error: err.message })
      }
    }
    await audit(req, { action: 'invitation.bulk_imported', entityType: 'invitation', message: `Bulk import sent ${results.sent} invitations` })
    res.json({ ok: true, ...results, skipped: analysed.length - results.sent - results.failed.length })
  }),
)

router.post(
  '/',
  ...adminOnly,
  asyncHandler(async (req, res) => {
    const data = validate(createSchema, req.body)
    const org = await Organization.findById(req.orgId)
    const { invitation, token, delivery } = await issueInvitation(req, data, org)
    const body = { ok: true, id: invitation._id, email: invitation.email, expiresAt: invitation.expiresAt, emailSent: delivery.sent }
    if (env.exposeDevSecrets || (!delivery.sent && env.shareLinksWhenEmailFails)) body.devActivationUrl = `/activate?token=${token}`
    res.status(201).json(body)
  }),
)

export default router

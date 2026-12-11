import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { env } from '../config/env.js'
import { Invitation, User, ROLES } from '../models/User.js'
import { Organization } from '../models/Organization.js'
import { Employee } from '../models/Structure.js'
import { AuditLog } from '../models/Operations.js'
import { requireAuth, requireRole, setSessionCookie, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, sha256, randomToken, randomCode, maskEmail, appLink } from '../utils/http.js'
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
    if (env.exposeDevSecrets) body.devCode = code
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

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  role: z.enum(ROLES.filter((r) => r !== 'company_owner')).default('employee'),
})

router.get(
  '/',
  requireAuth,
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const items = await Invitation.find({ organization: req.orgId }).sort({ createdAt: -1 }).limit(100).select('-tokenHash -codeHash')
    res.json({ items })
  }),
)

router.post(
  '/',
  requireAuth,
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const data = validate(createSchema, req.body)
    const org = await Organization.findById(req.orgId)
    if (org.domain?.name && !data.email.endsWith(`@${org.domain.name}`)) {
      throw new HttpError(422, `Invitations must use your corporate domain @${org.domain.name}`, { email: `Use an @${org.domain.name} address` })
    }
    if (await User.exists({ email: data.email })) throw new HttpError(409, 'A user with this email already exists', { email: 'Already registered' })
    await Invitation.updateMany({ organization: req.orgId, email: data.email, status: { $in: ['pending', 'email_verified'] } }, { $set: { status: 'revoked' } })
    const token = randomToken()
    const invitation = await Invitation.create({
      organization: req.orgId,
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
      role: data.role,
      invitedBy: req.user._id,
      invitedByName: req.user.fullName,
      invitedByEmail: req.user.email,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86400000),
    })
    await audit(req, { action: 'invitation.created', entityType: 'user', entity: invitation._id, entityName: data.email, message: `Invitation sent to ${data.email}` })
    const delivery = await sendInvitationEmail(req, invitation, token)
    const body = { ok: true, id: invitation._id, email: invitation.email, expiresAt: invitation.expiresAt, emailSent: delivery.sent }
    if (env.exposeDevSecrets) body.devActivationUrl = `/activate?token=${token}`
    res.status(201).json(body)
  }),
)

export default router

import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { env } from '../config/env.js'
import { User, PasswordReset } from '../models/User.js'
import { Organization } from '../models/Organization.js'
import { AuditLog } from '../models/Operations.js'
import { requireAuth, setSessionCookie, clearSessionCookie } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, sha256, randomToken, maskEmail, appLink } from '../utils/http.js'
import { mail } from '../utils/mailer.js'
import { passwordSchema } from '../utils/password.js'

const router = Router()
const MAX_ATTEMPTS = 5
const LOCK_MINUTES = 15
const RESET_MINUTES = 30

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false })
router.use(['/login', '/forgot-password', '/reset-password'], authLimiter)

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid corporate email address'),
  password: z.string().min(1, 'Enter your password').max(200),
  remember: z.boolean().optional().default(false),
})

async function sessionPayload(user) {
  const org = await Organization.findById(user.organization).select('legalName tradingName onboarding.status status domain.name')
  return {
    user: user.toSafeJSON(),
    organization: org
      ? { id: org._id, legalName: org.legalName, tradingName: org.tradingName, onboardingStatus: org.onboarding.status, status: org.status, domain: org.domain?.name }
      : null,
  }
}

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password, remember } = validate(loginSchema, req.body)
    const genericError = new HttpError(401, 'Incorrect email or password')
    const user = await User.findOne({ email }).select('+passwordHash')
    if (!user) {
      await bcrypt.compare(password, '$2a$12$C6UzMDM.H6dfI/f/IKcEeO5vY1Q7qGZ6nH9v0b8m3e8m0hAqk1H2W')
      throw genericError
    }
    if (user.lockUntil && user.lockUntil > new Date()) {
      const minutes = Math.ceil((user.lockUntil - Date.now()) / 60000)
      throw new HttpError(423, `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'} or reset your password.`)
    }
    if (user.status !== 'active') throw new HttpError(403, 'This account is disabled. Contact your administrator.')

    const ok = await bcrypt.compare(password, user.passwordHash)
    if (!ok) {
      user.failedLoginAttempts += 1
      if (user.failedLoginAttempts >= MAX_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60000)
        user.failedLoginAttempts = 0
      }
      await user.save()
      await AuditLog.create({ organization: user.organization, actor: user._id, actorName: user.fullName, action: 'auth.login_failed', entityType: 'user', entity: user._id, message: 'Failed sign-in attempt', ip: req.ip })
      throw genericError
    }

    user.failedLoginAttempts = 0
    user.lockUntil = undefined
    user.lastLoginAt = new Date()
    await user.save()
    await AuditLog.create({ organization: user.organization, actor: user._id, actorName: user.fullName, action: 'auth.login', entityType: 'user', entity: user._id, message: 'Signed in', ip: req.ip })
    setSessionCookie(res, user, remember)
    res.json(await sessionPayload(user))
  }),
)

router.post('/logout', (req, res) => {
  clearSessionCookie(res)
  res.json({ ok: true })
})

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await sessionPayload(req.user))
  }),
)

router.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const { email } = validate(z.object({ email: z.string().trim().toLowerCase().email('Enter a valid corporate email address') }), req.body)
    const response = {
      ok: true,
      maskedEmail: maskEmail(email),
      expiresInMinutes: RESET_MINUTES,
      message: 'If the email is registered, you will receive a reset link shortly.',
    }
    const user = await User.findOne({ email, status: { $ne: 'disabled' } })
    if (user) {
      const recent = await PasswordReset.findOne({ user: user._id, usedAt: null, createdAt: { $gt: new Date(Date.now() - 45_000) } })
      if (!recent) {
        await PasswordReset.updateMany({ user: user._id, usedAt: null }, { $set: { usedAt: new Date() } })
        const token = randomToken()
        await PasswordReset.create({ user: user._id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_MINUTES * 60000), requestIp: req.ip })
        await AuditLog.create({ organization: user.organization, actor: user._id, actorName: user.fullName, action: 'auth.reset_requested', entityType: 'user', entity: user._id, message: 'Password reset requested', ip: req.ip })
        await mail.passwordReset({ to: user.email, url: await appLink(req, `/reset-password?token=${token}`) })
        if (env.exposeDevSecrets) response.devResetUrl = `/reset-password?token=${token}`
      }
    }
    res.json(response)
  }),
)

router.get(
  '/reset-password/:token',
  asyncHandler(async (req, res) => {
    const record = await PasswordReset.findOne({ tokenHash: sha256(req.params.token) })
    const valid = record && !record.usedAt && record.expiresAt > new Date()
    res.json({ valid: Boolean(valid), expiresAt: valid ? record.expiresAt : null })
  }),
)

router.post(
  '/reset-password',
  asyncHandler(async (req, res) => {
    const data = validate(
      z
        .object({ token: z.string().min(10), password: passwordSchema, confirmPassword: z.string() })
        .refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] }),
      req.body,
    )
    const record = await PasswordReset.findOne({ tokenHash: sha256(data.token) })
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new HttpError(410, 'This reset link is either expired or invalid.')
    }
    const user = await User.findById(record.user)
    if (!user) throw new HttpError(410, 'This reset link is either expired or invalid.')
    record.usedAt = new Date()
    await record.save()
    user.passwordHash = await bcrypt.hash(data.password, 12)
    user.passwordChangedAt = new Date()
    user.failedLoginAttempts = 0
    user.lockUntil = undefined
    if (user.status === 'locked') user.status = 'active'
    await user.save()
    await AuditLog.create({ organization: user.organization, actor: user._id, actorName: user.fullName, action: 'auth.password_reset', entityType: 'user', entity: user._id, message: 'Password reset completed', ip: req.ip })
    clearSessionCookie(res)
    mail.passwordChanged({ to: user.email })
    res.json({ ok: true })
  }),
)

export default router

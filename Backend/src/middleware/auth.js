import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { User } from '../models/User.js'
import { HttpError } from '../utils/http.js'

export const SESSION_COOKIE = 'ga_session'

const cookieBase = {
  httpOnly: true,
  // The preview runs inside a cross-site iframe, so the cookie must be SameSite=None + Secure.
  secure: true,
  sameSite: 'none',
  partitioned: true,
  path: '/',
}

export function setSessionCookie(res, user, remember) {
  const maxAge = remember ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000
  const token = jwt.sign({ sub: String(user._id), org: String(user.organization), role: user.role }, env.jwtSecret, {
    expiresIn: Math.floor(maxAge / 1000),
  })
  res.cookie(SESSION_COOKIE, token, { ...cookieBase, maxAge })
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, cookieBase)
}

export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[SESSION_COOKIE]
    if (!token) throw new HttpError(401, 'Please sign in to continue')
    let payload
    try {
      payload = jwt.verify(token, env.jwtSecret)
    } catch {
      throw new HttpError(401, 'Your session has expired. Please sign in again')
    }
    const user = await User.findById(payload.sub)
    if (!user || user.status !== 'active') throw new HttpError(401, 'Account is not active')
    if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
      throw new HttpError(401, 'Password was changed. Please sign in again')
    }
    req.user = user
    req.orgId = user.organization
    next()
  } catch (err) {
    next(err)
  }
}

export const ADMIN_ROLES = ['company_owner', 'corporate_admin']

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new HttpError(403, 'You do not have permission to perform this action'))
    }
    next()
  }
}

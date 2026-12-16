import crypto from 'node:crypto'
import mongoose from 'mongoose'

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message)
    this.status = status
    this.details = details
  }
}

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export function validate(schema, data) {
  const result = schema.safeParse(data)
  if (!result.success) {
    const fields = {}
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || 'form'
      if (!fields[key]) fields[key] = issue.message
    }
    throw new HttpError(422, 'Please correct the highlighted fields', fields)
  }
  return result.data
}

export const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex')
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex')
export const randomCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')

export function isObjectId(value) {
  return typeof value === 'string' && mongoose.isValidObjectId(value)
}

export function assertObjectId(value, label = 'id') {
  if (!isObjectId(value)) throw new HttpError(400, `Invalid ${label}`)
  return value
}

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function maskEmail(email) {
  const [local, domain] = String(email).split('@')
  if (!domain) return email
  if (local.length <= 3) return `${local[0]}***@${domain}`
  return `${local.slice(0, 2)}***${local.slice(-3)}@${domain}`
}

export function pickDefined(obj, keys) {
  const out = {}
  for (const key of keys) if (obj[key] !== undefined) out[key] = obj[key]
  return out
}

// Links sent by email or to Stripe must point at a trusted frontend, so the request Origin is only
// used when it is in the configured allowlist (CLIENT_ORIGIN, comma separated, plus APP_URL).
export async function appLink(req, pathAndQuery) {
  const { env } = await import('../config/env.js')
  const allowed = [...env.clientOrigin.split(','), env.appUrl].map((o) => o.trim().replace(/\/$/, '')).filter(Boolean)
  const origin = String(req.get('origin') || '').replace(/\/$/, '')
  const base = allowed.includes(origin) ? origin : env.appUrl.replace(/\/$/, '')
  return `${base}${pathAndQuery}`
}

export function paginate(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1)
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 10))
  return { page, limit, skip: (page - 1) * limit }
}

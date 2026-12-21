import crypto from 'node:crypto'
import { isPlatformRole } from '../models/User.js'
import { AuditLog } from '../models/Operations.js'
import { HttpError } from '../utils/http.js'
import { actorName } from '../utils/audit.js'

export const ADMIN_MODULES = [
  'overview', 'organisations', 'users', 'bookings', 'policies', 'operations', 'finance',
  'suppliers', 'integrations', 'support', 'notifications', 'reports', 'audit', 'settings', 'monitoring',
]

const ALL = Object.fromEntries(ADMIN_MODULES.map((m) => [m, 'write']))
const read = (mods) => Object.fromEntries(mods.map((m) => [m, 'read']))

// Least-privilege matrix. 'write' implies 'read'. Anything not listed is denied.
export const PLATFORM_PERMISSIONS = {
  platform_super_admin: ALL,
  platform_site_admin: { ...read(ADMIN_MODULES), organisations: 'write', users: 'write', notifications: 'write', policies: 'write', settings: 'read' },
  platform_finance: { ...read(['overview', 'organisations', 'bookings', 'reports', 'suppliers']), finance: 'write' },
  platform_operations: { ...read(['overview', 'organisations', 'finance', 'reports', 'suppliers', 'integrations', 'monitoring']), bookings: 'write', operations: 'write', support: 'write', policies: 'read' },
  platform_supplier_manager: { ...read(['overview', 'bookings', 'reports', 'monitoring']), suppliers: 'write', integrations: 'write' },
  platform_support: { ...read(['overview', 'organisations', 'bookings']), support: 'write', notifications: 'read' },
  platform_analyst: read(['overview', 'organisations', 'bookings', 'finance', 'suppliers', 'reports']),
  platform_auditor: read(['overview', 'audit', 'reports', 'users', 'settings']),
}

export const PLATFORM_ROLE_META = {
  platform_super_admin: { label: 'Super Admin', description: 'Full platform access', mfa: 'required', protected: true },
  platform_site_admin: { label: 'Site Admin', description: 'Manage tenants, users and content', mfa: 'required' },
  platform_finance: { label: 'Finance Manager', description: 'Invoices, payments, refunds, credit', mfa: 'required' },
  platform_operations: { label: 'Operations Manager', description: 'Bookings, exceptions, support cases', mfa: 'required' },
  platform_supplier_manager: { label: 'Supplier Manager', description: 'Supplier contracts and integrations', mfa: 'required' },
  platform_support: { label: 'Support Agent', description: 'Customer support cases', mfa: 'recommended' },
  platform_analyst: { label: 'Analyst / Read-only', description: 'Reports and dashboards (read-only)', mfa: 'recommended' },
  platform_auditor: { label: 'Auditor', description: 'Audit logs and compliance (read-only)', mfa: 'required' },
}

export function canAccess(role, module, level = 'read') {
  const granted = PLATFORM_PERMISSIONS[role]?.[module]
  if (!granted) return false
  return level === 'read' || granted === 'write'
}

export function requirePlatform(req, _res, next) {
  if (!req.user || !isPlatformRole(req.user.role)) return next(new HttpError(403, 'Platform administrator access required'))
  req.correlationId = req.get('x-correlation-id') || `CORR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
  next()
}

export function allow(module, level = 'read') {
  return (req, _res, next) => {
    if (!canAccess(req.user?.role, module, level)) {
      AuditLog.create({
        organization: req.user.organization, actor: req.user._id, actorName: actorName(req.user), actorRole: req.user.role,
        action: 'access_denied', category: 'security', outcome: 'blocked', entityType: module,
        message: `Denied ${level} on ${module}`, ip: req.ip, userAgent: req.get('user-agent'), correlationId: req.correlationId,
      }).catch(() => {})
      return next(new HttpError(403, `Your role cannot ${level === 'write' ? 'change' : 'view'} ${module}`))
    }
    next()
  }
}

let lastHash = ''

// Hash-chained platform audit record. Each row stores the previous row's hash so tampering is detectable.
export async function platformAudit(req, { action, category = 'general', entityType, entity, entityName, message, outcome = 'success', reason, changes, targetOrganization, privileged = false, meta }) {
  try {
    if (!lastHash) {
      const prev = await AuditLog.findOne({ hash: { $exists: true } }).sort({ createdAt: -1 }).select('hash').lean()
      lastHash = prev?.hash || 'GENESIS'
    }
    const body = { action, entityType, entity: String(entity || ''), actor: String(req.user?._id || ''), at: Date.now() }
    const hash = crypto.createHash('sha256').update(lastHash + JSON.stringify(body)).digest('hex')
    await AuditLog.create({
      organization: req.user?.organization, actor: req.user?._id, actorName: actorName(req.user), actorRole: req.user?.role,
      action, category, entityType, entity, entityName, message, outcome, reason, changes, targetOrganization, privileged, meta,
      ip: req.ip, userAgent: req.get?.('user-agent'), correlationId: req.correlationId, prevHash: lastHash, hash,
    })
    lastHash = hash
  } catch (err) {
    console.error('Platform audit failed', err.message)
  }
}

export function requireReason(body) {
  const reason = String(body?.reason || '').trim()
  if (reason.length < 5) throw new HttpError(422, 'A reason (min 5 characters) is required for this change')
  return reason.slice(0, 500)
}

export const ref = (prefix) => `${prefix}-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`

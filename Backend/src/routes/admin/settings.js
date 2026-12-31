import { Router } from 'express'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { allow, platformAudit, requireReason } from '../../middleware/platform.js'
import { AuditLog } from '../../models/Operations.js'
import { FeatureFlag, PlatformSetting, Provider } from '../../models/Platform.js'
import { isConfigured } from '../../providers/gateway.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { oid } from './common.js'

const router = Router()
const actor = (req) => `${req.user.firstName} ${req.user.lastName}`
const SECRET_KEY = /secret|password|token|apikey|api_key|authtoken|key$|uri$/i

// Reports which central .env settings are present without ever returning a secret value.
function envStatus(obj, prefix = '') {
  const out = []
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) out.push(...envStatus(v, path))
    else if (typeof v !== 'function') out.push({ key: path, configured: Array.isArray(v) ? v.length > 0 : v !== '' && v !== undefined && v !== null, value: SECRET_KEY.test(k) ? undefined : Array.isArray(v) ? v.join(', ') : v })
  }
  return out
}

export async function getSettings() {
  return (await PlatformSetting.findOne({ key: 'platform' })) || PlatformSetting.create({ key: 'platform' })
}

router.get('/', allow('settings'), asyncHandler(async (_req, res) => {
  const [s, flags, providers, changes] = await Promise.all([
    getSettings(), FeatureFlag.find().sort({ key: 1 }).lean(), Provider.find().select('code name adapter envKey vertical environment status rateLimitPerSec timeoutMs capabilities').lean(),
    AuditLog.find({ category: 'settings' }).sort({ createdAt: -1 }).limit(8).lean(),
  ])
  res.json({
    settings: s,
    flags,
    integrations: providers.map((p) => ({ ...p, configured: isConfigured(p) })),
    environment: { nodeEnv: env.nodeEnv, version: env.appVersion, frontendUrl: env.appUrl, backendUrl: env.apiBaseUrl, timezone: env.timezone, sandboxProviders: env.sandboxProvidersEnabled, jobs: env.jobsEnabled },
    envStatus: envStatus({ mongo: { uri: env.mongoUri, db: env.mongoDbName }, jwt: { secret: env.jwtSecret }, cloudinary: env.cloudinary, stripe: env.stripe, mail: env.mail, sms: env.sms, whatsapp: env.whatsapp, fx: env.fx, maps: env.maps, providers: env.providers }),
    changes: changes.map((c) => ({ at: c.createdAt, actor: c.actorName, action: c.action, entity: c.entityName, changes: c.changes, reason: c.reason, correlationId: c.correlationId })),
  })
}))

const SECTIONS = ['general', 'localization', 'tax', 'booking', 'security', 'notifications']
const sectionSchema = z.record(z.string().max(60), z.union([z.string().max(500), z.number(), z.boolean(), z.array(z.string().max(40)).max(50)]))

router.put('/draft', allow('settings', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object(Object.fromEntries(SECTIONS.map((k) => [k, sectionSchema.optional()]))), req.body)
  const s = await getSettings()
  s.draft = { ...(s.draft || {}), ...d }
  s.markModified('draft')
  await s.save()
  res.json({ settings: s })
}))

router.post('/publish', allow('settings', 'write'), asyncHandler(async (req, res) => {
  const reason = requireReason(req.body)
  const s = await getSettings()
  if (!s.draft || !Object.keys(s.draft).length) throw new HttpError(409, 'No draft changes to publish')
  const changes = []
  for (const section of SECTIONS) {
    if (!s.draft[section]) continue
    for (const [k, v] of Object.entries(s.draft[section])) {
      const from = s[section]?.[k]
      if (JSON.stringify(from) !== JSON.stringify(v)) changes.push({ field: `${section}.${k}`, from, to: v })
    }
    s[section] = { ...(s[section] || {}), ...s.draft[section] }
    s.markModified(section)
  }
  s.draft = undefined
  s.version += 1
  s.updatedBy = actor(req)
  await s.save()
  await platformAudit(req, { action: 'settings_published', category: 'settings', entityType: 'PlatformSetting', entity: s._id, entityName: `v${s.version}`, changes, reason, privileged: true })
  res.json({ settings: s, changes })
}))

router.delete('/draft', allow('settings', 'write'), asyncHandler(async (_req, res) => {
  const s = await getSettings()
  s.draft = undefined
  await s.save()
  res.json({ settings: s })
}))

router.post('/maintenance', allow('settings', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ enabled: z.boolean(), message: z.string().max(300).optional(), window: z.string().max(120).optional() }), req.body)
  const reason = requireReason(req.body)
  const s = await getSettings()
  s.maintenance = { ...s.maintenance, ...d }
  await s.save()
  await platformAudit(req, { action: d.enabled ? 'maintenance_enabled' : 'maintenance_disabled', category: 'settings', entityType: 'PlatformSetting', entityName: 'maintenance', reason, privileged: true })
  res.json({ settings: s })
}))

router.post('/emergency', allow('settings', 'write'), asyncHandler(async (req, res) => {
  if (req.user.role !== 'platform_super_admin') throw new HttpError(403, 'Emergency controls are Super Admin only')
  const d = validate(z.object({ bookingsFrozen: z.boolean() }), req.body)
  const reason = requireReason(req.body)
  const s = await getSettings()
  s.emergency = { bookingsFrozen: d.bookingsFrozen, reason, by: actor(req), at: new Date() }
  await s.save()
  await platformAudit(req, { action: d.bookingsFrozen ? 'bookings_frozen' : 'bookings_unfrozen', category: 'security', entityType: 'PlatformSetting', entityName: 'emergency', reason, privileged: true })
  res.json({ settings: s })
}))

router.post('/provider-environment', allow('settings', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ environment: z.enum(['sandbox', 'test', 'live']) }), req.body)
  const reason = requireReason(req.body)
  const s = await getSettings()
  s.defaultProviderEnvironment = d.environment
  await s.save()
  await platformAudit(req, { action: 'default_provider_environment_changed', category: 'settings', entityType: 'PlatformSetting', entityName: d.environment, reason, privileged: true })
  res.json({ settings: s })
}))

router.patch('/flags/:id', allow('settings', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ enabled: z.boolean().optional(), rollout: z.number().int().min(0).max(100).optional() }), req.body)
  const reason = requireReason(req.body)
  const f = await FeatureFlag.findById(oid(req.params.id))
  if (!f) throw new HttpError(404, 'Flag not found')
  const changes = Object.entries(d).filter(([k, v]) => v !== undefined && f[k] !== v).map(([k, v]) => ({ field: k, from: f[k], to: v }))
  Object.assign(f, d)
  await f.save()
  await platformAudit(req, { action: 'feature_flag_updated', category: 'settings', entityType: 'FeatureFlag', entity: f._id, entityName: f.key, changes, reason })
  res.json({ flag: f })
}))

export default router

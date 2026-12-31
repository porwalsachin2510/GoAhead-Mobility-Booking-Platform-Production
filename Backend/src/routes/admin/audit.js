import crypto from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { allow, platformAudit, ref, requireReason } from '../../middleware/platform.js'
import { AuditLog } from '../../models/Operations.js'
import { ExportRecord, GovernanceReview } from '../../models/Platform.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { dateRange, daysAgo, eq, listPage, oid, orgFilter, sendCsv, textFilter } from './common.js'

const router = Router()
const actor = (req) => `${req.user.firstName} ${req.user.lastName}`
const SENSITIVE = /pass|secret|token|card|passport|document|key/i

function redactChanges(changes) {
  return (changes || []).map((c) => (SENSITIVE.test(c.field) ? { field: c.field, from: '[redacted]', to: '[redacted]' } : c))
}

const row = (a) => ({
  id: a._id, at: a.createdAt, actor: a.actorName || 'System', role: a.actorRole, action: a.action, category: a.category, entityType: a.entityType, entity: a.entity, entityName: a.entityName,
  organisation: a.targetOrganization?.legalName || a.organization?.legalName, outcome: a.outcome || 'success', ip: a.ip, correlationId: a.correlationId, privileged: a.privileged, message: a.message,
})

function filters(req) {
  const q = req.query
  const f = { ...dateRange(req), ...orgFilter(req, 'targetOrganization'), ...eq(q.role, 'actorRole'), ...eq(q.category, 'category'), ...eq(q.entityType, 'entityType'), ...eq(q.outcome, 'outcome'), ...textFilter(q.q, ['actorName', 'action', 'entityName', 'correlationId', 'message']) }
  if (q.correlationId) f.correlationId = String(q.correlationId).slice(0, 60)
  if (q.actor && q.actor !== 'all') f.actorName = String(q.actor).slice(0, 80)
  return f
}

const populate = [{ path: 'organization', select: 'legalName' }, { path: 'targetOrganization', select: 'legalName' }]

router.get('/', allow('audit'), asyncHandler(async (req, res) => {
  const page = await listPage(AuditLog, filters(req), req, { populate, map: row })
  const week = daysAgo(7)
  const [total, security, privileged, failedSignins, exports, categories, loginTrend] = await Promise.all([
    AuditLog.estimatedDocumentCount(),
    AuditLog.countDocuments({ category: 'security', outcome: { $in: ['failed', 'blocked'] }, createdAt: { $gte: week } }),
    AuditLog.countDocuments({ privileged: true, createdAt: { $gte: week } }),
    AuditLog.countDocuments({ action: { $in: ['login_failed', 'sign_in_failed'] }, createdAt: { $gte: week } }),
    ExportRecord.countDocuments({ createdAt: { $gte: week } }),
    AuditLog.aggregate([{ $match: { createdAt: { $gte: week } } }, { $group: { _id: '$category', n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    AuditLog.aggregate([{ $match: { createdAt: { $gte: week }, action: { $in: ['login', 'login_success', 'login_failed', 'sign_in_failed'] } } }, { $group: { _id: { d: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, ok: { $in: ['$action', ['login', 'login_success']] } }, n: { $sum: 1 } } }, { $sort: { '_id.d': 1 } }]),
  ])
  const days = [...new Set(loginTrend.map((l) => l._id.d))]
  res.json({
    ...page,
    kpis: { total, security, privileged, failedSignins, exports, retentionDays: env.security.auditRetentionDays || 180 },
    categories: categories.map((c) => ({ category: c._id || 'general', count: c.n })),
    loginTrend: days.map((d) => ({ day: d, success: loginTrend.find((l) => l._id.d === d && l._id.ok)?.n || 0, failed: loginTrend.find((l) => l._id.d === d && !l._id.ok)?.n || 0 })),
  })
}))

router.get('/integrity', allow('audit'), asyncHandler(async (_req, res) => {
  const rows = await AuditLog.find({ hash: { $exists: true } }).sort({ createdAt: -1 }).limit(500).select('prevHash hash').lean()
  let broken = 0
  for (let i = 0; i < rows.length - 1; i++) if (rows[i].prevHash !== rows[i + 1].hash) broken++
  res.json({ checked: rows.length, broken, intact: broken === 0 })
}))

router.get('/reviews', allow('audit'), asyncHandler(async (_req, res) => {
  const [privileged, exportsList] = await Promise.all([
    GovernanceReview.find({ kind: 'privileged_action' }).sort({ createdAt: -1 }).limit(10).lean(),
    ExportRecord.find().sort({ createdAt: -1 }).limit(10).lean(),
  ])
  res.json({ privileged, exports: exportsList })
}))

router.post('/reviews/:id/decision', allow('audit', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ decision: z.enum(['approved', 'rejected']) }), req.body)
  const reason = requireReason(req.body)
  const r = await GovernanceReview.findOne({ _id: oid(req.params.id), kind: 'privileged_action', status: 'pending' })
  if (!r) throw new HttpError(404, 'Pending review not found')
  if (r.actor === actor(req)) throw new HttpError(403, 'You cannot review your own privileged action')
  Object.assign(r, { status: d.decision, decidedBy: actor(req), decidedAt: new Date(), reason: `${r.reason || ''} | Review: ${reason}` })
  await r.save()
  await platformAudit(req, { action: `privileged_review_${d.decision}`, category: 'compliance', entityType: 'GovernanceReview', entity: r._id, entityName: r.title, reason, privileged: true })
  res.json({ review: r })
}))

router.get('/:id', allow('audit'), asyncHandler(async (req, res) => {
  const a = await AuditLog.findById(oid(req.params.id)).populate(populate).lean()
  if (!a) throw new HttpError(404, 'Event not found')
  const linked = a.correlationId ? await AuditLog.find({ correlationId: a.correlationId, _id: { $ne: a._id } }).sort({ createdAt: 1 }).limit(20).lean() : []
  res.json({ event: { ...row(a), reason: a.reason, userAgent: a.userAgent, changes: redactChanges(a.changes), meta: a.meta, hash: a.hash, prevHash: a.prevHash }, linked: linked.map(row) })
}))

// Signed export: the CSV body is HMAC-signed with the server JWT secret so recipients can verify integrity.
router.post('/export', allow('audit'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ from: z.string().optional(), to: z.string().optional(), category: z.string().optional(), format: z.enum(['csv']).default('csv') }), req.body)
  req.query = { ...req.query, ...d }
  const rows = (await AuditLog.find(filters(req)).sort({ createdAt: -1 }).limit(50000).populate(populate).lean()).map(row)
  const cols = ['at', 'actor', 'role', 'action', 'category', 'entityType', 'entityName', 'organisation', 'outcome', 'ip', 'correlationId'].map((k) => ({ label: k, value: k }))
  const { toCsv } = await import('./common.js')
  const body = toCsv(rows, cols)
  const signature = crypto.createHmac('sha256', env.jwtSecret).update(body).digest('hex')
  const rec = await ExportRecord.create({ exportId: ref('EXP'), exportType: 'Audit Trail', scope: d.category || 'All audit logs', format: 'csv', records: rows.length, requestedBy: actor(req), approvedBy: actor(req), signature, status: 'completed', expiresAt: new Date(Date.now() + 86400000) })
  await platformAudit(req, { action: 'audit_exported', category: 'export', entityType: 'ExportRecord', entity: rec._id, entityName: rec.exportId, privileged: true, message: `${rows.length} rows` })
  res.setHeader('X-Export-Id', rec.exportId)
  res.setHeader('X-Signature-SHA256', signature)
  res.setHeader('Access-Control-Expose-Headers', 'X-Export-Id, X-Signature-SHA256, Content-Disposition')
  sendCsv(res, `${rec.exportId}.csv`, rows, cols)
}))

export default router

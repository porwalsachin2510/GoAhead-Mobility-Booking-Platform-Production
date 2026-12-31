import { Router } from 'express'
import { z } from 'zod'
import { allow, platformAudit, ref, requireReason } from '../../middleware/platform.js'
import { Booking } from '../../models/Operations.js'
import { CAPABILITIES, ONBOARDING_STAGES, Provider, ProviderApiLog, ReconciliationException, ReconciliationJob, SupplierApplication, SupplierContract, VERTICALS, WebhookEvent } from '../../models/Platform.js'
import { callProvider, credentialReference, isConfigured } from '../../providers/gateway.js'
import { reconcileBooking } from '../../services/bookingEngine.js'
import { runJob } from '../../services/jobs.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { daysAgo, eq, listPage, oid, textFilter } from './common.js'

const router = Router()
const actor = (req) => `${req.user.firstName} ${req.user.lastName}`
const pct = (a, b) => (b ? Math.round((a / b) * 10000) / 100 : null)

async function providerStats(since = daysAgo(1)) {
  const rows = await ProviderApiLog.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $group: { _id: '$providerCode', total: { $sum: 1 }, ok: { $sum: { $cond: ['$ok', 1, 0] } }, avg: { $avg: '$durationMs' }, rateLimited: { $sum: { $cond: [{ $eq: ['$errorType', 'rate_limit'] }, 1, 0] } }, last: { $max: '$createdAt' } } },
  ])
  return Object.fromEntries(rows.map((r) => [r._id, r]))
}

const providerRow = (p, s, quotaUsed) => ({
  id: p._id, code: p.code, name: p.name, vertical: p.vertical, environment: p.environment, status: p.status, health: p.health, capabilities: p.capabilities,
  configured: isConfigured(p), credentialRef: credentialReference(p), latencyMs: s ? Math.round(s.avg) : null, errorRate: s ? pct(s.total - s.ok, s.total) : null,
  successRate: s ? pct(s.ok, s.total) : null, calls24h: s?.total || 0, rateLimitPerSec: p.rateLimitPerSec, timeoutMs: p.timeoutMs, quotaPct: p.dailyQuota ? pct(quotaUsed || 0, p.dailyQuota) : 0,
  lastSyncAt: s?.last || p.lastSyncAt, circuit: p.circuit, retry: p.retry, region: p.region, currencies: p.currencies, markets: p.markets, dailyQuota: p.dailyQuota,
  lastRotatedAt: p.lastRotatedAt, nextRotationDue: p.nextRotationDue, contractReviewAt: p.contractReviewAt, priority: p.priority,
})

// ---------------- Integrations / providers ----------------
router.get('/providers', allow('integrations'), asyncHandler(async (req, res) => {
  const f = { ...eq(req.query.environment, 'environment'), ...eq(req.query.vertical, 'vertical'), ...textFilter(req.query.q, ['name', 'code']) }
  const [providers, stats, week] = await Promise.all([Provider.find(f).sort({ vertical: 1, priority: 1 }).lean(), providerStats(), providerStats(daysAgo(7))])
  const items = providers.map((p) => providerRow(p, stats[p.code], stats[p.code]?.total))
  const all = Object.values(stats)
  const total = all.reduce((s, r) => s + r.total, 0)
  const [unresolved, trend, errors] = await Promise.all([
    ReconciliationException.countDocuments({ status: { $in: ['open', 'investigating'] } }),
    ProviderApiLog.aggregate([{ $match: { createdAt: { $gte: daysAgo(7) } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, total: { $sum: 1 }, ok: { $sum: { $cond: ['$ok', 1, 0] } }, avg: { $avg: '$durationMs' } } }, { $sort: { _id: 1 } }]),
    ProviderApiLog.aggregate([{ $match: { createdAt: { $gte: daysAgo(7) }, ok: false } }, { $group: { _id: '$errorType', n: { $sum: 1 } } }]),
  ])
  res.json({
    items,
    kpis: { active: items.filter((p) => p.status === 'active').length, degraded: items.filter((p) => ['degraded', 'down'].includes(p.health)).length, successRate: pct(all.reduce((s, r) => s + r.ok, 0), total), avgLatency: total ? Math.round(all.reduce((s, r) => s + r.avg * r.total, 0) / total) : null, rateLimitWarnings: all.reduce((s, r) => s + r.rateLimited, 0), unresolved, weekCalls: Object.values(week).reduce((s, r) => s + r.total, 0) },
    trend: trend.map((t) => ({ day: t._id, successRate: pct(t.ok, t.total), avgMs: Math.round(t.avg) })),
    errors: errors.map((e) => ({ type: e._id || 'other', count: e.n })),
    capabilities: CAPABILITIES, verticals: VERTICALS,
  })
}))

router.get('/providers/:code/logs', allow('integrations'), asyncHandler(async (req, res) => {
  const code = String(req.params.code).toUpperCase()
  const f = code === 'ALL' ? {} : { providerCode: code }
  const [logs, webhooks] = await Promise.all([
    ProviderApiLog.find({ ...f, ...textFilter(req.query.q, ['correlationId', 'operation']) }).sort({ createdAt: -1 }).limit(Number(req.query.limit) > 0 ? Math.min(Number(req.query.limit), 200) : 20).lean(),
    WebhookEvent.find(f).sort({ createdAt: -1 }).limit(20).lean(),
  ])
  res.json({ logs, webhooks })
}))

const providerUpdate = z.object({
  environment: z.enum(['sandbox', 'test', 'live']), status: z.enum(['active', 'inactive', 'maintenance']), capabilities: z.array(z.enum(CAPABILITIES)),
  rateLimitPerSec: z.number().int().min(1).max(1000), dailyQuota: z.number().int().min(1).max(1e8), timeoutMs: z.number().int().min(1000).max(120000), priority: z.number().int().min(1).max(100),
  retryAttempts: z.number().int().min(0).max(5), failureThreshold: z.number().int().min(1).max(50), resetTimeoutSec: z.number().int().min(5).max(3600),
  currencies: z.array(z.string().length(3)).max(30), markets: z.array(z.string().max(3)).max(80), contractReviewAt: z.coerce.date(), reason: z.string(),
}).partial()

router.patch('/providers/:id', allow('integrations', 'write'), asyncHandler(async (req, res) => {
  const d = validate(providerUpdate, req.body)
  const reason = requireReason(req.body)
  const p = await Provider.findById(oid(req.params.id))
  if (!p) throw new HttpError(404, 'Provider not found')
  if (d.environment === 'live' && !isConfigured(p)) throw new HttpError(422, `Cannot switch ${p.code} to live: credentials are not configured in the server .env`)
  const changes = []
  const set = (path, v) => { if (v === undefined) return; const from = p.get(path); if (JSON.stringify(from) !== JSON.stringify(v)) { changes.push({ field: path, from, to: v }); p.set(path, v) } }
  for (const k of ['environment', 'status', 'capabilities', 'rateLimitPerSec', 'dailyQuota', 'timeoutMs', 'priority', 'currencies', 'markets', 'contractReviewAt']) set(k, d[k])
  set('retry.attempts', d.retryAttempts); set('circuit.failureThreshold', d.failureThreshold); set('circuit.resetTimeoutSec', d.resetTimeoutSec)
  await p.save()
  await platformAudit(req, { action: 'provider_updated', category: 'integration', entityType: 'Provider', entity: p._id, entityName: p.code, changes, reason, privileged: Boolean(d.environment) })
  res.json({ provider: providerRow(p.toObject()) })
}))

router.post('/providers/:id/health-check', allow('integrations', 'write'), asyncHandler(async (req, res) => {
  const p = await Provider.findById(oid(req.params.id))
  if (!p) throw new HttpError(404, 'Provider not found')
  let result
  try { result = { ok: true, ...(await callProvider(p, 'health', {}, { correlationId: req.correlationId })) } } catch (err) { result = { ok: false, error: err.message, type: err.type } }
  p.lastSyncAt = new Date()
  await p.save()
  res.json({ result, provider: providerRow(p.toObject()) })
}))

router.post('/providers/:id/circuit', allow('integrations', 'write'), asyncHandler(async (req, res) => {
  const reason = requireReason(req.body)
  const d = validate(z.object({ state: z.enum(['open', 'closed']) }), req.body)
  const p = await Provider.findById(oid(req.params.id))
  if (!p) throw new HttpError(404, 'Provider not found')
  p.circuit.state = d.state
  p.circuit.consecutiveFailures = 0
  if (d.state === 'open') { p.circuit.openedAt = new Date(); p.circuit.lastTrippedAt = new Date() }
  await p.save()
  await platformAudit(req, { action: `circuit_${d.state}`, category: 'integration', entityType: 'Provider', entity: p._id, entityName: p.code, reason, privileged: true })
  res.json({ provider: providerRow(p.toObject()) })
}))

// Secrets live in the central .env / secret manager, never in MongoDB. Rotation here records that the
// operator rotated the key at the source and schedules the next due date.
router.post('/providers/:id/rotation', allow('integrations', 'write'), asyncHandler(async (req, res) => {
  const reason = requireReason(req.body)
  const p = await Provider.findById(oid(req.params.id))
  if (!p) throw new HttpError(404, 'Provider not found')
  p.lastRotatedAt = new Date()
  p.nextRotationDue = new Date(Date.now() + 90 * 86400000)
  await p.save()
  await platformAudit(req, { action: 'credentials_rotated', category: 'security', entityType: 'Provider', entity: p._id, entityName: p.code, reason, privileged: true })
  res.json({ provider: providerRow(p.toObject()) })
}))

// ---------------- Contracts ----------------
const contractRow = (c) => ({ ...c, id: c._id, daysLeft: c.expiryDate ? Math.ceil((new Date(c.expiryDate) - Date.now()) / 86400000) : null })

router.get('/contracts', allow('suppliers'), asyncHandler(async (req, res) => {
  const f = { ...eq(req.query.status, 'status'), ...eq(req.query.currency, 'currency'), ...textFilter(req.query.q, ['supplierName', 'contractId', 'owner']) }
  if (req.query.vertical && req.query.vertical !== 'all') f.verticals = req.query.vertical
  if (req.query.renewalDays) f.expiryDate = { $lte: new Date(Date.now() + Number(req.query.renewalDays) * 86400000) }
  const page = await listPage(SupplierContract, f, req, { sort: { expiryDate: 1 }, map: contractRow })
  const soon = new Date(Date.now() + 90 * 86400000)
  const [active, renewals, pending, markets, upcoming] = await Promise.all([
    SupplierContract.countDocuments({ status: 'active' }),
    SupplierContract.countDocuments({ status: { $in: ['active', 'expiring'] }, expiryDate: { $lte: soon, $gte: new Date() } }),
    SupplierContract.countDocuments({ status: { $in: ['draft', 'legal_review', 'finance_review', 'ops_approval'] } }),
    SupplierContract.distinct('markets', { status: 'active' }),
    SupplierContract.find({ expiryDate: { $gte: new Date() } }).sort({ expiryDate: 1 }).limit(6).select('contractId supplierName expiryDate').lean(),
  ])
  res.json({ ...page, kpis: { active, renewals, pending, markets: markets.length }, upcoming: upcoming.map(contractRow) })
}))

const contractSchema = z.object({
  supplierName: z.string().trim().min(2).max(120), supplierCountry: z.string().max(60).optional(), legalEntity: z.string().max(160).optional(), providerCode: z.string().max(20).optional(),
  verticals: z.array(z.enum(['hotel', 'flight', 'ground', 'ancillary'])).min(1), contractType: z.enum(['preferred', 'standard', 'strategic']).default('standard'),
  markets: z.array(z.string().max(40)).max(80).default([]), currency: z.string().length(3).default('USD'), effectiveDate: z.coerce.date(), expiryDate: z.coerce.date(),
  autoRenew: z.boolean().default(false), noticeDays: z.number().int().min(0).max(365).default(60), owner: z.string().max(80).optional(),
  commercial: z.object({ markupPercent: z.number().min(0).max(50), serviceFee: z.number().min(0), commissionPercent: z.number().min(0).max(50), creditDays: z.number().int().min(0).max(120), deposit: z.number().min(0), guarantee: z.number().min(0) }).partial().default({}),
}).refine((d) => d.expiryDate > d.effectiveDate, { message: 'Expiry must be after the effective date', path: ['expiryDate'] })

router.post('/contracts', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const d = validate(contractSchema, req.body)
  const provider = d.providerCode ? await Provider.findOne({ code: d.providerCode.toUpperCase() }) : null
  const c = await SupplierContract.create({ ...d, provider: provider?._id, contractId: ref('GAM-SUP'), status: 'draft', approvals: [{ stage: 'draft', status: 'done', by: actor(req), at: new Date() }] })
  await platformAudit(req, { action: 'contract_created', category: 'supplier', entityType: 'SupplierContract', entity: c._id, entityName: c.contractId })
  res.status(201).json({ contract: contractRow(c.toObject()) })
}))

const NEXT_STAGE = { draft: 'legal_review', legal_review: 'finance_review', finance_review: 'ops_approval', ops_approval: 'active' }

router.post('/contracts/:id/advance', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const reason = requireReason(req.body)
  const c = await SupplierContract.findById(oid(req.params.id))
  if (!c) throw new HttpError(404, 'Contract not found')
  const next = NEXT_STAGE[c.status]
  if (!next) throw new HttpError(409, `Contract in ${c.status} cannot advance`)
  c.approvals.push({ stage: c.status, status: 'approved', by: actor(req), at: new Date() })
  c.status = next
  if (next === 'active') { c.approvedBy = actor(req); c.approvedAt = new Date() }
  await c.save()
  await platformAudit(req, { action: 'contract_advanced', category: 'supplier', entityType: 'SupplierContract', entity: c._id, entityName: c.contractId, reason, message: `→ ${next}`, privileged: next === 'active' })
  res.json({ contract: contractRow(c.toObject()) })
}))

router.patch('/contracts/:id', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ status: z.enum(['active', 'expiring', 'terminated', 'suspended']).optional(), expiryDate: z.coerce.date().optional(), autoRenew: z.boolean().optional(), commercial: contractSchema.innerType().shape.commercial.optional() }), req.body)
  const reason = requireReason(req.body)
  const c = await SupplierContract.findById(oid(req.params.id))
  if (!c) throw new HttpError(404, 'Contract not found')
  const record = (field, to) => { const from = c.get(field); if (to !== undefined && JSON.stringify(from) !== JSON.stringify(to)) { c.history.push({ field, from, to, by: actor(req) }); c.set(field, to) } }
  record('status', d.status); record('expiryDate', d.expiryDate); record('autoRenew', d.autoRenew)
  for (const [k, v] of Object.entries(d.commercial || {})) record(`commercial.${k}`, v)
  await c.save()
  await platformAudit(req, { action: 'contract_updated', category: 'supplier', entityType: 'SupplierContract', entity: c._id, entityName: c.contractId, reason, privileged: true })
  res.json({ contract: contractRow(c.toObject()) })
}))

// ---------------- Onboarding ----------------
router.get('/applications', allow('suppliers'), asyncHandler(async (req, res) => {
  const f = { ...eq(req.query.stage, 'stage'), ...eq(req.query.type, 'partnerType'), ...eq(req.query.risk, 'risk'), ...eq(req.query.country, 'country'), ...textFilter(req.query.q, ['companyName', 'contactEmail', 'applicationId']) }
  const page = await listPage(SupplierApplication, f, req, { sort: { submittedAt: -1 } })
  const byStage = Object.fromEntries((await SupplierApplication.aggregate([{ $group: { _id: '$stage', n: { $sum: 1 } } }])).map((r) => [r._id, r.n]))
  res.json({ ...page, byStage, total: Object.values(byStage).reduce((a, b) => a + b, 0), stages: ONBOARDING_STAGES })
}))

const FLOW = ['submitted', 'verification', 'legal_review', 'integration_setup', 'approved', 'active']

router.post('/applications/:id/decision', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ action: z.enum(['advance', 'request_info', 'return', 'reject', 'suspend']), reason: z.string() }), req.body)
  const reason = requireReason(req.body)
  const a = await SupplierApplication.findById(oid(req.params.id))
  if (!a) throw new HttpError(404, 'Application not found')
  if (['rejected', 'active'].includes(a.stage) && d.action !== 'suspend') throw new HttpError(409, `Application already ${a.stage}`)
  if (d.action === 'advance') {
    const next = FLOW[FLOW.indexOf(a.stage) + 1]
    if (!next) throw new HttpError(409, 'No further stage')
    if (next === 'legal_review' && a.checklist.some((c) => ['pending', 'needs_clarification', 'rejected'].includes(c.status))) throw new HttpError(422, 'All verification checks must pass before legal review')
    if (next === 'approved' && a.integration?.connectivity !== 'success') throw new HttpError(422, 'Sandbox connectivity test must pass before approval')
    a.stage = next
  }
  if (d.action === 'return') a.stage = FLOW[Math.max(0, FLOW.indexOf(a.stage) - 1)]
  if (d.action === 'reject') a.stage = 'rejected'
  if (d.action === 'suspend') a.stage = 'suspended'
  a.decisionReason = reason
  a.activity.push({ message: `${d.action.replace('_', ' ')}: ${reason}`, by: actor(req) })
  await a.save()
  await platformAudit(req, { action: `supplier_application_${d.action}`, category: 'supplier', entityType: 'SupplierApplication', entity: a._id, entityName: a.companyName, reason, privileged: ['advance', 'reject'].includes(d.action) && ['approved', 'active', 'rejected'].includes(a.stage) })
  res.json({ application: a })
}))

router.patch('/applications/:id/checklist', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ key: z.string().max(40), status: z.enum(['pending', 'verified', 'needs_clarification', 'not_required', 'rejected']) }), req.body)
  const a = await SupplierApplication.findById(oid(req.params.id))
  if (!a) throw new HttpError(404, 'Application not found')
  const item = a.checklist.find((c) => c.key === d.key)
  if (!item) throw new HttpError(404, 'Checklist item not found')
  item.status = d.status
  a.activity.push({ message: `${item.label} → ${d.status}`, by: actor(req) })
  await a.save()
  res.json({ application: a })
}))

router.post('/applications/:id/connectivity', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const a = await SupplierApplication.findById(oid(req.params.id))
  if (!a) throw new HttpError(404, 'Application not found')
  let ok = false
  try {
    const url = new URL(a.integration?.baseUrl || '')
    if (url.protocol !== 'https:') throw new Error('HTTPS required')
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000), redirect: 'manual' })
    ok = r.status < 500
  } catch { ok = false }
  a.integration.connectivity = ok ? 'success' : 'failed'
  a.integration.testedAt = new Date()
  a.activity.push({ message: `Connectivity test ${ok ? 'passed' : 'failed'}`, by: actor(req) })
  await a.save()
  res.json({ application: a, ok })
}))

// ---------------- Performance & reconciliation ----------------
router.get('/performance', allow('suppliers'), asyncHandler(async (req, res) => {
  const since = daysAgo(Number(req.query.days) > 0 ? Math.min(Number(req.query.days), 90) : 7)
  const [providers, stats, bookings, jobs, exceptions] = await Promise.all([
    Provider.find(eq(req.query.vertical, 'vertical')).lean(), providerStats(since),
    Booking.aggregate([{ $match: { createdAt: { $gte: since }, providerCode: { $exists: true } } }, { $group: { _id: '$providerCode', total: { $sum: 1 }, confirmed: { $sum: { $cond: [{ $in: ['$status', ['confirmed', 'ticketed', 'supplier_confirmed', 'completed']] }, 1, 0] } }, cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } } } }]),
    ReconciliationJob.find().sort({ createdAt: -1 }).limit(10).lean(),
    ReconciliationException.find({ status: { $in: ['open', 'investigating'] } }).sort({ createdAt: -1 }).limit(20).lean(),
  ])
  const items = providers.map((p) => {
    const s = stats[p.code]; const b = bookings.find((x) => x._id === p.code)
    const confirmRate = b ? pct(b.confirmed, b.total) : null
    const sla = s ? pct(s.ok, s.total) : null
    return { code: p.code, name: p.name, vertical: p.vertical, environment: p.environment, searchSuccess: s ? pct(s.ok, s.total) : null, confirmationRate: confirmRate, cancellationRate: b ? pct(b.cancelled, b.total) : null, avgMs: s ? Math.round(s.avg) : null, errorRate: s ? pct(s.total - s.ok, s.total) : null, sla, status: sla === null ? 'no_data' : sla >= 95 ? 'healthy' : sla >= 90 ? 'warning' : 'degraded', bookings: b?.total || 0 }
  })
  res.json({ items, jobs, exceptions, kpis: { availability: providers.length ? pct(providers.filter((p) => p.health === 'healthy').length, providers.length) : null, live: providers.filter((p) => p.environment === 'live').length, sandbox: providers.filter((p) => p.environment !== 'live').length, down: providers.filter((p) => p.health === 'down').length, maintenance: providers.filter((p) => p.status === 'maintenance').length, openExceptions: exceptions.length } })
}))

router.post('/reconciliation/run', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const job = await runJob('booking_reconciliation', { owner: actor(req) })
  res.json({ job })
}))

router.post('/exceptions/:id/retry-read', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const e = await ReconciliationException.findById(oid(req.params.id))
  if (!e) throw new HttpError(404, 'Exception not found')
  const booking = e.booking ? await Booking.findById(e.booking) : null
  if (!booking) throw new HttpError(422, 'Exception is not linked to a booking')
  // Safe retry = read-only retrieve. We never resend a booking request for an unknown outcome.
  const r = await reconcileBooking(booking)
  e.providerState = r
  e.status = 'investigating'
  e.timeline.push({ message: `Safe read: ${r.found ? r.status : 'not found at supplier'}` })
  await e.save()
  res.json({ exception: e, result: r })
}))

router.post('/exceptions/:id/resolve', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const reason = requireReason(req.body)
  const e = await ReconciliationException.findById(oid(req.params.id))
  if (!e) throw new HttpError(404, 'Exception not found')
  e.status = 'resolved'; e.resolution = reason; e.resolvedBy = actor(req); e.resolvedAt = new Date()
  e.timeline.push({ message: `Resolved: ${reason}` })
  await e.save()
  await platformAudit(req, { action: 'reconciliation_resolved', category: 'reconciliation', entityType: 'ReconciliationException', entity: e._id, entityName: e.caseId, reason, privileged: true })
  res.json({ exception: e })
}))

router.patch('/exceptions/:id/assign', allow('suppliers', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ assignedTo: z.string().min(2).max(80) }), req.body)
  const e = await ReconciliationException.findByIdAndUpdate(oid(req.params.id), { assignedTo: d.assignedTo, $push: { timeline: { message: `Assigned to ${d.assignedTo}` } } }, { new: true })
  if (!e) throw new HttpError(404, 'Exception not found')
  res.json({ exception: e })
}))

export default router

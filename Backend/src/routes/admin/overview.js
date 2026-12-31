import { Router } from 'express'
import mongoose from 'mongoose'
import { env } from '../../config/env.js'
import { allow } from '../../middleware/platform.js'
import { AuditLog, Booking, Invoice } from '../../models/Operations.js'
import { Organization } from '../../models/Organization.js'
import { User, PLATFORM_ROLES } from '../../models/User.js'
import {
  FeatureFlag, JobRun, NotificationDelivery, PlatformSetting, Provider, ProviderApiLog, ReconciliationException, Refund, SupportCase, SystemAlert, WebhookEvent, SupplierStatement,
} from '../../models/Platform.js'
import { isConfigured } from '../../providers/gateway.js'
import { asyncHandler } from '../../utils/http.js'
import { dailySeries, daysAgo, trend } from './common.js'
import { JOB_TYPES, runJob } from '../../services/jobs.js'

const router = Router()

async function systemHealth() {
  const dbOk = mongoose.connection.readyState === 1
  const since = daysAgo(1)
  const [failedJobs, mail, apiTotal, apiOk] = await Promise.all([
    JobRun.countDocuments({ status: { $in: ['failed', 'dead_letter'] }, createdAt: { $gte: since } }),
    NotificationDelivery.aggregate([{ $match: { createdAt: { $gte: since }, channel: 'email' } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    ProviderApiLog.countDocuments({ createdAt: { $gte: since } }),
    ProviderApiLog.countDocuments({ createdAt: { $gte: since }, ok: true }),
  ])
  const mailTotal = mail.reduce((s, r) => s + r.n, 0)
  const mailDelivered = mail.find((r) => r._id === 'delivered')?.n || 0
  const lastBackup = await JobRun.findOne({ type: 'backup_check', status: 'completed' }).sort({ finishedAt: -1 }).lean()
  return [
    { key: 'api', label: 'Application / API', status: 'healthy', detail: `Uptime ${Math.round(process.uptime() / 60)} min`, metric: apiTotal ? `${Math.round((apiOk / apiTotal) * 1000) / 10}% supplier OK` : 'No supplier calls yet' },
    { key: 'db', label: 'MongoDB (Atlas)', status: dbOk ? 'healthy' : 'down', detail: dbOk ? `db: ${mongoose.connection.name}` : 'Disconnected', metric: dbOk ? 'Connected' : 'Offline' },
    { key: 'jobs', label: 'Background jobs', status: failedJobs ? 'degraded' : 'healthy', detail: env.jobsEnabled ? 'Scheduler running' : 'Scheduler disabled', metric: `${failedJobs} failed (24h)` },
    { key: 'email', label: 'Email / Webhooks', status: env.mail.host ? (mailTotal && mailDelivered / mailTotal < 0.9 ? 'degraded' : 'healthy') : 'not_configured', detail: env.mail.host ? env.mail.host : 'EMAIL_HOST not set', metric: mailTotal ? `${Math.round((mailDelivered / mailTotal) * 1000) / 10}% delivered` : 'No sends (24h)' },
    { key: 'backup', label: 'Backup & Monitoring', status: lastBackup ? 'healthy' : 'unknown', detail: 'Atlas continuous backup', metric: lastBackup ? `Checked ${lastBackup.finishedAt.toISOString().slice(0, 16).replace('T', ' ')}` : 'Not checked yet' },
  ]
}

router.get('/overview', allow('overview'), asyncHandler(async (_req, res) => {
  const y = daysAgo(1)
  const [orgsActive, orgsNew, users, usersNew, attention, attentionPrev, providers, escalations, financeEx, refundsPending] = await Promise.all([
    Organization.countDocuments({ kind: { $ne: 'platform' }, status: 'active' }),
    Organization.countDocuments({ kind: { $ne: 'platform' }, createdAt: { $gte: y } }),
    User.countDocuments({ status: 'active' }),
    User.countDocuments({ createdAt: { $gte: y } }),
    Booking.countDocuments({ $or: [{ status: { $in: ['booking_pending', 'failed'] } }, { outcome: 'unknown' }] }),
    Booking.countDocuments({ $or: [{ status: { $in: ['booking_pending', 'failed'] } }, { outcome: 'unknown' }], createdAt: { $lt: y } }),
    Provider.find().lean(),
    SupportCase.aggregate([{ $match: { status: { $nin: ['resolved', 'closed'] } } }, { $group: { _id: '$priority', n: { $sum: 1 } } }]),
    ReconciliationException.countDocuments({ status: { $in: ['open', 'investigating'] } }),
    Refund.countDocuments({ status: { $in: ['requested', 'supplier_pending', 'approved'] } }),
  ])
  const esc = Object.fromEntries(escalations.map((e) => [e._id, e.n]))

  const now = new Date()
  const [pending, ticketing, priceChanged, failed, upcoming] = await Promise.all([
    Booking.find({ status: 'booking_pending' }).sort({ createdAt: 1 }).limit(5).populate('organization', 'legalName').lean(),
    Booking.find({ type: 'flight', status: 'confirmed', ticketingDeadline: { $gte: now, $lte: new Date(now.getTime() + 86400000) } }).limit(5).populate('organization', 'legalName').lean(),
    Booking.find({ 'events.type': 'price_changed', status: { $in: ['awaiting_approval', 'booking_pending'] } }).limit(3).populate('organization', 'legalName').lean(),
    Booking.find({ $or: [{ status: 'failed' }, { outcome: 'unknown' }] }).sort({ updatedAt: -1 }).limit(5).populate('organization', 'legalName').lean(),
    Booking.find({ status: { $in: ['confirmed', 'ticketed', 'supplier_confirmed'] }, startDate: { $gte: now, $lte: new Date(now.getTime() + 7 * 86400000) } }).sort({ startDate: 1 }).limit(5).populate('organization', 'legalName').lean(),
  ])
  const row = (b, category, state, team) => ({ id: b._id, category, reference: b.reference, product: b.type, organisation: b.organization?.legalName, state, team, ageMin: Math.round((Date.now() - new Date(b.createdAt)) / 60000) })
  const operations = [
    ...pending.map((b) => row(b, 'Booking confirmation pending', 'pending_confirmation', 'Operations')),
    ...ticketing.map((b) => row(b, 'Ticketing deadline (24h)', 'ticketing_deadline', 'Ticketing')),
    ...priceChanged.map((b) => row(b, 'Price change', 'price_changed', 'Pricing')),
    ...failed.map((b) => row(b, 'Failed / unknown outcome', b.outcome === 'unknown' ? 'unknown' : 'failed', 'Operations')),
    ...upcoming.map((b) => row(b, 'Upcoming travel (7 days)', 'upcoming', 'Duty Desk')),
  ].slice(0, 12)

  const tenants = await Organization.find({ kind: { $ne: 'platform' } }).sort({ updatedAt: -1 }).limit(6).lean()
  const roleCounts = await User.aggregate([{ $match: { role: { $in: PLATFORM_ROLES } } }, { $group: { _id: '$role', n: { $sum: 1 } } }])

  const [credit, overdue, mismatch] = await Promise.all([
    Promise.all([
      Organization.aggregate([{ $match: { kind: { $ne: 'platform' } } }, { $group: { _id: null, limit: { $sum: '$commercial.creditLimit' } } }]),
      Invoice.aggregate([{ $match: { status: { $in: ['issued', 'due', 'partially_paid', 'overdue'] } } }, { $group: { _id: null, used: { $sum: { $subtract: ['$amount', '$paidAmount'] } } } }]),
    ]).then(([l, u]) => [{ limit: l[0]?.limit || 0, used: u[0]?.used || 0 }]),
    Invoice.aggregate([{ $match: { status: 'overdue' } }, { $group: { _id: null, n: { $sum: 1 }, amt: { $sum: { $subtract: ['$amount', '$paidAmount'] } } } }]),
    SupplierStatement.aggregate([{ $group: { _id: null, n: { $sum: { $cond: [{ $ne: ['$providerAmount', '$internalAmount'] }, 1, 0] } }, v: { $sum: { $abs: { $subtract: ['$providerAmount', '$internalAmount'] } } } } }]),
  ])
  const refundAmt = await Refund.aggregate([{ $match: { status: { $in: ['requested', 'supplier_pending', 'approved'] } } }, { $group: { _id: null, a: { $sum: '$requested' } } }])
  const markup = await Booking.aggregate([{ $match: { createdAt: { $gte: daysAgo(30) } } }, { $group: { _id: null, m: { $sum: { $add: [{ $ifNull: ['$ledger.markup', 0] }, { $ifNull: ['$ledger.serviceFee', 0] }] } } } }])

  const [openCases, audit, settings, flags, jobs] = await Promise.all([
    SupportCase.find({ status: { $nin: ['resolved', 'closed'] } }).sort({ slaDueAt: 1 }).limit(5).populate('organization', 'legalName').lean(),
    AuditLog.find({ actorRole: { $in: PLATFORM_ROLES } }).sort({ createdAt: -1 }).limit(6).lean(),
    PlatformSetting.findOne({ key: 'platform' }).lean(),
    FeatureFlag.find().lean(),
    JobRun.find().sort({ createdAt: -1 }).limit(8).lean(),
  ])

  res.json({
    updatedAt: new Date(),
    kpis: {
      activeOrganisations: { value: orgsActive, delta: orgsNew },
      activeUsers: { value: users, delta: usersNew },
      bookingsAttention: { value: attention, delta: attention - attentionPrev },
      supplierIntegrations: { value: providers.length, online: providers.filter((p) => p.health === 'healthy' && p.status === 'active').length, degraded: providers.filter((p) => p.health === 'degraded').length, off: providers.filter((p) => p.status !== 'active' || p.health === 'down').length },
      escalations: { value: (esc.critical || 0) + (esc.high || 0) + (esc.medium || 0) + (esc.low || 0), p1: esc.critical || 0, p2: esc.high || 0, p3: (esc.medium || 0) + (esc.low || 0) },
      financeExceptions: { value: financeEx + refundsPending },
    },
    health: await systemHealth(),
    operations,
    tenants: tenants.map((t) => ({ id: t._id, name: t.displayName || t.legalName, legalName: t.legalName, domain: t.domain?.name, domainStatus: t.domain?.status, products: t.products, status: t.status, contractStatus: t.contract?.status, contractEnd: t.contract?.endDate })),
    roles: roleCounts,
    finance: {
      currency: env.baseCurrency,
      creditLimit: credit[0]?.limit || 0, creditUsed: credit[0]?.used || 0,
      overdueAmount: overdue[0]?.amt || 0, overdueCount: overdue[0]?.n || 0,
      refundsPending: refundAmt[0]?.a || 0, refundsCount: refundsPending,
      statementMismatch: mismatch[0]?.v || 0, mismatchCount: mismatch[0]?.n || 0,
      feeMarkup30d: markup[0]?.m || 0,
    },
    providers: providers.map((p) => ({ id: p._id, code: p.code, name: p.name, vertical: p.vertical, environment: p.environment, health: p.health, status: p.status, configured: isConfigured(p), capabilities: p.capabilities, rateLimitPerSec: p.rateLimitPerSec, timeoutMs: p.timeoutMs, contractReviewAt: p.contractReviewAt })),
    escalationList: openCases.map((c) => ({ id: c._id, caseId: c.caseId, priority: c.priority, organisation: c.organization?.legalName, bookingRef: c.bookingRef, owner: c.assignedTo, slaDueAt: c.slaDueAt, status: c.status })),
    audit: audit.map((a) => ({ id: a._id, at: a.createdAt, actor: a.actorName, action: a.action, resource: a.entityName || a.entityType, outcome: a.outcome })),
    controls: {
      flagsEnabled: flags.filter((f) => f.enabled).length, flagsTotal: flags.length,
      providerEnvironment: settings?.defaultProviderEnvironment || 'sandbox',
      maintenance: settings?.maintenance?.enabled || false,
      bookingsFrozen: settings?.emergency?.bookingsFrozen || false,
      emailConfigured: Boolean(env.mail.host), smsConfigured: Boolean(env.sms.accountSid),
    },
    jobs: jobs.map((j) => ({ id: j._id, jobId: j.jobId, type: j.type, status: j.status, attempts: j.attempts, maxAttempts: j.maxAttempts, lastRun: j.finishedAt || j.startedAt || j.createdAt, owner: j.owner, discrepancies: j.discrepancies })),
  })
}))

router.get('/monitoring', allow('monitoring'), asyncHandler(async (_req, res) => {
  const since = daysAgo(7)
  const [health, apiDaily, queues, recentJobs, failed, webhooks, email, alerts, apiAll] = await Promise.all([
    systemHealth(),
    dailySeries(ProviderApiLog, {}, 7, 'createdAt', { errors: { $sum: { $cond: ['$ok', 0, 1] } }, avgMs: { $avg: '$durationMs' } }),
    JobRun.aggregate([{ $match: { createdAt: { $gte: daysAgo(1) } } }, { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 } } }]),
    JobRun.find().sort({ createdAt: -1 }).limit(10).lean(),
    JobRun.find({ status: { $in: ['failed', 'dead_letter'] } }).sort({ updatedAt: -1 }).limit(6).lean(),
    WebhookEvent.find().sort({ createdAt: -1 }).limit(8).lean(),
    NotificationDelivery.aggregate([{ $match: { createdAt: { $gte: daysAgo(1) }, channel: 'email' } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    SystemAlert.find({ status: { $ne: 'closed' } }).sort({ createdAt: -1 }).limit(8).lean(),
    ProviderApiLog.find({ createdAt: { $gte: since } }).select('durationMs ok').lean(),
  ])
  const durations = apiAll.map((a) => a.durationMs || 0).sort((a, b) => a - b)
  const p95 = durations.length ? durations[Math.floor(durations.length * 0.95)] : 0
  const errRate = apiAll.length ? Math.round((apiAll.filter((a) => !a.ok).length / apiAll.length) * 10000) / 100 : 0
  const queueMap = {}
  for (const q of queues) {
    queueMap[q._id.type] ||= { type: q._id.type, queued: 0, processing: 0, failed: 0, retrying: 0, completed: 0 }
    const k = q._id.status === 'dead_letter' ? 'failed' : q._id.status
    queueMap[q._id.type][k] = (queueMap[q._id.type][k] || 0) + q.n
  }
  const dbStats = mongoose.connection.readyState === 1 ? await mongoose.connection.db.stats().catch(() => null) : null
  res.json({
    kpis: { availability: health.every((h) => h.status !== 'down') ? 100 : 0, apiErrorRate: errRate, p95Ms: p95, backlog: await JobRun.countDocuments({ status: { $in: ['queued', 'retrying'] } }), failed24h: await JobRun.countDocuments({ status: { $in: ['failed', 'dead_letter'] }, createdAt: { $gte: daysAgo(1) } }), dbHealthy: mongoose.connection.readyState === 1 },
    services: health,
    apiDaily,
    queues: Object.values(queueMap),
    jobTypes: JOB_TYPES,
    recentJobs,
    failedJobs: failed,
    deadLetter: await JobRun.countDocuments({ status: 'dead_letter' }),
    webhooks,
    email: Object.fromEntries(email.map((e) => [e._id, e.n])),
    db: dbStats ? { collections: dbStats.collections, objects: dbStats.objects, dataSizeMb: Math.round(dbStats.dataSize / 1048576), storageSizeMb: Math.round(dbStats.storageSize / 1048576), indexes: dbStats.indexes } : null,
    alerts,
    release: { version: env.appVersion, environment: env.nodeEnv, startedAt: new Date(Date.now() - process.uptime() * 1000), node: process.version },
  })
}))

router.post('/jobs/:type/run', allow('monitoring', 'write'), asyncHandler(async (req, res) => {
  const job = await runJob(req.params.type, { owner: `${req.user.firstName} ${req.user.lastName}` })
  res.json({ job })
}))

router.post('/jobs/:id/retry', allow('monitoring', 'write'), asyncHandler(async (req, res) => {
  const prev = await JobRun.findById(req.params.id)
  if (!prev) return res.status(404).json({ error: 'Job not found' })
  const job = await runJob(prev.type, { owner: `${req.user.firstName} ${req.user.lastName}`, retryOf: prev })
  res.json({ job })
}))

router.patch('/alerts/:id', allow('monitoring', 'write'), asyncHandler(async (req, res) => {
  const status = ['acknowledged', 'investigating', 'monitoring', 'closed'].includes(req.body.status) ? req.body.status : 'acknowledged'
  const alert = await SystemAlert.findByIdAndUpdate(req.params.id, { status, acknowledgedBy: `${req.user.firstName} ${req.user.lastName}`, ...(status === 'closed' ? { closedAt: new Date() } : {}) }, { new: true })
  res.json({ alert })
}))

router.get('/search', allow('overview'), asyncHandler(async (req, res) => {
  const s = String(req.query.q || '').trim().slice(0, 60)
  if (s.length < 2) return res.json({ results: [] })
  const rx = new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
  const [orgs, users, bookings, cases] = await Promise.all([
    Organization.find({ $or: [{ legalName: rx }, { displayName: rx }, { 'domain.name': rx }] }).limit(5).select('legalName').lean(),
    User.find({ $or: [{ email: rx }, { firstName: rx }, { lastName: rx }] }).limit(5).select('firstName lastName email').lean(),
    Booking.find({ $or: [{ reference: rx }, { pnr: rx }] }).limit(5).select('reference type').lean(),
    SupportCase.find({ $or: [{ caseId: rx }, { title: rx }] }).limit(5).select('caseId title').lean(),
  ])
  res.json({
    results: [
      ...orgs.map((o) => ({ type: 'organisation', id: o._id, label: o.legalName, href: `/admin/organisations?id=${o._id}` })),
      ...users.map((u) => ({ type: 'user', id: u._id, label: `${u.firstName} ${u.lastName} (${u.email})`, href: `/admin/users?q=${encodeURIComponent(u.email)}` })),
      ...bookings.map((b) => ({ type: 'booking', id: b._id, label: `${b.reference} (${b.type})`, href: `/admin/bookings?q=${b.reference}` })),
      ...cases.map((c) => ({ type: 'case', id: c._id, label: `${c.caseId} ${c.title}`, href: `/admin/support?id=${c._id}` })),
    ],
  })
}))

router.get('/trend-check', (_req, res) => res.json({ ok: trend(1, 1) === 0 }))

export default router

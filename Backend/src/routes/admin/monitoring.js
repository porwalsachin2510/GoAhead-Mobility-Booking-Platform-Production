import mongoose from 'mongoose'
import { Router } from 'express'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { allow, platformAudit } from '../../middleware/platform.js'
import { JobRun, NotificationDelivery, Provider, ProviderApiLog, SystemAlert, WebhookEvent } from '../../models/Platform.js'
import { JOB_TYPES, runJob } from '../../services/jobs.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { daysAgo, eq, listPage, oid } from './common.js'

const router = Router()
const startedAt = Date.now()

router.get('/', allow('monitoring'), asyncHandler(async (_req, res) => {
  const day = daysAgo(1)
  const [queues, failed24, recentJobs, alerts, webhooks, mail, providers, api] = await Promise.all([
    JobRun.aggregate([{ $match: { createdAt: { $gte: daysAgo(7) } } }, { $group: { _id: { q: '$queue', s: '$status' }, n: { $sum: 1 } } }]),
    JobRun.countDocuments({ status: { $in: ['failed', 'dead_letter'] }, createdAt: { $gte: day } }),
    JobRun.find().sort({ createdAt: -1 }).limit(10).lean(),
    SystemAlert.find({ status: { $ne: 'closed' } }).sort({ createdAt: -1 }).limit(10).lean(),
    WebhookEvent.find().sort({ createdAt: -1 }).limit(8).lean(),
    NotificationDelivery.aggregate([{ $match: { channel: 'email', createdAt: { $gte: day } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Provider.find().select('code health status').lean(),
    ProviderApiLog.aggregate([{ $match: { createdAt: { $gte: daysAgo(7) } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, n: { $sum: 1 }, err: { $sum: { $cond: [{ $gte: ['$httpStatus', 500] }, 1, 0] } }, p: { $push: '$durationMs' } } }, { $sort: { _id: 1 } }]),
  ])
  let db = { ok: false }
  try {
    const t = Date.now()
    await mongoose.connection.db.admin().ping()
    const stats = await mongoose.connection.db.stats()
    db = { ok: true, pingMs: Date.now() - t, storageMb: Math.round((stats.storageSize || 0) / 1048576), dataMb: Math.round((stats.dataSize || 0) / 1048576), collections: stats.collections, indexes: stats.indexes, objects: stats.objects }
  } catch (err) { db = { ok: false, error: err.message } }
  const queueMap = {}
  for (const q of queues) { const k = q._id.q || 'default'; queueMap[k] = queueMap[k] || { queue: k }; queueMap[k][q._id.s] = q.n }
  const p95 = (arr) => { const s = [...arr].filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length * 0.95)] : 0 }
  const supplierHealth = providers.some((p) => p.health === 'down') ? 'degraded' : providers.some((p) => p.health === 'degraded') ? 'degraded' : 'healthy'
  const backlog = await JobRun.countDocuments({ status: { $in: ['queued', 'retrying'] } })
  res.json({
    kpis: { uptimeSec: Math.round((Date.now() - startedAt) / 1000), backlog, failed24, database: db.ok ? 'healthy' : 'down' },
    services: [
      { name: 'Node.js API', status: 'healthy', detail: `${env.nodeEnv} • v${env.appVersion}` },
      { name: 'MongoDB Atlas', status: db.ok ? 'healthy' : 'down', detail: db.ok ? `${db.pingMs} ms ping` : db.error },
      { name: 'Cloudinary (media)', status: env.cloudinary?.cloudName ? 'healthy' : 'not_configured' },
      { name: 'Email provider', status: env.mail?.apiKey || env.mail?.smtpHost ? 'healthy' : 'not_configured', detail: env.mail?.provider },
      { name: 'Supplier APIs', status: supplierHealth, detail: `${providers.length} providers` },
      { name: 'Stripe payments', status: env.stripe?.secretKey ? 'healthy' : 'not_configured' },
    ],
    queues: Object.values(queueMap), jobs: recentJobs, alerts, webhooks, db,
    mail: Object.fromEntries(mail.map((m) => [m._id, m.n])),
    api: api.map((a) => ({ day: a._id, requests: a.n, errorRate: a.n ? Math.round((a.err / a.n) * 10000) / 100 : 0, p95: p95(a.p) })),
    jobTypes: Object.entries(JOB_TYPES).map(([key, j]) => ({ key, ...j })),
  })
}))

router.get('/jobs', allow('monitoring'), asyncHandler(async (req, res) => {
  res.json(await listPage(JobRun, { ...eq(req.query.status, 'status'), ...eq(req.query.type, 'type') }, req))
}))

router.post('/jobs/:type/run', allow('monitoring'), asyncHandler(async (req, res) => {
  if (!['platform_super_admin', 'platform_operations'].includes(req.user.role)) throw new HttpError(403, 'Only operations or super admins can run jobs')
  const type = String(req.params.type)
  if (!JOB_TYPES[type]) throw new HttpError(404, 'Unknown job type')
  const job = await runJob(type, { owner: `${req.user.firstName} ${req.user.lastName}` })
  await platformAudit(req, { action: 'job_run_manually', category: 'monitoring', entityType: 'JobRun', entity: job?._id, entityName: type })
  res.json({ job })
}))

router.post('/jobs/:id/retry', allow('monitoring'), asyncHandler(async (req, res) => {
  const j = await JobRun.findById(oid(req.params.id))
  if (!j) throw new HttpError(404, 'Job not found')
  if (!['failed', 'dead_letter'].includes(j.status)) throw new HttpError(409, 'Only failed jobs can be retried')
  const job = await runJob(j.type, { owner: `${req.user.firstName} ${req.user.lastName}`, retryOf: j })
  res.json({ job })
}))

router.patch('/alerts/:id', allow('monitoring'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ status: z.enum(['acknowledged', 'investigating', 'monitoring', 'closed']) }), req.body)
  const a = await SystemAlert.findByIdAndUpdate(oid(req.params.id), { ...d, acknowledgedBy: `${req.user.firstName} ${req.user.lastName}`, ...(d.status === 'closed' ? { closedAt: new Date() } : {}) }, { new: true })
  if (!a) throw new HttpError(404, 'Alert not found')
  await platformAudit(req, { action: `alert_${d.status}`, category: 'monitoring', entityType: 'SystemAlert', entity: a._id, entityName: a.message })
  res.json({ alert: a })
}))

export default router

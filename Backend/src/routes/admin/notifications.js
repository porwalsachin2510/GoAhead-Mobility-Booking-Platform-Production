import { Router } from 'express'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { allow, platformAudit } from '../../middleware/platform.js'
import { AuditLog } from '../../models/Operations.js'
import { NotificationDelivery, NotificationRule, NotificationTemplate } from '../../models/Platform.js'
import { notifyEvent, render, sendDelivery } from '../../services/notify.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { daysAgo, eq, listPage, oid, textFilter } from './common.js'

const router = Router()
const actor = (req) => `${req.user.firstName} ${req.user.lastName}`

router.get('/', allow('notifications'), asyncHandler(async (req, res) => {
  const today = new Date(new Date().setHours(0, 0, 0, 0))
  const [byStatus, byChannel, trend, rules, templates, failed, audit] = await Promise.all([
    NotificationDelivery.aggregate([{ $match: { createdAt: { $gte: today } } }, { $group: { _id: '$status', n: { $sum: 1 }, opened: { $sum: { $cond: ['$opened', 1, 0] } } } }]),
    NotificationDelivery.aggregate([{ $match: { createdAt: { $gte: today } } }, { $group: { _id: '$channel', n: { $sum: 1 } } }]),
    NotificationDelivery.aggregate([{ $match: { createdAt: { $gte: daysAgo(7) } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, sent: { $sum: 1 }, delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } } } }, { $sort: { _id: 1 } }]),
    NotificationRule.find().sort({ event: 1 }).lean(),
    NotificationTemplate.find().sort({ key: 1 }).lean(),
    NotificationDelivery.aggregate([{ $match: { status: { $in: ['failed', 'bounced', 'retrying'] }, createdAt: { $gte: daysAgo(7) } } }, { $group: { _id: { template: '$templateKey', status: '$status', channel: '$channel' }, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 8 }]),
    AuditLog.find({ category: 'notification' }).sort({ createdAt: -1 }).limit(6).lean(),
  ])
  const s = Object.fromEntries(byStatus.map((x) => [x._id, x]))
  const total = byStatus.reduce((a, x) => a + x.n, 0)
  const opened = byStatus.reduce((a, x) => a + x.opened, 0)
  res.json({
    kpis: { total, delivered: s.delivered?.n || 0, failed: (s.failed?.n || 0) + (s.bounced?.n || 0), pending: (s.queued?.n || 0) + (s.retrying?.n || 0), opened, deliveryRate: total ? Math.round(((s.delivered?.n || 0) / total) * 1000) / 10 : 0 },
    byChannel: byChannel.map((c) => ({ channel: c._id, count: c.n })), trend: trend.map((t) => ({ day: t._id, sent: t.sent, delivered: t.delivered })),
    rules, templates, failed: failed.map((f) => ({ ...f._id, count: f.n })),
    audit: audit.map((a) => ({ at: a.createdAt, actor: a.actorName, action: a.action, entity: a.entityName })),
    providers: [
      { channel: 'email', provider: env.mail.provider, configured: Boolean(env.mail.apiKey || env.mail.smtpHost), from: env.mail.from },
      { channel: 'sms', provider: 'twilio', configured: Boolean(env.sms?.accountSid && env.sms?.authToken) },
      { channel: 'whatsapp', provider: 'meta', configured: Boolean(env.whatsapp?.token) },
    ],
  })
}))

router.get('/deliveries', allow('notifications'), asyncHandler(async (req, res) => {
  const f = { ...eq(req.query.status, 'status'), ...eq(req.query.channel, 'channel'), ...textFilter(req.query.q, ['notificationId', 'recipient', 'event', 'providerMessageId']) }
  res.json(await listPage(NotificationDelivery, f, req))
}))

router.post('/deliveries/:id/retry', allow('notifications', 'write'), asyncHandler(async (req, res) => {
  const d = await NotificationDelivery.findById(oid(req.params.id))
  if (!d) throw new HttpError(404, 'Delivery not found')
  if (d.status === 'delivered') throw new HttpError(409, 'Already delivered')
  if (d.status === 'bounced') throw new HttpError(422, 'Permanent bounces are suppressed and cannot be retried')
  const tpl = d.templateKey ? await NotificationTemplate.findOne({ key: d.templateKey }).lean() : null
  await sendDelivery(d, { subject: tpl?.subject || d.event, body: tpl?.body || '' })
  res.json({ delivery: d })
}))

const templateSchema = z.object({
  key: z.string().trim().regex(/^[A-Z0-9_-]{3,40}$/i), name: z.string().trim().min(2).max(80), language: z.string().max(10).default('en'),
  channels: z.array(z.enum(['email', 'sms', 'whatsapp', 'in_app'])).min(1), subject: z.string().max(200).default(''), body: z.string().min(1).max(20000), status: z.enum(['draft', 'published']).default('draft'),
})

router.post('/templates', allow('notifications', 'write'), asyncHandler(async (req, res) => {
  const d = validate(templateSchema, req.body)
  if (await NotificationTemplate.exists({ key: d.key })) throw new HttpError(409, 'Template key already exists')
  const t = await NotificationTemplate.create({ ...d, updatedBy: actor(req) })
  await platformAudit(req, { action: 'template_created', category: 'notification', entityType: 'NotificationTemplate', entity: t._id, entityName: t.key })
  res.status(201).json({ template: t })
}))

router.patch('/templates/:id', allow('notifications', 'write'), asyncHandler(async (req, res) => {
  const d = validate(templateSchema.partial().omit({ key: true }), req.body)
  const t = await NotificationTemplate.findById(oid(req.params.id))
  if (!t) throw new HttpError(404, 'Template not found')
  Object.assign(t, d, { updatedBy: actor(req) })
  t.version += 1
  await t.save()
  await platformAudit(req, { action: 'template_updated', category: 'notification', entityType: 'NotificationTemplate', entity: t._id, entityName: t.key, message: `v${t.version}` })
  res.json({ template: t })
}))

router.post('/templates/:id/preview', allow('notifications'), asyncHandler(async (req, res) => {
  const t = await NotificationTemplate.findById(oid(req.params.id)).lean()
  if (!t) throw new HttpError(404, 'Template not found')
  const vars = { travellerName: 'John Tan', bookingRef: 'BK-2026-0001', organisation: 'Acme Global Services', ...req.body?.vars }
  res.json({ subject: render(t.subject, vars), body: render(t.body, vars) })
}))

router.patch('/rules/:id', allow('notifications', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ active: z.boolean().optional(), channels: z.array(z.enum(['email', 'sms', 'whatsapp', 'in_app'])).min(1).optional(), templateKey: z.string().max(40).optional() }), req.body)
  const r = await NotificationRule.findByIdAndUpdate(oid(req.params.id), d, { new: true })
  if (!r) throw new HttpError(404, 'Rule not found')
  await platformAudit(req, { action: 'notification_rule_updated', category: 'notification', entityType: 'NotificationRule', entity: r._id, entityName: r.event })
  res.json({ rule: r })
}))

router.post('/test', allow('notifications', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ event: z.string().max(60), recipient: z.string().email(), channel: z.enum(['email', 'sms', 'whatsapp']).default('email') }), req.body)
  const out = await notifyEvent(d.event, { recipient: d.recipient, channel: d.channel, vars: { travellerName: req.user.firstName, bookingRef: 'TEST-0001' } })
  await platformAudit(req, { action: 'test_notification_sent', category: 'notification', entityType: 'NotificationDelivery', entityName: d.recipient })
  res.json({ deliveries: out })
}))

export default router

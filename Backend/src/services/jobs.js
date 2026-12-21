import crypto from 'node:crypto'
import mongoose from 'mongoose'
import { env } from '../config/env.js'
import { Booking, Invoice } from '../models/Operations.js'
import { JobRun, NotificationDelivery, Payment, Provider, ReconciliationException, ReconciliationJob, SystemAlert } from '../models/Platform.js'
import { callProvider, isConfigured } from '../providers/gateway.js'

export const JOB_TYPES = {
  booking_reconciliation: { label: 'Booking reconciliation', queue: 'reconciliation', everyMin: 30 },
  provider_health: { label: 'Supplier health check', queue: 'supplier_sync', everyMin: 10 },
  ticketing_deadline_monitor: { label: 'Ticketing deadline monitor', queue: 'scheduled', everyMin: 15 },
  invoice_ageing: { label: 'Invoice ageing update', queue: 'scheduled', everyMin: 60 },
  payment_reconciliation: { label: 'Payment reconciliation', queue: 'reconciliation', everyMin: 60 },
  notification_retry: { label: 'Failed notification retry', queue: 'email', everyMin: 15 },
  backup_check: { label: 'Backup & database check', queue: 'scheduled', everyMin: 360 },
}

const HANDLERS = {
  async booking_reconciliation() {
    const pending = await Booking.find({ $or: [{ outcome: 'unknown' }, { status: 'booking_pending', createdAt: { $lt: new Date(Date.now() - 15 * 60000) } }] }).limit(50)
    let discrepancies = 0
    const batchId = `REC-${new Date().toISOString().slice(0, 10)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
    for (const b of pending) {
      const provider = b.providerCode && (await Provider.findOne({ code: b.providerCode }))
      if (!provider || !b.providerRef) {
        discrepancies++
        await ReconciliationException.updateOne({ booking: b._id, status: { $in: ['open', 'investigating'] } }, { $setOnInsert: { caseId: `EXC-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(1).toString('hex')}`, bookingRef: b.reference, providerCode: b.providerCode, organization: b.organization, type: 'missing_reference', internalState: { status: b.status }, providerState: { status: 'unknown' }, amountInternal: b.amount, currency: b.currency } }, { upsert: true })
        continue
      }
      try {
        const res = await callProvider(provider, 'retrieve', { providerRef: b.providerRef }, { organization: b.organization })
        if (res.status === 'confirmed') {
          b.status = b.type === 'flight' ? 'confirmed' : 'supplier_confirmed'
          b.outcome = 'known'
          b.events.push({ type: 'reconciled', message: 'Supplier record confirmed by reconciliation job', actor: 'System' })
          await b.save()
          await ReconciliationException.updateMany({ booking: b._id, status: { $ne: 'resolved' } }, { status: 'auto_reconciled', resolution: 'Supplier confirmed', resolvedAt: new Date(), resolvedBy: 'System' })
        } else discrepancies++
      } catch {
        discrepancies++
      }
    }
    await ReconciliationJob.create({ batchId, type: 'booking', windowFrom: new Date(Date.now() - 86400000), windowTo: new Date(), bookingsQueried: pending.length, discrepancies, discrepancyType: 'Unknown Booking Outcome', status: discrepancies ? 'investigating' : 'completed', owner: 'System', startedAt: new Date(), finishedAt: new Date() })
    return { queried: pending.length, discrepancies }
  },

  async provider_health() {
    const providers = await Provider.find({ status: 'active' })
    let down = 0
    for (const p of providers) {
      if (!isConfigured(p)) {
        await Provider.updateOne({ _id: p._id }, { health: 'unknown' })
        continue
      }
      try {
        await callProvider(p, 'health', {})
      } catch (err) {
        down++
        await SystemAlert.create({ severity: 'high', service: `Supplier ${p.code}`, message: `${p.name} health check failed: ${String(err.message).slice(0, 120)}` })
      }
    }
    return { checked: providers.length, discrepancies: down }
  },

  async ticketing_deadline_monitor() {
    const soon = await Booking.countDocuments({ type: 'flight', status: 'confirmed', ticketingDeadline: { $gte: new Date(), $lte: new Date(Date.now() + 6 * 3600000) } })
    if (soon) await SystemAlert.create({ severity: 'medium', service: 'Ticketing', message: `${soon} booking(s) reach ticketing deadline within 6 hours` })
    return { discrepancies: soon }
  },

  async invoice_ageing() {
    const res = await Invoice.updateMany({ status: { $in: ['issued', 'due', 'partially_paid'] }, dueDate: { $lt: new Date() } }, { status: 'overdue' })
    return { discrepancies: res.modifiedCount }
  },

  async payment_reconciliation() {
    const stale = await Payment.countDocuments({ authStatus: 'authorized', settlementStatus: 'pending', createdAt: { $lt: new Date(Date.now() - 2 * 86400000) } })
    await Payment.updateMany({ authStatus: 'authorized', settlementStatus: 'pending', createdAt: { $lt: new Date(Date.now() - 2 * 86400000) } }, { reconciliation: 'exception' })
    return { discrepancies: stale }
  },

  async notification_retry() {
    const { sendDelivery } = await import('./notify.js')
    const failed = await NotificationDelivery.find({ status: { $in: ['failed', 'retrying'] }, attempts: { $lt: 5 } }).limit(20)
    let stillFailing = 0
    for (const d of failed) {
      const ok = await sendDelivery(d)
      if (!ok) stillFailing++
    }
    return { discrepancies: stillFailing, retried: failed.length }
  },

  async backup_check() {
    const ok = mongoose.connection.readyState === 1
    if (!ok) throw new Error('Database not connected')
    await mongoose.connection.db.admin().ping()
    return { discrepancies: 0 }
  },
}

export async function runJob(type, { owner = 'System', retryOf } = {}) {
  const meta = JOB_TYPES[type]
  if (!meta) throw Object.assign(new Error('Unknown job type'), { status: 404 })
  const job = await JobRun.create({ jobId: `JOB-${new Date().toISOString().slice(0, 10)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, type, queue: meta.queue, relatedEntity: meta.label, status: 'processing', attempts: (retryOf?.attempts || 0) + 1, owner, startedAt: new Date() })
  const started = Date.now()
  try {
    const result = await HANDLERS[type]()
    Object.assign(job, { status: 'completed', result, discrepancies: result?.discrepancies || 0, finishedAt: new Date(), durationMs: Date.now() - started })
  } catch (err) {
    Object.assign(job, { status: job.attempts >= job.maxAttempts ? 'dead_letter' : 'failed', lastError: String(err.message).slice(0, 300), finishedAt: new Date(), durationMs: Date.now() - started })
  }
  await job.save()
  return job
}

let started = false
export function startScheduler() {
  if (started || !env.jobsEnabled) return
  started = true
  for (const [type, meta] of Object.entries(JOB_TYPES)) {
    const t = setInterval(() => runJob(type).catch((e) => console.error(`Job ${type} failed`, e.message)), meta.everyMin * 60000)
    t.unref()
  }
  console.log('Background job scheduler started')
}

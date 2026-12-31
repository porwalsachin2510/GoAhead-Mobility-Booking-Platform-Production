import { Router } from 'express'
import { z } from 'zod'
import { allow, platformAudit } from '../../middleware/platform.js'
import { Booking, Invoice } from '../../models/Operations.js'
import { Refund, ReportDefinition, ReportRun, ProviderApiLog, ReconciliationException } from '../../models/Platform.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { oid, sendCsv } from './common.js'

const router = Router()
const round = (n) => Math.round((n || 0) * 100) / 100
const LIVE = { $nin: ['cancelled', 'failed', 'rejected', 'draft'] }

function scope(req) {
  const m = {}
  const { from, to, organization, type, status } = req.query
  if (from || to) { m.createdAt = {}; if (from && !Number.isNaN(Date.parse(from))) m.createdAt.$gte = new Date(from); if (to && !Number.isNaN(Date.parse(to))) m.createdAt.$lte = new Date(new Date(to).getTime() + 86399999) }
  if (organization && organization !== 'all') m.organization = oid(organization)
  if (type && type !== 'all') m.type = type
  if (status && status !== 'all') m.status = status
  return m
}

router.get('/analytics', allow('reports'), asyncHandler(async (req, res) => {
  const m = scope(req)
  const live = { ...m, status: m.status || LIVE }
  const [totals, byVertical, monthly, byOrg, byDept, policy, supplier, refunds, ageing, recon] = await Promise.all([
    Booking.aggregate([{ $match: live }, { $group: { _id: null, spend: { $sum: '$amount' }, n: { $sum: 1 } } }]),
    Booking.aggregate([{ $match: live }, { $group: { _id: '$type', n: { $sum: 1 }, spend: { $sum: '$amount' } } }]),
    Booking.aggregate([{ $match: live }, { $group: { _id: { m: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, t: '$type' }, spend: { $sum: '$amount' } } }, { $sort: { '_id.m': 1 } }]),
    Booking.aggregate([{ $match: live }, { $group: { _id: '$organization', n: { $sum: 1 }, spend: { $sum: '$amount' }, exceptions: { $sum: { $cond: [{ $eq: ['$policyStatus', 'out_of_policy'] }, 1, 0] } } } }, { $sort: { spend: -1 } }, { $limit: 8 }, { $lookup: { from: 'organizations', localField: '_id', foreignField: '_id', as: 'o' } }]),
    Booking.aggregate([{ $match: live }, { $group: { _id: '$department', spend: { $sum: '$amount' } } }, { $sort: { spend: -1 } }, { $limit: 6 }, { $lookup: { from: 'departments', localField: '_id', foreignField: '_id', as: 'd' } }]),
    Booking.aggregate([{ $match: m }, { $group: { _id: { p: '$policyStatus', a: { $eq: ['$status', 'awaiting_approval'] } }, n: { $sum: 1 } } }]),
    Booking.aggregate([{ $match: { ...m, providerCode: { $exists: true } } }, { $group: { _id: '$providerCode', n: { $sum: 1 }, ok: { $sum: { $cond: [{ $in: ['$status', ['confirmed', 'ticketed', 'supplier_confirmed', 'completed']] }, 1, 0] } }, cx: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } } } }]),
    Refund.aggregate([{ $group: { _id: '$status', requested: { $sum: '$requested' }, processed: { $sum: '$processed' } } }]),
    Invoice.aggregate([{ $match: { status: { $in: ['issued', 'due', 'partially_paid', 'overdue'] } } }, { $project: { due: { $subtract: ['$amount', '$paidAmount'] }, age: { $divide: [{ $subtract: [new Date(), { $ifNull: ['$dueDate', new Date()] }] }, 86400000] } } }, { $bucket: { groupBy: '$age', boundaries: [-100000, 31, 61, 91, 121, 100000], default: 'other', output: { v: { $sum: '$due' }, n: { $sum: 1 } } } }]),
    ReconciliationException.aggregate([{ $group: { _id: '$type', n: { $sum: 1 }, variance: { $sum: { $abs: { $subtract: [{ $ifNull: ['$amountProvider', 0] }, { $ifNull: ['$amountInternal', 0] }] } } } } }]),
  ])
  const latency = await ProviderApiLog.aggregate([{ $match: { createdAt: m.createdAt || { $gte: new Date(Date.now() - 30 * 86400000) } } }, { $group: { _id: '$providerCode', avg: { $avg: '$durationMs' }, n: { $sum: 1 }, ok: { $sum: { $cond: ['$ok', 1, 0] } } } }])
  const t = totals[0] || { spend: 0, n: 0 }
  const pol = { in: 0, approval: 0, out: 0 }
  for (const p of policy) { if (p._id.a) pol.approval += p.n; else if (p._id.p === 'out_of_policy') pol.out += p.n; else pol.in += p.n }
  const polTotal = pol.in + pol.approval + pol.out
  const labels = ['0 - 30 Days', '31 - 60 Days', '61 - 90 Days', '91 - 120 Days', '> 120 Days']
  const months = [...new Set(monthly.map((x) => x._id.m))]
  res.json({
    kpis: { spend: round(t.spend), bookings: t.n, average: t.n ? round(t.spend / t.n) : 0, compliance: polTotal ? round((pol.in / polTotal) * 100) : null, refundsPending: round(refunds.filter((r) => r._id !== 'processed' && r._id !== 'rejected').reduce((s, r) => s + r.requested, 0)) },
    byVertical: byVertical.map((v) => ({ vertical: v._id, count: v.n, spend: round(v.spend) })),
    trend: months.map((mo) => ({ month: mo, ...Object.fromEntries(['flight', 'hotel', 'ground'].map((k) => [k, round(monthly.find((x) => x._id.m === mo && x._id.t === k)?.spend)])) })),
    byOrganisation: byOrg.map((o) => ({ organisation: o.o[0]?.tradingName || o.o[0]?.legalName || 'Unknown', bookings: o.n, spend: round(o.spend), average: round(o.spend / o.n), exceptions: o.exceptions })),
    byDepartment: byDept.map((d) => ({ department: d.d[0]?.name || 'Unassigned', spend: round(d.spend) })),
    policy: { ...pol, total: polTotal },
    suppliers: supplier.map((s) => { const l = latency.find((x) => x._id === s._id); return { provider: s._id, bookings: s.n, confirmationRate: round((s.ok / s.n) * 100), cancellationRate: round((s.cx / s.n) * 100), avgMs: l ? Math.round(l.avg) : null, sla: l ? round((l.ok / l.n) * 100) : null } }),
    refunds: refunds.map((r) => ({ status: r._id, requested: round(r.requested), processed: round(r.processed) })),
    ageing: ageing.filter((a) => a._id !== 'other').map((a, i) => ({ bucket: labels[i], invoices: a.n, amount: round(a.v) })),
    reconciliation: recon.map((r) => ({ type: r._id, count: r.n, variance: round(r.variance) })),
  })
}))

const GENERATORS = {
  booking_summary: async (m) => ({ rows: await Booking.find(m).sort({ createdAt: -1 }).limit(20000).populate('organization', 'legalName').lean(), cols: [['Reference', 'reference'], ['Type', 'type'], ['Organisation', (r) => r.organization?.legalName], ['Status', 'status'], ['Policy', 'policyStatus'], ['Amount', 'amount'], ['Currency', 'currency'], ['Supplier', 'supplier'], ['Created', 'createdAt']] }),
  invoice_receivables: async (m) => ({ rows: await Invoice.find(m.organization ? { organization: m.organization } : {}).sort({ issuedAt: -1 }).limit(20000).populate('organization', 'legalName').lean(), cols: [['Number', 'number'], ['Organisation', (r) => r.organization?.legalName], ['Issued', 'issuedAt'], ['Due', 'dueDate'], ['Amount', 'amount'], ['Paid', 'paidAmount'], ['Status', 'status'], ['Currency', 'currency']] }),
  refund_reconciliation: async () => ({ rows: await Refund.find().sort({ createdAt: -1 }).limit(20000).lean(), cols: [['Reference', 'reference'], ['Booking', 'bookingRef'], ['Requested', 'requested'], ['Processed', 'processed'], ['Currency', 'currency'], ['Status', 'status'], ['Supplier confirmed', 'supplierConfirmed']] }),
  supplier_performance: async (m) => ({ rows: await Booking.aggregate([{ $match: { ...m, providerCode: { $exists: true } } }, { $group: { _id: '$providerCode', bookings: { $sum: 1 }, spend: { $sum: '$amount' }, cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } } } }]), cols: [['Provider', '_id'], ['Bookings', 'bookings'], ['Spend', 'spend'], ['Cancelled', 'cancelled']] }),
  policy_compliance: async (m) => ({ rows: await Booking.find({ ...m, policyStatus: 'out_of_policy' }).limit(20000).lean(), cols: [['Reference', 'reference'], ['Type', 'type'], ['Amount', 'amount'], ['Status', 'status'], ['Reasons', (r) => (r.offerSnapshot?.policyReasons || []).join('; ')]] }),
}

router.get('/library', allow('reports'), asyncHandler(async (_req, res) => {
  const [definitions, runs] = await Promise.all([ReportDefinition.find().sort({ name: 1 }).lean(), ReportRun.find().sort({ createdAt: -1 }).limit(10).lean()])
  res.json({ definitions, runs, available: Object.keys(GENERATORS) })
}))

router.get('/run/:key', allow('reports'), asyncHandler(async (req, res) => {
  const key = String(req.params.key)
  const gen = GENERATORS[key]
  if (!gen) throw new HttpError(404, 'Unknown report')
  const def = await ReportDefinition.findOne({ key })
  const run = await ReportRun.create({ reportKey: key, reportName: def?.name || key, requestedBy: `${req.user.firstName} ${req.user.lastName}`, filters: req.query })
  try {
    const { rows, cols } = await gen(scope(req))
    run.status = 'completed'; run.rows = rows.length
    await run.save()
    if (def) { def.lastGeneratedAt = new Date(); await def.save() }
    await platformAudit(req, { action: 'report_generated', category: 'export', entityType: 'ReportRun', entity: run._id, entityName: key, message: `${rows.length} rows` })
    sendCsv(res, `${key}-${new Date().toISOString().slice(0, 10)}.csv`, rows, cols.map(([label, value]) => ({ label, value })))
  } catch (err) {
    run.status = 'failed'; run.error = err.message
    await run.save()
    throw err
  }
}))

router.patch('/library/:id', allow('reports'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ scheduleEnabled: z.boolean().optional(), schedule: z.string().max(80).optional() }), req.body)
  const def = await ReportDefinition.findByIdAndUpdate(oid(req.params.id), d, { new: true })
  if (!def) throw new HttpError(404, 'Report not found')
  await platformAudit(req, { action: 'report_schedule_updated', category: 'reports', entityType: 'ReportDefinition', entity: def._id, entityName: def.key })
  res.json({ definition: def })
}))

export default router

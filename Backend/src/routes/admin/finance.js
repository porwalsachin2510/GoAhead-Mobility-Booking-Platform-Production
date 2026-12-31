import { Router } from 'express'
import { z } from 'zod'
import { allow, platformAudit, ref, requireReason } from '../../middleware/platform.js'
import { Booking, Invoice } from '../../models/Operations.js'
import { Organization } from '../../models/Organization.js'
import { CreditNote, Payment, Refund, SupplierStatement } from '../../models/Platform.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { dateRange, eq, listPage, oid, orgFilter, sendCsv, textFilter } from './common.js'

const router = Router()
const OPEN = ['issued', 'due', 'partially_paid', 'overdue']
const round = (n) => Math.round((n || 0) * 100) / 100
const actor = (req) => `${req.user.firstName} ${req.user.lastName}`
const orgPop = { path: 'organization', select: 'legalName tradingName' }

const invoiceRow = (i) => {
  const due = round((i.amount || 0) - (i.paidAmount || 0))
  const overdueDays = i.dueDate && due > 0 ? Math.floor((Date.now() - new Date(i.dueDate)) / 86400000) : 0
  return { id: i._id, number: i.number, organisation: i.organization?.tradingName || i.organization?.legalName, legalEntity: i.organization?.legalName, issuedAt: i.issuedAt, dueDate: i.dueDate, currency: i.currency, amount: i.amount, paid: i.paidAmount || 0, due, status: overdueDays > 0 && OPEN.includes(i.status) ? 'overdue' : i.status, ageingDays: overdueDays }
}

function invoiceFilter(req) {
  return { ...orgFilter(req), ...eq(req.query.currency, 'currency'), ...eq(req.query.status, 'status'), ...dateRange(req, 'issuedAt'), ...textFilter(req.query.q, ['number', 'description']) }
}

router.get('/summary', allow('finance'), asyncHandler(async (req, res) => {
  const match = { ...orgFilter(req), status: { $in: OPEN } }
  const now = new Date()
  const [outstanding, overdue, refunds, recon, review, credit, ageing, payStatus, monthly] = await Promise.all([
    Invoice.aggregate([{ $match: match }, { $group: { _id: null, v: { $sum: { $subtract: ['$amount', '$paidAmount'] } }, n: { $sum: 1 } } }]),
    Invoice.aggregate([{ $match: { ...match, dueDate: { $lt: now } } }, { $group: { _id: null, v: { $sum: { $subtract: ['$amount', '$paidAmount'] } }, n: { $sum: 1 } } }]),
    Refund.aggregate([{ $match: { status: { $in: ['requested', 'supplier_pending', 'approved'] } } }, { $group: { _id: null, v: { $sum: '$requested' }, n: { $sum: 1 } } }]),
    SupplierStatement.aggregate([{ $match: { status: { $ne: 'matched' } } }, { $group: { _id: null, v: { $sum: { $abs: { $subtract: ['$providerAmount', '$internalAmount'] } } }, n: { $sum: 1 } } }]),
    Payment.countDocuments({ $or: [{ reconciliation: 'exception' }, { authStatus: 'failed' }] }),
    Organization.aggregate([{ $match: { kind: { $ne: 'platform' }, ...orgFilter(req, '_id') } }, { $group: { _id: null, v: { $sum: '$commercial.creditLimit' } } }]),
    Invoice.aggregate([{ $match: match }, { $project: { due: { $subtract: ['$amount', '$paidAmount'] }, age: { $divide: [{ $subtract: [now, { $ifNull: ['$dueDate', now] }] }, 86400000] } } },
      { $bucket: { groupBy: '$age', boundaries: [-100000, 31, 61, 91, 121, 100000], default: 'other', output: { v: { $sum: '$due' }, n: { $sum: 1 } } } }]),
    Payment.aggregate([{ $group: { _id: '$settlementStatus', n: { $sum: 1 } } }]),
    Invoice.aggregate([{ $match: { issuedAt: { $gte: new Date(now.getFullYear(), now.getMonth() - 5, 1) } } }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$issuedAt' } }, billed: { $sum: '$amount' }, collected: { $sum: '$paidAmount' } } }, { $sort: { _id: 1 } }]),
  ])
  const spend = await Booking.aggregate([{ $match: { createdAt: { $gte: new Date(now.getFullYear(), now.getMonth() - 5, 1) }, status: { $nin: ['cancelled', 'failed', 'rejected'] } } }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, supplier: { $sum: { $ifNull: ['$ledger.supplierCost', '$amount'] } } } }])
  const labels = ['0 – 30 days', '31 – 60 days', '61 – 90 days', '91 – 120 days', '120+ days']
  const used = round(outstanding[0]?.v)
  const limit = round(credit[0]?.v)
  res.json({
    kpis: { outstanding: used, invoices: outstanding[0]?.n || 0, creditExposure: limit, overdue: round(overdue[0]?.v), overdueCount: overdue[0]?.n || 0, refundsPending: round(refunds[0]?.v), refundsCount: refunds[0]?.n || 0, reconciliation: round(recon[0]?.v), reconCount: recon[0]?.n || 0, paymentsReview: review },
    credit: { limit, used, available: round(Math.max(0, limit - used)), utilisation: limit ? round((used / limit) * 100) : 0 },
    ageing: ageing.filter((b) => b._id !== 'other').map((b, i) => ({ label: labels[i] || String(b._id), amount: round(b.v), count: b.n })),
    paymentStatus: payStatus.map((p) => ({ status: p._id, count: p.n })),
    monthly: monthly.map((m) => ({ month: m._id, billed: round(m.billed), collected: round(m.collected), supplier: round(spend.find((s) => s._id === m._id)?.supplier) })),
  })
}))

router.get('/invoices', allow('finance'), asyncHandler(async (req, res) => {
  res.json(await listPage(Invoice, invoiceFilter(req), req, { sort: { issuedAt: -1 }, populate: orgPop, map: invoiceRow }))
}))

router.get('/invoices/export', allow('finance'), asyncHandler(async (req, res) => {
  const rows = (await Invoice.find(invoiceFilter(req)).sort({ issuedAt: -1 }).limit(10000).populate(orgPop).lean()).map(invoiceRow)
  await platformAudit(req, { action: 'invoices_exported', category: 'export', entityType: 'Invoice', message: `${rows.length} rows` })
  sendCsv(res, 'invoices.csv', rows, ['number', 'organisation', 'issuedAt', 'dueDate', 'currency', 'amount', 'paid', 'due', 'status', 'ageingDays'].map((k) => ({ label: k, value: k })))
}))

router.get('/invoices/:id', allow('finance'), asyncHandler(async (req, res) => {
  const inv = await Invoice.findById(oid(req.params.id)).populate({ path: 'organization', select: 'legalName tradingName billing registeredAddress legal' }).lean()
  if (!inv) throw new HttpError(404, 'Invoice not found')
  const payments = await Payment.find({ invoice: inv._id }).sort({ createdAt: -1 }).lean()
  res.json({ invoice: { ...invoiceRow(inv), description: inv.description, billingEntity: inv.organization?.legalName, billingAddress: inv.organization?.billing?.address || inv.organization?.registeredAddress, taxId: inv.organization?.legal?.taxId ? `${inv.organization.legal.taxId.slice(0, 4)}****` : '', stripePayments: inv.payments }, payments })
}))

router.get('/payments', allow('finance'), asyncHandler(async (req, res) => {
  const f = { ...orgFilter(req), ...eq(req.query.provider, 'provider'), ...eq(req.query.status, 'settlementStatus'), ...textFilter(req.query.q, ['reference', 'bookingRef', 'providerRef']) }
  res.json(await listPage(Payment, f, req, { populate: orgPop }))
}))

router.get('/refunds', allow('finance'), asyncHandler(async (req, res) => {
  res.json(await listPage(Refund, { ...orgFilter(req), ...eq(req.query.status, 'status') }, req, { populate: orgPop }))
}))

router.post('/refunds', allow('finance', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ bookingId: z.string(), amount: z.number().positive().max(1e9), reason: z.string().min(5).max(300) }), req.body)
  const booking = await Booking.findById(oid(d.bookingId))
  if (!booking) throw new HttpError(404, 'Booking not found')
  const already = await Refund.aggregate([{ $match: { booking: booking._id, status: { $ne: 'rejected' } } }, { $group: { _id: null, v: { $sum: '$requested' } } }])
  const paid = booking.ledger?.total ?? booking.amount
  if (round((already[0]?.v || 0) + d.amount) > round(paid)) throw new HttpError(422, `Refunds cannot exceed the booking total of ${paid} ${booking.currency}`)
  const refund = await Refund.create({ reference: ref('REF'), organization: booking.organization, booking: booking._id, bookingRef: booking.reference, requested: round(d.amount), currency: booking.currency, reason: d.reason, status: 'supplier_pending', requestedBy: actor(req) })
  await platformAudit(req, { action: 'refund_requested', category: 'finance', entityType: 'Refund', entity: refund._id, entityName: refund.reference, reason: d.reason, privileged: true, targetOrganization: booking.organization })
  res.status(201).json({ refund })
}))

router.patch('/refunds/:id', allow('finance', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ action: z.enum(['supplier_confirmed', 'process', 'reject']), processed: z.number().min(0).optional(), reason: z.string().optional() }), req.body)
  const reason = requireReason(req.body)
  const refund = await Refund.findById(oid(req.params.id))
  if (!refund) throw new HttpError(404, 'Refund not found')
  if (['processed', 'rejected'].includes(refund.status)) throw new HttpError(409, `Refund already ${refund.status}`)
  if (d.action === 'supplier_confirmed') { refund.supplierConfirmed = true; refund.status = 'approved' }
  if (d.action === 'process') {
    // A refund request is not money returned: require supplier confirmation first.
    if (!refund.supplierConfirmed) throw new HttpError(422, 'Supplier has not confirmed this refund yet')
    const amount = round(d.processed ?? refund.requested)
    if (amount > refund.requested) throw new HttpError(422, 'Processed amount cannot exceed requested amount')
    refund.processed = amount
    refund.status = 'processed'
    refund.processedBy = actor(req)
    await CreditNote.create({ reference: ref('CN'), type: 'credit_note', organization: refund.organization, relatedRef: refund.bookingRef, amount: -amount, currency: refund.currency, status: 'issued', reason, createdBy: actor(req) })
  }
  if (d.action === 'reject') refund.status = 'rejected'
  await refund.save()
  await platformAudit(req, { action: `refund_${d.action}`, category: 'finance', entityType: 'Refund', entity: refund._id, entityName: refund.reference, reason, privileged: true, targetOrganization: refund.organization })
  res.json({ refund })
}))

router.get('/ledger', allow('finance'), asyncHandler(async (req, res) => {
  res.json(await listPage(CreditNote, { ...orgFilter(req), ...eq(req.query.type, 'type') }, req, { populate: orgPop }))
}))

router.post('/ledger', allow('finance', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ organization: z.string(), type: z.enum(['credit_note', 'adjustment', 'journal', 'write_off']), relatedRef: z.string().max(40).optional(), amount: z.number().refine((v) => v !== 0 && Math.abs(v) < 1e9), currency: z.string().length(3) }), req.body)
  const reason = requireReason(req.body)
  const entry = await CreditNote.create({ ...d, organization: oid(d.organization), amount: round(d.amount), reference: ref(d.type === 'journal' ? 'JE' : 'CN'), status: d.type === 'journal' ? 'posted' : 'issued', reason, createdBy: actor(req) })
  await platformAudit(req, { action: 'ledger_entry_created', category: 'finance', entityType: 'CreditNote', entity: entry._id, entityName: entry.reference, reason, privileged: true, targetOrganization: entry.organization })
  res.status(201).json({ entry })
}))

router.get('/statements', allow('finance'), asyncHandler(async (req, res) => {
  const items = await SupplierStatement.find(eq(req.query.status, 'status')).sort({ period: -1 }).limit(50).lean()
  res.json({ items: items.map((s) => ({ ...s, variance: round((s.providerAmount || 0) - (s.internalAmount || 0)) })) })
}))

router.patch('/statements/:id', allow('finance', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ status: z.enum(['in_review', 'matched', 'investigating', 'resolved']) }), req.body)
  const reason = requireReason(req.body)
  const s = await SupplierStatement.findByIdAndUpdate(oid(req.params.id), { status: d.status }, { new: true })
  if (!s) throw new HttpError(404, 'Statement not found')
  await platformAudit(req, { action: 'statement_status_changed', category: 'reconciliation', entityType: 'SupplierStatement', entity: s._id, entityName: `${s.supplierName} ${s.period}`, reason })
  res.json({ statement: s })
}))

export default router

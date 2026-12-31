import { Router } from 'express'
import Stripe from 'stripe'
import { rateLimit } from 'express-rate-limit'
import { env } from '../config/env.js'
import { Invoice, Notification } from '../models/Operations.js'
import { Organization } from '../models/Organization.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, assertObjectId, appLink } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'
import { mail } from '../utils/mailer.js'

const router = Router()
const PAYABLE = ['issued', 'due', 'partially_paid', 'overdue']
const ZERO_DECIMAL = new Set(['JPY', 'KRW', 'VND'])

let stripeClient
function stripe() {
  if (!env.stripe.secretKey) throw new HttpError(503, 'Payments are not configured')
  stripeClient ||= new Stripe(env.stripe.secretKey)
  return stripeClient
}

const toMinor = (amount, currency) => Math.round(amount * (ZERO_DECIMAL.has(currency) ? 1 : 100))
const outstanding = (inv) => Math.max(0, Math.round((inv.amount - (inv.paidAmount || 0)) * 100) / 100)
const effectiveStatus = (inv) =>
  PAYABLE.includes(inv.status) && inv.status !== 'overdue' && inv.dueDate && new Date(inv.dueDate) < new Date() ? 'overdue' : inv.status

// Fulfilment is driven only by Stripe's own session state, so it is safe to call from the
// redirect page, from list reconciliation, and on retries: a payment is applied exactly once.
async function settleSession(sessionId) {
  const session = await stripe().checkout.sessions.retrieve(sessionId)
  const invoiceId = session.metadata?.invoiceId
  if (!invoiceId) throw new HttpError(400, 'Unknown payment session')
  const invoice = await Invoice.findOne({ _id: invoiceId, 'payments.sessionId': session.id })
  if (!invoice) throw new HttpError(404, 'Payment not found')
  const payment = invoice.payments.find((p) => p.sessionId === session.id)

  if (payment.status === 'paid') return { invoice, payment, status: 'paid' }
  if (session.status === 'expired') {
    await Invoice.updateOne({ _id: invoice._id, 'payments.sessionId': session.id, 'payments.status': 'open' }, { $set: { 'payments.$.status': 'expired' } })
    return { invoice, payment, status: 'expired' }
  }
  if (session.payment_status !== 'paid') return { invoice, payment, status: 'open' }

  const expectedMinor = toMinor(payment.amount, payment.currency)
  const matches =
    session.amount_total === expectedMinor &&
    String(session.currency).toUpperCase() === payment.currency &&
    String(session.metadata?.organization) === String(invoice.organization) &&
    session.livemode === payment.livemode
  if (!matches) {
    await Invoice.updateOne({ _id: invoice._id, 'payments.sessionId': session.id }, { $set: { 'payments.$.status': 'failed' } })
    throw new HttpError(409, 'Payment details did not match the invoice and were not applied')
  }

  // Atomic transition guards against concurrent verification of the same session.
  const updated = await Invoice.findOneAndUpdate(
    { _id: invoice._id, payments: { $elemMatch: { sessionId: session.id, status: 'open' } } },
    {
      $set: { 'payments.$.status': 'paid', 'payments.$.settledAt': new Date(), 'payments.$.paymentIntentId': String(session.payment_intent || '') },
      $inc: { paidAmount: payment.amount },
    },
    { new: true },
  )
  if (!updated) {
    const fresh = await Invoice.findById(invoice._id)
    return { invoice: fresh, payment: fresh.payments.find((p) => p.sessionId === session.id), status: 'paid' }
  }
  const remaining = outstanding(updated)
  updated.status = remaining <= 0 ? 'paid' : 'partially_paid'
  if (remaining <= 0) updated.paidAt = new Date()
  await updated.save()

  const org = await Organization.findById(updated.organization).select('billing.email legalName')
  await Notification.create({ organization: updated.organization, kind: 'invoice', title: `Payment received for ${updated.number}`, message: `${payment.currency} ${payment.amount.toLocaleString('en-IN')} paid via card` }).catch(() => {})
  if (org?.billing?.email) mail.paymentReceipt({ to: org.billing.email, invoiceNumber: updated.number, amount: payment.amount, currency: payment.currency })
  return { invoice: updated, payment, status: 'paid' }
}

router.get(
  '/verify',
  rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false }),
  asyncHandler(async (req, res) => {
    const sessionId = String(req.query.session_id || '')
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) throw new HttpError(400, 'Invalid payment session')
    const { invoice, payment, status } = await settleSession(sessionId)
    res.json({ status, invoice: { number: invoice.number, status: invoice.status }, amount: payment.amount, currency: payment.currency })
  }),
)

router.use(requireAuth)

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const open = await Invoice.find({ organization: req.orgId, 'payments.status': 'open' }).select('payments').lean()
    for (const inv of open) {
      for (const p of inv.payments.filter((x) => x.status === 'open' && x.sessionId)) {
        await settleSession(p.sessionId).catch((err) => console.error('[stripe] reconcile failed', err.message))
      }
    }
    const filter = { organization: req.orgId }
    const status = String(req.query.status || '')
    const items = (await Invoice.find(filter).sort({ dueDate: -1 }).lean()).map((i) => ({ ...i, status: effectiveStatus(i), outstanding: outstanding(i), payments: i.payments?.map(({ sessionId, ...p }) => p) }))
    const visible = status ? items.filter((i) => (status === 'pending' ? ['issued', 'due', 'partially_paid'].includes(i.status) : i.status === status)) : items
    const sum = (list, f) => list.reduce((s, i) => s + f(i), 0)
    const byStatus = (s) => items.filter((i) => s.includes(i.status))
    res.json({
      items: visible,
      summary: {
        total: { count: items.length, amount: sum(items, (i) => i.amount) },
        paid: { count: byStatus(['paid']).length, amount: sum(items, (i) => i.paidAmount || 0) },
        pending: { count: byStatus(['issued', 'due', 'partially_paid']).length, amount: sum(byStatus(['issued', 'due', 'partially_paid']), outstanding) },
        overdue: { count: byStatus(['overdue']).length, amount: sum(byStatus(['overdue']), outstanding) },
      },
      paymentsEnabled: Boolean(env.stripe.secretKey),
    })
  }),
)

router.post(
  '/:id/checkout',
  requireRole(...ADMIN_ROLES, 'finance_admin'),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const invoice = await Invoice.findOne({ _id: req.params.id, organization: req.orgId })
    if (!invoice) throw new HttpError(404, 'Invoice not found')
    if (!PAYABLE.includes(invoice.status)) throw new HttpError(409, `This invoice is ${invoice.status} and cannot be paid`)
    const amount = outstanding(invoice)
    if (amount <= 0) throw new HttpError(409, 'Nothing is outstanding on this invoice')
    const currency = (invoice.currency || 'INR').toUpperCase()

    // Reuse a still-open session for the same amount instead of creating duplicates.
    const existing = invoice.payments.find((p) => p.status === 'open' && p.amount === amount && p.currency === currency)
    if (existing) {
      const session = await stripe().checkout.sessions.retrieve(existing.sessionId)
      if (session.status === 'open' && session.url) return res.json({ url: session.url })
      if (session.payment_status === 'paid') {
        await settleSession(existing.sessionId)
        throw new HttpError(409, 'This invoice has just been paid')
      }
      existing.status = 'expired'
      await invoice.save()
    }

    const org = await Organization.findById(req.orgId).select('legalName billing.email')
    const session = await stripe().checkout.sessions.create(
      {
        mode: 'payment',
        allowed_payment_method_types: ['card'],
        customer_email: org?.billing?.email || req.user.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: currency.toLowerCase(),
              unit_amount: toMinor(amount, currency),
              product_data: { name: `Invoice ${invoice.number}`, description: `${org?.legalName || 'Corporate account'} – GoAhead Mobility` },
            },
          },
        ],
        metadata: { invoiceId: String(invoice._id), organization: String(req.orgId), invoiceNumber: invoice.number },
        payment_intent_data: { metadata: { invoiceId: String(invoice._id), invoiceNumber: invoice.number } },
        success_url: await appLink(req, '/payments/result?session_id={CHECKOUT_SESSION_ID}'),
        cancel_url: await appLink(req, '/finance/invoices?payment=cancelled'),
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
      },
      { idempotencyKey: `invoice-checkout-v2-${invoice._id}-${toMinor(amount, currency)}-${invoice.payments.length}` },
    )
    invoice.payments.push({ sessionId: session.id, amount, currency, livemode: session.livemode, status: 'open', initiatedBy: actorName(req.user) })
    await invoice.save()
    await audit(req, { action: 'invoice.payment_started', entityType: 'organization', entity: req.orgId, entityName: invoice.number, message: `Card payment started for ${invoice.number}` })
    res.json({ url: session.url })
  }),
)

export default router

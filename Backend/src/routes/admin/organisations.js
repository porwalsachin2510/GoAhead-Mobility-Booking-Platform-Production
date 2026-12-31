import { Router } from 'express'
import { z } from 'zod'
import { allow, platformAudit, requireReason } from '../../middleware/platform.js'
import { AuditLog, Booking, Invoice } from '../../models/Operations.js'
import { Organization } from '../../models/Organization.js'
import { Branch, CostCentre, Department, TravelPolicy } from '../../models/Structure.js'
import { Invitation, User } from '../../models/User.js'
import { asyncHandler, HttpError, validate } from '../../utils/http.js'
import { daysAgo, eq, listPage, oid, sendCsv, textFilter } from './common.js'

const router = Router()
const tenant = { kind: { $ne: 'platform' } }

const summary = (o) => ({
  id: o._id, name: o.tradingName || o.legalName, legalName: o.legalName, tenantId: `ORG-${String(o.slug || o._id).toUpperCase().slice(0, 10)}`,
  country: o.registeredAddress?.country || o.country, industry: o.industry, domain: o.domain?.name, domainStatus: o.domain?.status,
  products: o.products, status: o.status, accountStatus: o.commercial?.accountStatus, onboardingStatus: o.onboarding?.status,
  contract: o.contract, owner: o.owner, creditLimit: o.commercial?.creditLimit || 0, currencies: o.commercial?.currencies, createdAt: o.createdAt,
})

function filters(req) {
  const q = req.query
  const f = { ...tenant, ...textFilter(q.q, ['legalName', 'tradingName', 'domain.name', 'owner.email']), ...eq(q.status, 'status'), ...eq(q.verification, 'domain.status'), ...eq(q.contract, 'contract.status') }
  if (q.region && q.region !== 'all') f['registeredAddress.country'] = q.region
  if (q.product && q.product !== 'all') f[`products.${q.product}`] = true
  return f
}

router.get('/', allow('organisations'), asyncHandler(async (req, res) => {
  const page = await listPage(Organization, filters(req), req, { sort: { updatedAt: -1 }, map: summary })
  const [active, onboarding, verified, total, hold, expiring, countries] = await Promise.all([
    Organization.countDocuments({ ...tenant, status: 'active' }),
    Organization.countDocuments({ ...tenant, status: 'onboarding' }),
    Organization.countDocuments({ ...tenant, 'domain.status': 'verified' }),
    Organization.countDocuments(tenant),
    Organization.countDocuments({ ...tenant, status: 'suspended' }),
    Organization.countDocuments({ ...tenant, 'contract.endDate': { $gte: new Date(), $lte: new Date(Date.now() + 90 * 86400000) } }),
    Organization.distinct('registeredAddress.country', tenant),
  ])
  const newThisMonth = await Organization.countDocuments({ ...tenant, createdAt: { $gte: daysAgo(30) } })
  res.json({ ...page, kpis: { active, newThisMonth, onboarding, verified, verifiedPct: total ? Math.round((verified / total) * 1000) / 10 : 0, hold, expiring }, regions: countries.filter(Boolean) })
}))

router.get('/export', allow('organisations'), asyncHandler(async (req, res) => {
  const rows = (await Organization.find(filters(req)).limit(5000).lean()).map(summary)
  await platformAudit(req, { action: 'organisations_exported', category: 'export', entityType: 'Organization', message: `${rows.length} rows` })
  sendCsv(res, 'organisations.csv', rows, [
    { label: 'Tenant ID', value: 'tenantId' }, { label: 'Name', value: 'name' }, { label: 'Legal entity', value: 'legalName' }, { label: 'Country', value: 'country' },
    { label: 'Domain', value: 'domain' }, { label: 'Domain status', value: 'domainStatus' }, { label: 'Status', value: 'status' }, { label: 'Contract', value: (r) => r.contract?.status },
    { label: 'Owner', value: (r) => r.owner?.email },
  ])
}))

router.get('/:id', allow('organisations'), asyncHandler(async (req, res) => {
  const id = oid(req.params.id)
  const org = await Organization.findOne({ _id: id, ...tenant }).lean()
  if (!org) throw new HttpError(404, 'Organisation not found')
  const [users, invites, departments, branches, costCentres, policies, bookings, outstanding, activity] = await Promise.all([
    User.countDocuments({ organization: id, status: 'active' }),
    Invitation.countDocuments({ organization: id, status: 'pending' }),
    Department.find({ organization: id }).select('name').lean(),
    Branch.find({ organization: id }).select('name city country').lean(),
    CostCentre.countDocuments({ organization: id }),
    TravelPolicy.find({ organization: id }).select('name version status category').lean(),
    Booking.countDocuments({ organization: id }),
    Invoice.aggregate([{ $match: { organization: id, status: { $in: ['issued', 'due', 'partially_paid', 'overdue'] } } }, { $group: { _id: null, v: { $sum: { $subtract: ['$amount', '$paidAmount'] } } } }]),
    AuditLog.find({ $or: [{ organization: id }, { targetOrganization: id }] }).sort({ createdAt: -1 }).limit(8).lean(),
  ])
  const deptUsers = await User.aggregate([{ $match: { organization: id } }, { $group: { _id: '$department', n: { $sum: 1 } } }])
  const used = outstanding[0]?.v || 0
  const v = { ...(org.verification || {}), legal: org.verification?.legalEntity }
  res.json({
    organisation: { ...summary(org), registeredAddress: org.registeredAddress, billing: org.billing, legal: { ...org.legal, taxId: org.legal?.taxId ? `${org.legal.taxId.slice(0, 4)}****` : '' }, commercial: org.commercial, pricing: org.pricing, hold: org.hold, website: org.website },
    credit: { limit: org.commercial?.creditLimit || 0, used, available: Math.max(0, (org.commercial?.creditLimit || 0) - used) },
    stats: { users, invites, departments: departments.length, costCentres, bookings },
    hierarchy: { branches, departments: departments.map((d) => ({ ...d, users: deptUsers.find((x) => x._id === d.name)?.n || 0 })) },
    policies,
    checklist: [
      { label: 'Company details complete', done: Boolean(org.legalName && org.registeredAddress?.country) },
      { label: 'Legal entity verified', done: v.legal?.status === 'verified' },
      { label: 'Domain verification complete', done: org.domain?.status === 'verified' },
      { label: 'Billing setup approved', done: v.billing?.status === 'verified' },
      { label: 'Contract signed', done: org.contract?.status === 'active' },
      { label: 'Admin invited', done: users > 0, note: invites ? `${invites} pending invitations` : undefined },
    ],
    activity: activity.map((a) => ({ at: a.createdAt, action: a.action, message: a.message, by: a.actorName })),
  })
}))

const createSchema = z.object({
  legalName: z.string().trim().min(2).max(160), tradingName: z.string().trim().max(160).optional(), industry: z.string().max(80).optional(),
  country: z.string().max(60), domain: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/).optional().or(z.literal('')),
  ownerName: z.string().trim().min(2).max(120), ownerEmail: z.string().email(), creditLimit: z.coerce.number().min(0).max(1e10).default(0),
  currency: z.string().length(3).default('INR'), products: z.object({ hotel: z.boolean(), flight: z.boolean(), ground: z.boolean() }).partial().optional(),
})

router.post('/', allow('organisations', 'write'), asyncHandler(async (req, res) => {
  const d = validate(createSchema, req.body)
  const slug = `${d.legalName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${Date.now().toString(36).slice(-4)}`
  const org = await Organization.create({
    legalName: d.legalName, tradingName: d.tradingName || '', industry: d.industry || '', slug, country: d.country, registeredAddress: { country: d.country },
    domain: { name: d.domain || '', status: d.domain ? 'pending' : 'not_verified' }, owner: { fullName: d.ownerName, email: d.ownerEmail },
    commercial: { creditLimit: d.creditLimit, currencies: [d.currency], accountStatus: 'pending_review' }, products: { hotel: true, flight: true, ground: true, ...d.products }, status: 'onboarding', kind: 'tenant',
  })
  await platformAudit(req, { action: 'organisation_created', category: 'organisation', entityType: 'Organization', entity: org._id, entityName: org.legalName, targetOrganization: org._id })
  res.status(201).json({ organisation: summary(org.toObject()) })
}))

const updateSchema = z.object({
  tradingName: z.string().max(160), industry: z.string().max(80), status: z.enum(['onboarding', 'active', 'suspended']),
  products: z.object({ hotel: z.boolean(), flight: z.boolean(), ground: z.boolean() }).partial(),
  creditLimit: z.coerce.number().min(0).max(1e10), creditTermsDays: z.coerce.number().int().min(0).max(120), accountStatus: z.enum(['pending_review', 'pending_approval', 'active', 'suspended']),
  contractStatus: z.enum(['draft', 'pending', 'active', 'expiring', 'expired', 'on_hold']), contractStart: z.coerce.date(), contractEnd: z.coerce.date(), autoRenew: z.boolean(),
  domainStatus: z.enum(['not_verified', 'pending', 'verified']),
  pricing: z.object({ flight: z.object({ fixed: z.number().min(0), percent: z.number().min(0).max(50) }), hotel: z.object({ fixed: z.number().min(0), percent: z.number().min(0).max(50) }), ground: z.object({ fixed: z.number().min(0), percent: z.number().min(0).max(50) }), taxPercent: z.number().min(0).max(40) }).partial(),
  reason: z.string().optional(),
}).partial()

router.patch('/:id', allow('organisations', 'write'), asyncHandler(async (req, res) => {
  const d = validate(updateSchema, req.body)
  const org = await Organization.findOne({ _id: oid(req.params.id), ...tenant })
  if (!org) throw new HttpError(404, 'Organisation not found')
  const sensitive = ['status', 'creditLimit', 'pricing', 'accountStatus'].some((k) => d[k] !== undefined)
  const reason = sensitive ? requireReason(req.body) : d.reason
  const changes = []
  const set = (path, value) => {
    if (value === undefined) return
    const from = org.get(path)
    if (JSON.stringify(from) !== JSON.stringify(value)) changes.push({ field: path, from, to: value })
    org.set(path, value)
  }
  set('tradingName', d.tradingName); set('industry', d.industry); set('status', d.status)
  if (d.products) for (const [k, v] of Object.entries(d.products)) set(`products.${k}`, v)
  set('commercial.creditLimit', d.creditLimit); set('commercial.creditTermsDays', d.creditTermsDays); set('commercial.accountStatus', d.accountStatus)
  set('contract.status', d.contractStatus); set('contract.startDate', d.contractStart); set('contract.endDate', d.contractEnd); set('contract.autoRenew', d.autoRenew)
  if (d.domainStatus) { set('domain.status', d.domainStatus); if (d.domainStatus === 'verified') org.domain.verifiedAt = new Date() }
  if (d.pricing) for (const [k, v] of Object.entries(d.pricing)) set(`pricing.${k}`, v)
  if (d.status === 'suspended') org.hold = { reason, at: new Date(), by: `${req.user.firstName} ${req.user.lastName}` }
  await org.save()
  await platformAudit(req, { action: 'organisation_updated', category: 'organisation', entityType: 'Organization', entity: org._id, entityName: org.legalName, targetOrganization: org._id, changes, reason, privileged: sensitive })
  res.json({ organisation: summary(org.toObject()), changes })
}))

const VERIFICATION_KEYS = ['companyInformation', 'legalEntity', 'registeredAddress', 'domain', 'taxInformation', 'billing', 'documents', 'commercial']

router.post('/:id/onboarding-review', allow('organisations', 'write'), asyncHandler(async (req, res) => {
  const d = validate(z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().min(3).max(500) }), req.body)
  const org = await Organization.findOne({ _id: oid(req.params.id), ...tenant })
  if (!org) throw new HttpError(404, 'Organisation not found')
  if (!['submitted', 'under_review'].includes(org.onboarding?.status)) throw new HttpError(409, 'Only submitted onboarding applications can be reviewed')
  const by = `${req.user.firstName} ${req.user.lastName}`
  const approved = d.decision === 'approve'
  org.onboarding.status = approved ? 'verified' : 'rejected'
  for (const key of VERIFICATION_KEYS) {
    const item = org.verification?.[key]
    if (!item || item.status === 'verified') continue
    org.set(`verification.${key}`, approved ? { status: 'verified', verifiedAt: new Date(), verifiedBy: by } : { status: item.status === 'under_review' ? 'rejected' : item.status })
  }
  if (approved) {
    org.status = 'active'
    org.set('commercial.accountStatus', 'active')
    org.profileVerifiedAt = new Date()
  }
  await org.save()
  await platformAudit(req, {
    action: approved ? 'organisation_onboarding_approved' : 'organisation_onboarding_rejected', category: 'organisation', entityType: 'Organization',
    entity: org._id, entityName: org.legalName, targetOrganization: org._id, reason: d.reason, privileged: true,
    changes: [{ field: 'onboarding.status', from: 'under_review', to: org.onboarding.status }],
  })
  res.json({ organisation: summary(org.toObject()) })
}))

export default router

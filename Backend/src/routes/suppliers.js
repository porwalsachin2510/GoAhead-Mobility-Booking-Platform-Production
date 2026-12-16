import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Supplier, SupplierSettings, ConfigChange, SUPPLIER_CATEGORIES, SUPPLIER_STATUSES } from '../models/Governance.js'
import { Booking, AuditLog } from '../models/Operations.js'
import { TravelPolicy } from '../models/Structure.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'

const router = Router()
router.use(requireAuth)
const VIEW = [...ADMIN_ROLES, 'travel_manager', 'finance_manager']
const EDIT = [...ADMIN_ROLES, 'travel_manager']
const LABEL = { airline: 'Airline', hotel: 'Hotel', ground: 'Transport' }
const objId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid reference')
const dateish = z.union([z.string(), z.null()]).optional().transform((v) => (v ? new Date(v) : null)).refine((d) => d === null || !Number.isNaN(d.getTime()), 'Invalid date')

const supplierSchema = z
  .object({
    category: z.enum(SUPPLIER_CATEGORIES),
    name: z.string().trim().min(2, 'Supplier name is required').max(80),
    code: z.string().trim().max(12).optional().default(''),
    status: z.enum(SUPPLIER_STATUSES),
    coverage: z.string().trim().max(120).default(''),
    eligibility: z.string().trim().max(120).default(''),
    restrictions: z.string().trim().max(160).default(''),
    policies: z.array(objId).max(20).default([]),
    rating: z.string().trim().max(40).default(''),
    maxNightly: z.union([z.coerce.number().min(0).max(1e7), z.null()]).optional(),
    cancellationPolicy: z.string().trim().max(80).default(''),
    vehicleTypes: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
    bookingConditions: z.string().trim().max(120).default(''),
    restrictedReason: z.string().trim().max(120).default(''),
    effectiveFrom: dateish,
  })
  .superRefine((d, ctx) => {
    if (d.status === 'restricted' && !d.restrictedReason) ctx.addIssue({ code: 'custom', path: ['restrictedReason'], message: 'Give a reason for restricting this supplier' })
  })

const settingsSchema = z.object({
  exceptionEligibility: z.enum(['all', 'travel_managers', 'grades']),
  eligibleGrades: z.array(z.enum(['manager', 'senior', 'staff', 'support', 'executive'])).default([]),
  exceptionApprovalRequired: z.boolean(),
  defaultApproverLevel: z.enum(['Reporting Manager', 'Department Head', 'Travel Desk', 'Finance Head', 'Corporate Admin']),
})

// First visit seeds the directory from suppliers the tenant already references, so the page reflects real configuration.
async function bootstrap(org) {
  if (await Supplier.exists({ organization: org })) return
  const policies = await TravelPolicy.find({ organization: org, status: { $in: ['active', 'draft'] } }).select('flight hotel').lean()
  const airlines = new Map()
  const chains = new Map()
  for (const p of policies) {
    for (const leg of ['domestic', 'international']) for (const a of p.flight?.[leg]?.airlines || []) airlines.set(a, new Set([...(airlines.get(a) || []), leg === 'domestic' ? 'Domestic' : 'Intl.']))
    for (const c of p.hotel?.chains || []) chains.set(c, (chains.get(c) || new Set()).add(String(p._id)))
  }
  const cabs = await Booking.distinct('supplier', { organization: org, type: 'ground', supplier: { $nin: [null, ''] } })
  const docs = []
  let i = 0
  for (const [name, legs] of airlines) docs.push({ organization: org, category: 'airline', name, priority: ++i, status: 'preferred', coverage: [...legs].join(', '), eligibility: 'Economy', createdBy: 'System' })
  i = 0
  for (const [name] of chains) docs.push({ organization: org, category: 'hotel', name, priority: ++i, status: 'preferred', coverage: 'India', rating: '3 Star - 5 Star', cancellationPolicy: 'Free till 24 hrs', createdBy: 'System' })
  i = 0
  for (const name of cabs) docs.push({ organization: org, category: 'ground', name, priority: ++i, status: 'allowed', coverage: 'India', vehicleTypes: ['Sedan', 'SUV'], bookingConditions: 'Airport & local', createdBy: 'System' })
  if (docs.length) await Supplier.insertMany(docs, { ordered: false }).catch(() => {})
}

async function settingsOf(org) {
  return (await SupplierSettings.findOne({ organization: org })) || SupplierSettings.create({ organization: org, updatedBy: 'System' })
}

async function nextRef(org) {
  const year = new Date().getFullYear()
  const last = await ConfigChange.findOne({ organization: org, module: 'suppliers', reference: new RegExp(`^SPC-${year}-`) }).sort({ reference: -1 }).lean()
  return `SPC-${year}-${String(last ? Number(last.reference.split('-')[2]) + 1 : 1).padStart(3, '0')}`
}

async function assertPolicies(org, ids) {
  if (ids.length && (await TravelPolicy.countDocuments({ _id: { $in: ids }, organization: org })) !== ids.length) throw new HttpError(422, 'Some selected policies were not found', { policies: 'Not found' })
}

function checklist(suppliers, settings) {
  const by = (c) => suppliers.filter((s) => s.category === c)
  const preferredEach = SUPPLIER_CATEGORIES.every((c) => by(c).some((s) => s.status === 'preferred'))
  const restrictedOk = suppliers.filter((s) => s.status === 'restricted').every((s) => s.restrictedReason)
  const priorities = SUPPLIER_CATEGORIES.every((c) => new Set(by(c).map((s) => s.priority)).size === by(c).length)
  const mapped = suppliers.filter((s) => s.status !== 'restricted').every((s) => s.policies?.length)
  const conflicts = suppliers.filter((s) => s.status === 'restricted' && s.policies?.length).length
  return [
    { label: 'At least one preferred supplier configured', status: preferredEach ? 'pass' : 'warn', detail: preferredEach ? undefined : 'Each module needs a preferred supplier' },
    { label: 'Restricted suppliers have valid reason', status: restrictedOk ? 'pass' : 'fail' },
    { label: 'Supplier priority order configured', status: priorities ? 'pass' : 'warn' },
    { label: 'Policy mapping completed', status: mapped ? 'pass' : 'warn', detail: mapped ? undefined : 'Some suppliers are not mapped to a policy' },
    { label: 'Exception workflow configured', status: settings.exceptionApprovalRequired ? 'pass' : 'warn' },
    { label: 'Rule conflicts not detected', status: conflicts ? 'fail' : 'pass', detail: conflicts ? `${conflicts} restricted supplier(s) still mapped to policies` : undefined },
  ]
}

router.get(
  '/',
  requireRole(...VIEW),
  asyncHandler(async (req, res) => {
    const org = req.orgId
    await bootstrap(org)
    const monthAgo = new Date(Date.now() - 30 * 86400000)
    const [suppliers, settings, pending, history, policies] = await Promise.all([
      Supplier.find({ organization: org, active: true }).sort({ category: 1, priority: 1, name: 1 }).populate('policies', 'name code').lean(),
      settingsOf(org),
      ConfigChange.find({ organization: org, module: 'suppliers', status: 'pending' }).sort({ createdAt: -1 }).lean(),
      AuditLog.find({ organization: org, entityType: 'supplier' }).sort({ createdAt: -1 }).limit(10).lean(),
      TravelPolicy.find({ organization: org, status: { $in: ['active', 'draft'] } }).select('name code status').sort({ name: 1 }).lean(),
    ])
    const old = suppliers.filter((s) => s.createdAt < monthAgo)
    const count = (list, st) => list.filter((s) => s.status === st).length
    const mappedIds = new Set(suppliers.flatMap((s) => (s.policies || []).map((p) => String(p._id))))
    const mapping = policies.map((p) => {
      const list = suppliers.filter((s) => s.status !== 'restricted' && s.policies?.some((x) => String(x._id) === String(p._id)))
      const cats = [...new Set(list.map((s) => LABEL[s.category]))]
      return { _id: p._id, name: p.name, code: p.code, categories: cats.length === 3 ? 'All' : cats.join(', ') || '—', mapped: list.length }
    })
    res.json({
      suppliers,
      settings,
      policies,
      pending,
      history,
      mapping,
      restricted: suppliers.filter((s) => s.status === 'restricted'),
      checklist: checklist(suppliers, settings),
      stats: {
        preferred: count(suppliers, 'preferred'),
        preferredDelta: count(suppliers, 'preferred') - count(old, 'preferred'),
        restricted: count(suppliers, 'restricted'),
        restrictedDelta: count(suppliers, 'restricted') - count(old, 'restricted'),
        mappedPolicies: mappedIds.size,
        pendingApprovals: pending.length,
        highPriority: pending.filter((p) => p.priority === 'high').length,
      },
      canPublish: ADMIN_ROLES.includes(req.user.role),
    })
  }),
)

async function request(req, { changeType, supplier, name, category, payload, priority = 'medium' }) {
  return ConfigChange.create({ organization: req.orgId, module: 'suppliers', reference: await nextRef(req.orgId), section: LABEL[category], changeType, summary: `${changeType}: ${name}`, target: supplier?._id, targetName: name, category, payload, priority, requestedBy: req.user._id, requestedByName: actorName(req.user) })
}

async function applyChange(req, ch) {
  const { changeType, payload } = ch
  if (changeType === 'Add Supplier') {
    const clash = await Supplier.findOne({ organization: req.orgId, category: payload.category, name: payload.name })
    if (clash && clash.active) throw new HttpError(409, 'A supplier with this name already exists in this category')
    const max = await Supplier.findOne({ organization: req.orgId, category: payload.category, active: true }).sort({ priority: -1 }).select('priority').lean()
    if (clash) {
      clash.set({ ...payload, active: true, priority: (max?.priority || 0) + 1, updatedBy: actorName(req.user) })
      return clash.save()
    }
    return Supplier.create({ ...payload, organization: req.orgId, priority: (max?.priority || 0) + 1, createdBy: actorName(req.user), updatedBy: actorName(req.user) })
  }
  const s = await Supplier.findOne({ _id: ch.target, organization: req.orgId })
  if (!s) throw new HttpError(404, 'Supplier no longer exists')
  if (changeType === 'Remove Supplier') s.active = false
  else s.set(payload)
  s.updatedBy = actorName(req.user)
  return s.save()
}

function changeTypeFor(before, after) {
  if (before.status !== after.status && (after.status === 'restricted' || before.status === 'restricted')) return 'Restriction Change'
  if (before.maxNightly !== after.maxNightly) return 'Update Limit'
  return 'Update Supplier'
}

router.post(
  '/',
  requireRole(...EDIT),
  asyncHandler(async (req, res) => {
    const data = validate(supplierSchema, req.body)
    await assertPolicies(req.orgId, data.policies)
    if (await Supplier.exists({ organization: req.orgId, category: data.category, name: data.name, active: true })) throw new HttpError(409, 'A supplier with this name already exists in this category', { name: 'Already exists' })
    const ch = await request(req, { changeType: 'Add Supplier', name: data.name, category: data.category, payload: data, priority: data.status === 'preferred' ? 'high' : 'medium' })
    if (ADMIN_ROLES.includes(req.user.role)) {
      const s = await applyChange(req, ch)
      Object.assign(ch, { status: 'approved', target: s._id, decidedBy: actorName(req.user), decidedAt: new Date(), comment: 'Applied by administrator' })
      await ch.save()
      await audit(req, { action: 'supplier.added', entityType: 'supplier', entity: s._id, entityName: s.name, message: `Added ${LABEL[s.category].toLowerCase()} supplier ${s.name} (${s.status})`, meta: { category: s.category } })
      return res.status(201).json({ applied: true, supplier: s })
    }
    await audit(req, { action: 'supplier.requested', entityType: 'supplier', entityName: data.name, message: `Requested to add ${data.name}`, meta: { category: data.category } })
    res.status(202).json({ applied: false, change: ch })
  }),
)

router.put(
  '/settings',
  requireRole(...EDIT),
  asyncHandler(async (req, res) => {
    const data = validate(settingsSchema, req.body)
    if (data.exceptionEligibility === 'grades' && !data.eligibleGrades.length) throw new HttpError(422, 'Choose at least one grade', { eligibleGrades: 'Required' })
    const s = await settingsOf(req.orgId)
    s.set({ ...data, updatedBy: actorName(req.user), status: s.status === 'published' ? 'draft' : s.status })
    await s.save()
    await audit(req, { action: 'supplier.settings', entityType: 'supplier', entityName: 'Eligibility', message: `Updated exception eligibility (${data.exceptionEligibility.replace('_', ' ')})` })
    res.json(s)
  }),
)

router.post(
  '/reorder',
  requireRole(...EDIT),
  asyncHandler(async (req, res) => {
    const { category, ids } = validate(z.object({ category: z.enum(SUPPLIER_CATEGORIES), ids: z.array(objId).min(1).max(200) }), req.body)
    const list = await Supplier.find({ organization: req.orgId, category, active: true }).select('_id').lean()
    const all = new Set(list.map((s) => String(s._id)))
    if (ids.length !== all.size || !ids.every((id) => all.has(id))) throw new HttpError(422, 'Order must include every active supplier in this category exactly once')
    await Supplier.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id, organization: req.orgId }, update: { $set: { priority: i + 1, updatedBy: actorName(req.user) } } } })))
    await audit(req, { action: 'supplier.reordered', entityType: 'supplier', entityName: LABEL[category], message: `Priority changed for ${LABEL[category].toLowerCase()} suppliers` })
    res.json({ ok: true })
  }),
)

router.post(
  '/submit',
  requireRole(...EDIT),
  asyncHandler(async (req, res) => {
    const s = await settingsOf(req.orgId)
    if (s.status === 'pending_approval') throw new HttpError(409, 'Supplier policy is already awaiting approval')
    s.status = 'pending_approval'
    await s.save()
    await audit(req, { action: 'supplier.submitted', entityType: 'supplier', entityName: 'Supplier policy', message: 'Submitted supplier policy for approval' })
    res.json(s)
  }),
)

router.post(
  '/publish',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const [suppliers, s] = await Promise.all([Supplier.find({ organization: req.orgId, active: true }).lean(), settingsOf(req.orgId)])
    const fails = checklist(suppliers, s).filter((c) => c.status === 'fail')
    if (fails.length) throw new HttpError(422, `Fix before publishing: ${fails.map((f) => f.detail || f.label).join(', ')}`)
    Object.assign(s, { status: 'published', publishedAt: new Date(), publishedBy: actorName(req.user) })
    await s.save()
    await audit(req, { action: 'supplier.published', entityType: 'supplier', entityName: 'Supplier policy', message: 'Published supplier policy' })
    res.json(s)
  }),
)

router.post(
  '/changes/:id/decide',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { decision, comment } = validate(z.object({ decision: z.enum(['approved', 'rejected']), comment: z.string().trim().max(300).optional() }), req.body)
    const ch = await ConfigChange.findOne({ _id: req.params.id, organization: req.orgId, module: 'suppliers' })
    if (!ch) throw new HttpError(404, 'Change request not found')
    if (ch.status !== 'pending') throw new HttpError(409, 'This change was already decided')
    if (String(ch.requestedBy) === String(req.user._id) && req.user.role !== 'company_owner') throw new HttpError(403, 'You cannot decide your own change request')
    if (decision === 'approved') {
      const s = await applyChange(req, ch)
      ch.target = s._id
    }
    Object.assign(ch, { status: decision, decidedBy: actorName(req.user), decidedAt: new Date(), comment })
    await ch.save()
    await audit(req, { action: `supplier.change.${decision}`, entityType: 'supplier', entity: ch.target, entityName: ch.targetName, message: `${decision === 'approved' ? 'Approved' : 'Rejected'} ${ch.changeType.toLowerCase()} for ${ch.targetName}` })
    res.json(ch)
  }),
)

router.put(
  '/:id',
  requireRole(...EDIT),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const s = await Supplier.findOne({ _id: req.params.id, organization: req.orgId, active: true })
    if (!s) throw new HttpError(404, 'Supplier not found')
    const data = validate(supplierSchema, { ...req.body, category: s.category })
    await assertPolicies(req.orgId, data.policies)
    if (data.name !== s.name && (await Supplier.exists({ organization: req.orgId, category: s.category, name: data.name, active: true, _id: { $ne: s._id } }))) throw new HttpError(409, 'Name already in use', { name: 'Already exists' })
    const changeType = changeTypeFor(s, data)
    const ch = await request(req, { changeType, supplier: s, name: data.name, category: s.category, payload: data, priority: changeType === 'Restriction Change' ? 'medium' : 'low' })
    if (ADMIN_ROLES.includes(req.user.role)) {
      const updated = await applyChange(req, ch)
      Object.assign(ch, { status: 'approved', decidedBy: actorName(req.user), decidedAt: new Date(), comment: 'Applied by administrator' })
      await ch.save()
      await audit(req, { action: 'supplier.updated', entityType: 'supplier', entity: s._id, entityName: data.name, message: `${changeType}: ${data.name}${data.status === 'restricted' ? ` (restricted – ${data.restrictedReason})` : ''}` })
      return res.json({ applied: true, supplier: updated })
    }
    res.status(202).json({ applied: false, change: ch })
  }),
)

router.delete(
  '/:id',
  requireRole(...EDIT),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const s = await Supplier.findOne({ _id: req.params.id, organization: req.orgId, active: true })
    if (!s) throw new HttpError(404, 'Supplier not found')
    const ch = await request(req, { changeType: 'Remove Supplier', supplier: s, name: s.name, category: s.category, payload: {}, priority: 'high' })
    if (ADMIN_ROLES.includes(req.user.role)) {
      await applyChange(req, ch)
      Object.assign(ch, { status: 'approved', decidedBy: actorName(req.user), decidedAt: new Date(), comment: 'Applied by administrator' })
      await ch.save()
      await audit(req, { action: 'supplier.removed', entityType: 'supplier', entity: s._id, entityName: s.name, message: `Removed supplier ${s.name}` })
      return res.json({ applied: true })
    }
    res.status(202).json({ applied: false, change: ch })
  }),
)

export default router

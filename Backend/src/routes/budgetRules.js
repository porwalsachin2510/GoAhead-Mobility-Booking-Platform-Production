import { Router } from 'express'
import { z } from 'zod'
import { BudgetRuleSet, ConfigChange, CABIN_ROWS, GROUND_CATEGORIES, GRADE_ROWS } from '../models/Governance.js'
import { Budget, PolicyException } from '../models/Corporate.js'
import { Booking, AuditLog } from '../models/Operations.js'
import { Employee, TravelPolicy, fiscalYearOf, fiscalRange } from '../models/Structure.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId, isObjectId } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'

const router = Router()
router.use(requireAuth)
const VIEW = [...ADMIN_ROLES, 'travel_manager', 'finance_manager']
const EDIT = [...ADMIN_ROLES, 'travel_manager', 'finance_manager']
const SPEND = ['confirmed', 'ticketed', 'supplier_confirmed', 'completed', 'awaiting_approval', 'approved', 'booking_pending', 'request_received']
const SECTIONS = { flight: 'Flight Rules', hotel: 'Hotel Rules', ground: 'Transport Rules', gradeCaps: 'Grade Caps', thresholds: 'Thresholds', overBudget: 'Over-Budget Behaviour', routing: 'Approval Routing', exceptions: 'Exception Rules', effective: 'Effective Dates' }
const RECIPIENTS = ['Budget Owners', 'Finance Team', 'Department Heads', 'Travel Desk', 'Corporate Admin']

const money = z.coerce.number().min(0).max(1e9)
const int = (max) => z.coerce.number().int().min(0).max(max)
const dateish = z.union([z.string(), z.null()]).optional().transform((v) => (v ? new Date(v) : null)).refine((d) => d === null || !Number.isNaN(d.getTime()), 'Invalid date')
const strList = z.array(z.string().trim().min(1).max(60)).max(20).default([])

const ruleSchema = z
  .object({
    flight: z.object({
      rows: z.array(z.object({ cabin: z.enum(CABIN_ROWS), domMaxFare: money, domAdvanceDays: int(120), intlMaxFare: money, intlAdvanceDays: int(120) })).length(4),
      preferredAirlines: strList,
      restrictedFare: z.string().trim().max(120),
      priceBasis: z.enum(['final_payable', 'base_fare', 'supplier_net']),
      allowHigherClassWithApproval: z.boolean(),
    }),
    hotel: z.object({
      domMaxPerNight: money,
      intlMaxPerNight: money,
      domCategory: z.string().trim().max(40),
      intlCategory: z.string().trim().max(40),
      roomType: z.string().trim().max(40),
      maxNights: z.coerce.number().int().min(1).max(60),
      breakfast: z.string().trim().max(40),
      preferredChains: strList,
      restrictedConditions: z.string().trim().max(120),
    }),
    ground: z.object({
      caps: z.array(z.object({ category: z.enum(GROUND_CATEGORIES), maxAmount: money })).length(GROUND_CATEGORIES.length),
      conditions: z.string().trim().max(80),
      surgePricing: z.string().trim().max(80),
      advanceHours: int(168),
    }),
    gradeCaps: z.array(z.object({ grade: z.enum(GRADE_ROWS.map((g) => g.grade)), label: z.string().trim().max(60), perTrip: money, monthly: money, quarterly: money, annual: money })).length(GRADE_ROWS.length),
    thresholds: z.object({ warn: z.coerce.number().min(1).max(100), critical: z.coerce.number().min(1).max(100), exceeded: z.coerce.number().min(100).max(200), recipients: z.array(z.enum(RECIPIENTS)).min(1, 'Choose at least one recipient') }),
    overBudget: z.enum(['block', 'route', 'controlled']),
    routing: z
      .array(z.object({ level: z.coerce.number().int().min(1).max(10), approverRole: z.string().trim().min(2).max(60), minAmount: money, maxAmount: z.union([money, z.null()]).optional(), escalationHours: z.coerce.number().int().min(0).max(240) }))
      .min(1, 'Add at least one approval level')
      .max(10),
    allowDelegation: z.boolean(),
    exceptions: z.object({ allow: z.boolean(), mandatoryReason: z.boolean(), maxOverridePct: z.coerce.number().min(0).max(100), validityDays: z.coerce.number().int().min(1).max(365), requiresAdditionalApproval: z.boolean() }),
    effectiveFrom: dateish,
    effectiveTo: dateish,
    nextReviewDate: dateish,
  })
  .superRefine((d, ctx) => {
    if (d.thresholds.critical <= d.thresholds.warn) ctx.addIssue({ code: 'custom', path: ['thresholds', 'critical'], message: 'Critical must be above warning' })
    if (d.effectiveFrom && d.effectiveTo && d.effectiveTo < d.effectiveFrom) ctx.addIssue({ code: 'custom', path: ['effectiveTo'], message: 'Must be after effective from' })
    for (const g of d.gradeCaps) if (g.monthly && g.perTrip > g.monthly) ctx.addIssue({ code: 'custom', path: ['gradeCaps'], message: `${g.label}: per-trip cap exceeds monthly cap` })
    const levels = [...d.routing].sort((a, b) => a.level - b.level)
    for (let i = 1; i < levels.length; i += 1) {
      if (levels[i - 1].maxAmount == null) ctx.addIssue({ code: 'custom', path: ['routing', i - 1, 'maxAmount'], message: 'Only the last level can be open-ended' })
      else if (levels[i].minAmount < levels[i - 1].maxAmount) ctx.addIssue({ code: 'custom', path: ['routing', i, 'minAmount'], message: 'Levels must not overlap' })
    }
  })

function fyOf(req) {
  const fy = String(req.query.fy || '')
  return /^FY \d{4}-\d{2}$/.test(fy) ? fy : fiscalYearOf(new Date())
}

async function defaults(org, fy) {
  const p = await TravelPolicy.findOne({ organization: org, status: 'active' }).sort({ 'scope.companyWide': -1, effectiveFrom: -1 }).lean()
  const dom = p?.flight?.domestic || {}
  const intl = p?.flight?.international || {}
  const base = dom.maxFare || 15000
  const ibase = intl.maxFare || 50000
  const mult = { economy: 1, premium_economy: 1.6, business: 3, first: 5.6 }
  const adv = { economy: 0, premium_economy: 7, business: 14, first: 23 }
  const { from, to } = fiscalRange(fy)
  const lvls = p?.approvalLevels?.length ? p.approvalLevels : [{ level: 1, approverRole: 'Reporting Manager', minAmount: 0, maxAmount: 50000, escalationHours: 24 }]
  return {
    organization: org,
    fiscalYear: fy,
    flight: {
      rows: CABIN_ROWS.map((cabin) => ({ cabin, domMaxFare: Math.round((base * mult[cabin]) / 500) * 500, domAdvanceDays: (dom.advanceDays ?? 7) + adv[cabin], intlMaxFare: Math.round((ibase * mult[cabin]) / 1000) * 1000, intlAdvanceDays: (intl.advanceDays ?? 14) + adv[cabin] })),
      preferredAirlines: [...new Set([...(dom.airlines || []), ...(intl.airlines || [])])],
    },
    hotel: { domMaxPerNight: p?.hotel?.maxPerNight || 7500, intlMaxPerNight: p?.hotel?.maxPerNightIntl || 12000, maxNights: p?.hotel?.maxNights || 5, breakfast: p?.hotel?.breakfast || 'Included', preferredChains: p?.hotel?.chains || [] },
    ground: { caps: GROUND_CATEGORIES.map((category, i) => ({ category, maxAmount: [2000, 3000, 4000, 6500, 2500, 30, 6000][i] })) },
    gradeCaps: GRADE_ROWS.map((g, i) => {
      const perTrip = [250000, 150000, 75000, 30000, 20000][i]
      return { ...g, perTrip, monthly: perTrip * 2, quarterly: perTrip * 6, annual: perTrip * 20 }
    }),
    routing: lvls.map((l) => ({ level: l.level, approverRole: l.approverRole, minAmount: l.minAmount, maxAmount: l.maxAmount ?? null, escalationHours: l.escalationHours ?? 24 })),
    effectiveFrom: from,
    effectiveTo: new Date(to.getTime() - 86400000),
    nextReviewDate: new Date(to.getTime() - 17 * 86400000),
    updatedBy: 'System',
  }
}

async function getRuleSet(org, fy) {
  const existing = await BudgetRuleSet.findOne({ organization: org, fiscalYear: fy })
  if (existing) return existing
  try {
    return await BudgetRuleSet.create(await defaults(org, fy))
  } catch (err) {
    if (err.code === 11000) return BudgetRuleSet.findOne({ organization: org, fiscalYear: fy })
    throw err
  }
}

const pick = (rs) => ({ flight: rs.flight, hotel: rs.hotel, ground: rs.ground, gradeCaps: rs.gradeCaps, thresholds: rs.thresholds, overBudget: rs.overBudget, routing: rs.routing, exceptions: rs.exceptions, effective: { effectiveFrom: rs.effectiveFrom, effectiveTo: rs.effectiveTo, nextReviewDate: rs.nextReviewDate } })
const plain = (v) => JSON.parse(JSON.stringify(v ?? null))

function numericDelta(a, b) {
  if (typeof a === 'number' || typeof b === 'number') return (Number(b) || 0) - (Number(a) || 0)
  if (Array.isArray(a) || Array.isArray(b)) return (b || []).reduce((s, v, i) => s + numericDelta((a || [])[i], v), 0)
  if (a && typeof a === 'object') return Object.keys({ ...a, ...b }).reduce((s, k) => s + numericDelta(a?.[k], b?.[k]), 0)
  return 0
}

function sectionDiffs(before, after) {
  const out = []
  for (const key of Object.keys(SECTIONS)) {
    const a = plain(before?.[key])
    const b = plain(after[key])
    if (JSON.stringify(a) === JSON.stringify(b)) continue
    const impact = numericDelta(a, b)
    const changeType = key === 'routing' ? 'Update Routing' : impact > 0 ? 'Increase Limit' : impact < 0 ? 'Decrease Limit' : 'Update Rule'
    out.push({ key, section: SECTIONS[key], changeType, impact: key === 'thresholds' || key === 'effective' || key === 'exceptions' ? 0 : impact })
  }
  return out
}

function checklist(rs, pendingCount, budgetsWithoutOwner) {
  const s = rs.toObject ? rs.toObject() : rs
  const sections = [s.flight?.rows?.every((r) => r.domMaxFare > 0), s.hotel?.domMaxPerNight > 0, s.ground?.caps?.some((c) => c.maxAmount > 0), s.gradeCaps?.every((g) => g.perTrip > 0)].every(Boolean)
  return [
    { label: 'All rule sections are configured', status: sections ? 'pass' : 'fail' },
    { label: 'Thresholds are within acceptable range', status: s.thresholds.warn < s.thresholds.critical && s.thresholds.critical <= s.thresholds.exceeded ? 'pass' : 'fail' },
    { label: 'At least one approver is configured', status: s.routing?.length ? 'pass' : 'fail' },
    { label: 'Exception rules are defined', status: s.exceptions ? 'pass' : 'fail' },
    { label: 'Effective date range is valid', status: s.effectiveFrom && (!s.effectiveTo || s.effectiveTo > s.effectiveFrom) ? 'pass' : 'fail' },
    { label: 'Budget owners are assigned', status: budgetsWithoutOwner ? 'warn' : 'pass', detail: budgetsWithoutOwner ? `${budgetsWithoutOwner} budget(s) without an owner` : undefined },
    { label: 'Policy is ready for approval', status: s.status === 'published' ? 'pass' : pendingCount ? 'warn' : 'idle', detail: s.status === 'published' ? 'Published' : pendingCount ? 'Awaiting approval' : 'Not started' },
  ]
}

router.get(
  '/',
  requireRole(...VIEW),
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const fy = fyOf(req)
    const rs = await getRuleSet(org, fy)
    const empFilter = { organization: org, status: 'active' }
    for (const [q, field] of [['businessUnit', 'businessUnit'], ['department', 'department']]) if (isObjectId(req.query[q])) empFilter[field] = req.query[q]
    if (GRADE_ROWS.some((g) => g.grade === req.query.grade)) empFilter.grade = req.query.grade
    const since = new Date(Date.now() - 30 * 86400000)
    const { from, to } = fiscalRange(fy)
    const [covered, totalEmployees, pending, exceptions, budgets, spend, history, changes, prevRules] = await Promise.all([
      Employee.countDocuments(empFilter),
      Employee.countDocuments({ organization: org, status: 'active' }),
      ConfigChange.find({ organization: org, module: 'budget_rules', status: 'pending' }).sort({ createdAt: -1 }).lean(),
      PolicyException.countDocuments({ organization: org, status: 'pending' }),
      Budget.find({ organization: org, fiscalYear: fy, status: 'active' }).select('amount owners').lean(),
      Booking.aggregate([{ $match: { organization: org, status: { $in: SPEND }, startDate: { $gte: from, $lt: to } } }, { $group: { _id: null, t: { $sum: '$amount' } } }]),
      AuditLog.find({ organization: org, entityType: 'budgetRules' }).sort({ createdAt: -1 }).limit(8).lean(),
      ConfigChange.find({ organization: org, module: 'budget_rules' }).sort({ createdAt: -1 }).limit(10).lean(),
      AuditLog.countDocuments({ organization: org, entityType: 'budgetRules', createdAt: { $lt: since } }),
    ])
    const s = rs.toObject()
    const activeRules = s.flight.rows.filter((r) => r.domMaxFare || r.intlMaxFare).length + (s.hotel.domMaxPerNight ? 1 : 0) + (s.hotel.intlMaxPerNight ? 1 : 0) + s.ground.caps.filter((c) => c.maxAmount).length + s.gradeCaps.filter((g) => g.perTrip).length + s.routing.length + 3
    const allocated = budgets.reduce((a, b) => a + b.amount, 0)
    const used = spend[0]?.t || 0
    res.json({
      ruleSet: s,
      options: { cabins: CABIN_ROWS, groundCategories: GROUND_CATEGORIES, grades: GRADE_ROWS, recipients: RECIPIENTS, sections: SECTIONS },
      stats: {
        activeRules,
        newRules: prevRules ? 0 : activeRules,
        employeesCovered: covered,
        coveragePct: totalEmployees ? Math.round((covered / totalEmployees) * 1000) / 10 : 0,
        pendingApprovals: pending.length,
        highPriority: pending.filter((p) => p.priority === 'high').length,
        activeExceptions: exceptions,
        utilisation: allocated ? Math.round((used / allocated) * 10000) / 100 : 0,
      },
      pending,
      changes,
      history,
      checklist: checklist(s, pending.length, budgets.filter((b) => !b.owners?.length).length),
      canPublish: ADMIN_ROLES.includes(req.user.role),
    })
  }),
)

async function applyDraft(req, fy) {
  const data = validate(ruleSchema, req.body)
  const rs = await getRuleSet(req.orgId, fy)
  if (rs.status === 'pending_approval') throw new HttpError(409, 'Rules are awaiting approval. Decide or withdraw pending changes before editing')
  rs.set(data)
  rs.updatedBy = actorName(req.user)
  if (rs.status === 'published') rs.status = 'draft'
  await rs.save()
  return rs
}

router.put(
  '/',
  requireRole(...EDIT),
  asyncHandler(async (req, res) => {
    const fy = fyOf(req)
    const before = plain(pick(await getRuleSet(req.orgId, fy)))
    const rs = await applyDraft(req, fy)
    const diffs = sectionDiffs(before, pick(rs))
    await audit(req, { action: 'budgetRules.drafted', entityType: 'budgetRules', entity: rs._id, entityName: fy, message: diffs.length ? `Saved draft: ${diffs.map((d) => d.section).join(', ')}` : 'Saved draft (no changes)', meta: { sections: diffs.map((d) => d.section) } })
    res.json(rs)
  }),
)

async function nextRef(org) {
  const year = new Date().getFullYear()
  const last = await ConfigChange.findOne({ organization: org, module: 'budget_rules', reference: new RegExp(`^RRC-${year}-`) }).sort({ reference: -1 }).lean()
  return `RRC-${year}-${String(last ? Number(last.reference.split('-')[2]) + 1 : 1).padStart(3, '0')}`
}

async function publish(req, rs, note) {
  const [maj, min] = String(rs.version || 'v1.0').replace('v', '').split('.').map(Number)
  rs.version = rs.publishedSnapshot ? `v${maj}.${(min || 0) + 1}` : `v${maj || 1}.${min || 0}`
  rs.status = 'published'
  rs.publishedSnapshot = plain(pick(rs))
  rs.publishedAt = new Date()
  rs.publishedBy = actorName(req.user)
  await rs.save()
  await audit(req, { action: 'budgetRules.published', entityType: 'budgetRules', entity: rs._id, entityName: rs.fiscalYear, message: `Published budget rules ${rs.version}${note ? ` — ${note}` : ''}` })
}

router.post(
  '/submit',
  requireRole(...EDIT),
  asyncHandler(async (req, res) => {
    const fy = fyOf(req)
    const rs = req.body && Object.keys(req.body).length ? await applyDraft(req, fy) : await getRuleSet(req.orgId, fy)
    if (rs.status === 'pending_approval') throw new HttpError(409, 'Already submitted for approval')
    let diffs = sectionDiffs(rs.publishedSnapshot, pick(rs))
    if (!diffs.length && rs.publishedSnapshot) throw new HttpError(422, 'No changes since the last published version')
    if (!rs.publishedSnapshot) diffs = [{ key: 'all', section: 'All Sections', changeType: 'Initial Rule Set', impact: 0 }]
    for (const d of diffs) {
      const abs = Math.abs(d.impact)
      await ConfigChange.create({ organization: req.orgId, module: 'budget_rules', reference: await nextRef(req.orgId), section: d.section, changeType: d.changeType, summary: `${d.changeType} in ${d.section}`, target: rs._id, targetName: fy, amountImpact: d.impact, priority: abs >= 10000 ? 'high' : abs >= 2000 ? 'medium' : 'low', requestedBy: req.user._id, requestedByName: actorName(req.user) })
    }
    rs.status = 'pending_approval'
    await rs.save()
    await audit(req, { action: 'budgetRules.submitted', entityType: 'budgetRules', entity: rs._id, entityName: fy, message: `Submitted ${diffs.length} rule change(s) for approval` })
    res.json(rs)
  }),
)

router.post(
  '/publish',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const fy = fyOf(req)
    const rs = req.body && Object.keys(req.body).length ? await applyDraft(req, fy) : await getRuleSet(req.orgId, fy)
    const fails = checklist(rs, 0, 0).filter((c) => c.status === 'fail')
    if (fails.length) throw new HttpError(422, `Fix before publishing: ${fails.map((f) => f.label).join(', ')}`)
    await ConfigChange.updateMany({ organization: req.orgId, module: 'budget_rules', target: rs._id, status: 'pending' }, { $set: { status: 'approved', decidedBy: actorName(req.user), decidedAt: new Date(), comment: 'Published directly' } })
    await publish(req, rs)
    res.json(rs)
  }),
)

router.post(
  '/changes/:id/decide',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { decision, comment } = validate(z.object({ decision: z.enum(['approved', 'rejected']), comment: z.string().trim().max(300).optional() }), req.body)
    const ch = await ConfigChange.findOne({ _id: req.params.id, organization: req.orgId, module: 'budget_rules' })
    if (!ch) throw new HttpError(404, 'Change request not found')
    if (ch.status !== 'pending') throw new HttpError(409, 'This change was already decided')
    if (String(ch.requestedBy) === String(req.user._id) && decision === 'approved' && req.user.role !== 'company_owner') throw new HttpError(403, 'You cannot approve your own change request')
    Object.assign(ch, { status: decision, decidedBy: actorName(req.user), decidedAt: new Date(), comment })
    await ch.save()
    await audit(req, { action: `budgetRules.change.${decision}`, entityType: 'budgetRules', entity: ch.target, entityName: ch.reference, message: `${decision === 'approved' ? 'Approved' : 'Rejected'} ${ch.reference} (${ch.section})` })
    const rs = await BudgetRuleSet.findOne({ _id: ch.target, organization: req.orgId })
    const open = await ConfigChange.find({ organization: req.orgId, module: 'budget_rules', target: ch.target, status: 'pending' }).countDocuments()
    if (rs && !open) {
      const anyRejected = await ConfigChange.exists({ organization: req.orgId, module: 'budget_rules', target: ch.target, status: 'rejected', decidedAt: { $gte: rs.updatedAt } })
      if (anyRejected) {
        rs.status = 'draft'
        await rs.save()
      } else await publish(req, rs, 'all changes approved')
    }
    res.json(ch)
  }),
)

router.post(
  '/withdraw',
  requireRole(...EDIT),
  asyncHandler(async (req, res) => {
    const rs = await getRuleSet(req.orgId, fyOf(req))
    if (rs.status !== 'pending_approval') throw new HttpError(409, 'Nothing to withdraw')
    await ConfigChange.updateMany({ organization: req.orgId, module: 'budget_rules', target: rs._id, status: 'pending' }, { $set: { status: 'rejected', decidedBy: actorName(req.user), decidedAt: new Date(), comment: 'Withdrawn by requester' } })
    rs.status = 'draft'
    await rs.save()
    await audit(req, { action: 'budgetRules.withdrawn', entityType: 'budgetRules', entity: rs._id, entityName: rs.fiscalYear, message: 'Withdrew pending rule changes' })
    res.json(rs)
  }),
)

export default router

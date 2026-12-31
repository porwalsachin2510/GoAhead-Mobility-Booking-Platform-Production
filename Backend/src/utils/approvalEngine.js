import { Approval, Booking } from '../models/Operations.js'
import { Department, Employee, TravelPolicy } from '../models/Structure.js'
import { User } from '../models/User.js'
import { Delegation, BudgetRuleSet, delegationStatus } from '../models/Governance.js'
import { HttpError } from './http.js'
import { loadRules, resolve } from './policyResolution.js'

export const ADMIN = ['company_owner', 'corporate_admin']
const HOUR = 3600000
const fullName = (e) => (e ? `${e.firstName} ${e.lastName}`.trim() : '')

export async function nextApprovalRef(org, at = new Date()) {
  const year = at.getFullYear()
  const last = await Approval.findOne({ organization: org, reference: new RegExp(`^APR-${year}-`) }).sort({ reference: -1 }).select('reference').lean()
  const n = last ? Number(last.reference.split('-')[2]) + 1 : 1
  return `APR-${year}-${String(n).padStart(4, '0')}`
}

async function employeeForRole(org, roles) {
  const user = await User.findOne({ organization: org, role: { $in: roles }, status: 'active', employee: { $ne: null } }).sort({ createdAt: 1 }).select('employee').lean()
  return user ? Employee.findOne({ _id: user.employee, organization: org }).lean() : null
}

export async function approverForRole(org, role, traveller) {
  const r = String(role || '').toLowerCase()
  if (/manager|reporting/.test(r) && !/travel|finance/.test(r)) {
    const id = traveller?.approver || traveller?.manager
    if (id) return Employee.findOne({ _id: id, organization: org }).lean()
  }
  if (/department/.test(r) && traveller?.department) {
    const dept = await Department.findOne({ _id: traveller.department, organization: org }).select('head').lean()
    if (dept?.head) return Employee.findOne({ _id: dept.head, organization: org }).lean()
  }
  if (/finance/.test(r)) return (await employeeForRole(org, ['finance_manager'])) || employeeForRole(org, ADMIN)
  if (/travel/.test(r)) return (await employeeForRole(org, ['travel_manager'])) || employeeForRole(org, ADMIN)
  return employeeForRole(org, ADMIN)
}

export async function activeDelegationFor(org, approverId, { category, department, amount } = {}, at = new Date()) {
  if (!approverId) return null
  const list = await Delegation.find({ organization: org, primary: approverId, revokedAt: null, paused: false, startAt: { $lte: at }, endAt: { $gte: at } })
    .populate('substitute', 'firstName lastName status')
    .lean()
  return (
    list.find((d) => {
      if (d.substitute?.status && d.substitute.status !== 'active') return false
      if (category && d.categories?.length && !d.categories.includes(category === 'refund' ? 'flight' : category)) return false
      if (department && d.departments?.length && !d.departments.map(String).includes(String(department))) return false
      if (amount && d.maxAmount && amount > d.maxAmount) return false
      return true
    }) || null
  )
}

export async function policyForTraveller(org, traveller, at) {
  const rules = await loadRules(org, { at })
  const hit = resolve(traveller, rules)
  if (hit?.policy?._id) return TravelPolicy.findById(hit.policy._id).lean()
  return TravelPolicy.findOne({ organization: org, status: 'active', 'scope.companyWide': true }).sort({ effectiveFrom: -1 }).lean()
}

async function routingLevels(org, policy, amount) {
  let levels = policy?.approvalLevels?.length ? policy.approvalLevels : null
  if (!levels) {
    const rs = await BudgetRuleSet.findOne({ organization: org, status: 'published' }).sort({ fiscalYear: -1 }).lean()
    levels = rs?.routing?.length ? rs.routing.map((l) => ({ ...l, escalationHours: l.escalationHours || 24 })) : [{ level: 1, approverRole: 'Reporting Manager', minAmount: 0, maxAmount: null, escalationHours: 24 }]
  }
  const sorted = [...levels].sort((a, b) => a.level - b.level)
  const needed = sorted.filter((l, i) => i === 0 || amount > (l.minAmount || 0))
  return needed
}

export async function buildChain(approval, { traveller, policy, at = new Date() }) {
  const org = approval.organization
  const levels = await routingLevels(org, policy, approval.amount || 0)
  const steps = []
  const seen = new Set([String(traveller?._id)])
  for (const l of levels) {
    const emp = await approverForRole(org, l.approverRole, traveller)
    if (!emp || seen.has(String(emp._id))) continue
    seen.add(String(emp._id))
    steps.push({ level: steps.length + 1, role: l.approverRole, approver: emp._id, approverName: fullName(emp), status: 'waiting', hours: l.escalationHours || 24 })
  }
  if (!steps.length) {
    const admin = await employeeForRole(org, ADMIN)
    if (admin) steps.push({ level: 1, role: 'Corporate Admin', approver: admin._id, approverName: fullName(admin), status: 'waiting', hours: 24 })
  }
  approval.steps = steps.map(({ hours, ...s }) => s)
  await activate(approval, 0, at, steps[0]?.hours)
  return approval
}

async function activate(approval, index, at = new Date(), hours = 24) {
  const step = approval.steps[index]
  if (!step) return
  step.status = 'pending'
  step.startedAt = at
  step.dueAt = new Date(at.getTime() + (hours || 24) * HOUR)
  const booking = await Booking.findById(approval.booking?._id || approval.booking).select('department type').lean()
  const del = await activeDelegationFor(approval.organization, step.approver, { category: approval.requestType, department: booking?.department, amount: approval.amount })
  if (del) {
    step.delegate = del.substitute._id
    step.delegateName = fullName(del.substitute)
    step.delegation = del._id
  }
  approval.currentLevel = step.level
  approval.approver = step.approver
  approval.slaDueAt = step.dueAt
}

export function evaluateCompliance(booking, policy) {
  const out = []
  if (!policy) return out
  const intl = /international|intl/i.test(booking.purpose || '') || false
  const lead = Math.round((new Date(booking.startDate) - new Date(booking.createdAt || Date.now())) / 86400000)
  const amt = booking.amount || 0
  const fmt = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`
  if (booking.type === 'flight') {
    const leg = intl ? policy.flight?.international : policy.flight?.domestic
    if (leg?.maxFare) out.push({ rule: `Flight - ${leg.cabin === 'economy' ? 'Economy' : leg.cabin} Fare (${intl ? 'Intl' : 'Domestic'})`, limit: `Up to ${fmt(leg.maxFare)}`, requested: fmt(amt), status: amt > leg.maxFare ? 'exception' : 'compliant', variance: amt > leg.maxFare ? `+${fmt(amt - leg.maxFare)}` : '—' })
    if (leg?.advanceDays != null) out.push({ rule: `Advance Booking (${intl ? 'Intl' : 'Domestic'})`, limit: `Min. ${leg.advanceDays} days`, requested: `${Math.max(lead, 0)} days`, status: lead < leg.advanceDays ? 'exception' : 'compliant', variance: lead < leg.advanceDays ? `${leg.advanceDays - Math.max(lead, 0)} day(s) less` : '—' })
    if (leg?.airlines?.length) out.push({ rule: 'Preferred Airlines', limit: leg.airlines.join(', '), requested: booking.supplier || 'As booked', status: 'compliant', variance: '—' })
  }
  if (booking.type === 'hotel') {
    const nights = Math.max(1, Math.round((new Date(booking.endDate) - new Date(booking.startDate)) / 86400000))
    const perNight = amt / nights
    const max = intl ? policy.hotel?.maxPerNightIntl : policy.hotel?.maxPerNight
    if (max) out.push({ rule: 'Hotel - Per Night Rate', limit: `Up to ${fmt(max)}`, requested: fmt(perNight), status: perNight > max ? 'exception' : 'compliant', variance: perNight > max ? `+${fmt(perNight - max)}` : '—' })
    if (policy.hotel?.maxNights) out.push({ rule: 'Hotel Nights', limit: `Max. ${policy.hotel.maxNights} nights`, requested: `${nights} nights`, status: nights > policy.hotel.maxNights ? 'exception' : 'compliant', variance: nights > policy.hotel.maxNights ? `+${nights - policy.hotel.maxNights}` : '—' })
  }
  if (booking.type === 'ground') {
    const vehicles = policy.ground?.vehicles || []
    out.push({ rule: 'Cab Category', limit: vehicles.join(', ') || 'As per policy', requested: booking.vehicle || 'Sedan', status: /suv/i.test(booking.vehicle || '') && policy.ground?.suvRequiresApproval ? 'exception' : 'compliant', variance: '—' })
  }
  const lvl1 = [...(policy.approvalLevels || [])].sort((a, b) => a.level - b.level)[0]
  const threshold = lvl1?.maxAmount ?? policy.rules?.approvalRequiredAbove
  if (threshold != null) out.push({ rule: `Approval Required (if > ${fmt(threshold)})`, limit: 'Yes', requested: amt > threshold ? 'Yes' : 'No', status: amt > threshold ? 'required' : 'compliant', variance: '—' })
  return out
}

export function priorityFor(amount, policyStatus, startDate) {
  const days = (new Date(startDate) - Date.now()) / 86400000
  if (policyStatus === 'out_of_policy' || days < 3) return 'high'
  if (amount > 15000 || days < 7) return 'medium'
  return 'low'
}

// Upgrades approvals created before the multi-level engine existed so every request carries a reference, chain and SLA.
export async function ensureApprovals(org) {
  const legacy = await Approval.find({ organization: org, $or: [{ reference: { $exists: false } }, { reference: null }, { 'steps.0': { $exists: false } }] }).sort({ requestedAt: 1 })
  for (const a of legacy) {
    const booking = await Booking.findOne({ _id: a.booking, organization: org }).lean()
    const traveller = booking ? await Employee.findOne({ _id: booking.traveller, organization: org }).lean() : null
    if (!booking || !traveller) continue
    const at = a.requestedAt || a.createdAt || new Date()
    if (!a.reference) a.reference = await nextApprovalRef(org, at)
    a.requestType = booking.type
    const policy = await policyForTraveller(org, traveller, at)
    a.policy = policy?._id
    a.exceptions = evaluateCompliance(booking, policy)
    a.priority = priorityFor(a.amount || booking.amount, a.policyStatus, booking.startDate)
    a.justification = a.justification || booking.purpose
    if (!a.steps?.length) {
      if (a.status === 'pending') await buildChain(a, { traveller, policy, at })
      else a.steps = [{ level: 1, role: 'Approver', approver: a.approver, approverName: '', status: a.status === 'approved' ? 'approved' : 'rejected', actedAt: a.decidedAt, actedBy: a.decidedBy, comment: a.comment }]
    }
    if (!a.comments?.length) a.comments = [{ by: fullName(traveller), action: 'Submitted', comment: 'Request submitted for approval.', at }]
    await a.save()
  }
}

export async function sweepSla(org, now = new Date()) {
  const overdue = await Approval.find({ organization: org, status: 'pending', escalated: { $ne: true }, slaDueAt: { $lt: now } })
  for (const a of overdue) {
    const step = a.steps.find((s) => s.status === 'pending')
    a.escalated = true
    a.escalatedAt = now
    a.escalatedFrom = step?.delegateName || step?.approverName || 'System'
    a.escalationReason = 'SLA Breach'
    a.comments.push({ by: 'System', action: 'Auto Escalation', comment: `SLA breached at level ${step?.level || a.currentLevel}`, at: now })
    await a.save()
  }
  return overdue.length
}

export async function actingContext(approval, user) {
  const step = approval.steps.find((s) => s.status === 'pending')
  if (!step) return { step: null, as: null }
  const me = user.employee ? String(user.employee) : null
  if (me && String(step.approver) === me) return { step, as: 'approver' }
  if (me && step.delegate && String(step.delegate) === me) {
    const del = step.delegation ? await Delegation.findOne({ _id: step.delegation, organization: approval.organization }).lean() : null
    if (del && delegationStatus(del) !== 'revoked' && ['active', 'expiring_soon'].includes(delegationStatus(del))) return { step, as: 'delegate', delegation: del }
  }
  if (ADMIN.includes(user.role)) return { step, as: 'admin' }
  return { step, as: null }
}

export async function decide(approval, user, { decision, comment, shareComment = true }, actor) {
  if (approval.status !== 'pending') throw new HttpError(409, `This request is already ${approval.status.replace('_', ' ')}`)
  if (user.employee && String(approval.traveller) === String(user.employee)) throw new HttpError(403, 'You cannot approve your own trip')
  const { step, as, delegation } = await actingContext(approval, user)
  if (!step) throw new HttpError(409, 'No approval step is awaiting action')
  if (!as) throw new HttpError(403, 'This request is not assigned to you')
  if (decision !== 'approve' && !comment) throw new HttpError(422, 'Add a comment for this decision', { comment: 'Required' })
  if (decision === 'approve' && approval.policyStatus === 'out_of_policy' && !comment) throw new HttpError(422, 'Out-of-policy approvals need a justification comment', { comment: 'Required for out-of-policy approval' })
  if (as === 'delegate') {
    if (delegation.maxAmount && approval.amount > delegation.maxAmount) throw new HttpError(403, 'Amount exceeds the delegated approval limit')
    if (approval.policyStatus === 'out_of_policy' && !delegation.allowExceptions) throw new HttpError(403, 'Delegation does not allow approving policy exceptions')
  }
  const booking = await Booking.findOne({ _id: approval.booking, organization: approval.organization })
  if (!booking || booking.status !== 'awaiting_approval') throw new HttpError(409, 'Booking is no longer awaiting approval')
  const now = new Date()
  const label = { approve: 'Approved', reject: 'Rejected', request_changes: 'Changes Requested' }[decision]
  step.status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'changes_requested'
  step.actedAt = now
  step.actedBy = as === 'approver' ? actor : `${actor}${as === 'delegate' ? ` (delegate of ${step.approverName})` : ' (admin override)'}`
  step.actedByEmployee = user.employee
  step.comment = comment
  approval.comments.push({ by: actor, action: label, comment: comment || '', shared: shareComment, at: now })
  if (decision === 'approve') {
    const nextIdx = approval.steps.findIndex((s) => s.status === 'waiting')
    if (nextIdx >= 0) {
      const policy = approval.policy ? await TravelPolicy.findById(approval.policy).select('approvalLevels').lean() : null
      const hours = policy?.approvalLevels?.find((l) => l.approverRole === approval.steps[nextIdx].role)?.escalationHours
      await activate(approval, nextIdx, now, hours)
      approval.escalated = false
      booking.events.push({ type: 'approval.level_approved', message: `Level ${step.level} approved by ${actor}`, actor })
    } else {
      approval.status = 'approved'
      booking.status = 'approved'
      booking.events.push({ type: 'approval.approved', message: 'Trip approved', actor })
    }
  } else {
    approval.status = decision === 'reject' ? 'rejected' : 'changes_requested'
    booking.status = decision === 'reject' ? 'rejected' : 'draft'
    booking.events.push({ type: `approval.${approval.status}`, message: decision === 'reject' ? 'Trip rejected' : 'Changes requested by approver', actor })
  }
  if (approval.status !== 'pending') {
    approval.decidedAt = now
    approval.decidedBy = actor
    approval.comment = comment
    approval.slaDueAt = null
  }
  for (const s of approval.steps) if (approval.status !== 'pending' && s.status === 'waiting') s.status = 'skipped'
  await approval.save()
  await booking.save()
  if (as === 'delegate') await Delegation.updateOne({ _id: delegation._id }, { $push: { events: { type: 'decision', message: `${actor} ${label.toLowerCase()} request`, actor, approvalRef: approval.reference, at: now } } })
  return { approval, as, label }
}

export async function escalate(approval, user, { reason, comment }, actor) {
  if (approval.status !== 'pending') throw new HttpError(409, 'Only pending requests can be escalated')
  const { step, as } = await actingContext(approval, user)
  if (!step) throw new HttpError(409, 'No approval step is awaiting action')
  if (!as) throw new HttpError(403, 'This request is not assigned to you')
  const now = new Date()
  step.status = 'skipped'
  step.actedAt = now
  step.actedBy = actor
  step.comment = `Escalated: ${reason}`
  let nextIdx = approval.steps.findIndex((s) => s.status === 'waiting')
  if (nextIdx < 0) {
    const admin = await employeeForRole(approval.organization, ADMIN)
    if (!admin || String(admin._id) === String(step.approver)) throw new HttpError(409, 'No higher approver is available to escalate to')
    approval.steps.push({ level: approval.steps.length + 1, role: 'Corporate Admin', approver: admin._id, approverName: fullName(admin), status: 'waiting' })
    nextIdx = approval.steps.length - 1
  }
  await activate(approval, nextIdx, now, 24)
  approval.escalated = true
  approval.escalatedAt = now
  approval.escalatedFrom = step.delegateName || step.approverName
  approval.escalationReason = reason
  approval.comments.push({ by: actor, action: 'Escalated', comment: comment || reason, at: now })
  await approval.save()
  return approval
}

import { PolicyAssignment, PolicyOverride } from '../models/Corporate.js'

const ids = (list) => (list || []).map((v) => String(v?._id || v))

export function specificityOf(a) {
  if (a.applyTo === 'employees') return 5
  if (a.applyTo === 'company') return 0
  if (a.departments?.length) return 4
  if (a.businessUnits?.length) return 3
  if (a.branches?.length) return 2
  if (a.grades?.length) return 1
  return 0
}

export const SOURCE_LABELS = { 5: 'Employee Assignment', 4: 'Department Assignment', 3: 'Business Unit Assignment', 2: 'Branch Assignment', 1: 'Grade Assignment', 0: 'Company Wide' }

export function matches(a, emp) {
  if (a.applyTo === 'company') return true
  if (a.applyTo === 'employees') return ids(a.employees).includes(String(emp._id))
  const dims = [
    ['departments', emp.department],
    ['branches', emp.branch],
    ['businessUnits', emp.businessUnit],
  ]
  for (const [key, value] of dims) {
    if (a[key]?.length && !ids(a[key]).includes(String(value?._id || value || ''))) return false
  }
  if (a.grades?.length && !a.grades.includes(emp.grade)) return false
  return Boolean(a.departments?.length || a.branches?.length || a.businessUnits?.length || a.grades?.length)
}

export function inWindow(a, at = new Date()) {
  return new Date(a.effectiveFrom) <= at && (!a.effectiveTo || new Date(a.effectiveTo) >= at)
}

export function compare(a, b) {
  return b.priority - a.priority || specificityOf(b) - specificityOf(a) || new Date(b.effectiveFrom) - new Date(a.effectiveFrom)
}

export async function loadRules(org, { at = new Date(), createdBefore } = {}) {
  const filter = { organization: org, status: 'active' }
  if (createdBefore) filter.createdAt = { $lte: createdBefore }
  const [assignments, overrides] = await Promise.all([
    PolicyAssignment.find(filter).populate('policy', 'name code status approvalLevels').lean(),
    PolicyOverride.find({ organization: org, status: 'approved', ...(createdBefore && { createdAt: { $lte: createdBefore } }) }).populate('requestedPolicy', 'name code').lean(),
  ])
  return {
    assignments: assignments.filter((a) => a.policy && a.policy.status === 'active' && inWindow(a, at)).sort(compare),
    overrides: overrides.filter((o) => !o.effectiveTo || new Date(o.effectiveTo) >= at),
  }
}

export function resolve(emp, rules) {
  const override = rules.overrides.find((o) => String(o.employee) === String(emp._id))
  if (override) return { policy: override.requestedPolicy, source: 'Approved Override', assignment: null, conflict: false, since: override.decidedAt }
  const hits = rules.assignments.filter((a) => matches(a, emp))
  if (!hits.length) return null
  const [top, next] = hits
  const conflict = Boolean(next && next.priority === top.priority && specificityOf(next) === specificityOf(top) && String(next.policy._id) !== String(top.policy._id))
  return { policy: top.policy, source: SOURCE_LABELS[specificityOf(top)], assignment: top._id, conflict, conflictWith: conflict ? next : null, since: top.effectiveFrom }
}

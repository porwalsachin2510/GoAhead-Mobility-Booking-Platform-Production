export const EMPLOYMENT_TYPES = { permanent: 'Permanent', contract: 'Contract', intern: 'Intern', consultant: 'Consultant' }
export const WORK_TYPES = { onsite: 'Onsite', hybrid: 'Hybrid', remote: 'Remote' }
export const PROBATION = { in_probation: 'In probation', completed: 'Completed', extended: 'Extended', not_applicable: 'Not applicable' }
export const GRADES = { executive: 'Executive', manager: 'Manager', senior: 'Senior', staff: 'Staff', support: 'Support' }
export const GENDERS = { female: 'Female', male: 'Male', non_binary: 'Non-binary', undisclosed: 'Prefer not to say' }
export const BOOKING_SCOPES = {
  self: 'Self only',
  self_department: 'Self & department',
  department_tree: 'Self, department & sub departments',
  organisation: 'All employees (full organisation)',
}
export const APPROVAL_SCOPES = { none: 'None', direct_reports: 'Direct reports', department: 'Department', department_and_below: 'Department & below', organisation: 'Organisation' }
export const ACCESS_PERMS = [
  ['bookSelf', 'Book for self'],
  ['bookOthers', 'Book on behalf of others'],
  ['cabRequests', 'Request ground transport'],
  ['policyOverride', 'Policy override request'],
  ['amendCancel', 'Amend / cancel bookings'],
  ['canApprove', 'Approve requests'],
]
export const CC_CATEGORIES = { operational: 'Operational', project: 'Project', revenue: 'Revenue', support: 'Support', capital: 'Capital' }
export const PROJECT_STATUS = { draft: 'Draft', active: 'Active', on_hold: 'On hold', completed: 'Completed', inactive: 'Inactive' }
export const POLICY_CATEGORIES = { global: 'Global', domestic: 'Domestic', international: 'International', executive: 'Executive', project: 'Project' }
export const CABINS = { economy: 'Economy', premium_economy: 'Premium Economy', business: 'Business', first: 'First' }
export const ROLE_SCOPES = { full_tenant: 'Full Tenant', multi_unit: 'Multi-Unit', department: 'Department', project: 'Project', self: 'Self' }
export const PERMISSION_GROUP_INFO = {
  organisation: ['Organisation', 'Branches, departments, BUs, cost centres, projects'],
  employees: ['Employees', 'Employee directory, profiles, documents'],
  bookings: ['Bookings', 'Flights, hotels, transport, itineraries'],
  approvals: ['Approvals', 'Approval requests, delegation, workflows'],
  finance: ['Finance', 'Invoices, payments, reconciliation, reports'],
  reports: ['Reports', 'MIS, dashboards, data exports'],
  policies: ['Policies', 'Travel policies, rules, exceptions'],
}

export function currentFiscalYear(date = new Date()) {
  const y = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1
  return `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`
}

export function fiscalYearOptions(count = 4) {
  const now = new Date()
  const base = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1
  return Array.from({ length: count }, (_, i) => {
    const y = base + 1 - i
    return `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`
  })
}

export function readinessTone(v) {
  if (v >= 90) return 'success'
  if (v >= 60) return 'warning'
  return 'danger'
}

export async function downloadCsv(path, filename) {
  const res = await fetch(`/api${path}`, { credentials: 'include' })
  if (!res.ok) throw new Error('Export failed')
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '')
export const refId = (v) => (v && typeof v === 'object' ? v._id : v || '')

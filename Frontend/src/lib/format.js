export const inr = (n, opts = {}) =>
  `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: opts.decimals ?? 0, minimumFractionDigits: opts.decimals ?? 0 })}`

export function compactInr(n) {
  const v = Number(n || 0)
  if (v >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(2)} L`
  if (v >= 1e3) return `₹${(v / 1e3).toFixed(1)}K`
  return `₹${v}`
}

export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '–')
export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '–'
export const fmtShort = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '–')

export const personName = (p) => (p ? `${p.firstName || ''} ${p.lastName || ''}`.trim() : '–')
export const initials = (name = '') =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join('')

export const ROLE_LABELS = {
  company_owner: 'Company Owner',
  corporate_admin: 'Corporate Admin',
  travel_manager: 'Travel Manager',
  finance_manager: 'Finance Manager',
  approver: 'Approver',
  employee: 'Employee',
}

export const BRANCH_TYPES = {
  head_office: 'Head Office',
  regional_office: 'Regional Office',
  branch_office: 'Branch Office',
  sales_office: 'Sales Office',
  operations_centre: 'Operations Centre',
}

export const STATUS_LABELS = {
  active: 'Active',
  inactive: 'Inactive',
  pending_approval: 'Pending Approval',
  draft: 'Draft',
  rejected: 'Rejected',
  pending: 'Pending',
  approved: 'Approved',
  verified: 'Verified',
  under_review: 'Under review',
  not_verified: 'Not verified',
  confirmed: 'Confirmed',
  ticketed: 'Ticketed',
  awaiting_approval: 'Pending Approval',
  completed: 'Completed',
  cancelled: 'Cancelled',
  pending_review: 'Pending GoAhead review',
  within_policy: 'Within Policy',
  out_of_policy: 'Out of Policy',
  supplier_confirmed: 'Supplier Confirmed',
  request_received: 'Request Received',
}

export const relativeDays = (d) => {
  const diff = Math.ceil((new Date(d) - Date.now()) / 86400000)
  return diff
}

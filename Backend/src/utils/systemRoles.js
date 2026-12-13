import { Role, PERMISSION_GROUPS, PERMISSION_ACTIONS } from '../models/Corporate.js'

function perms(spec) {
  return Object.fromEntries(
    PERMISSION_GROUPS.map((g) => [g, Object.fromEntries(PERMISSION_ACTIONS.map((a) => [a, Boolean(spec[g]?.includes(a))]))]),
  )
}

const ALL = ['view', 'create', 'edit', 'approve', 'export']

const SYSTEM_ROLES = [
  {
    systemKey: 'company_owner',
    name: 'Company Owner',
    code: 'ROLE_COMPANY_OWNER',
    description: 'Ultimate owner of the tenant with full, non-removable access to every module and setting.',
    scope: 'full_tenant',
    bookingScope: 'organisation',
    canBookFor: 'All employees',
    permissions: perms(Object.fromEntries(PERMISSION_GROUPS.map((g) => [g, ALL]))),
  },
  {
    systemKey: 'corporate_admin',
    name: 'Corporate Admin',
    code: 'ROLE_CORPORATE_ADMIN',
    description: 'Manages organisation structure, employees, policies, roles and approvals across the tenant.',
    scope: 'full_tenant',
    bookingScope: 'organisation',
    canBookFor: 'All employees',
    perTripLimit: 500000,
    dailyLimit: 1500000,
    permissions: perms(Object.fromEntries(PERMISSION_GROUPS.map((g) => [g, ALL]))),
  },
  {
    systemKey: 'travel_manager',
    name: 'Travel Manager',
    code: 'ROLE_TRAVEL_MANAGER',
    description: 'Books travel for self and others, manages bookings and views reports for assigned cost centres and projects.',
    scope: 'multi_unit',
    bookingScope: 'department_tree',
    canBookFor: 'Subordinates in scope',
    perTripLimit: 200000,
    dailyLimit: 500000,
    permissions: perms({ organisation: ['view', 'export'], employees: ['view', 'create', 'edit', 'export'], bookings: ['view', 'create', 'edit', 'export'], approvals: ['view', 'approve'], finance: ['view', 'export'], reports: ['view', 'export'], policies: ['view', 'export'] }),
  },
  {
    systemKey: 'finance_manager',
    name: 'Finance Manager',
    code: 'ROLE_FINANCE_MANAGER',
    description: 'Reviews invoices, reconciliation and spend; approves requests within assigned limits.',
    scope: 'multi_unit',
    bookingScope: 'self_department',
    canBookFor: 'Self & department',
    perTripLimit: 200000,
    dailyLimit: 500000,
    permissions: perms({ organisation: ['view'], employees: ['view'], bookings: ['view', 'create'], approvals: ['view', 'approve'], finance: ['view', 'create', 'edit', 'approve', 'export'], reports: ['view', 'export'], policies: ['view'] }),
  },
  {
    systemKey: 'approver',
    name: 'Approver',
    code: 'ROLE_APPROVER',
    description: 'Approves or rejects travel requests from their reporting line within defined limits.',
    scope: 'department',
    bookingScope: 'self',
    canBookFor: 'Self only',
    perTripLimit: 100000,
    dailyLimit: 300000,
    permissions: perms({ employees: ['view'], bookings: ['view', 'create'], approvals: ['view', 'approve'], reports: ['view'], policies: ['view'] }),
  },
  {
    systemKey: 'employee',
    name: 'Employee',
    code: 'ROLE_EMPLOYEE',
    description: 'Books and manages their own travel according to the assigned travel policy.',
    scope: 'self',
    bookingScope: 'self',
    canBookFor: 'Self only',
    permissions: perms({ bookings: ['view', 'create'], policies: ['view'] }),
  },
]

const seeded = new Set()

export async function ensureSystemRoles(orgId) {
  const key = String(orgId)
  if (seeded.has(key)) return
  await Role.bulkWrite(
    SYSTEM_ROLES.map((r) => ({
      updateOne: {
        filter: { organization: orgId, code: r.code },
        update: { $setOnInsert: { ...r, organization: orgId, type: 'system', status: 'active', createdBy: 'System' } },
        upsert: true,
      },
    })),
    { ordered: false },
  )
  seeded.add(key)
}

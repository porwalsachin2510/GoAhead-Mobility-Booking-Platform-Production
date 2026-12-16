import mongoose from 'mongoose'
import { fiscalYearOf } from './Structure.js'

const { Schema } = mongoose
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model })

const projectSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    businessUnit: ref('BusinessUnit'),
    department: ref('Department'),
    owner: ref('Employee'),
    costCentre: ref('CostCentre'),
    secondaryCostCentre: ref('CostCentre'),
    startDate: Date,
    endDate: Date,
    fiscalYear: { type: String, default: () => fiscalYearOf(new Date()) },
    budget: { type: Number, default: 0 },
    departmentAllocations: [{ _id: false, department: ref('Department'), budget: Number }],
    status: { type: String, enum: ['draft', 'pending_approval', 'active', 'on_hold', 'completed', 'inactive', 'rejected'], default: 'active' },
    createdBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)
projectSchema.index({ organization: 1, code: 1 }, { unique: true })

export const PERMISSION_GROUPS = ['organisation', 'employees', 'bookings', 'approvals', 'finance', 'reports', 'policies']
export const PERMISSION_ACTIONS = ['view', 'create', 'edit', 'approve', 'export']

const permissionShape = Object.fromEntries(PERMISSION_ACTIONS.map((a) => [a, { type: Boolean, default: false }]))

const roleSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    type: { type: String, enum: ['system', 'custom'], default: 'custom' },
    systemKey: String,
    description: { type: String, default: '' },
    scope: { type: String, enum: ['full_tenant', 'multi_unit', 'department', 'project', 'self'], default: 'self' },
    permissions: Object.fromEntries(PERMISSION_GROUPS.map((g) => [g, { ...permissionShape }])),
    bookingScope: { type: String, enum: ['self', 'self_department', 'department_tree', 'organisation'], default: 'self' },
    canBookFor: { type: String, default: 'Self only' },
    perTripLimit: { type: Number, default: 0 },
    dailyLimit: { type: Number, default: 0 },
    currency: { type: String, default: 'INR' },
    accessScope: {
      branches: { type: String, default: 'All' },
      departments: { type: String, default: 'All' },
      businessUnits: { type: String, default: 'All' },
      costCentres: { type: String, default: 'All' },
      projects: { type: String, default: 'Assigned Projects Only' },
    },
    template: String,
    inheritedFrom: ref('Role'),
    status: { type: String, enum: ['active', 'inactive', 'pending_approval', 'deprecated'], default: 'active' },
    createdBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)
roleSchema.index({ organization: 1, code: 1 }, { unique: true })

const policyExceptionSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    policy: ref('TravelPolicy'),
    employee: ref('Employee'),
    booking: ref('Booking'),
    bookingType: { type: String, enum: ['flight', 'hotel', 'ground'], default: 'flight' },
    reason: String,
    amount: Number,
    approverName: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    decidedAt: Date,
  },
  { timestamps: true },
)

export const BUDGET_SCOPES = ['business_unit', 'department', 'branch', 'cost_centre', 'project']

const budgetPlanSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    fiscalYear: { type: String, required: true },
    totalAmount: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: 'INR' },
    warnAt: { type: Number, default: 70, min: 1, max: 100 },
    criticalAt: { type: Number, default: 90, min: 1, max: 100 },
    reconciliation: {
      periodFrom: Date,
      periodTo: Date,
      notes: [{ _id: false, text: String, done: { type: Boolean, default: true } }],
      updatedBy: String,
      updatedAt: Date,
    },
    updatedBy: String,
  },
  { timestamps: true },
)
budgetPlanSchema.index({ organization: 1, fiscalYear: 1 }, { unique: true })

const budgetSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    fiscalYear: { type: String, required: true },
    scopeType: { type: String, enum: BUDGET_SCOPES, required: true },
    scopeRef: { type: Schema.Types.ObjectId, required: true },
    scopeName: String,
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    owners: [ref('Employee')],
    notes: { type: String, default: '' },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    createdBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)
budgetSchema.index({ organization: 1, fiscalYear: 1, scopeType: 1, scopeRef: 1 }, { unique: true })

const budgetChangeSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    reference: { type: String, required: true },
    kind: { type: String, enum: ['increase', 'decrease', 'transfer'], required: true },
    budget: { ...ref('Budget'), required: true },
    targetBudget: ref('Budget'),
    amount: { type: Number, required: true, min: 1 },
    reason: String,
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    requestedBy: ref('User'),
    requestedByName: String,
    decidedBy: String,
    decidedAt: Date,
    comment: String,
  },
  { timestamps: true },
)
budgetChangeSchema.index({ organization: 1, reference: 1 }, { unique: true })

export const ASSIGNMENT_PRIORITIES = { 1: 'Company Level', 2: 'Department Level', 3: 'Business Unit Level', 4: 'Project / Special', 5: 'Executive Override' }

const policyAssignmentSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    policy: { ...ref('TravelPolicy'), required: true },
    applyTo: { type: String, enum: ['company', 'group', 'employees'], required: true },
    departments: [ref('Department')],
    branches: [ref('Branch')],
    businessUnits: [ref('BusinessUnit')],
    grades: [String],
    employees: [ref('Employee')],
    effectiveFrom: { type: Date, required: true },
    effectiveTo: Date,
    priority: { type: Number, min: 1, max: 5, default: 1 },
    notes: { type: String, default: '' },
    status: { type: String, enum: ['draft', 'pending_approval', 'active', 'inactive', 'rejected'], default: 'draft', index: true },
    createdBy: String,
    createdByUser: ref('User'),
    decidedBy: String,
    decidedAt: Date,
  },
  { timestamps: true },
)

const policyOverrideSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    employee: { ...ref('Employee'), required: true },
    basePolicy: ref('TravelPolicy'),
    requestedPolicy: { ...ref('TravelPolicy'), required: true },
    reason: { type: String, required: true },
    effectiveTo: Date,
    approverName: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    requestedBy: ref('User'),
    requestedByName: String,
    decidedBy: String,
    decidedAt: Date,
  },
  { timestamps: true },
)

export const BudgetPlan = mongoose.model('BudgetPlan', budgetPlanSchema)
export const Budget = mongoose.model('Budget', budgetSchema)
export const BudgetChange = mongoose.model('BudgetChange', budgetChangeSchema)
export const PolicyAssignment = mongoose.model('PolicyAssignment', policyAssignmentSchema)
export const PolicyOverride = mongoose.model('PolicyOverride', policyOverrideSchema)
export const Project = mongoose.model('Project', projectSchema)
export const Role = mongoose.model('Role', roleSchema)
export const PolicyException = mongoose.model('PolicyException', policyExceptionSchema)

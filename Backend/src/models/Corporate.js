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

export const Project = mongoose.model('Project', projectSchema)
export const Role = mongoose.model('Role', roleSchema)
export const PolicyException = mongoose.model('PolicyException', policyExceptionSchema)

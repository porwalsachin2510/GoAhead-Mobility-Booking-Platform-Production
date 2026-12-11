import mongoose from 'mongoose'

const { Schema } = mongoose
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model })
const STATUS = ['draft', 'pending_approval', 'active', 'inactive', 'rejected']

const branchSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    type: { type: String, enum: ['head_office', 'regional_office', 'branch_office', 'sales_office', 'operations_centre'], default: 'branch_office' },
    country: { type: String, required: true },
    city: { type: String, required: true },
    state: { type: String, required: true },
    postalCode: { type: String, required: true },
    addressLine1: { type: String, required: true },
    addressLine2: { type: String, default: '' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    phoneCountryCode: { type: String, default: '+91' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    manager: ref('Employee'),
    parentBranch: ref('Branch'),
    workingHours: { type: String, default: 'Mon – Fri: 9:00 AM – 6:00 PM' },
    establishedOn: Date,
    location: { lat: Number, lng: Number },
    travelPolicy: ref('TravelPolicy'),
    status: { type: String, enum: STATUS, default: 'active' },
    deactivatedReason: String,
    createdBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)
branchSchema.index({ organization: 1, code: 1 }, { unique: true })

const businessUnitSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    parent: ref('BusinessUnit'),
    level: { type: Number, default: 1 },
    owner: ref('Employee'),
    assistantOwner: ref('Employee'),
    branches: [ref('Branch')],
    primaryCostCentre: ref('CostCentre'),
    secondaryCostCentres: [ref('CostCentre')],
    travelPolicy: ref('TravelPolicy'),
    effectiveFrom: Date,
    description: { type: String, default: '' },
    budget: { allocated: { type: Number, default: 0 }, utilised: { type: Number, default: 0 } },
    status: { type: String, enum: STATUS, default: 'active' },
    createdBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)
businessUnitSchema.index({ organization: 1, code: 1 }, { unique: true })

const departmentSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    branch: ref('Branch'),
    businessUnit: ref('BusinessUnit'),
    head: ref('Employee'),
    assistantManager: ref('Employee'),
    backupApprover: ref('Employee'),
    travelPolicy: ref('TravelPolicy'),
    description: { type: String, default: '' },
    budget: { allocated: { type: Number, default: 0 }, utilised: { type: Number, default: 0 } },
    status: { type: String, enum: STATUS, default: 'active' },
    createdBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)
departmentSchema.index({ organization: 1, code: 1 }, { unique: true })

const costCentreSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    department: ref('Department'),
    businessUnit: ref('BusinessUnit'),
    branch: ref('Branch'),
    owner: ref('Employee'),
    type: { type: String, enum: ['primary', 'secondary'], default: 'primary' },
    budget: { type: Number, default: 0 },
    status: { type: String, enum: STATUS, default: 'active' },
  },
  { timestamps: true },
)
costCentreSchema.index({ organization: 1, code: 1 }, { unique: true })

const employeeSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    employeeCode: String,
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    email: { type: String, lowercase: true, required: true },
    phoneCountryCode: { type: String, default: '+91' },
    phone: String,
    designation: String,
    grade: { type: String, enum: ['manager', 'senior', 'staff', 'support', 'executive'], default: 'staff' },
    department: ref('Department'),
    branch: ref('Branch'),
    businessUnit: ref('BusinessUnit'),
    costCentre: ref('CostCentre'),
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    joinedAt: Date,
  },
  { timestamps: true },
)
employeeSchema.index({ organization: 1, email: 1 }, { unique: true })
employeeSchema.virtual('fullName').get(function fullName() {
  return `${this.firstName} ${this.lastName}`
})
employeeSchema.set('toJSON', { virtuals: true })

const travelPolicySchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    name: { type: String, required: true },
    version: { type: String, default: 'v1.0' },
    effectiveFrom: Date,
    appliedBy: String,
    rules: {
      flightCabin: { type: String, default: 'economy' },
      maxHotelPerNight: { type: Number, default: 8000 },
      advanceBookingDays: { type: Number, default: 7 },
      approvalRequiredAbove: { type: Number, default: 25000 },
    },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  },
  { timestamps: true },
)

export const Branch = mongoose.model('Branch', branchSchema)
export const BusinessUnit = mongoose.model('BusinessUnit', businessUnitSchema)
export const Department = mongoose.model('Department', departmentSchema)
export const CostCentre = mongoose.model('CostCentre', costCentreSchema)
export const Employee = mongoose.model('Employee', employeeSchema)
export const TravelPolicy = mongoose.model('TravelPolicy', travelPolicySchema)

import mongoose from 'mongoose'

const { Schema } = mongoose
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model })

export const CABIN_ROWS = ['economy', 'premium_economy', 'business', 'first']
export const GROUND_CATEGORIES = ['Sedan (4 Seater)', 'SUV (6 Seater)', 'Premium SUV (6 Seater+)', 'Tempo Traveller', 'Airport Transfer', 'Outstation (Per Km Cap)', 'Local Travel (Per Day Cap)']
export const GRADE_ROWS = [
  { grade: 'executive', label: 'A1 - CXO / Executive' },
  { grade: 'manager', label: 'A2 - Senior Management' },
  { grade: 'senior', label: 'B1 - Senior' },
  { grade: 'staff', label: 'C1 - Staff' },
  { grade: 'support', label: 'C2 - Support Staff' },
]

const budgetRuleSetSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    fiscalYear: { type: String, required: true },
    flight: {
      rows: [{ _id: false, cabin: String, domMaxFare: Number, domAdvanceDays: Number, intlMaxFare: Number, intlAdvanceDays: Number }],
      preferredAirlines: [String],
      restrictedFare: { type: String, default: 'No first / business on economy routes' },
      priceBasis: { type: String, enum: ['final_payable', 'base_fare', 'supplier_net'], default: 'final_payable' },
      allowHigherClassWithApproval: { type: Boolean, default: true },
    },
    hotel: {
      domMaxPerNight: Number,
      intlMaxPerNight: Number,
      domCategory: { type: String, default: 'Up to 4 Star' },
      intlCategory: { type: String, default: 'Up to 4 Star' },
      roomType: { type: String, default: 'Single / Twin' },
      maxNights: { type: Number, default: 5 },
      breakfast: { type: String, default: 'Included' },
      preferredChains: [String],
      restrictedConditions: { type: String, default: 'Avoid non-refundable bookings' },
    },
    ground: {
      caps: [{ _id: false, category: String, maxAmount: Number }],
      conditions: { type: String, default: 'Economy class only' },
      surgePricing: { type: String, default: 'Allow as per policy (Max 25% over base fare)' },
      advanceHours: { type: Number, default: 2 },
    },
    gradeCaps: [{ _id: false, grade: String, label: String, perTrip: Number, monthly: Number, quarterly: Number, annual: Number }],
    thresholds: {
      warn: { type: Number, default: 75 },
      critical: { type: Number, default: 90 },
      exceeded: { type: Number, default: 100 },
      recipients: { type: [String], default: ['Budget Owners', 'Finance Team'] },
    },
    overBudget: { type: String, enum: ['block', 'route', 'controlled'], default: 'route' },
    routing: [{ _id: false, level: Number, approverRole: String, minAmount: Number, maxAmount: Number, escalationHours: Number }],
    allowDelegation: { type: Boolean, default: true },
    exceptions: {
      allow: { type: Boolean, default: true },
      mandatoryReason: { type: Boolean, default: true },
      maxOverridePct: { type: Number, default: 20 },
      validityDays: { type: Number, default: 30 },
      requiresAdditionalApproval: { type: Boolean, default: true },
    },
    effectiveFrom: Date,
    effectiveTo: Date,
    nextReviewDate: Date,
    version: { type: String, default: 'v1.0' },
    status: { type: String, enum: ['draft', 'pending_approval', 'published'], default: 'draft' },
    publishedSnapshot: Schema.Types.Mixed,
    publishedAt: Date,
    publishedBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)
budgetRuleSetSchema.index({ organization: 1, fiscalYear: 1 }, { unique: true })

export const SUPPLIER_CATEGORIES = ['airline', 'hotel', 'ground']
export const SUPPLIER_STATUSES = ['preferred', 'allowed', 'restricted']

const supplierSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    category: { type: String, enum: SUPPLIER_CATEGORIES, required: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, trim: true, uppercase: true },
    priority: { type: Number, default: 99 },
    status: { type: String, enum: SUPPLIER_STATUSES, default: 'allowed' },
    coverage: { type: String, default: '' },
    eligibility: { type: String, default: '' },
    restrictions: { type: String, default: '' },
    policies: [ref('TravelPolicy')],
    rating: { type: String, default: '' },
    maxNightly: Number,
    cancellationPolicy: { type: String, default: '' },
    vehicleTypes: [String],
    bookingConditions: { type: String, default: '' },
    restrictedReason: { type: String, default: '' },
    effectiveFrom: Date,
    active: { type: Boolean, default: true },
    createdBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)
supplierSchema.index({ organization: 1, category: 1, name: 1 }, { unique: true })

const supplierSettingsSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, unique: true },
    exceptionEligibility: { type: String, enum: ['all', 'travel_managers', 'grades'], default: 'all' },
    eligibleGrades: [String],
    exceptionApprovalRequired: { type: Boolean, default: true },
    defaultApproverLevel: { type: String, default: 'Department Head' },
    status: { type: String, enum: ['draft', 'pending_approval', 'published'], default: 'draft' },
    publishedAt: Date,
    publishedBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)

const configChangeSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    module: { type: String, enum: ['budget_rules', 'suppliers'], required: true },
    reference: { type: String, required: true },
    section: String,
    changeType: String,
    summary: String,
    target: Schema.Types.ObjectId,
    targetName: String,
    category: String,
    amountImpact: { type: Number, default: 0 },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    payload: Schema.Types.Mixed,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    requestedBy: ref('User'),
    requestedByName: String,
    decidedBy: String,
    decidedAt: Date,
    comment: String,
  },
  { timestamps: true },
)
configChangeSchema.index({ organization: 1, module: 1, reference: 1 }, { unique: true })

export const DELEGATION_CATEGORIES = ['flight', 'hotel', 'ground']

const delegationSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    reference: String,
    primary: { ...ref('Employee'), required: true },
    substitute: { ...ref('Employee'), required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    timeZone: { type: String, default: 'Asia/Kolkata' },
    categories: { type: [String], default: DELEGATION_CATEGORIES },
    departments: [ref('Department')],
    maxAmount: { type: Number, default: 0 },
    allowExceptions: { type: Boolean, default: false },
    reason: { type: String, required: true },
    paused: { type: Boolean, default: false },
    revokedAt: Date,
    revokedBy: String,
    createdBy: String,
    createdByUser: ref('User'),
    updatedBy: String,
    events: [{ _id: false, type: { type: String }, message: String, actor: String, approvalRef: String, at: { type: Date, default: Date.now } }],
  },
  { timestamps: true },
)
delegationSchema.index({ organization: 1, primary: 1, startAt: 1, endAt: 1 })

export function delegationStatus(d, now = new Date()) {
  if (d.revokedAt) return 'revoked'
  if (new Date(d.endAt) < now) return 'expired'
  if (new Date(d.startAt) > now) return 'scheduled'
  if (d.paused) return 'paused'
  if (new Date(d.endAt) - now < 3 * 86400000) return 'expiring_soon'
  return 'active'
}

export const BudgetRuleSet = mongoose.model('BudgetRuleSet', budgetRuleSetSchema)
export const Supplier = mongoose.model('Supplier', supplierSchema)
export const SupplierSettings = mongoose.model('SupplierSettings', supplierSettingsSchema)
export const ConfigChange = mongoose.model('ConfigChange', configChangeSchema)
export const Delegation = mongoose.model('Delegation', delegationSchema)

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
    category: { type: String, enum: ['operational', 'project', 'revenue', 'support', 'capital'], default: 'operational' },
    fiscalYear: { type: String, default: () => fiscalYearOf(new Date()) },
    description: { type: String, default: '' },
    budget: { type: Number, default: 0 },
    status: { type: String, enum: STATUS, default: 'active' },
    deactivatedReason: String,
    createdBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)
costCentreSchema.index({ organization: 1, code: 1 }, { unique: true })

export function fiscalYearOf(date) {
  const d = new Date(date)
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1
  return `FY ${start}-${String(start + 1).slice(-2)}`
}

export function fiscalRange(fy) {
  const start = Number(String(fy).match(/(\d{4})/)?.[1]) || new Date().getFullYear()
  return { from: new Date(start, 3, 1), to: new Date(start + 1, 3, 1) }
}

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
    project: ref('Project'),
    manager: ref('Employee'),
    approver: ref('Employee'),
    backupApprover: ref('Employee'),
    status: { type: String, enum: ['active', 'invited', 'suspended', 'inactive'], default: 'active' },
    joinedAt: Date,

    preferredName: String,
    gender: { type: String, enum: ['female', 'male', 'non_binary', 'undisclosed', ''], default: '' },
    dateOfBirth: Date,
    nationality: String,
    personalEmail: { type: String, lowercase: true, trim: true },
    alternatePhone: String,
    address: String,
    preferredLanguage: { type: String, default: 'English (US)' },
    workEmailVerified: { type: Boolean, default: true },
    workPhoneVerified: { type: Boolean, default: false },

    employmentType: { type: String, enum: ['permanent', 'contract', 'intern', 'consultant'], default: 'permanent' },
    workType: { type: String, enum: ['onsite', 'hybrid', 'remote'], default: 'onsite' },
    workLocation: String,
    confirmationDate: Date,
    probationStatus: { type: String, enum: ['in_probation', 'completed', 'extended', 'not_applicable'], default: 'completed' },
    exitDate: Date,

    role: { type: String, default: 'employee' },
    permissions: {
      bookSelf: { type: Boolean, default: true },
      bookOthers: { type: Boolean, default: false },
      cabRequests: { type: Boolean, default: true },
      policyOverride: { type: Boolean, default: false },
      amendCancel: { type: Boolean, default: true },
      canApprove: { type: Boolean, default: false },
    },
    bookingScope: { type: String, enum: ['self', 'self_department', 'department_tree', 'organisation'], default: 'self' },
    approvalLimit: { type: Number, default: 0 },
    dailyApprovalLimit: { type: Number, default: 0 },
    approvalScope: { type: String, enum: ['none', 'direct_reports', 'department', 'department_and_below', 'organisation'], default: 'none' },
    currency: { type: String, default: 'INR' },
    delegationEnabled: { type: Boolean, default: false },
    roleReviewDueOn: Date,
    mfaEnabled: { type: Boolean, default: false },

    identity: {
      pan: String,
      aadhaar: String,
      panVerified: { type: Boolean, default: false },
      aadhaarVerified: { type: Boolean, default: false },
    },
    traveller: {
      legalName: String,
      nameVerifiedAt: Date,
      passport: {
        number: String,
        issuingCountry: String,
        issueDate: Date,
        expiryDate: Date,
        placeOfIssue: String,
        verified: { type: Boolean, default: false },
      },
      visas: [
        {
          country: String,
          visaType: String,
          number: String,
          issueDate: Date,
          expiryDate: Date,
        },
      ],
      preferences: {
        seat: { type: String, default: '' },
        meal: { type: String, default: '' },
        frequentFlyer: { type: String, default: '' },
        hotel: { type: String, default: '' },
        dietary: { type: String, default: '' },
        specialAssistance: { type: String, default: '' },
        loyalty: { type: String, default: '' },
        contactChannel: { type: String, default: 'Email' },
        remarks: { type: String, default: '' },
      },
      consentAt: Date,
      updatedAt: Date,
      updatedBy: String,
    },
    emergencyContact: {
      name: String,
      relationship: String,
      phone: String,
      alternatePhone: String,
      email: String,
      address: String,
      bloodGroup: String,
      medicalInfo: String,
    },
    notes: [{ text: String, author: String, at: { type: Date, default: Date.now } }],
  },
  { timestamps: true },
)
employeeSchema.index({ organization: 1, email: 1 }, { unique: true })
employeeSchema.index({ organization: 1, employeeCode: 1 })
employeeSchema.virtual('fullName').get(function fullName() {
  return `${this.firstName} ${this.lastName}`
})
employeeSchema.set('toJSON', { virtuals: true })

const travelPolicySchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    name: { type: String, required: true },
    code: { type: String, uppercase: true, trim: true },
    policyType: { type: String, default: 'Corporate Policy' },
    category: { type: String, enum: ['global', 'domestic', 'international', 'executive', 'project'], default: 'global' },
    currency: { type: String, default: 'INR' },
    description: { type: String, default: '' },
    owner: ref('Employee'),
    version: { type: String, default: 'v1.0' },
    effectiveFrom: Date,
    effectiveTo: Date,
    appliedBy: String,
    rules: {
      flightCabin: { type: String, default: 'economy' },
      maxHotelPerNight: { type: Number, default: 8000 },
      advanceBookingDays: { type: Number, default: 7 },
      approvalRequiredAbove: { type: Number, default: 25000 },
    },
    scope: {
      companyWide: { type: Boolean, default: true },
      departments: [ref('Department')],
      branches: [ref('Branch')],
      businessUnits: [ref('BusinessUnit')],
      grades: [String],
      tripTypes: { type: [String], default: ['domestic', 'international'] },
    },
    flight: {
      domestic: { cabin: { type: String, default: 'economy' }, maxFare: { type: Number, default: 15000 }, advanceDays: { type: Number, default: 7 }, airlines: [String], restriction: { type: String, default: '' } },
      international: { cabin: { type: String, default: 'economy' }, maxFare: { type: Number, default: 75000 }, advanceDays: { type: Number, default: 14 }, airlines: [String], restriction: { type: String, default: '' } },
    },
    hotel: {
      maxPerNight: { type: Number, default: 7500 },
      maxPerNightIntl: { type: Number, default: 15000 },
      category: { type: String, default: 'Up to 4 Star' },
      roomType: { type: String, default: 'Single' },
      maxNights: { type: Number, default: 5 },
      breakfast: { type: String, default: 'Included' },
      chains: [String],
      restriction: { type: String, default: '' },
    },
    ground: {
      vehicles: { type: [String], default: ['Sedan (4 Seater)'] },
      maxSeats: { type: Number, default: 6 },
      airportTransfer: { type: String, default: 'Economy Sedan' },
      localTravel: { type: String, default: 'As per Policy' },
      suvRequiresApproval: { type: Boolean, default: true },
      outstationKmApproval: { type: Number, default: 250 },
    },
    controls: {
      mandatoryCostCentre: { type: Boolean, default: true },
      mandatoryProjectCode: { type: Boolean, default: false },
      purposeMandatory: { type: Boolean, default: true },
      weekendTravel: { type: Boolean, default: false },
      urgentBooking: { type: Boolean, default: true },
      outOfPolicyHandling: { type: String, default: 'Mandatory approval with justification' },
      restrictionHandling: { type: String, default: 'Requires approval and reason' },
    },
    approvalLevels: [
      {
        _id: false,
        level: Number,
        approverRole: String,
        approver: String,
        minAmount: { type: Number, default: 0 },
        maxAmount: Number,
        delegateAllowed: { type: Boolean, default: true },
        escalationHours: { type: Number, default: 24 },
      },
    ],
    thresholdBasis: { type: String, enum: ['customer_payable', 'supplier_net'], default: 'customer_payable' },
    versions: [{ _id: false, version: String, effectiveFrom: Date, updatedBy: String, changes: Number, summary: String, at: { type: Date, default: Date.now } }],
    status: { type: String, enum: ['draft', 'active', 'inactive', 'archived'], default: 'active' },
    createdBy: String,
    updatedBy: String,
  },
  { timestamps: true },
)

export const Branch = mongoose.model('Branch', branchSchema)
export const BusinessUnit = mongoose.model('BusinessUnit', businessUnitSchema)
export const Department = mongoose.model('Department', departmentSchema)
export const CostCentre = mongoose.model('CostCentre', costCentreSchema)
export const Employee = mongoose.model('Employee', employeeSchema)
export const TravelPolicy = mongoose.model('TravelPolicy', travelPolicySchema)

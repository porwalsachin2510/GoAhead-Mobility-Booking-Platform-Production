import mongoose from 'mongoose'

const { Schema } = mongoose

export const PLATFORM_ROLES = [
  'platform_super_admin', 'platform_site_admin', 'platform_finance', 'platform_operations',
  'platform_supplier_manager', 'platform_support', 'platform_analyst', 'platform_auditor',
]
export const ROLES = ['company_owner', 'corporate_admin', 'travel_manager', 'finance_manager', 'approver', 'employee', ...PLATFORM_ROLES]
export const isPlatformRole = (role) => PLATFORM_ROLES.includes(role)

const userSchema = new Schema(
  {
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    employee: { type: Schema.Types.ObjectId, ref: 'Employee' },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    firstName: { type: String, trim: true, required: true },
    lastName: { type: String, trim: true, required: true },
    phoneCountryCode: { type: String, default: '+91' },
    phone: { type: String, default: '' },
    role: { type: String, enum: ROLES, default: 'employee' },
    status: { type: String, enum: ['active', 'locked', 'disabled'], default: 'active' },
    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: Date,
    lastLoginAt: Date,
    passwordChangedAt: Date,
    termsAcceptedAt: Date,
    marketingOptIn: { type: Boolean, default: false },
    mfaEnabled: { type: Boolean, default: false },
    department: { type: String, default: '' },
    scopeOrganizations: [{ type: Schema.Types.ObjectId, ref: 'Organization' }],
  },
  { timestamps: true },
)

userSchema.virtual('fullName').get(function fullName() {
  return `${this.firstName} ${this.lastName}`.trim()
})

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    email: this.email,
    firstName: this.firstName,
    lastName: this.lastName,
    fullName: this.fullName,
    role: this.role,
    organization: this.organization,
    status: this.status,
    lastLoginAt: this.lastLoginAt,
    mfaEnabled: this.mfaEnabled,
    isPlatform: isPlatformRole(this.role),
  }
}

export const User = mongoose.model('User', userSchema)

const invitationSchema = new Schema(
  {
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    firstName: String,
    lastName: String,
    role: { type: String, enum: ROLES, default: 'employee' },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    invitedByName: String,
    invitedByEmail: String,
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    status: { type: String, enum: ['pending', 'email_verified', 'accepted', 'expired', 'revoked'], default: 'pending' },
    codeHash: String,
    codeExpiresAt: Date,
    codeSentAt: Date,
    codeAttempts: { type: Number, default: 0 },
    emailVerifiedAt: Date,
    acceptedAt: Date,
    revokedAt: Date,
    employee: { type: Schema.Types.ObjectId, ref: 'Employee' },
    corporateRole: String,
    department: { type: Schema.Types.ObjectId, ref: 'Department' },
    branch: { type: Schema.Types.ObjectId, ref: 'Branch' },
    costCentre: { type: Schema.Types.ObjectId, ref: 'CostCentre' },
    manager: { type: Schema.Types.ObjectId, ref: 'Employee' },
    designation: String,
    message: { type: String, maxlength: 250 },
    source: { type: String, enum: ['single', 'bulk_csv'], default: 'single' },
    deliveryStatus: { type: String, enum: ['queued', 'delivered', 'failed'], default: 'queued' },
    deliveryEvents: [
      {
        _id: false,
        event: String,
        status: String,
        provider: String,
        reason: String,
        retryCount: { type: Number, default: 0 },
        providerRef: String,
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
)

export const Invitation = mongoose.model('Invitation', invitationSchema)

const passwordResetSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: Date,
    requestIp: String,
  },
  { timestamps: true },
)

passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 })

export const PasswordReset = mongoose.model('PasswordReset', passwordResetSchema)

import mongoose from 'mongoose'

const { Schema } = mongoose

const addressSchema = new Schema(
  {
    country: { type: String, trim: true, default: '' },
    street: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    postalCode: { type: String, trim: true, default: '' },
  },
  { _id: false },
)

const verificationItem = new Schema(
  {
    status: { type: String, enum: ['pending', 'under_review', 'verified', 'rejected'], default: 'pending' },
    verifiedAt: Date,
    verifiedBy: String,
  },
  { _id: false },
)

const organizationSchema = new Schema(
  {
    legalName: { type: String, trim: true, required: true },
    tradingName: { type: String, trim: true, default: '' },
    companyType: { type: String, default: '' },
    industry: { type: String, default: '' },
    website: { type: String, default: '' },
    registrationNumber: { type: String, default: '' },
    yearEstablished: { type: Number },
    slug: { type: String, unique: true, index: true },
    registeredAddress: { type: addressSchema, default: () => ({}) },
    operatingAddress: { type: addressSchema, default: () => ({}) },
    domain: {
      name: { type: String, lowercase: true, trim: true, default: '' },
      status: { type: String, enum: ['not_verified', 'pending', 'verified'], default: 'not_verified' },
      tokenHash: String,
      tokenExpiresAt: Date,
      verifiedAt: Date,
    },
    legal: {
      entityName: { type: String, default: '' },
      jurisdiction: { type: String, default: '' },
      taxId: { type: String, default: '' },
      corporateRegistrationNumber: { type: String, default: '' },
      taxStatus: { type: String, enum: ['active', 'inactive', 'pending'], default: 'pending' },
    },
    billing: {
      sameAsRegistered: { type: Boolean, default: true },
      address: { type: addressSchema, default: () => ({}) },
      contactName: { type: String, default: '' },
      email: { type: String, default: '' },
      phoneCountryCode: { type: String, default: '+91' },
      phone: { type: String, default: '' },
      invoiceDelivery: { type: String, enum: ['email_pdf', 'portal', 'email_and_portal'], default: 'email_pdf' },
      ccEmail: { type: String, default: '' },
    },
    owner: {
      fullName: { type: String, default: '' },
      email: { type: String, lowercase: true, default: '' },
    },
    commercial: {
      contractType: { type: String, default: '' },
      currencies: { type: [String], default: ['INR'] },
      accountStatus: { type: String, enum: ['pending_review', 'pending_approval', 'active', 'suspended'], default: 'pending_review' },
      paymentModel: { type: String, enum: ['postpaid', 'prepaid', 'card'], default: 'postpaid' },
      creditTermsDays: { type: Number, default: 15 },
      creditLimit: { type: Number, default: 0 },
    },
    onboarding: {
      status: { type: String, enum: ['draft', 'submitted', 'under_review', 'verified', 'rejected'], default: 'draft' },
      currentStep: { type: Number, default: 1 },
      completedSteps: { type: [Number], default: [] },
      submittedAt: Date,
      lastSavedAt: Date,
    },
    verification: {
      companyInformation: { type: verificationItem, default: () => ({}) },
      legalEntity: { type: verificationItem, default: () => ({}) },
      registeredAddress: { type: verificationItem, default: () => ({}) },
      domain: { type: verificationItem, default: () => ({}) },
      taxInformation: { type: verificationItem, default: () => ({}) },
      billing: { type: verificationItem, default: () => ({}) },
      documents: { type: verificationItem, default: () => ({}) },
      commercial: { type: verificationItem, default: () => ({}) },
    },
    profileVerifiedAt: Date,
    kind: { type: String, enum: ['tenant', 'platform'], default: 'tenant', index: true },
    tenantCode: { type: String, default: '' },
    region: { type: String, default: '' },
    companySize: { type: String, default: '' },
    products: {
      hotel: { type: Boolean, default: true },
      flight: { type: Boolean, default: true },
      ground: { type: Boolean, default: true },
    },
    contract: {
      model: { type: String, default: 'Corporate Agreement' },
      status: { type: String, enum: ['draft', 'pending', 'active', 'expiring', 'expired', 'on_hold'], default: 'pending' },
      startDate: Date,
      endDate: Date,
      autoRenew: { type: Boolean, default: false },
    },
    pricing: {
      flight: { fixed: { type: Number, default: 0 }, percent: { type: Number, default: 0 } },
      hotel: { fixed: { type: Number, default: 0 }, percent: { type: Number, default: 0 } },
      ground: { fixed: { type: Number, default: 0 }, percent: { type: Number, default: 0 } },
      taxPercent: { type: Number, default: 18 },
    },
    hold: { reason: String, at: Date, by: String },
    status: { type: String, enum: ['onboarding', 'active', 'suspended'], default: 'onboarding' },
  },
  { timestamps: true },
)

export const Organization = mongoose.model('Organization', organizationSchema)

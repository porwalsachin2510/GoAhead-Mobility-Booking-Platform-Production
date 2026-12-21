import mongoose from 'mongoose'

const { Schema } = mongoose
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model })
const Mixed = Schema.Types.Mixed
const opts = { timestamps: true }

export const CAPABILITIES = ['search', 'price_recheck', 'book', 'retrieve', 'cancel', 'change', 'refund', 'ticketing', 'webhooks', 'reconciliation']
export const VERTICALS = ['flight', 'hotel', 'ground', 'multi']

// A configured supplier connection. Credentials live in the central .env; this row stores only the
// env prefix it reads from, so secrets are never persisted in MongoDB.
const providerSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    adapter: { type: String, required: true },
    envKey: { type: String, required: true },
    vertical: { type: String, enum: VERTICALS, required: true },
    environment: { type: String, enum: ['sandbox', 'test', 'live'], default: 'sandbox' },
    status: { type: String, enum: ['active', 'inactive', 'maintenance'], default: 'active' },
    health: { type: String, enum: ['healthy', 'degraded', 'down', 'unknown'], default: 'unknown' },
    capabilities: [{ type: String, enum: CAPABILITIES }],
    region: String,
    currencies: [String],
    markets: [String],
    rateLimitPerSec: { type: Number, default: 10 },
    dailyQuota: { type: Number, default: 100000 },
    timeoutMs: { type: Number, default: 30000 },
    retry: { attempts: { type: Number, default: 3 }, backoff: { type: String, default: 'exponential' } },
    circuit: {
      state: { type: String, enum: ['closed', 'open', 'half_open'], default: 'closed' },
      failureThreshold: { type: Number, default: 5 },
      resetTimeoutSec: { type: Number, default: 60 },
      consecutiveFailures: { type: Number, default: 0 },
      openedAt: Date,
      lastTrippedAt: Date,
    },
    lastSyncAt: Date,
    lastRotatedAt: Date,
    nextRotationDue: Date,
    contractReviewAt: Date,
    priority: { type: Number, default: 10 },
  },
  opts,
)

const apiLogSchema = new Schema(
  {
    provider: ref('Provider'),
    providerCode: { type: String, index: true },
    correlationId: { type: String, index: true },
    operation: String,
    endpoint: String,
    method: String,
    httpStatus: Number,
    ok: Boolean,
    durationMs: Number,
    retries: { type: Number, default: 0 },
    errorType: { type: String, enum: ['timeout', 'rate_limit', 'auth', 'bad_request', 'server', 'network', 'not_configured', 'other', null], default: null },
    errorMessage: String,
    requestSummary: Mixed,
    responseSummary: Mixed,
    organization: ref('Organization'),
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)
apiLogSchema.index({ createdAt: -1 })
apiLogSchema.index({ providerCode: 1, createdAt: -1 })

const webhookSchema = new Schema(
  {
    providerCode: { type: String, index: true },
    eventId: { type: String, required: true },
    eventType: String,
    providerRef: String,
    signatureValid: Boolean,
    duplicate: { type: Boolean, default: false },
    status: { type: String, enum: ['received', 'processed', 'ignored', 'failed'], default: 'received' },
    payloadSummary: Mixed,
    error: String,
    processedAt: Date,
  },
  { timestamps: true },
)
webhookSchema.index({ providerCode: 1, eventId: 1 }, { unique: true })

const offerSchema = new Schema(
  {
    searchId: { type: String, index: true },
    vertical: { type: String, enum: ['flight', 'hotel', 'ground'] },
    providerCode: String,
    providerOfferId: String,
    organization: ref('Organization'),
    supplierAmount: Number,
    supplierCurrency: String,
    pricing: Mixed,
    data: Mixed,
    policyStatus: { type: String, enum: ['in_policy', 'approval_required', 'out_of_policy'], default: 'in_policy' },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)
offerSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const searchSessionSchema = new Schema(
  {
    searchId: { type: String, required: true, unique: true },
    vertical: String,
    organization: ref('Organization'),
    criteria: Mixed,
    requestedBy: ref('User'),
    requestedByName: String,
    providersQueried: [String],
    providersResponded: [String],
    resultCount: Number,
    durationMs: Number,
  },
  { timestamps: true },
)

const contractSchema = new Schema(
  {
    contractId: { type: String, required: true, unique: true },
    supplierName: { type: String, required: true },
    supplierCountry: String,
    provider: ref('Provider'),
    legalEntity: String,
    verticals: [{ type: String, enum: ['hotel', 'flight', 'ground', 'ancillary'] }],
    contractType: { type: String, enum: ['preferred', 'standard', 'strategic'], default: 'standard' },
    markets: [String],
    currency: { type: String, default: 'USD' },
    allowedCurrencies: [String],
    effectiveDate: Date,
    expiryDate: Date,
    autoRenew: { type: Boolean, default: false },
    noticeDays: { type: Number, default: 60 },
    status: { type: String, enum: ['draft', 'legal_review', 'finance_review', 'ops_approval', 'active', 'expiring', 'expired', 'terminated', 'suspended'], default: 'draft' },
    owner: String,
    ownerTeam: String,
    capabilityMatrix: Mixed,
    commercial: {
      model: { type: String, default: 'Percentage Markup' },
      markupPercent: { type: Number, default: 0 },
      serviceFee: { type: Number, default: 0 },
      commissionPercent: { type: Number, default: 0 },
      taxTreatment: { type: String, default: 'Exclusive' },
      paymentModel: { type: String, default: 'Invoice-on-Account' },
      settlementCycle: { type: String, default: 'Monthly' },
      creditDays: { type: Number, default: 15 },
      deposit: { type: Number, default: 0 },
      guarantee: { type: Number, default: 0 },
      minBookingValue: { type: Number, default: 0 },
    },
    sla: {
      apiP95Ms: { type: Number, default: 800 },
      confirmationSec: { type: Number, default: 120 },
      availabilityPct: { type: Number, default: 99.5 },
      refundDays: { type: Number, default: 7 },
      escalationPath: String,
    },
    approvals: [{ _id: false, stage: String, status: String, by: String, at: Date }],
    history: [{ _id: false, field: String, from: Mixed, to: Mixed, by: String, at: { type: Date, default: Date.now } }],
    approvedBy: String,
    approvedAt: Date,
  },
  opts,
)

export const ONBOARDING_STAGES = ['invited', 'registered', 'submitted', 'verification', 'legal_review', 'integration_setup', 'approved', 'active', 'rejected', 'suspended']

const applicationSchema = new Schema(
  {
    applicationId: { type: String, required: true, unique: true },
    companyName: { type: String, required: true },
    contactEmail: { type: String, required: true, lowercase: true },
    contactName: String,
    contactPhone: String,
    partnerType: { type: String, enum: ['hotel', 'airline', 'transport', 'multi', 'tech'], required: true },
    verticals: [String],
    country: String,
    registrationNumber: String,
    taxId: String,
    website: String,
    address: String,
    stage: { type: String, enum: ONBOARDING_STAGES, default: 'submitted', index: true },
    risk: { type: String, enum: ['low', 'medium', 'high'], default: 'low' },
    reviewer: String,
    checklist: [{ _id: false, key: String, label: String, status: { type: String, enum: ['pending', 'verified', 'needs_clarification', 'not_required', 'rejected'], default: 'pending' } }],
    riskFlags: [{ _id: false, label: String, value: String }],
    capabilities: [{ _id: false, operation: String, submitted: Boolean, validated: Boolean }],
    integration: { environment: { type: String, default: 'sandbox' }, baseUrl: String, callbackUrl: String, connectivity: String, testedAt: Date, rateLimitPerSec: Number, dailyQuota: Number },
    coverage: { countries: [String], cities: [String] },
    activity: [{ _id: false, message: String, by: String, at: { type: Date, default: Date.now } }],
    decisionReason: String,
    submittedAt: { type: Date, default: Date.now },
  },
  opts,
)

const reconJobSchema = new Schema(
  {
    batchId: { type: String, required: true, unique: true },
    type: { type: String, enum: ['booking', 'payment', 'provider_statement', 'webhook'], default: 'booking' },
    windowFrom: Date,
    windowTo: Date,
    providerCode: String,
    bookingsQueried: { type: Number, default: 0 },
    discrepancies: { type: Number, default: 0 },
    discrepancyType: String,
    status: { type: String, enum: ['queued', 'running', 'investigating', 'pending', 'completed', 'failed'], default: 'queued' },
    owner: String,
    startedAt: Date,
    finishedAt: Date,
  },
  opts,
)

const reconExceptionSchema = new Schema(
  {
    caseId: { type: String, required: true, unique: true },
    booking: ref('Booking'),
    bookingRef: String,
    providerCode: String,
    providerRef: String,
    organization: ref('Organization'),
    type: { type: String, enum: ['booking', 'ticketing', 'cancellation', 'payment', 'refund', 'amount_mismatch', 'missing_reference', 'duplicate_webhook'] },
    internalState: Mixed,
    providerState: Mixed,
    amountInternal: Number,
    amountProvider: Number,
    currency: String,
    status: { type: String, enum: ['open', 'investigating', 'resolved', 'auto_reconciled'], default: 'open', index: true },
    assignedTo: String,
    resolution: String,
    resolvedBy: String,
    resolvedAt: Date,
    timeline: [{ _id: false, message: String, at: { type: Date, default: Date.now } }],
  },
  opts,
)

const paymentSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    organization: ref('Organization'),
    invoice: ref('Invoice'),
    booking: ref('Booking'),
    bookingRef: String,
    provider: { type: String, default: 'stripe' },
    method: { type: String, default: 'card' },
    amount: Number,
    currency: String,
    authStatus: { type: String, enum: ['pending', 'authorized', 'failed'], default: 'pending' },
    settlementStatus: { type: String, enum: ['pending', 'captured', 'settled', 'refunded', 'failed'], default: 'pending' },
    reconciliation: { type: String, enum: ['pending', 'reconciled', 'exception'], default: 'pending' },
    providerRef: String,
    idempotencyKey: { type: String, sparse: true, unique: true },
  },
  opts,
)

const refundSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    organization: ref('Organization'),
    booking: ref('Booking'),
    bookingRef: String,
    requested: Number,
    processed: { type: Number, default: 0 },
    currency: String,
    reason: String,
    supplierConfirmed: { type: Boolean, default: false },
    status: { type: String, enum: ['requested', 'supplier_pending', 'approved', 'processed', 'rejected'], default: 'requested' },
    requestedBy: String,
    processedBy: String,
  },
  opts,
)

const creditNoteSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    type: { type: String, enum: ['credit_note', 'adjustment', 'journal', 'write_off'], default: 'credit_note' },
    organization: ref('Organization'),
    relatedRef: String,
    amount: Number,
    currency: String,
    status: { type: String, enum: ['draft', 'issued', 'applied', 'posted'], default: 'issued' },
    reason: String,
    createdBy: String,
  },
  opts,
)

const supplierStatementSchema = new Schema(
  {
    providerCode: String,
    supplierName: String,
    period: String,
    providerAmount: Number,
    internalAmount: Number,
    currency: { type: String, default: 'USD' },
    status: { type: String, enum: ['in_review', 'matched', 'investigating', 'resolved'], default: 'in_review' },
    owner: { type: String, default: 'Finance Team' },
  },
  opts,
)

const supportCaseSchema = new Schema(
  {
    caseId: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    category: { type: String, required: true },
    priority: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
    status: { type: String, enum: ['unassigned', 'triaged', 'in_progress', 'waiting_customer', 'waiting_supplier', 'escalated', 'resolved', 'closed'], default: 'unassigned', index: true },
    channel: { type: String, enum: ['email', 'web', 'phone', 'whatsapp', 'other'], default: 'web' },
    organization: ref('Organization'),
    booking: ref('Booking'),
    bookingRef: String,
    requesterName: String,
    requesterEmail: String,
    assignedTo: String,
    team: String,
    escalationLevel: { type: Number, default: 0 },
    supplierName: String,
    summary: String,
    impact: String,
    slaDueAt: Date,
    resolvedAt: Date,
    rating: Number,
    messages: [{ _id: false, author: String, body: String, internal: Boolean, at: { type: Date, default: Date.now } }],
    timeline: [{ _id: false, message: String, by: String, at: { type: Date, default: Date.now } }],
  },
  opts,
)

const templateSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: String,
    language: { type: String, default: 'en' },
    channels: [String],
    subject: String,
    body: String,
    version: { type: Number, default: 1 },
    status: { type: String, enum: ['draft', 'published'], default: 'draft' },
    updatedBy: String,
  },
  opts,
)

const ruleSchema = new Schema(
  {
    event: { type: String, required: true, unique: true },
    label: String,
    recipients: String,
    channels: [String],
    templateKey: String,
    condition: String,
    active: { type: Boolean, default: true },
    lastRunAt: Date,
  },
  opts,
)

const deliverySchema = new Schema(
  {
    notificationId: { type: String, required: true, unique: true },
    event: String,
    templateKey: String,
    recipient: String,
    channel: { type: String, enum: ['email', 'sms', 'whatsapp', 'in_app'] },
    provider: String,
    providerMessageId: String,
    status: { type: String, enum: ['queued', 'delivered', 'failed', 'bounced', 'retrying'], default: 'queued', index: true },
    attempts: { type: Number, default: 0 },
    lastError: String,
    organization: ref('Organization'),
    opened: { type: Boolean, default: false },
    history: [{ _id: false, status: String, message: String, at: { type: Date, default: Date.now } }],
  },
  { timestamps: true },
)

const settingSchema = new Schema(
  {
    key: { type: String, default: 'platform', unique: true },
    general: Mixed,
    localization: Mixed,
    tax: Mixed,
    booking: Mixed,
    security: Mixed,
    notifications: Mixed,
    maintenance: { enabled: { type: Boolean, default: false }, message: String, window: String },
    emergency: { bookingsFrozen: { type: Boolean, default: false }, reason: String, by: String, at: Date },
    defaultProviderEnvironment: { type: String, enum: ['sandbox', 'test', 'live'], default: 'sandbox' },
    version: { type: Number, default: 1 },
    draft: Mixed,
    updatedBy: String,
  },
  opts,
)

const flagSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: String,
    environment: { type: String, default: 'production' },
    enabled: { type: Boolean, default: false },
    rollout: { type: Number, default: 0, min: 0, max: 100 },
    owner: String,
    phase: { type: String, default: 'Phase 2' },
  },
  opts,
)

const jobRunSchema = new Schema(
  {
    jobId: { type: String, required: true, unique: true },
    type: { type: String, required: true, index: true },
    queue: String,
    relatedEntity: String,
    status: { type: String, enum: ['queued', 'processing', 'completed', 'failed', 'retrying', 'dead_letter'], default: 'queued', index: true },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    discrepancies: { type: Number, default: 0 },
    owner: { type: String, default: 'System' },
    lastError: String,
    scheduledAt: { type: Date, default: Date.now },
    startedAt: Date,
    finishedAt: Date,
    durationMs: Number,
    result: Mixed,
  },
  opts,
)
jobRunSchema.index({ createdAt: -1 })

const alertSchema = new Schema(
  {
    severity: { type: String, enum: ['critical', 'high', 'medium', 'low', 'info'], default: 'medium' },
    service: String,
    message: String,
    status: { type: String, enum: ['open', 'acknowledged', 'investigating', 'monitoring', 'closed'], default: 'open' },
    acknowledgedBy: String,
    closedAt: Date,
  },
  opts,
)

const reportSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: String,
    description: String,
    format: { type: String, enum: ['csv', 'json', 'pdf', 'excel'], default: 'csv' },
    schedule: String,
    scheduleEnabled: { type: Boolean, default: false },
    lastGeneratedAt: Date,
  },
  opts,
)

const reportRunSchema = new Schema(
  {
    reportKey: String,
    reportName: String,
    requestedBy: String,
    status: { type: String, enum: ['running', 'completed', 'failed'], default: 'running' },
    rows: Number,
    filters: Mixed,
    error: String,
  },
  opts,
)

const exportSchema = new Schema(
  {
    exportId: { type: String, required: true, unique: true },
    exportType: String,
    scope: String,
    format: String,
    records: Number,
    requestedBy: String,
    approvedBy: String,
    signature: String,
    status: { type: String, enum: ['scheduled', 'completed', 'failed'], default: 'completed' },
    expiresAt: Date,
  },
  opts,
)

const reviewSchema = new Schema(
  {
    kind: { type: String, enum: ['privileged_action', 'access_review', 'role_change'], required: true },
    title: String,
    entity: String,
    actor: String,
    reason: String,
    organization: ref('Organization'),
    payload: Mixed,
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'in_progress', 'not_started', 'completed'], default: 'pending' },
    dueAt: Date,
    progress: { type: Number, default: 0 },
    decidedBy: String,
    decidedAt: Date,
  },
  opts,
)

export const Provider = mongoose.model('Provider', providerSchema)
export const ProviderApiLog = mongoose.model('ProviderApiLog', apiLogSchema)
export const WebhookEvent = mongoose.model('WebhookEvent', webhookSchema)
export const Offer = mongoose.model('Offer', offerSchema)
export const SearchSession = mongoose.model('SearchSession', searchSessionSchema)
export const SupplierContract = mongoose.model('SupplierContract', contractSchema)
export const SupplierApplication = mongoose.model('SupplierApplication', applicationSchema)
export const ReconciliationJob = mongoose.model('ReconciliationJob', reconJobSchema)
export const ReconciliationException = mongoose.model('ReconciliationException', reconExceptionSchema)
export const Payment = mongoose.model('Payment', paymentSchema)
export const Refund = mongoose.model('Refund', refundSchema)
export const CreditNote = mongoose.model('CreditNote', creditNoteSchema)
export const SupplierStatement = mongoose.model('SupplierStatement', supplierStatementSchema)
export const SupportCase = mongoose.model('SupportCase', supportCaseSchema)
export const NotificationTemplate = mongoose.model('NotificationTemplate', templateSchema)
export const NotificationRule = mongoose.model('NotificationRule', ruleSchema)
export const NotificationDelivery = mongoose.model('NotificationDelivery', deliverySchema)
export const PlatformSetting = mongoose.model('PlatformSetting', settingSchema)
export const FeatureFlag = mongoose.model('FeatureFlag', flagSchema)
export const JobRun = mongoose.model('JobRun', jobRunSchema)
export const SystemAlert = mongoose.model('SystemAlert', alertSchema)
export const ReportDefinition = mongoose.model('ReportDefinition', reportSchema)
export const ReportRun = mongoose.model('ReportRun', reportRunSchema)
export const ExportRecord = mongoose.model('ExportRecord', exportSchema)
export const GovernanceReview = mongoose.model('GovernanceReview', reviewSchema)

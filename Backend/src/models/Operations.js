import mongoose from 'mongoose'

const { Schema } = mongoose
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model })

export const BOOKING_STATUSES = [
  'draft', 'awaiting_approval', 'approved', 'rejected', 'booking_pending', 'confirmed', 'ticketed',
  'request_received', 'supplier_confirmed', 'completed', 'cancelled', 'failed',
]

const bookingSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    reference: { type: String, required: true, unique: true },
    type: { type: String, enum: ['flight', 'hotel', 'ground'], required: true },
    traveller: { ...ref('Employee'), required: true },
    department: ref('Department'),
    branch: ref('Branch'),
    costCentre: ref('CostCentre'),
    project: ref('Project'),
    origin: String,
    destination: String,
    hotelName: String,
    purpose: String,
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    policyStatus: { type: String, enum: ['within_policy', 'out_of_policy'], default: 'within_policy' },
    status: { type: String, enum: BOOKING_STATUSES, default: 'draft', index: true },
    pnr: String,
    supplier: String,
    driverName: String,
    vehicle: String,
    provider: ref('Provider'),
    providerCode: String,
    providerRef: String,
    idempotencyKey: { type: String, sparse: true, unique: true },
    ticketNumber: String,
    ticketingDeadline: Date,
    offerSnapshot: Schema.Types.Mixed,
    passengers: Number,
    bookedBy: ref('User'),
    bookedByName: String,
    bookingChannel: { type: String, default: 'corporate_portal' },
    outcome: { type: String, enum: ['known', 'unknown'], default: 'known' },
    dispatchStatus: { type: String, enum: ['unassigned', 'assigned', 'driver_accepted', 'en_route', 'arrived', 'in_trip', 'completed', 'cancelled'], default: undefined },
    // Ledger values are stored in minor-safe decimals (2dp) and never recomputed from display price.
    ledger: {
      supplierCost: Number,
      markup: Number,
      serviceFee: Number,
      tax: Number,
      commissionExpected: Number,
      commissionReceived: Number,
      total: Number,
      supplierCurrency: String,
      fxRate: Number,
    },
    notesToApprover: String,
    criteria: Schema.Types.Mixed,
    // Identity numbers are stored masked only; the full document number is never persisted.
    passengerDetails: Schema.Types.Mixed,
    emergencyContact: Schema.Types.Mixed,
    amendments: [
      {
        _id: false,
        reference: String,
        changeType: String,
        preferredDate: Date,
        preferredTime: String,
        reason: String,
        status: { type: String, enum: ['requested', 'in_review', 'completed', 'rejected'], default: 'requested' },
        requestedBy: String,
        at: { type: Date, default: Date.now },
      },
    ],
    cancellation: {
      reference: String,
      scope: String,
      segments: [String],
      reason: String,
      notes: String,
      requestedBy: String,
      requestedByRole: String,
      requestedAt: Date,
      status: { type: String, enum: ['requested', 'supplier_pending', 'confirmed', 'rejected', 'withdrawn'] },
      supplierRef: String,
      confirmedAt: Date,
    },
    refund: {
      status: { type: String, enum: ['not_initiated', 'supplier_initiated', 'supplier_received', 'finance_reconciliation', 'corporate_processing', 'completed', 'failed'] },
      originalAmount: Number,
      supplierRefundable: Number,
      supplierPenalty: Number,
      airlineFee: Number,
      nonRefundableTaxes: Number,
      serviceFee: Number,
      approvedAmount: Number,
      refundedAmount: { type: Number, default: 0 },
      reconciliationRef: String,
      transactions: [
        {
          _id: false,
          id: String,
          at: Date,
          amount: Number,
          type: { type: String },
          method: String,
          paymentRef: String,
          creditNoteRef: String,
          status: { type: String, enum: ['pending', 'completed', 'cancelled'], default: 'pending' },
        },
      ],
    },
    supportCase: String,
    events: [
      {
        _id: false,
        type: { type: String },
        message: String,
        actor: String,
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
)

export const APPROVAL_STATUSES = ['pending', 'approved', 'rejected', 'changes_requested', 'cancelled']

const approvalStepSchema = new Schema(
  {
    level: Number,
    role: String,
    approver: ref('Employee'),
    approverName: String,
    delegate: ref('Employee'),
    delegateName: String,
    delegation: ref('Delegation'),
    status: { type: String, enum: ['waiting', 'pending', 'approved', 'rejected', 'changes_requested', 'skipped'], default: 'waiting' },
    dueAt: Date,
    startedAt: Date,
    actedAt: Date,
    actedBy: String,
    actedByEmployee: ref('Employee'),
    comment: String,
  },
  { _id: false },
)

const approvalSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    reference: { type: String, index: true },
    booking: { ...ref('Booking'), required: true },
    traveller: ref('Employee'),
    approver: ref('Employee'),
    requestType: { type: String, enum: ['flight', 'hotel', 'ground', 'refund'], default: 'flight' },
    amount: Number,
    policy: ref('TravelPolicy'),
    policyStatus: { type: String, enum: ['within_policy', 'out_of_policy'], default: 'within_policy' },
    exceptions: [{ _id: false, rule: String, limit: String, requested: String, status: { type: String, enum: ['compliant', 'exception', 'violation', 'required'] }, variance: String }],
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    status: { type: String, enum: APPROVAL_STATUSES, default: 'pending', index: true },
    steps: [approvalStepSchema],
    currentLevel: { type: Number, default: 1 },
    slaDueAt: Date,
    escalated: { type: Boolean, default: false },
    escalatedAt: Date,
    escalatedFrom: String,
    escalationReason: String,
    justification: String,
    channel: { type: String, default: 'Self Booking (Web)' },
    ip: String,
    device: String,
    comments: [{ _id: false, by: String, action: String, comment: String, shared: { type: Boolean, default: true }, at: { type: Date, default: Date.now } }],
    requestedAt: { type: Date, default: Date.now },
    decidedAt: Date,
    decidedBy: String,
    comment: String,
  },
  { timestamps: true },
)
approvalSchema.index({ organization: 1, status: 1, requestedAt: -1 })

const invoiceSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    number: { type: String, required: true, unique: true },
    issuedAt: Date,
    dueDate: Date,
    amount: Number,
    paidAmount: { type: Number, default: 0 },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: ['draft', 'issued', 'due', 'partially_paid', 'paid', 'overdue', 'voided'], default: 'issued' },
    description: String,
    paidAt: Date,
    payments: [
      {
        provider: { type: String, default: 'stripe' },
        sessionId: { type: String, index: true },
        paymentIntentId: String,
        amount: Number,
        currency: String,
        livemode: Boolean,
        status: { type: String, enum: ['open', 'paid', 'expired', 'failed'], default: 'open' },
        initiatedBy: String,
        createdAt: { type: Date, default: Date.now },
        settledAt: Date,
      },
    ],
  },
  { timestamps: true },
)

const changeRequestSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    entityType: { type: String, enum: ['organization', 'branch', 'department', 'businessUnit', 'costCentre', 'project', 'role', 'employee', 'travelPolicy'], required: true },
    entity: { type: Schema.Types.ObjectId },
    entityName: String,
    requestType: { type: String, required: true },
    summary: String,
    payload: { type: Schema.Types.Mixed, default: {} },
    changes: [{ _id: false, field: String, label: String, from: Schema.Types.Mixed, to: Schema.Types.Mixed }],
    requestedBy: ref('User'),
    requestedByName: String,
    requiresPlatformApproval: { type: Boolean, default: false },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    decidedBy: String,
    decidedAt: Date,
    decisionComment: String,
  },
  { timestamps: true },
)

const documentSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    entityType: { type: String, enum: ['organization', 'branch', 'department', 'businessUnit', 'employee'], required: true },
    entity: { type: Schema.Types.ObjectId, required: true },
    docType: { type: String, required: true },
    category: { type: String, default: 'Document' },
    fileName: String,
    mimeType: String,
    size: Number,
    data: { type: Buffer, select: false },
    storage: {
      provider: { type: String, enum: ['cloudinary', 'mongodb'], default: 'mongodb' },
      publicId: String,
      resourceType: String,
      format: String,
    },
    status: { type: String, enum: ['under_review', 'verified', 'rejected', 'optional'], default: 'under_review' },
    expiryDate: Date,
    uploadedBy: String,
    verifiedAt: Date,
    verifiedBy: String,
  },
  { timestamps: true },
)

const auditLogSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    actor: ref('User'),
    actorName: String,
    action: { type: String, required: true },
    entityType: String,
    entity: Schema.Types.ObjectId,
    entityName: String,
    message: String,
    meta: Schema.Types.Mixed,
    ip: String,
    userAgent: String,
    actorRole: String,
    category: { type: String, default: 'general', index: true },
    outcome: { type: String, enum: ['success', 'failed', 'blocked', 'review'], default: 'success' },
    correlationId: { type: String, index: true },
    reason: String,
    changes: [{ _id: false, field: String, from: Schema.Types.Mixed, to: Schema.Types.Mixed }],
    targetOrganization: ref('Organization'),
    privileged: { type: Boolean, default: false },
    hash: String,
    prevHash: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)
auditLogSchema.index({ organization: 1, createdAt: -1 })
auditLogSchema.index({ createdAt: -1 })
// Append-only: application code never updates or deletes audit rows.
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  auditLogSchema.pre(op, function blockMutation() {
    if (!this.getOptions?.()?.allowAuditPurge) throw new Error('Audit logs are append-only')
  })
}

const notificationSchema = new Schema(
  {
    organization: { ...ref('Organization'), required: true, index: true },
    user: ref('User'),
    title: String,
    message: String,
    kind: { type: String, enum: ['approval', 'policy', 'budget', 'invoice', 'system', 'booking'], default: 'system' },
    link: String,
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
)

export const Booking = mongoose.model('Booking', bookingSchema)
export const Approval = mongoose.model('Approval', approvalSchema)
export const Invoice = mongoose.model('Invoice', invoiceSchema)
export const ChangeRequest = mongoose.model('ChangeRequest', changeRequestSchema)
export const Document = mongoose.model('Document', documentSchema)
export const AuditLog = mongoose.model('AuditLog', auditLogSchema)
export const Notification = mongoose.model('Notification', notificationSchema)

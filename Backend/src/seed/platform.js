import '../config/env.js'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import { pathToFileURL } from 'node:url'
import { env } from '../config/env.js'
import { connectDB } from '../config/db.js'
import { Organization } from '../models/Organization.js'
import { User } from '../models/User.js'
import {
  FeatureFlag, NotificationRule, NotificationTemplate, PlatformSetting, Provider, ReportDefinition, SupplierApplication, SupplierContract, SupportCase,
} from '../models/Platform.js'

const days = (d) => new Date(Date.now() + d * 86400000)

// Supplier connections. Credentials are read from the central .env via envKey; nothing secret is stored here.
const PROVIDERS = [
  { code: 'AMADEUS', name: 'Amadeus Self-Service', adapter: 'amadeus', envKey: 'amadeus', vertical: 'flight', capabilities: ['search', 'price_recheck', 'book', 'retrieve', 'cancel'], rateLimitPerSec: 10, timeoutMs: 30000, currencies: ['USD', 'SGD', 'EUR', 'AED'], markets: ['SG', 'AE', 'IN', 'GB'], priority: 1 },
  { code: 'HOTELBEDS', name: 'Hotelbeds APItude', adapter: 'hotelbeds', envKey: 'hotelbeds', vertical: 'hotel', capabilities: ['search', 'price_recheck', 'book', 'retrieve', 'cancel'], rateLimitPerSec: 8, timeoutMs: 25000, currencies: ['USD', 'EUR', 'SGD'], markets: ['SG', 'AE', 'TH', 'GB'], priority: 1 },
  { code: 'SABRE', name: 'Sabre', adapter: 'sabre', envKey: 'sabre', vertical: 'flight', capabilities: ['search', 'price_recheck', 'book', 'retrieve', 'cancel', 'ticketing'], rateLimitPerSec: 25, status: 'inactive' },
  { code: 'TRAVELPORT', name: 'Travelport', adapter: 'travelport', envKey: 'travelport', vertical: 'flight', capabilities: ['search', 'book', 'retrieve'], status: 'inactive' },
  { code: 'EXPEDIA', name: 'Expedia Rapid', adapter: 'expedia', envKey: 'expedia', vertical: 'hotel', capabilities: ['search', 'price_recheck', 'book', 'cancel'], status: 'inactive' },
  { code: 'SBXFLT', name: 'Sandbox Flights', adapter: 'sandbox_flight', envKey: 'sandbox', vertical: 'flight', capabilities: ['search', 'price_recheck', 'book', 'retrieve', 'cancel', 'ticketing'], priority: 50 },
  { code: 'SBXHTL', name: 'Sandbox Hotels', adapter: 'sandbox_hotel', envKey: 'sandbox', vertical: 'hotel', capabilities: ['search', 'price_recheck', 'book', 'retrieve', 'cancel'], priority: 50 },
  { code: 'SBXGND', name: 'Sandbox Ground Transport', adapter: 'sandbox_ground', envKey: 'sandbox', vertical: 'ground', capabilities: ['search', 'price_recheck', 'book', 'retrieve', 'cancel'], priority: 50 },
]

const ADMINS = [
  ['platform_super_admin', env.platformAdmin.firstName, env.platformAdmin.lastName, env.platformAdmin.email],
  ['platform_site_admin', 'Priya', 'Sharma', 'priya.sharma@goaheadmobility.com'],
  ['platform_finance', 'Emily', 'Wong', 'emily.wong@goaheadmobility.com'],
  ['platform_operations', 'Daniel', 'Park', 'daniel.park@goaheadmobility.com'],
  ['platform_supplier_manager', 'Amit', 'Verma', 'amit.verma@goaheadmobility.com'],
  ['platform_support', 'Lisa', 'Patel', 'lisa.patel@goaheadmobility.com'],
  ['platform_analyst', 'Michael', 'Tan', 'michael.tan@goaheadmobility.com'],
  ['platform_auditor', 'Sarah', 'Lim', 'sarah.lim@goaheadmobility.com'],
]

const TEMPLATES = [
  ['booking_confirmed', 'Booking Confirmation', 'Your booking is confirmed - {{bookingRef}}', 'Dear {{travellerName}},\n\nYour booking {{bookingRef}} has been confirmed by the supplier.\n\nGoAhead Mobility'],
  ['approval_needed', 'Approval Required', 'Approval needed for {{bookingRef}}', 'Hello {{approverName}},\n\n{{travellerName}} has requested a trip that needs your approval.'],
  ['ticket_issued', 'Ticket Issued', 'E-ticket issued - {{bookingRef}}', 'Your ticket for {{bookingRef}} has been issued.'],
  ['booking_cancelled', 'Cancellation Update', 'Booking cancelled - {{bookingRef}}', 'Booking {{bookingRef}} has been cancelled. Refund status: {{refundStatus}}.'],
  ['invoice_issued', 'Invoice Issued', 'Invoice {{invoiceNumber}} issued', 'Invoice {{invoiceNumber}} for {{amount}} is due on {{dueDate}}.'],
  ['support_case_updated', 'Support Case Update', 'Update on case {{caseId}}', 'Your support case {{caseId}} is now {{status}}.'],
]

const RULES = [
  ['booking_confirmed', 'Booking Confirmed', 'Traveller, Admin', ['email', 'in_app'], 'Booking status = Confirmed'],
  ['approval_needed', 'Approval Needed', 'Approver', ['email', 'in_app'], 'Amount > limit or policy rule'],
  ['ticket_issued', 'Flight Ticket Issued', 'Traveller', ['email'], 'Ticket status = Issued'],
  ['booking_cancelled', 'Booking Cancelled', 'Traveller, Admin', ['email', 'in_app'], 'When booking is cancelled'],
  ['invoice_issued', 'Invoice Issued', 'Finance Contact', ['email'], 'Invoice status = Issued'],
  ['support_case_updated', 'Support Case Updated', 'Requester', ['email'], 'Case status changed'],
]

const REPORTS = [
  ['booking_summary', 'Booking Summary', 'All bookings by date, status and vertical', 'csv', 'Daily at 08:00'],
  ['spend_by_cost_centre', 'Travel Spend by Cost Centre', 'Spend analysis by cost centre and department', 'csv', 'Daily at 08:15'],
  ['policy_compliance', 'Policy Compliance Report', 'In-policy, exceptions and approval analysis', 'csv', 'Weekly Friday 19:00'],
  ['supplier_performance', 'Supplier Performance Report', 'Supplier SLA, response time and confirmation rate', 'csv', 'Weekly Sunday 19:30'],
  ['invoice_receivables', 'Invoice & Receivables Report', 'Invoice ageing and outstanding summary', 'csv', 'Daily at 06:30'],
  ['refund_reconciliation', 'Refund & Reconciliation Report', 'Refunds, credits and reconciliation summary', 'csv', 'Monthly 1st 09:00'],
]

const FLAGS = [
  ['flight_booking', 'Flight booking engine', true, 100],
  ['hotel_booking', 'Hotel booking engine', true, 100],
  ['ground_booking', 'Ground transport booking', true, 100],
  ['self_service_changes', 'Self-service booking changes', false, 0],
  ['ndc_flight_search', 'NDC flight search', false, 0],
  ['whatsapp_notifications', 'WhatsApp notifications', false, 0],
  ['ai_travel_assistant', 'AI travel assistant', false, 0],
  ['multi_currency_invoicing', 'Multi-currency invoicing', true, 100],
]

export async function seedPlatform({ reset = false } = {}) {
  let platformOrg = await Organization.findOne({ kind: 'platform' })
  if (!platformOrg) platformOrg = await Organization.create({ legalName: 'GoAhead Mobility Pte. Ltd.', tradingName: 'GoAhead Mobility', kind: 'platform' })

  const password = env.platformAdmin.password || (env.isProduction ? null : 'Admin@12345')
  if (!password) throw new Error('PLATFORM_ADMIN_PASSWORD must be set in .env to seed platform admins in production')
  const passwordHash = await bcrypt.hash(password, 12)
  for (const [role, firstName, lastName, email] of ADMINS) {
    const exists = await User.findOne({ email })
    if (!exists) await User.create({ organization: platformOrg._id, email, passwordHash, firstName, lastName, role, status: 'active', emailVerified: true, mfaEnabled: role !== 'platform_analyst' })
  }

  if (reset) await Promise.all([Provider, SupplierContract, SupplierApplication, NotificationTemplate, NotificationRule, ReportDefinition, FeatureFlag, SupportCase].map((m) => m.deleteMany({})))

  for (const p of PROVIDERS) {
    await Provider.updateOne({ code: p.code }, { $setOnInsert: { ...p, environment: p.adapter.startsWith('sandbox') ? 'sandbox' : 'test', nextRotationDue: days(90), contractReviewAt: days(120) } }, { upsert: true })
  }
  for (const [key, name, subject, body] of TEMPLATES) await NotificationTemplate.updateOne({ key }, { $setOnInsert: { key, name, subject, body, channels: ['email'], status: 'published', updatedBy: 'System' } }, { upsert: true })
  for (const [event, label, recipients, channels, condition] of RULES) await NotificationRule.updateOne({ event }, { $setOnInsert: { event, label, recipients, channels, templateKey: event, condition, active: true } }, { upsert: true })
  for (const [key, name, description, format, schedule] of REPORTS) await ReportDefinition.updateOne({ key }, { $setOnInsert: { key, name, description, format, schedule, scheduleEnabled: false } }, { upsert: true })
  for (const [key, name, enabled, rollout] of FLAGS) await FeatureFlag.updateOne({ key }, { $setOnInsert: { key, name, enabled, rollout, owner: 'Platform Team' } }, { upsert: true })

  await PlatformSetting.updateOne({ key: 'platform' }, {
    $setOnInsert: {
      key: 'platform',
      general: { platformName: 'GoAhead Mobility', timezone: env.timezone, locale: 'en-SG', supportEmail: env.mail?.supportEmail || 'support@goaheadmobility.com', dateFormat: 'DD MMM YYYY', timeFormat: '24-hour' },
      localization: { baseCurrency: 'USD', displayCurrency: 'USD', supportedCurrencies: ['USD', 'SGD', 'EUR', 'GBP', 'AED', 'INR'], currencyPrecision: 2, exchangeRateSource: env.fx?.provider || 'manual' },
      tax: { handling: 'exclusive', defaultMarkupModel: 'percentage', defaultMarkupPercent: 0, defaultServiceFee: 0 },
      booking: { holdEnabled: true, priceRevalidation: true, policyValidation: 'enforced', autoCancelUnpaid: true, holdMinutes: 30 },
      security: { mfaPrivileged: true, sessionIdleMinutes: env.security.sessionIdleMinutes, sessionAbsoluteHours: env.security.sessionAbsoluteHours, maxLoginAttempts: env.security.maxLoginAttempts },
      notifications: { emailEnabled: true, smsEnabled: false, whatsappEnabled: false, inAppEnabled: true },
    },
  }, { upsert: true })

  const tenants = await Organization.find({ kind: { $ne: 'platform' } }).limit(3).lean()
  if (!(await SupplierContract.countDocuments())) {
    const amadeus = await Provider.findOne({ code: 'AMADEUS' })
    const hotelbeds = await Provider.findOne({ code: 'HOTELBEDS' })
    await SupplierContract.create([
      { contractId: 'GAM-SUP-2026-001', supplierName: 'Amadeus IT Group', supplierCountry: 'Spain', provider: amadeus?._id, legalEntity: 'Amadeus IT Group S.A.', verticals: ['flight'], contractType: 'strategic', markets: ['SG', 'AE', 'IN'], currency: 'USD', allowedCurrencies: ['USD', 'SGD', 'AED'], effectiveDate: days(-30), expiryDate: days(700), status: 'legal_review', owner: 'Amit Verma', ownerTeam: 'Supplier Management', commercial: { markupPercent: 0, serviceFee: 0, deposit: 0 }, approvals: [{ stage: 'draft', status: 'done', by: 'Amit Verma', at: days(-35) }] },
      { contractId: 'GAM-SUP-2026-002', supplierName: 'Hotelbeds', supplierCountry: 'Spain', provider: hotelbeds?._id, legalEntity: 'Hotelbeds Spain S.L.U.', verticals: ['hotel'], contractType: 'preferred', markets: ['SG', 'AE', 'TH'], currency: 'EUR', allowedCurrencies: ['EUR', 'USD'], effectiveDate: days(-20), expiryDate: days(345), status: 'draft', owner: 'Amit Verma', ownerTeam: 'Supplier Management' },
    ])
  }
  if (!(await SupplierApplication.countDocuments())) {
    await SupplierApplication.create({
      applicationId: 'SUP-2026-0001', companyName: 'Example Hotels Group', contactEmail: 'partnerships@example-hotels.com', contactName: 'Partnership Team', partnerType: 'hotel', verticals: ['hotel'], country: 'Singapore', stage: 'submitted', risk: 'low', reviewer: 'Priya Sharma',
      checklist: [
        { key: 'registration', label: 'Company Registration Certificate', status: 'pending' },
        { key: 'tax', label: 'Tax Identification Certificate', status: 'pending' },
        { key: 'ubo', label: 'Beneficial Ownership Declaration', status: 'pending' },
        { key: 'signatory', label: 'Authorised Signatory Document', status: 'pending' },
        { key: 'bank', label: 'Bank / Settlement Details', status: 'pending' },
      ],
      activity: [{ message: 'Application submitted', by: 'Applicant' }],
    })
  }
  if (!(await SupportCase.countDocuments()) && tenants[0]) {
    await SupportCase.create({ caseId: 'SC-2026-0001', title: 'Welcome: verify support workflow', category: 'General enquiry', priority: 'low', status: 'triaged', channel: 'web', organization: tenants[0]._id, requesterName: 'Company Admin', requesterEmail: 'admin@acme-demo.com', assignedTo: 'Lisa Patel', team: 'Support', slaDueAt: days(2), summary: 'First case created by the seed so the support queue has a working record.', timeline: [{ message: 'Case created', by: 'System' }] })
  }
  return { platformOrg, password }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reset = process.argv.includes('--reset')
  connectDB()
    .then(() => seedPlatform({ reset }))
    .then(({ password }) => {
      console.log('\nPlatform seed complete.')
      console.log(`  Super Admin: ${env.platformAdmin.email} / ${env.platformAdmin.password ? '(PLATFORM_ADMIN_PASSWORD)' : password}`)
      console.log('  Other roles: priya.sharma@, emily.wong@, daniel.park@, amit.verma@, lisa.patel@, michael.tan@, sarah.lim@goaheadmobility.com (same password)\n')
    })
    .catch((err) => { console.error(err); process.exitCode = 1 })
    .finally(() => mongoose.disconnect())
}

import { Router } from 'express'
import { z } from 'zod'
import { env } from '../config/env.js'
import { Organization } from '../models/Organization.js'
import { Branch, Department, CostCentre, BusinessUnit } from '../models/Structure.js'
import { ChangeRequest, Document, AuditLog } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, sha256, randomToken, appLink } from '../utils/http.js'
import { mail } from '../utils/mailer.js'
import { audit, actorName, diffFields } from '../utils/audit.js'

const router = Router()
router.use(requireAuth)

const str = (max = 200) => z.string().trim().max(max)
const req = (label, max = 200) => z.string().trim().min(1, `${label} is required`).max(max)
const optionalUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || /^https?:\/\/[^\s.]+\.[^\s]+$/i.test(v), 'Enter a valid URL starting with http(s)://')
const domainRe = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i
const currentYear = new Date().getFullYear()

const address = (strict) =>
  z.object({
    country: strict ? req('Country') : str(),
    street: strict ? req('Street address', 300) : str(300),
    city: strict ? req('City') : str(),
    state: str(),
    postalCode: strict ? req('Postal / ZIP code', 20) : str(20),
  })

const stepSchemas = {
  1: (strict) =>
    z.object({
      legalName: strict ? req('Legal company name') : str(),
      tradingName: str(),
      companyType: strict ? req('Company type') : str(),
      website: optionalUrl.optional().default(''),
      industry: strict ? req('Industry') : str(),
      registrationNumber: strict ? req('Company registration number', 60) : str(60),
      yearEstablished: z.coerce.number().int().min(1800).max(currentYear).optional().or(z.literal('').transform(() => undefined)),
      registeredAddress: address(strict),
      domainName: strict
        ? z.string().trim().toLowerCase().regex(domainRe, 'Enter a valid domain like yourcompany.com')
        : z.string().trim().toLowerCase().max(200),
    }),
  2: (strict) =>
    z.object({
      legal: z.object({
        entityName: strict ? req('Legal entity name') : str(),
        jurisdiction: strict ? req('Registration jurisdiction') : str(),
        taxId: str(40),
        corporateRegistrationNumber: str(60),
      }),
    }),
  3: (strict) =>
    z.object({
      billing: z.object({
        sameAsRegistered: z.boolean().default(true),
        address: address(false).optional(),
        contactName: strict ? req('Billing contact person') : str(),
        email: strict ? z.string().trim().toLowerCase().email('Enter a valid billing email') : str(),
        phoneCountryCode: z.string().regex(/^\+\d{1,4}$/).default('+91'),
        phone: strict ? z.string().trim().regex(/^\d{6,14}$/, 'Enter a valid phone number') : str(20),
        invoiceDelivery: z.enum(['email_pdf', 'portal', 'email_and_portal']).default('email_pdf'),
      }),
      owner: z.object({
        fullName: strict ? req('Owner full name') : str(),
        email: strict ? z.string().trim().toLowerCase().email('Enter a valid corporate email') : str(),
      }),
      commercial: z.object({
        contractType: str(),
        currencies: z.array(z.enum(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'])).min(1, 'Select at least one currency').max(6),
      }),
    }),
  4: () => z.object({}),
  5: () => z.object({}),
  6: () => z.object({}),
}

function applyStep(org, step, data) {
  if (step === 1) {
    for (const key of ['legalName', 'tradingName', 'companyType', 'website', 'industry', 'registrationNumber', 'yearEstablished']) {
      if (data[key] !== undefined) org[key] = data[key]
    }
    org.registeredAddress = data.registeredAddress
    if (data.domainName !== undefined && data.domainName !== org.domain.name) {
      org.domain.name = data.domainName
      org.domain.status = 'not_verified'
      org.domain.verifiedAt = undefined
    }
  }
  if (step === 2) Object.assign(org.legal, data.legal)
  if (step === 3) {
    Object.assign(org.billing, data.billing)
    if (data.billing.sameAsRegistered) org.billing.address = org.registeredAddress
    Object.assign(org.owner, data.owner)
    org.commercial.contractType = data.commercial.contractType
    org.commercial.currencies = data.commercial.currencies
  }
}

async function missingMandatory(org) {
  const missing = []
  const check = (cond, label) => !cond && missing.push(label)
  check(org.legalName, 'Legal company name')
  check(org.companyType, 'Company type')
  check(org.industry, 'Industry / Business category')
  check(org.registrationNumber, 'Company registration number')
  check(org.registeredAddress?.country, 'Country (Address)')
  check(org.registeredAddress?.street, 'Street address')
  check(org.registeredAddress?.city, 'City')
  check(org.registeredAddress?.postalCode, 'Postal / ZIP code')
  check(org.domain?.name, 'Corporate email domain')
  check(org.legal?.entityName, 'Legal entity name')
  check(org.legal?.jurisdiction, 'Registration jurisdiction')
  check(org.billing?.contactName, 'Billing contact person')
  check(org.billing?.email, 'Billing email')
  check(org.billing?.phone, 'Billing phone number')
  check(org.owner?.fullName, 'Owner full name')
  check(org.owner?.email, 'Owner corporate email')
  return missing
}

async function orgView(org) {
  const [branches, departments, costCentres, businessUnits, headOffice, documents] = await Promise.all([
    Branch.countDocuments({ organization: org._id }),
    Department.countDocuments({ organization: org._id }),
    CostCentre.countDocuments({ organization: org._id }),
    BusinessUnit.countDocuments({ organization: org._id }),
    Branch.findOne({ organization: org._id, type: 'head_office' }).select('name city'),
    Document.find({ organization: org._id, entityType: 'organization' }).sort({ createdAt: -1 }),
  ])
  const json = org.toObject()
  delete json.domain.tokenHash
  return {
    ...json,
    id: org._id,
    structure: { branches, departments, costCentres, businessUnits, headOffice },
    documents,
    missingFields: await missingMandatory(org),
  }
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const org = await Organization.findById(req.orgId)
    if (!org) throw new HttpError(404, 'Organisation not found')
    res.json(await orgView(org))
  }),
)

router.put(
  '/onboarding',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const step = Number(req.body?.step)
    if (!stepSchemas[step]) throw new HttpError(400, 'Invalid onboarding step')
    const advance = Boolean(req.body?.advance)
    const org = await Organization.findById(req.orgId)
    if (['submitted', 'under_review', 'verified'].includes(org.onboarding.status)) {
      throw new HttpError(409, 'Onboarding has already been submitted')
    }
    const data = validate(stepSchemas[step](advance), req.body?.data || {})
    applyStep(org, step, data)
    if (advance) {
      if (!org.onboarding.completedSteps.includes(step)) org.onboarding.completedSteps.push(step)
      org.onboarding.currentStep = Math.min(6, Math.max(org.onboarding.currentStep, step + 1))
    }
    org.onboarding.lastSavedAt = new Date()
    await org.save()
    res.json(await orgView(org))
  }),
)

router.post(
  '/onboarding/submit',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const org = await Organization.findById(req.orgId)
    if (org.onboarding.status !== 'draft' && org.onboarding.status !== 'rejected') throw new HttpError(409, 'Onboarding has already been submitted')
    const missing = await missingMandatory(org)
    if (missing.length) throw new HttpError(422, `Missing mandatory fields (${missing.length})`, { missing })
    if (!req.body?.confirm) throw new HttpError(422, 'Please confirm the information is accurate', { confirm: 'Required' })
    org.onboarding.status = 'under_review'
    org.onboarding.submittedAt = new Date()
    org.onboarding.completedSteps = [1, 2, 3, 4, 5, 6]
    org.commercial.accountStatus = 'pending_review'
    for (const key of ['companyInformation', 'legalEntity', 'registeredAddress', 'taxInformation', 'billing', 'documents']) {
      if (org.verification[key].status === 'pending') org.verification[key].status = 'under_review'
    }
    await org.save()
    await audit(req, { action: 'onboarding.submitted', entityType: 'organization', entity: org._id, entityName: org.legalName, message: 'Onboarding submitted for GoAhead review' })
    mail.onboardingSubmitted({ to: org.owner?.email || req.user.email, organizationName: org.legalName })
    res.json(await orgView(org))
  }),
)

router.post(
  '/domain/send-verification',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const org = await Organization.findById(req.orgId)
    const domain = String(req.body?.domain || org.domain.name || '').trim().toLowerCase()
    if (!domainRe.test(domain)) throw new HttpError(422, 'Enter a valid domain like yourcompany.com', { domainName: 'Invalid domain' })
    if (!req.user.email.endsWith(`@${domain}`)) {
      throw new HttpError(422, `Your sign-in email must belong to @${domain} to verify it`, { domainName: 'Must match your email domain' })
    }
    const token = randomToken(16)
    org.domain.name = domain
    org.domain.status = 'pending'
    org.domain.tokenHash = sha256(token)
    org.domain.tokenExpiresAt = new Date(Date.now() + 24 * 3600 * 1000)
    await org.save()
    const delivery = await mail.domainVerification({ to: req.user.email, domain, url: await appLink(req, `/onboarding?domainToken=${token}`) })
    const body = { ok: true, status: 'pending', message: `A verification link was sent to ${req.user.email}` }
    if (env.exposeDevSecrets || (!delivery?.sent && env.shareLinksWhenEmailFails)) body.devToken = token
    res.json(body)
  }),
)

router.post(
  '/domain/verify',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const token = String(req.body?.token || '')
    const org = await Organization.findById(req.orgId)
    if (!org.domain.tokenHash || org.domain.tokenExpiresAt < new Date() || sha256(token) !== org.domain.tokenHash) {
      throw new HttpError(400, 'Verification link is invalid or expired')
    }
    org.domain.status = 'verified'
    org.domain.verifiedAt = new Date()
    org.domain.tokenHash = undefined
    org.verification.domain = { status: 'verified', verifiedAt: new Date(), verifiedBy: 'Domain email verification' }
    await org.save()
    await audit(req, { action: 'domain.verified', entityType: 'organization', entity: org._id, entityName: org.domain.name, message: `Domain verified: ${org.domain.name}` })
    res.json(await orgView(org))
  }),
)

const profileSections = {
  overview: {
    schema: z.object({
      legalName: req('Legal company name'),
      tradingName: str(),
      companyType: req('Company type'),
      industry: req('Industry'),
      website: optionalUrl,
      registrationNumber: req('Registration number', 60),
      yearEstablished: z.coerce.number().int().min(1800).max(currentYear).optional(),
    }),
    labels: { legalName: 'Legal company name', tradingName: 'Trading name', companyType: 'Company type', industry: 'Industry', website: 'Company website', registrationNumber: 'Registration number', yearEstablished: 'Year established' },
    get: (org) => org,
    set: (org, data) => Object.assign(org, data),
    verification: 'companyInformation',
  },
  legal: {
    schema: z.object({ entityName: req('Legal entity name'), jurisdiction: req('Jurisdiction'), taxId: str(40), corporateRegistrationNumber: str(60) }),
    labels: { entityName: 'Legal entity name', jurisdiction: 'Registration country', taxId: 'GST / VAT / Tax ID', corporateRegistrationNumber: 'Registration ID' },
    get: (org) => org.legal,
    set: (org, data) => Object.assign(org.legal, data),
    verification: 'legalEntity',
  },
  registeredAddress: {
    schema: address(true),
    labels: { country: 'Registered country', street: 'Registered address', city: 'Registered city', state: 'Registered state', postalCode: 'Registered postal code' },
    get: (org) => org.registeredAddress,
    set: (org, data) => {
      org.registeredAddress = data
      if (org.billing.sameAsRegistered) org.billing.address = data
    },
    verification: 'registeredAddress',
  },
  operatingAddress: {
    schema: address(true),
    labels: { country: 'Operating country', street: 'Operating address', city: 'Operating city', state: 'Operating state', postalCode: 'Operating postal code' },
    get: (org) => org.operatingAddress,
    set: (org, data) => {
      org.operatingAddress = data
    },
  },
  billing: {
    schema: z.object({
      contactName: req('Billing contact name'),
      email: z.string().trim().toLowerCase().email('Enter a valid billing email'),
      phoneCountryCode: z.string().regex(/^\+\d{1,4}$/).default('+91'),
      phone: z.string().trim().regex(/^[\d ]{6,16}$/, 'Enter a valid phone number'),
      sameAsRegistered: z.boolean(),
      invoiceDelivery: z.enum(['email_pdf', 'portal', 'email_and_portal']),
      ccEmail: z.string().trim().toLowerCase().email('Enter a valid email').or(z.literal('')),
    }),
    labels: { contactName: 'Billing contact name', email: 'Billing contact email', phone: 'Billing phone', sameAsRegistered: 'Billing address same as registered', invoiceDelivery: 'Invoice delivery', ccEmail: 'CC email' },
    get: (org) => org.billing,
    set: (org, data) => {
      Object.assign(org.billing, data)
      if (data.sameAsRegistered) org.billing.address = org.registeredAddress
    },
    verification: 'billing',
  },
}

router.patch(
  '/profile/:section',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const section = profileSections[req.params.section]
    if (!section) throw new HttpError(400, 'Unknown profile section')
    const data = validate(section.schema, req.body)
    const org = await Organization.findById(req.orgId)
    const before = section.get(org)?.toObject ? section.get(org).toObject() : { ...section.get(org) }
    const changes = diffFields(before, data, section.labels).filter((c) => c.field !== 'phoneCountryCode')
    if (!changes.length) return res.json(await orgView(org))
    section.set(org, data)
    if (section.verification && org.verification[section.verification]?.status === 'verified') {
      org.verification[section.verification].status = 'under_review'
    }
    await org.save()
    await ChangeRequest.create({
      organization: org._id,
      entityType: 'organization',
      entity: org._id,
      entityName: org.legalName,
      requestType: `update_${req.params.section}`,
      summary: `Updated ${req.params.section}`,
      changes,
      requestedBy: req.user._id,
      requestedByName: actorName(req.user),
      status: 'approved',
      decidedBy: 'Auto-applied',
      decidedAt: new Date(),
    })
    await audit(req, { action: 'organization.updated', entityType: 'organization', entity: org._id, entityName: org.legalName, message: 'Profile information updated', meta: { section: req.params.section, fields: changes.map((c) => c.field) } })
    res.json(await orgView(org))
  }),
)

const commercialSchema = z
  .object({
    contractType: str().optional(),
    currencies: z.array(z.enum(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'])).min(1).optional(),
    paymentModel: z.enum(['postpaid', 'prepaid', 'card']).optional(),
    creditTermsDays: z.coerce.number().int().min(0).max(120).optional(),
    creditLimit: z.coerce.number().min(0).max(1e10).optional(),
    reason: req('Reason for change', 500),
  })
  .refine((d) => Object.keys(d).some((k) => k !== 'reason' && d[k] !== undefined), { message: 'Change at least one field', path: ['form'] })

router.post(
  '/commercial-requests',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const { reason, ...data } = validate(commercialSchema, req.body)
    const org = await Organization.findById(req.orgId)
    const labels = { contractType: 'Contract type', currencies: 'Permitted currencies', paymentModel: 'Payment model', creditTermsDays: 'Credit terms', creditLimit: 'Credit limit' }
    const normalized = { ...data, currencies: data.currencies?.join(', ') }
    const before = { ...org.commercial.toObject(), currencies: org.commercial.currencies.join(', ') }
    const changes = diffFields(before, Object.fromEntries(Object.entries(normalized).filter(([, v]) => v !== undefined)), labels)
    if (!changes.length) throw new HttpError(422, 'No changes to request')
    const cr = await ChangeRequest.create({
      organization: org._id,
      entityType: 'organization',
      entity: org._id,
      entityName: org.legalName,
      requestType: changes.some((c) => c.field === 'creditLimit') ? 'credit_limit_change' : 'commercial_update',
      summary: reason,
      payload: { set: Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined).map(([k, v]) => [`commercial.${k}`, v])) },
      changes,
      requestedBy: req.user._id,
      requestedByName: actorName(req.user),
      requiresPlatformApproval: true,
    })
    await audit(req, { action: 'organization.commercial_requested', entityType: 'organization', entity: org._id, entityName: org.legalName, message: 'Commercial change requested', meta: { changeRequest: cr._id } })
    res.status(201).json(cr)
  }),
)

router.get(
  '/profile-history',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1)
    const limit = 5
    const filter = { organization: req.orgId, entityType: 'organization' }
    const requests = await ChangeRequest.find(filter).sort({ createdAt: -1 }).lean()
    const rows = requests.flatMap((r) => r.changes.map((c) => ({ ...c, requestedBy: r.requestedByName, status: r.status, at: r.createdAt, requestType: r.requestType })))
    res.json({ items: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit })
  }),
)

router.get(
  '/pending-requests',
  asyncHandler(async (req, res) => {
    const items = await ChangeRequest.find({ organization: req.orgId, entityType: 'organization', status: 'pending' }).sort({ createdAt: -1 }).limit(10)
    res.json({ items })
  }),
)

router.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const limit = Math.min(50, Number(req.query.limit) || 6)
    const filter = { organization: req.orgId }
    if (req.query.scope === 'profile') filter.entityType = 'organization'
    const items = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(limit)
    res.json({ items })
  }),
)

export default router

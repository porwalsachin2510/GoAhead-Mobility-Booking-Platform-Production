import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import useSWR from 'swr'
import { AlertTriangle, ArrowRight, Building2, CheckCircle2, CircleHelp, FileText, Globe, Headphones, Landmark, Lock, Network, Receipt, ShieldCheck, User, X } from 'lucide-react'
import { api } from '../lib/api'
import { fmtDate, fmtDateTime } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { Logo, FooterLinks } from '../components/Brand'
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Select, Spinner, StatusBadge, cn } from '../components/ui'
import { UploadModal } from '../components/panels'

const STEPS = [
  { title: 'Company Details', sub: 'Basic company information' },
  { title: 'Legal & Tax', sub: 'Legal entity and tax details' },
  { title: 'Billing & Currency', sub: 'Billing address and currency' },
  { title: 'Organisation Structure', sub: 'Branches, departments and cost centres' },
  { title: 'Documents', sub: 'Upload required documents' },
  { title: 'Review & Submit', sub: 'Review and submit for GoAhead review' },
]

const COMPANY_TYPES = ['Private Limited Company', 'Public Limited Company', 'Limited Liability Partnership', 'Partnership Firm', 'Sole Proprietorship', 'Government / PSU', 'Non-profit']
const INDUSTRIES = ['Information Technology', 'Banking & Financial Services', 'Manufacturing', 'Healthcare', 'Consulting', 'Retail & E-commerce', 'Logistics', 'Energy', 'Education', 'Other']
const COUNTRIES = ['India', 'United Arab Emirates', 'Kuwait', 'Nepal', 'Singapore', 'United Kingdom', 'United States']
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD']
const CONTRACTS = ['Annual Corporate Contract', 'Pay-as-you-go', 'Multi-year Enterprise Agreement']

function fromOrg(o) {
  const a = o.registeredAddress || {}
  return {
    legalName: o.legalName || '',
    tradingName: o.tradingName || '',
    companyType: o.companyType || '',
    website: o.website || '',
    industry: o.industry || '',
    registrationNumber: o.registrationNumber || '',
    yearEstablished: o.yearEstablished || '',
    registeredAddress: { country: a.country || '', street: a.street || '', city: a.city || '', state: a.state || '', postalCode: a.postalCode || '' },
    domainName: o.domain?.name || '',
    legal: { entityName: o.legal?.entityName || '', jurisdiction: o.legal?.jurisdiction || '', taxId: o.legal?.taxId || '', corporateRegistrationNumber: o.legal?.corporateRegistrationNumber || '' },
    billing: {
      sameAsRegistered: o.billing?.sameAsRegistered ?? true,
      contactName: o.billing?.contactName || '',
      email: o.billing?.email || '',
      phoneCountryCode: o.billing?.phoneCountryCode || '+91',
      phone: o.billing?.phone || '',
      invoiceDelivery: o.billing?.invoiceDelivery || 'email_pdf',
    },
    owner: { fullName: o.owner?.fullName || '', email: o.owner?.email || '' },
    commercial: { contractType: o.commercial?.contractType || '', currencies: o.commercial?.currencies?.length ? o.commercial.currencies : ['INR'] },
  }
}

function payloadFor(step, f) {
  if (step === 1) {
    const { legalName, tradingName, companyType, website, industry, registrationNumber, yearEstablished, registeredAddress, domainName } = f
    return { legalName, tradingName, companyType, website, industry, registrationNumber, yearEstablished, registeredAddress, domainName }
  }
  if (step === 2) return { legal: f.legal }
  if (step === 3) return { billing: f.billing, owner: f.owner, commercial: f.commercial }
  return {}
}

function Section({ icon: Icon, title, sub, children, className }) {
  return (
    <Card className={cn('flex flex-col gap-4 p-5', className)}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft">
          <Icon className="size-4.5 text-primary" aria-hidden />
        </span>
        <div className="flex flex-col gap-0.5">
          <h2 className="font-semibold text-ink">{title}</h2>
          {sub && <p className="text-xs leading-relaxed text-muted">{sub}</p>}
        </div>
      </div>
      {children}
    </Card>
  )
}

export default function OnboardingPage() {
  const { user, notify, refresh, logout } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { data: org, mutate, isLoading } = useSWR('/organization')
  const [step, setStep] = useState(1)
  const [form, setForm] = useState(null)
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState(null)
  const [saving, setSaving] = useState('')
  const [domainMsg, setDomainMsg] = useState(null)
  const [uploadType, setUploadType] = useState(null)
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    if (org && !form) {
      setForm(fromOrg(org))
      setStep(Math.min(6, org.onboarding?.currentStep || 1))
    }
  }, [org, form])

  useEffect(() => {
    const token = params.get('domainToken')
    if (!token) return
    api('/organization/domain/verify', { method: 'POST', body: { token } })
      .then((o) => {
        mutate(o, { revalidate: false })
        setDomainMsg({ tone: 'success', text: 'Your corporate domain has been verified.' })
      })
      .catch((e) => setDomainMsg({ tone: 'danger', text: e.message }))
      .finally(() => setParams({}, { replace: true }))
  }, [params, setParams, mutate])

  const submitted = org && ['submitted', 'under_review', 'verified'].includes(org.onboarding?.status)
  const completed = org?.onboarding?.completedSteps || []
  const progress = Math.round((completed.length / 6) * 100)

  const set = (path, value) =>
    setForm((f) => {
      const next = structuredClone(f)
      const keys = path.split('.')
      let o = next
      keys.slice(0, -1).forEach((k) => (o = o[k]))
      o[keys.at(-1)] = value
      return next
    })
  const err = (path) => errors[path] || errors[path.split('.').at(-1)]

  async function save(advance) {
    setSaving(advance ? 'continue' : 'draft')
    setErrors({})
    setBanner(null)
    try {
      const o = await api('/organization/onboarding', { method: 'PUT', body: { step, advance, data: payloadFor(step, form) } })
      mutate(o, { revalidate: false })
      if (advance) {
        setStep(Math.min(6, step + 1))
        window.scrollTo({ top: 0, behavior: 'smooth' })
      } else notify({ title: 'Draft saved', message: 'Your progress has been saved.' })
    } catch (e) {
      setErrors(e.fields || {})
      setBanner({ tone: 'danger', text: e.message })
    } finally {
      setSaving('')
    }
  }

  async function sendDomainVerification() {
    setDomainMsg(null)
    try {
      const res = await api('/organization/domain/send-verification', { method: 'POST', body: { domain: form.domainName } })
      setDomainMsg({ tone: 'info', text: res.message, devToken: res.devToken })
      mutate()
    } catch (e) {
      setDomainMsg({ tone: 'danger', text: e.message })
    }
  }

  async function submitAll() {
    setSaving('submit')
    setBanner(null)
    try {
      const o = await api('/organization/onboarding/submit', { method: 'POST', body: { confirm } })
      mutate(o, { revalidate: false })
      await refresh()
      notify({ title: 'Submitted for review', message: 'GoAhead will verify your company details shortly.' })
    } catch (e) {
      setBanner({ tone: 'danger', text: e.message, missing: e.fields?.missing })
    } finally {
      setSaving('')
    }
  }

  const docs = org?.documents || []
  const missing = org?.missingFields || []
  const name = useMemo(() => `${user?.firstName || ''} ${user?.lastName || ''}`.trim(), [user])

  if (isLoading || !form) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface">
        <Spinner />
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <header className="flex h-16 items-center gap-4 bg-navy px-4 text-card sm:px-6">
        <Logo />
        <span className="hidden h-8 w-px bg-card/20 sm:block" aria-hidden />
        <span className="hidden items-center gap-2 font-medium sm:flex">
          <Building2 className="size-5" aria-hidden /> Corporate Onboarding
        </span>
        <div className="ml-auto flex items-center gap-4">
          <a href="mailto:onboarding@goaheadmobility.com" className="hidden items-center gap-1.5 text-sm sm:flex">
            <CircleHelp className="size-5" aria-hidden /> Help
          </a>
          <div className="flex flex-col text-right leading-tight">
            <span className="text-sm font-semibold">{name || user?.email}</span>
            <span className="text-xs text-card/70">Company Owner</span>
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="text-card hover:bg-navy-2"
            onClick={async () => {
              await logout()
              navigate('/login', { replace: true })
            }}
          >
            Sign out
          </Button>
        </div>
      </header>

      <div className="flex flex-1 flex-col lg:flex-row">
        <aside className="flex flex-col gap-8 bg-navy px-6 py-8 text-card lg:w-64">
          <div className="flex flex-col gap-2">
            <p className="font-semibold">Onboarding progress</p>
            <p className="text-sm text-card/75">{progress}% complete</p>
            <div className="h-1.5 rounded-full bg-card/20">
              <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
            </div>
          </div>
          <ol className="flex flex-col gap-1">
            {STEPS.map((s, i) => {
              const n = i + 1
              const done = completed.includes(n)
              const reachable = submitted || done || n <= (org.onboarding?.currentStep || 1)
              return (
                <li key={s.title}>
                  <button
                    type="button"
                    disabled={!reachable}
                    onClick={() => setStep(n)}
                    className={cn('flex w-full gap-3 rounded-lg p-3 text-left disabled:opacity-50', step === n && 'bg-navy-2')}
                    aria-current={step === n ? 'step' : undefined}
                  >
                    <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold', done ? 'border-success bg-success' : step === n ? 'border-sky bg-primary' : 'border-card/40')}>
                      {done ? <CheckCircle2 className="size-4" aria-hidden /> : n}
                    </span>
                    <span className="flex flex-col gap-0.5">
                      <span className="text-sm font-semibold">{s.title}</span>
                      <span className="text-xs leading-relaxed text-card/65">{s.sub}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
          <div className="flex flex-col items-center gap-3 rounded-xl border border-card/15 bg-navy-2 p-5 text-center">
            <Headphones className="size-8 text-sky" aria-hidden />
            <p className="font-semibold">Need help with onboarding?</p>
            <p className="text-xs leading-relaxed text-card/70">Our onboarding specialists are here to help you set up your corporate account.</p>
            <p className="text-sm font-semibold">+91 22 1234 5678</p>
            <p className="text-xs">onboarding@goaheadmobility.com</p>
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col gap-5 px-4 py-6 sm:px-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h1 className="text-balance text-3xl font-bold tracking-tight">{submitted ? 'Onboarding submitted' : step === 6 ? 'Review & submit' : 'Set up your company profile'}</h1>
              <p className="text-sm leading-relaxed text-muted">Provide accurate company information to help us configure your corporate travel account. You can save your progress and continue later.</p>
            </div>
            <Badge tone="info">
              Step {step} of 6
            </Badge>
          </div>

          {submitted && (
            <Alert tone="success" title={`Status: ${org.onboarding.status.replace('_', ' ')}`}>
              Submitted on {fmtDateTime(org.onboarding.submittedAt)}. GoAhead Mobility is reviewing your details — you can continue to your dashboard.{' '}
              <Link to="/dashboard" className="font-semibold underline">
                Go to dashboard
              </Link>
            </Alert>
          )}
          {banner && (
            <Alert tone={banner.tone}>
              {banner.text}
              {banner.missing && (
                <ul className="mt-2 list-disc pl-5">
                  {banner.missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
            </Alert>
          )}

          <fieldset disabled={submitted} className="flex flex-col gap-5">
            {step === 1 && (
              <>
                <Section icon={Building2} title="Company information">
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Legal company name" required htmlFor="legalName" error={err('legalName')}>
                      <Input id="legalName" placeholder="Enter legal company name" value={form.legalName} error={err('legalName')} onChange={(e) => set('legalName', e.target.value)} />
                    </Field>
                    <Field label="Trading / Business name (if different)" htmlFor="tradingName">
                      <Input id="tradingName" placeholder="Enter trading name" value={form.tradingName} onChange={(e) => set('tradingName', e.target.value)} />
                    </Field>
                    <Field label="Company type" required htmlFor="companyType" error={err('companyType')}>
                      <Select id="companyType" value={form.companyType} error={err('companyType')} onChange={(e) => set('companyType', e.target.value)}>
                        <option value="">Select company type</option>
                        {COMPANY_TYPES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Website" htmlFor="website" error={err('website')}>
                      <Input id="website" placeholder="https://www.example.com" value={form.website} error={err('website')} onChange={(e) => set('website', e.target.value)} />
                    </Field>
                  </div>
                  <div className="grid gap-4 md:grid-cols-3">
                    <Field label="Industry / Business category" required htmlFor="industry" error={err('industry')}>
                      <Select id="industry" value={form.industry} error={err('industry')} onChange={(e) => set('industry', e.target.value)}>
                        <option value="">Select industry</option>
                        {INDUSTRIES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Company registration number" required htmlFor="regNo" error={err('registrationNumber')}>
                      <Input id="regNo" placeholder="Enter registration number" value={form.registrationNumber} error={err('registrationNumber')} onChange={(e) => set('registrationNumber', e.target.value)} />
                    </Field>
                    <Field label="Year established" htmlFor="year" error={err('yearEstablished')}>
                      <Input id="year" type="number" min="1800" max={new Date().getFullYear()} placeholder="Select year" value={form.yearEstablished} onChange={(e) => set('yearEstablished', e.target.value)} />
                    </Field>
                  </div>
                </Section>
                <Section icon={Landmark} title="Registered business address">
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Country" required htmlFor="country" error={err('registeredAddress.country')}>
                      <Select id="country" value={form.registeredAddress.country} error={err('registeredAddress.country')} onChange={(e) => set('registeredAddress.country', e.target.value)}>
                        <option value="">Select country</option>
                        {COUNTRIES.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Street address" required htmlFor="street" error={err('registeredAddress.street')}>
                      <Input id="street" placeholder="Enter street address" value={form.registeredAddress.street} error={err('registeredAddress.street')} onChange={(e) => set('registeredAddress.street', e.target.value)} />
                    </Field>
                  </div>
                  <div className="grid gap-4 md:grid-cols-3">
                    <Field label="City" required htmlFor="city" error={err('registeredAddress.city')}>
                      <Input id="city" placeholder="Enter city" value={form.registeredAddress.city} error={err('registeredAddress.city')} onChange={(e) => set('registeredAddress.city', e.target.value)} />
                    </Field>
                    <Field label="State / Province" htmlFor="state">
                      <Input id="state" placeholder="Enter state or province" value={form.registeredAddress.state} onChange={(e) => set('registeredAddress.state', e.target.value)} />
                    </Field>
                    <Field label="Postal / ZIP code" required htmlFor="zip" error={err('registeredAddress.postalCode')}>
                      <Input id="zip" placeholder="Enter postal code" value={form.registeredAddress.postalCode} error={err('registeredAddress.postalCode')} onChange={(e) => set('registeredAddress.postalCode', e.target.value)} />
                    </Field>
                  </div>
                </Section>
                <Section icon={Globe} title="Domain verification" sub="We will verify your corporate email domain to secure your organisation.">
                  <Field label="Corporate email domain" required htmlFor="domain" error={err('domainName')}>
                    <Input id="domain" placeholder="yourcompany.com" value={form.domainName} error={err('domainName')} onChange={(e) => set('domainName', e.target.value.trim().toLowerCase())} />
                  </Field>
                  <div className="flex items-center justify-between rounded-lg border border-line px-4 py-3">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <ShieldCheck className="size-4 text-primary" aria-hidden /> Verification status
                    </span>
                    <StatusBadge status={org.domain?.status || 'not_verified'} />
                  </div>
                  {domainMsg && (
                    <Alert tone={domainMsg.tone}>
                      {domainMsg.text}
                      {domainMsg.devToken && (
                        <Link to={`/onboarding?domainToken=${domainMsg.devToken}`} className="ml-1 font-semibold underline">
                          Open verification link (development)
                        </Link>
                      )}
                    </Alert>
                  )}
                  {org.domain?.status !== 'verified' && (
                    <Button onClick={sendDomainVerification} disabled={!form.domainName}>
                      Send verification email
                    </Button>
                  )}
                </Section>
              </>
            )}

            {step === 2 && (
              <Section icon={ShieldCheck} title="Legal and tax details">
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Legal entity name" required htmlFor="entity" error={err('legal.entityName')}>
                    <Input id="entity" placeholder="Enter legal entity name" value={form.legal.entityName} error={err('legal.entityName')} onChange={(e) => set('legal.entityName', e.target.value)} />
                  </Field>
                  <Field label="Registration jurisdiction / Country" required htmlFor="juris" error={err('legal.jurisdiction')}>
                    <Select id="juris" value={form.legal.jurisdiction} error={err('legal.jurisdiction')} onChange={(e) => set('legal.jurisdiction', e.target.value)}>
                      <option value="">Select country</option>
                      {COUNTRIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="GST / VAT / TAX ID (where applicable)" htmlFor="tax">
                    <Input id="tax" placeholder="Enter tax ID" value={form.legal.taxId} onChange={(e) => set('legal.taxId', e.target.value.toUpperCase())} />
                  </Field>
                  <Field label="Corporate registration number (where applicable)" htmlFor="crn">
                    <Input id="crn" placeholder="Enter number" value={form.legal.corporateRegistrationNumber} onChange={(e) => set('legal.corporateRegistrationNumber', e.target.value.toUpperCase())} />
                  </Field>
                </div>
                <Alert tone="info">Tax fields are required only if applicable in your country.</Alert>
              </Section>
            )}

            {step === 3 && (
              <div className="grid gap-5 xl:grid-cols-2">
                <Section icon={Receipt} title="Billing details">
                  <Checkbox label="Billing address same as registered address" checked={form.billing.sameAsRegistered} onChange={(e) => set('billing.sameAsRegistered', e.target.checked)} />
                  <Field label="Billing contact person" required htmlFor="bcp" error={err('billing.contactName')}>
                    <Input id="bcp" placeholder="Enter full name" value={form.billing.contactName} error={err('billing.contactName')} onChange={(e) => set('billing.contactName', e.target.value)} />
                  </Field>
                  <Field label="Billing email" required htmlFor="bem" error={err('billing.email')}>
                    <Input id="bem" type="email" placeholder="Enter billing email" value={form.billing.email} error={err('billing.email')} onChange={(e) => set('billing.email', e.target.value)} />
                  </Field>
                  <Field label="Billing phone number" required htmlFor="bph" error={err('billing.phone')}>
                    <div className="flex gap-2">
                      <Select aria-label="Country code" className="w-28" value={form.billing.phoneCountryCode} onChange={(e) => set('billing.phoneCountryCode', e.target.value)}>
                        {['+91', '+971', '+965', '+977', '+65', '+44', '+1'].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </Select>
                      <Input id="bph" inputMode="numeric" placeholder="Enter phone number" value={form.billing.phone} error={err('billing.phone')} onChange={(e) => set('billing.phone', e.target.value.replace(/\D/g, ''))} className="flex-1" />
                    </div>
                  </Field>
                  <Field label="Invoice delivery preference" htmlFor="idp">
                    <Select id="idp" value={form.billing.invoiceDelivery} onChange={(e) => set('billing.invoiceDelivery', e.target.value)}>
                      <option value="email_pdf">Email (PDF)</option>
                      <option value="portal">Portal only</option>
                      <option value="email_and_portal">Email and portal</option>
                    </Select>
                  </Field>
                </Section>
                <div className="flex flex-col gap-5">
                  <Section icon={User} title="Account owner">
                    <Field label="Owner full name" required htmlFor="ofn" error={err('owner.fullName')}>
                      <Input id="ofn" placeholder="Enter owner full name" value={form.owner.fullName} error={err('owner.fullName')} onChange={(e) => set('owner.fullName', e.target.value)} />
                    </Field>
                    <Field label="Owner corporate email" required htmlFor="oem" error={err('owner.email')}>
                      <Input id="oem" type="email" placeholder="Enter corporate email" value={form.owner.email} error={err('owner.email')} onChange={(e) => set('owner.email', e.target.value)} />
                    </Field>
                    <div className="flex flex-col gap-1.5">
                      <span className="text-sm font-medium">Assigned role</span>
                      <Badge tone="accent" className="self-start">
                        Company Owner
                      </Badge>
                    </div>
                    <Alert tone="info">The account owner will have full access to manage this corporate account.</Alert>
                  </Section>
                  <Section icon={Lock} title="Commercial account configuration">
                    <Field label="Contract type" htmlFor="ct">
                      <Select id="ct" value={form.commercial.contractType} onChange={(e) => set('commercial.contractType', e.target.value)}>
                        <option value="">Select contract type</option>
                        {CONTRACTS.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </Select>
                    </Field>
                    <div className="flex flex-col gap-2">
                      <span className="text-sm font-medium">Allowed currencies</span>
                      <div className="flex flex-wrap gap-2">
                        {CURRENCIES.map((c) => {
                          const on = form.commercial.currencies.includes(c)
                          return (
                            <button
                              key={c}
                              type="button"
                              aria-pressed={on}
                              onClick={() => set('commercial.currencies', on ? form.commercial.currencies.filter((x) => x !== c) : [...form.commercial.currencies, c])}
                              className={cn('flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium', on ? 'border-primary bg-primary-soft text-primary' : 'border-line text-muted')}
                            >
                              {c} {on && <X className="size-3" aria-hidden />}
                            </button>
                          )
                        })}
                      </div>
                      {err('commercial.currencies') && <p className="text-xs text-danger">{err('commercial.currencies')}</p>}
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium">Account status</span>
                      <StatusBadge status={org.commercial?.accountStatus} />
                    </div>
                    <p className="text-xs text-muted">These settings will be confirmed after GoAhead review.</p>
                  </Section>
                </div>
              </div>
            )}

            {step === 4 && (
              <Section icon={Network} title="Organisation setup preview" sub="You can configure these settings now or update them later from your dashboard.">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {[
                    { label: 'Head office', value: org.structure?.headOffice?.name || 'Not added yet', to: '/organisation/branches' },
                    { label: 'Branches', value: org.structure?.branches ?? 0, to: '/organisation/branches' },
                    { label: 'Departments', value: org.structure?.departments ?? 0, to: '/organisation/departments' },
                    { label: 'Cost centres', value: org.structure?.costCentres ?? 0, to: '/organisation/departments' },
                  ].map((s) => (
                    <div key={s.label} className="flex flex-col items-center gap-2 rounded-lg border border-line p-4 text-center">
                      <p className="text-sm font-semibold">{s.label}</p>
                      <p className="text-lg font-bold">{s.value}</p>
                    </div>
                  ))}
                </div>
                <Alert tone="info">Once your onboarding is submitted you can manage branches, departments, business units and cost centres from the Organisation section.</Alert>
              </Section>
            )}

            {step === 5 && (
              <Section icon={FileText} title="Document upload" sub="(if required / subject to review)">
                <div className="grid gap-4 md:grid-cols-2">
                  {[
                    { type: 'Certificate of Incorporation', title: 'Company registration certificate', sub: 'Upload valid registration certificate or incorporation document.' },
                    { type: 'Tax Registration Certificate', title: 'Tax registration certificate (where applicable)', sub: 'Upload GST/VAT/TAX registration certificate if available.' },
                  ].map((d) => {
                    const existing = docs.find((x) => x.docType === d.type)
                    return (
                      <div key={d.type} className="flex flex-col gap-2">
                        <p className="text-sm font-semibold">{d.title}</p>
                        <p className="text-xs text-muted">{d.sub}</p>
                        <button type="button" onClick={() => setUploadType(d.type)} className="flex flex-col items-center gap-1 rounded-lg border-2 border-dashed border-line px-4 py-6 hover:border-primary">
                          <span className="text-sm font-medium text-primary">{existing ? existing.fileName : 'Click to upload'}</span>
                          <span className="text-xs text-muted">{existing ? `Uploaded ${fmtDate(existing.createdAt)}` : 'PDF, JPG, PNG up to 5 MB'}</span>
                        </button>
                      </div>
                    )
                  })}
                </div>
                {docs.length > 0 && (
                  <ul className="flex flex-col gap-2">
                    {docs.map((d) => (
                      <li key={d._id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm">
                        <span>
                          <span className="font-medium">{d.docType}</span> <span className="text-muted">— {d.fileName}</span>
                        </span>
                        <StatusBadge status={d.status} />
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-muted">You can upload documents now or later. Some documents may be requested during review.</p>
              </Section>
            )}

            {step === 6 && (
              <Section icon={CheckCircle2} title="Review your information">
                <dl className="grid gap-4 text-sm md:grid-cols-2">
                  {[
                    ['Legal company name', org.legalName],
                    ['Company type', org.companyType],
                    ['Industry', org.industry],
                    ['Registration number', org.registrationNumber],
                    ['Registered address', [org.registeredAddress?.street, org.registeredAddress?.city, org.registeredAddress?.postalCode, org.registeredAddress?.country].filter(Boolean).join(', ')],
                    ['Corporate domain', `${org.domain?.name || '–'} (${org.domain?.status?.replace('_', ' ')})`],
                    ['Legal entity', org.legal?.entityName],
                    ['Tax ID', org.legal?.taxId],
                    ['Billing contact', `${org.billing?.contactName || '–'} · ${org.billing?.email || ''}`],
                    ['Account owner', `${org.owner?.fullName || '–'} · ${org.owner?.email || ''}`],
                    ['Currencies', org.commercial?.currencies?.join(', ')],
                    ['Documents', `${docs.length} uploaded`],
                  ].map(([k, v]) => (
                    <div key={k} className="flex flex-col gap-0.5">
                      <dt className="text-xs text-muted">{k}</dt>
                      <dd className="font-medium">{v || '–'}</dd>
                    </div>
                  ))}
                </dl>
                {!submitted && <Checkbox label="I confirm the information provided is accurate and I am authorised to submit it on behalf of my organisation." checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />}
              </Section>
            )}
          </fieldset>

          {!submitted && missing.length > 0 && (
            <div className="flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning-soft p-5 md:flex-row md:items-start">
              <AlertTriangle className="size-6 shrink-0 text-warning" aria-hidden />
              <div className="flex flex-1 flex-col gap-1">
                <p className="font-semibold">Validation status</p>
                <p className="text-sm text-muted">Mandatory information pending</p>
              </div>
              <div className="flex-[2]">
                <p className="text-sm font-semibold text-danger">Missing mandatory fields ({missing.length})</p>
                <ul className="mt-1 grid list-disc gap-x-6 pl-5 text-xs sm:grid-cols-2">
                  {missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </main>

        <aside className="flex flex-col gap-5 px-4 pb-8 lg:w-72 lg:py-6 lg:pr-6">
          <Card className="flex flex-col gap-3 p-5">
            <p className="font-semibold">Onboarding checklist</p>
            <p className="text-xs text-muted">{completed.length} of 6 completed</p>
            <ol className="flex flex-col gap-1">
              {STEPS.map((s, i) => {
                const n = i + 1
                const done = completed.includes(n)
                return (
                  <li key={s.title} className={cn('flex items-start gap-3 rounded-lg p-2', step === n && 'bg-primary-soft')}>
                    {done ? <CheckCircle2 className="mt-0.5 size-5 text-success" aria-hidden /> : <span className={cn('mt-0.5 size-5 rounded-full border-2', step === n ? 'border-primary' : 'border-line')} aria-hidden />}
                    <span className="flex flex-col">
                      <span className="text-sm font-medium">{s.title}</span>
                      <span className="text-xs text-muted">{done ? 'Completed' : step === n ? 'In progress' : 'Pending'}</span>
                    </span>
                  </li>
                )
              })}
            </ol>
          </Card>
          {!submitted && (
            <Card className="flex flex-col gap-3 bg-primary-soft/40 p-5">
              <p className="flex items-center gap-2 font-semibold text-primary">
                <FileText className="size-4" aria-hidden /> Save your progress
              </p>
              <p className="text-xs text-muted">{org.onboarding?.lastSavedAt ? `Last saved ${fmtDateTime(org.onboarding.lastSavedAt)}` : 'Save a draft any time and continue later.'}</p>
              {step < 6 ? (
                <>
                  <Button variant="outline" loading={saving === 'draft'} onClick={() => save(false)}>
                    Save draft
                  </Button>
                  <Button loading={saving === 'continue'} onClick={() => save(true)}>
                    Continue <ArrowRight className="size-4" aria-hidden />
                  </Button>
                </>
              ) : (
                <Button loading={saving === 'submit'} disabled={!confirm} onClick={submitAll}>
                  Submit for GoAhead review
                </Button>
              )}
              {step > 1 && (
                <Button variant="ghost" onClick={() => setStep(step - 1)}>
                  Back
                </Button>
              )}
            </Card>
          )}
          <Card className="flex flex-col gap-2 p-5">
            <p className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="size-4 text-primary" aria-hidden /> Secure & Trusted
            </p>
            <p className="text-xs leading-relaxed text-muted">Your data is encrypted and stored securely. We never share your information with third parties.</p>
          </Card>
        </aside>
      </div>

      <footer className="flex flex-col items-center justify-between gap-3 bg-navy px-6 py-4 text-xs text-card/70 sm:flex-row">
        <span>© GoAhead Mobility {new Date().getFullYear()}</span>
        <FooterLinks className="text-card/80" />
      </footer>

      <UploadModal open={Boolean(uploadType)} onClose={() => setUploadType(null)} entityType="organization" entity={org.id} defaultType={uploadType || undefined} onDone={() => mutate()} key={uploadType || 'none'} />
    </div>
  )
}

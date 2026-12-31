import { useState } from 'react'
import useSWR from 'swr'
import { CheckCircle2, Clock, Headphones, Lock, Mail, Pencil, Phone, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { fmtDateTime, inr, STATUS_LABELS } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { Alert, Badge, Button, Card, CardHeader, Checkbox, Field, Input, KeyValue, Modal, Pagination, Ring, Select, StatusBadge, Table, Tabs, Textarea, cn } from '../components/ui'
import { ActivityPanel, DocumentsPanel, Loading, PageHeader } from '../components/panels'

const COUNTRIES = ['India', 'United Arab Emirates', 'Kuwait', 'Nepal', 'Singapore', 'United Kingdom', 'United States']
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD']

const address = (label) => [
  { key: 'country', label: 'Country', type: 'select', options: COUNTRIES, required: true },
  { key: 'street', label: `${label} street address`, required: true },
  { key: 'city', label: 'City', required: true },
  { key: 'state', label: 'State / Province' },
  { key: 'postalCode', label: 'Postal / ZIP code', required: true },
]

const SECTIONS = {
  overview: {
    title: 'Company overview',
    fields: [
      { key: 'legalName', label: 'Legal company name', required: true },
      { key: 'tradingName', label: 'Trading / Business name' },
      { key: 'companyType', label: 'Company type', type: 'select', required: true, options: ['Private Limited Company', 'Public Limited Company', 'Limited Liability Partnership', 'Partnership Firm', 'Sole Proprietorship', 'Government / PSU', 'Non-profit'] },
      { key: 'industry', label: 'Industry / Business category', type: 'select', required: true, options: ['Information Technology', 'Banking & Financial Services', 'Manufacturing', 'Healthcare', 'Consulting', 'Retail & E-commerce', 'Logistics', 'Energy', 'Education', 'Other'] },
      { key: 'website', label: 'Company website' },
      { key: 'registrationNumber', label: 'Company registration number', required: true },
      { key: 'yearEstablished', label: 'Year established', type: 'number' },
    ],
    get: (o) => o,
  },
  legal: {
    title: 'Legal entity',
    fields: [
      { key: 'entityName', label: 'Legal entity name', required: true },
      { key: 'jurisdiction', label: 'Registration country / jurisdiction', type: 'select', options: COUNTRIES, required: true },
      { key: 'taxId', label: 'GST / VAT / Tax ID' },
      { key: 'corporateRegistrationNumber', label: 'Registration ID' },
    ],
    get: (o) => o.legal || {},
  },
  registeredAddress: { title: 'Registered address', fields: address('Registered'), get: (o) => o.registeredAddress || {} },
  operatingAddress: { title: 'Operating address', fields: address('Operating'), get: (o) => o.operatingAddress || {} },
  billing: {
    title: 'Billing contacts',
    fields: [
      { key: 'contactName', label: 'Billing contact name', required: true },
      { key: 'email', label: 'Billing email', type: 'email', required: true },
      { key: 'phoneCountryCode', label: 'Country code', type: 'select', options: ['+91', '+971', '+965', '+977', '+65', '+44', '+1'] },
      { key: 'phone', label: 'Phone number', required: true },
      { key: 'invoiceDelivery', label: 'Invoice delivery preference', type: 'select', options: [['email_pdf', 'Email (PDF)'], ['portal', 'Portal only'], ['email_and_portal', 'Email and portal']] },
      { key: 'ccEmail', label: 'CC email (optional)', type: 'email' },
      { key: 'sameAsRegistered', label: 'Billing address same as registered address', type: 'checkbox' },
    ],
    get: (o) => o.billing || {},
  },
}

function SectionModal({ section, org, onClose, onSaved }) {
  const def = SECTIONS[section]
  const [form, setForm] = useState(() => Object.fromEntries(def.fields.map((f) => [f.key, def.get(org)[f.key] ?? (f.type === 'checkbox' ? false : '')])))
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    setError('')
    setErrors({})
    try {
      const body = { ...form }
      if (body.yearEstablished === '') delete body.yearEstablished
      const updated = await api(`/organization/profile/${section}`, { method: 'PATCH', body })
      onSaved(updated)
    } catch (e) {
      setError(e.message)
      setErrors(e.fields || {})
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${def.title.toLowerCase()}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          {def.fields.map((f) => {
            const id = `f-${f.key}`
            if (f.type === 'checkbox')
              return <Checkbox key={f.key} className="sm:col-span-2" label={f.label} checked={Boolean(form[f.key])} onChange={(e) => setForm({ ...form, [f.key]: e.target.checked })} />
            return (
              <Field key={f.key} label={f.label} required={f.required} htmlFor={id} error={errors[f.key]}>
                {f.type === 'select' ? (
                  <Select id={id} value={form[f.key]} error={errors[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                    <option value="">Select</option>
                    {f.options.map((o) => {
                      const [v, l] = Array.isArray(o) ? o : [o, o]
                      return (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      )
                    })}
                  </Select>
                ) : (
                  <Input id={id} type={f.type || 'text'} value={form[f.key]} error={errors[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                )}
              </Field>
            )
          })}
        </div>
        <Alert tone="info">Changes to verified sections are re-reviewed by GoAhead Mobility.</Alert>
      </div>
    </Modal>
  )
}

function CommercialModal({ org, onClose, onDone }) {
  const c = org.commercial || {}
  const [form, setForm] = useState({ contractType: c.contractType || '', currencies: c.currencies || [], paymentModel: c.paymentModel || 'postpaid', creditTermsDays: c.creditTermsDays ?? '', creditLimit: c.creditLimit ?? '', reason: '' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true)
    setError('')
    try {
      const body = { reason: form.reason }
      if (form.contractType !== (c.contractType || '')) body.contractType = form.contractType
      if (form.currencies.join() !== (c.currencies || []).join()) body.currencies = form.currencies
      if (form.paymentModel !== c.paymentModel) body.paymentModel = form.paymentModel
      if (form.creditTermsDays !== '' && Number(form.creditTermsDays) !== c.creditTermsDays) body.creditTermsDays = Number(form.creditTermsDays)
      if (form.creditLimit !== '' && Number(form.creditLimit) !== c.creditLimit) body.creditLimit = Number(form.creditLimit)
      await api('/organization/commercial-requests', { method: 'POST', body })
      onDone()
    } catch (e) {
      setError(e.message)
      setErrors(e.fields || {})
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Request commercial change"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={submit}>
            Submit request
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Alert tone="info">Commercial details are verified by GoAhead Mobility and changes require approval.</Alert>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Contract type" htmlFor="c-ct">
            <Select id="c-ct" value={form.contractType} onChange={(e) => setForm({ ...form, contractType: e.target.value })}>
              {['', 'Annual Corporate Contract', 'Pay-as-you-go', 'Multi-year Enterprise Agreement'].map((o) => (
                <option key={o} value={o}>
                  {o || 'Select'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Payment model" htmlFor="c-pm">
            <Select id="c-pm" value={form.paymentModel} onChange={(e) => setForm({ ...form, paymentModel: e.target.value })}>
              <option value="postpaid">Postpaid</option>
              <option value="prepaid">Prepaid</option>
              <option value="card">Card</option>
            </Select>
          </Field>
          <Field label="Credit terms (days)" htmlFor="c-ctd" error={errors.creditTermsDays}>
            <Input id="c-ctd" type="number" min="0" max="120" value={form.creditTermsDays} onChange={(e) => setForm({ ...form, creditTermsDays: e.target.value })} />
          </Field>
          <Field label="Credit limit (INR)" htmlFor="c-cl" error={errors.creditLimit}>
            <Input id="c-cl" type="number" min="0" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Permitted currencies">
          {CURRENCIES.map((cur) => {
            const on = form.currencies.includes(cur)
            return (
              <button key={cur} type="button" aria-pressed={on} onClick={() => setForm({ ...form, currencies: on ? form.currencies.filter((x) => x !== cur) : [...form.currencies, cur] })} className={cn('rounded-md border px-2.5 py-1 text-xs font-medium', on ? 'border-primary bg-primary-soft text-primary' : 'border-line text-muted')}>
                {cur}
              </button>
            )
          })}
        </div>
        <Field label="Reason for change" required htmlFor="c-r" error={errors.reason || errors.form}>
          <Textarea id="c-r" rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}

function SectionCard({ title, onEdit, canEdit, children, className }) {
  return (
    <Card className={cn('flex flex-col gap-4 p-5', className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        {canEdit && (
          <Button size="sm" variant="outline" icon={Pencil} onClick={onEdit}>
            Edit
          </Button>
        )}
      </div>
      {children}
    </Card>
  )
}

const addr = (a = {}) => (
  <div className="grid gap-3 sm:grid-cols-3">
    <KeyValue label="Country" value={a.country} />
    <KeyValue label="Street address" value={a.street} className="sm:col-span-2" />
    <KeyValue label="City" value={a.city} />
    <KeyValue label="State / Province" value={a.state} />
    <KeyValue label="Postal / ZIP code" value={a.postalCode} />
  </div>
)

const CHECK_LABELS = { companyInformation: 'Company information', legalEntity: 'Legal entity details', registeredAddress: 'Registered address', domain: 'Domain verification', taxInformation: 'Tax information', billing: 'Billing information', documents: 'Documents', commercial: 'Commercial settings' }

export default function CompanyProfilePage() {
  const { isAdmin, notify } = useAuth()
  const { data: org, mutate } = useSWR('/organization')
  const [historyPage, setHistoryPage] = useState(1)
  const { data: history, mutate: mutateHistory } = useSWR(`/organization/profile-history?page=${historyPage}`)
  const { data: pending, mutate: mutatePending } = useSWR('/organization/pending-requests')
  const [tab, setTab] = useState('details')
  const [editing, setEditing] = useState(null)
  const [commercial, setCommercial] = useState(false)

  if (!org) return <Loading />
  const v = org.verification || {}
  const items = Object.keys(CHECK_LABELS).map((k) => ({ key: k, label: CHECK_LABELS[k], status: v[k]?.status || 'pending' }))
  const verifiedCount = items.filter((i) => i.status === 'verified').length
  const completeness = Math.round(((12 - Math.min(12, org.missingFields?.length || 0)) / 12) * 100)
  const allVerified = verifiedCount >= 6

  const saved = (updated) => {
    mutate(updated, { revalidate: false })
    mutateHistory()
    setEditing(null)
    notify({ title: 'Profile updated', message: 'Your changes have been saved.' })
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Company Profile"
        sub="Manage your organisation's registered details, billing information and commercial account profile."
        actions={
          isAdmin && (
            <Button variant="outline" icon={ShieldCheck} onClick={() => setCommercial(true)}>
              Request approval
            </Button>
          )
        }
      />

      <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className={cn('flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center', allVerified ? 'border-success/30 bg-success-soft' : 'border-warning/30 bg-warning-soft')}>
            <div className="flex items-center gap-3">
              <ShieldCheck className={cn('size-8', allVerified ? 'text-success' : 'text-warning')} aria-hidden />
              <div>
                <p className={cn('font-semibold', allVerified ? 'text-success' : 'text-warning')}>{allVerified ? 'Verified company profile' : `Profile ${STATUS_LABELS[org.onboarding?.status] || org.onboarding?.status || 'in progress'}`}</p>
                <p className="text-xs text-muted">{allVerified ? 'Your organisation profile has been verified by GoAhead Mobility.' : `${verifiedCount} of ${items.length} checklist items verified.`}</p>
              </div>
            </div>
            <div className="text-xs text-muted">
              <p>Last updated</p>
              <p className="font-medium text-ink">{fmtDateTime(org.updatedAt)}</p>
            </div>
          </div>

          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'details', label: 'Company details' },
              { value: 'legal', label: 'Legal & tax' },
              { value: 'billing', label: 'Billing & commercial' },
            ]}
          />

          {tab === 'details' && (
            <>
              <SectionCard title="1. Company overview" canEdit={isAdmin} onEdit={() => setEditing('overview')}>
                <div className="grid gap-4 sm:grid-cols-3">
                  <KeyValue label="Legal company name" value={<span className="flex items-center gap-2">{org.legalName} {v.companyInformation?.status === 'verified' && <Badge tone="success">Verified</Badge>}</span>} />
                  <KeyValue label="Trading / Business name" value={org.tradingName} />
                  <KeyValue label="Company type" value={org.companyType} />
                  <KeyValue label="Industry / Business category" value={org.industry} />
                  <KeyValue label="Company website" value={org.website ? <a href={org.website} target="_blank" rel="noreferrer" className="text-primary hover:underline">{org.website}</a> : '–'} />
                  <KeyValue label="Company registration number" value={org.registrationNumber} />
                  <KeyValue label="Year established" value={org.yearEstablished} />
                  <KeyValue label="Corporate domain" value={<span className="flex items-center gap-2">{org.domain?.name || '–'} <StatusBadge status={org.domain?.status} /></span>} />
                </div>
              </SectionCard>
              <div className="grid gap-5 lg:grid-cols-2">
                <SectionCard title="3. Registered address" canEdit={isAdmin} onEdit={() => setEditing('registeredAddress')}>
                  {addr(org.registeredAddress)}
                </SectionCard>
                <SectionCard title="3b. Operating address" canEdit={isAdmin} onEdit={() => setEditing('operatingAddress')}>
                  {addr(org.operatingAddress)}
                </SectionCard>
              </div>
              <div className="grid gap-5 lg:grid-cols-2">
                <Card className="flex flex-col gap-4 p-5">
                  <h2 className="font-semibold">6. Branches and legal entities</h2>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-line p-4">
                      <p className="text-2xl font-bold">{org.structure?.branches ?? 0}</p>
                      <p className="text-sm font-medium">Branches / Locations</p>
                      <p className="text-xs text-muted">{org.structure?.headOffice ? `Head office: ${org.structure.headOffice.name}` : 'No head office yet'}</p>
                    </div>
                    <div className="rounded-lg border border-line p-4">
                      <p className="text-2xl font-bold">{org.structure?.businessUnits ?? 0}</p>
                      <p className="text-sm font-medium">Business units</p>
                    </div>
                  </div>
                </Card>
                <Card className="flex flex-col gap-4 p-5">
                  <h2 className="font-semibold">7. Organisation structure</h2>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-line p-4">
                      <p className="text-2xl font-bold">{org.structure?.departments ?? 0}</p>
                      <p className="text-sm font-medium">Departments</p>
                    </div>
                    <div className="rounded-lg border border-line p-4">
                      <p className="text-2xl font-bold">{org.structure?.costCentres ?? 0}</p>
                      <p className="text-sm font-medium">Cost centres</p>
                    </div>
                  </div>
                </Card>
              </div>
            </>
          )}

          {tab === 'legal' && (
            <SectionCard title="2. Legal entity" canEdit={isAdmin} onEdit={() => setEditing('legal')}>
              <div className="grid gap-4 sm:grid-cols-3">
                <KeyValue label="Legal entity name" value={org.legal?.entityName} />
                <KeyValue label="Registration country / jurisdiction" value={org.legal?.jurisdiction} />
                <KeyValue label="Registration ID" value={org.legal?.corporateRegistrationNumber} />
                <KeyValue label="Applicable GST / VAT / Tax ID" value={<span className="flex items-center gap-2">{org.legal?.taxId || '–'} {v.taxInformation?.status === 'verified' && <Badge tone="success">Verified</Badge>}</span>} />
                <KeyValue label="Tax registration status" value={<StatusBadge status={v.taxInformation?.status} />} />
                <KeyValue label="Verified by" value={v.legalEntity?.verifiedBy || '–'} />
              </div>
            </SectionCard>
          )}

          {tab === 'billing' && (
            <>
              <SectionCard title="4. Billing contacts" canEdit={isAdmin} onEdit={() => setEditing('billing')}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <KeyValue label="Billing contact name" value={org.billing?.contactName} />
                  <KeyValue label="Billing address" value={org.billing?.sameAsRegistered ? 'Same as registered address' : [org.billing?.address?.street, org.billing?.address?.city].filter(Boolean).join(', ') || '–'} />
                  <KeyValue label="Billing email" value={org.billing?.email} />
                  <KeyValue label="Invoice delivery preference" value={{ email_pdf: 'Email (PDF)', portal: 'Portal only', email_and_portal: 'Email and portal' }[org.billing?.invoiceDelivery]} />
                  <KeyValue label="Phone number" value={org.billing?.phone ? `${org.billing.phoneCountryCode} ${org.billing.phone}` : '–'} />
                  <KeyValue label="CC email" value={org.billing?.ccEmail} />
                </div>
              </SectionCard>
              <Card className="flex flex-col gap-4 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">5. Commercial account summary</h2>
                  <Lock className="size-4 text-muted" aria-label="Locked" />
                </div>
                <Alert tone="info">Commercial details are verified by GoAhead Mobility and changes require approval.</Alert>
                <div className="grid gap-4 sm:grid-cols-3">
                  <KeyValue label="Contract type" value={org.commercial?.contractType} />
                  <KeyValue label="Account status" value={<StatusBadge status={org.commercial?.accountStatus} />} />
                  <KeyValue label="Permitted currencies" value={org.commercial?.currencies?.join(', ')} />
                  <KeyValue label="Payment model" value={org.commercial?.paymentModel} />
                  <KeyValue label="Credit terms" value={org.commercial?.creditTermsDays != null ? `${org.commercial.creditTermsDays} Days` : '–'} />
                  <KeyValue label="Credit limit" value={org.commercial?.creditLimit != null ? inr(org.commercial.creditLimit) : '–'} />
                </div>
              </Card>
            </>
          )}

          <DocumentsPanel entityType="organization" entity={org.id} title="8. Company documents" />

          <Card>
            <CardHeader title="9. Profile change history" />
            <Table
              rowKey={(r) => `${r.at}-${r.field}`}
              rows={history?.items || []}
              empty="No profile changes yet"
              columns={[
                { key: 'label', label: 'Field changed', render: (r) => r.label || r.field },
                { key: 'from', label: 'Previous value', render: (r) => <span className="text-muted">{String(r.from ?? '–')}</span> },
                { key: 'to', label: 'New value', render: (r) => String(r.to ?? '–') },
                { key: 'requestedBy', label: 'Requested by' },
                { key: 'status', label: 'Approval status', render: (r) => <StatusBadge status={r.status} /> },
                { key: 'at', label: 'Date & time', render: (r) => fmtDateTime(r.at) },
              ]}
            />
            <Pagination page={historyPage} total={history?.total || 0} limit={5} onChange={setHistoryPage} label="changes" />
          </Card>
        </div>

        <aside className="flex flex-col gap-5">
          <Card className="flex flex-col gap-3 p-5">
            <h2 className="font-semibold">Profile completeness</h2>
            <div className="flex items-center gap-4">
              <Ring value={completeness}>
                <span className="text-lg font-bold">{completeness}%</span>
              </Ring>
              <div className="text-sm">
                <p className="font-semibold">{completeness === 100 ? 'Complete' : 'Almost complete'}</p>
                <p className="text-xs text-muted">{org.missingFields?.length ? `${org.missingFields.length} mandatory items missing` : 'All mandatory items completed'}</p>
              </div>
            </div>
          </Card>
          <Card className="flex flex-col gap-3 p-5">
            <h2 className="font-semibold">Verification checklist</h2>
            <ul className="flex flex-col gap-3">
              {items.map((i) => (
                <li key={i.key} className="flex items-start gap-2.5">
                  {i.status === 'verified' ? <CheckCircle2 className="size-4.5 text-success" aria-hidden /> : <Clock className={cn('size-4.5', i.status === 'under_review' ? 'text-warning' : 'text-muted')} aria-hidden />}
                  <div className="flex flex-col">
                    <span className="text-sm font-medium">{i.label}</span>
                    <span className={cn('text-xs', i.status === 'verified' ? 'text-success' : i.status === 'under_review' ? 'text-warning' : 'text-muted')}>{STATUS_LABELS[i.status] || i.status}</span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="flex flex-col gap-3 p-5">
            <h2 className="flex items-center gap-2 font-semibold">
              Pending approvals <Badge tone="info">{pending?.items?.length || 0}</Badge>
            </h2>
            {(pending?.items || []).length === 0 ? (
              <p className="text-sm text-muted">No pending requests.</p>
            ) : (
              pending.items.map((r) => (
                <div key={r._id} className="flex flex-col gap-1 rounded-lg border border-line p-3 text-sm">
                  <p className="font-semibold">{r.summary}</p>
                  {r.changes?.map((c) => (
                    <p key={c.field} className="text-xs text-muted">
                      {c.label}: {String(c.from ?? '–')} → {String(c.to ?? '–')}
                    </p>
                  ))}
                  <p className="text-xs text-muted">Requested on {fmtDateTime(r.createdAt)}</p>
                </div>
              ))
            )}
          </Card>
          <ActivityPanel path="/organization/activity?scope=profile" />
          <Card className="flex flex-col gap-3 p-5">
            <Headphones className="size-6 text-primary" aria-hidden />
            <h2 className="font-semibold">Need help?</h2>
            <p className="text-sm text-muted">Our onboarding specialists are here to help you.</p>
            <a href="tel:+912212345678" className="flex items-center gap-2 text-sm text-primary">
              <Phone className="size-4" aria-hidden /> +91 22 1234 5678
            </a>
            <a href="mailto:corporate.support@goaheadmobility.com" className="flex items-center gap-2 text-sm text-primary">
              <Mail className="size-4" aria-hidden /> corporate.support@goaheadmobility.com
            </a>
          </Card>
        </aside>
      </div>

      {editing && <SectionModal section={editing} org={org} onClose={() => setEditing(null)} onSaved={saved} />}
      {commercial && (
        <CommercialModal
          org={org}
          onClose={() => setCommercial(false)}
          onDone={() => {
            setCommercial(false)
            mutatePending()
            mutateHistory()
            notify({ title: 'Request submitted', message: 'GoAhead Mobility will review your commercial change request.' })
          }}
        />
      )}
    </div>
  )
}

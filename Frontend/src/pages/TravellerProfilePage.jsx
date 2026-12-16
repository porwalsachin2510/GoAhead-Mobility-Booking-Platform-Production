import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import useSWR from 'swr'
import { AlertTriangle, CheckCircle2, Lock, Pencil, Plus, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { api } from '../lib/api'
import { fmtDate, fmtDateTime } from '../lib/format'
import { GENDERS, readinessTone, toDateInput } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Avatar, Badge, Button, Card, CardHeader, KeyValue, Modal, Ring, StatusBadge } from '../components/ui'
import { ActivityPanel, DocumentsPanel, Loading, PageHeader, UploadModal } from '../components/panels'
import { SectionForm } from '../components/SectionForm'

export default function TravellerProfilePage() {
  const { id } = useParams()
  const { isAdmin, notify, user } = useAuth()
  const { data: e, mutate, error } = useSWR(`/employees/${id}`)
  const [editing, setEditing] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [removeVisa, setRemoveVisa] = useState(null)
  const [busy, setBusy] = useState(false)

  if (error) return <p className="text-sm text-danger">{error.message}</p>
  if (!e) return <Loading />
  const canEdit = isAdmin || String(user?.employee) === String(e._id)
  const t = e.traveller || {}
  const p = t.passport
  const pref = t.preferences || {}
  const r = e.readiness || { percent: 0, checks: [] }

  const forms = {
    identity: {
      title: 'Edit Identity & Passport',
      note: 'Leave number fields blank to keep the saved (masked) value. Changing verified fields resets verification.',
      fields: [
        { key: 'legalName', label: 'Legal name (as per ID)', wide: true },
        { key: 'passportNumber', label: 'Passport number', upper: true, skipEmpty: true },
        { key: 'issuingCountry', label: 'Issuing country' },
        { key: 'issueDate', label: 'Date of issue', type: 'date' },
        { key: 'expiryDate', label: 'Date of expiry', type: 'date' },
        { key: 'placeOfIssue', label: 'Place of issue' },
        { key: 'pan', label: 'PAN', upper: true, skipEmpty: true },
        { key: 'aadhaar', label: 'Aadhaar (12 digits)', skipEmpty: true },
      ],
      initial: { legalName: t.legalName, issuingCountry: p?.issuingCountry, issueDate: toDateInput(p?.issueDate), expiryDate: toDateInput(p?.expiryDate), placeOfIssue: p?.placeOfIssue },
    },
    personal: {
      title: 'Edit Traveller Personal Details',
      fields: [
        { key: 'dateOfBirth', label: 'Date of birth', type: 'date', skipEmpty: true, hint: e.hasDateOfBirth ? 'Leave blank to keep the saved date' : '' },
        { key: 'nationality', label: 'Nationality' },
        { key: 'gender', label: 'Gender', type: 'select', options: GENDERS },
        { key: 'preferredLanguage', label: 'Preferred language' },
        { key: 'address', label: 'Residential address', type: 'textarea' },
      ],
      initial: { nationality: e.nationality, gender: e.gender, preferredLanguage: e.preferredLanguage, address: e.address },
    },
    preferences: {
      title: 'Edit Traveller Preferences',
      fields: [
        { key: 'seat', label: 'Seat preference', type: 'select', options: [['Aisle', 'Aisle'], ['Window', 'Window'], ['Middle', 'Middle'], ['No preference', 'No preference']] },
        { key: 'meal', label: 'Meal preference', type: 'select', options: [['Vegetarian', 'Vegetarian'], ['Non-vegetarian', 'Non-vegetarian'], ['Vegan', 'Vegan'], ['Jain', 'Jain'], ['No preference', 'No preference']] },
        { key: 'frequentFlyer', label: 'Frequent flyer (optional)', skipEmpty: true, hint: 'Leave blank to keep the saved number' },
        { key: 'hotel', label: 'Hotel preference (optional)' },
        { key: 'loyalty', label: 'Loyalty programme ID (optional)' },
        { key: 'contactChannel', label: 'Contact channel', type: 'select', options: [['Email', 'Email'], ['SMS', 'SMS'], ['WhatsApp', 'WhatsApp'], ['Phone', 'Phone']] },
        { key: 'dietary', label: 'Dietary restrictions (optional)' },
        { key: 'specialAssistance', label: 'Special assistance (optional)' },
        { key: 'remarks', label: 'Remarks', type: 'textarea' },
      ],
      initial: { ...pref, frequentFlyer: '' },
    },
    visa: {
      title: 'Add Visa / Travel Authorisation',
      fields: [
        { key: 'country', label: 'Country', required: true },
        { key: 'visaType', label: 'Visa type', required: true, placeholder: 'B1/B2 Business' },
        { key: 'number', label: 'Visa number', required: true, upper: true },
        { key: 'issueDate', label: 'Date of issue', type: 'date', required: true },
        { key: 'expiryDate', label: 'Date of expiry', type: 'date', required: true },
      ],
      initial: {},
      method: 'POST',
      path: `/employees/${id}/visas`,
      submitLabel: 'Add Visa',
    },
  }

  async function giveConsent() {
    try {
      await api(`/employees/${id}/consent`, { method: 'POST' })
      mutate()
      notify({ tone: 'success', message: 'Consent recorded' })
    } catch (err) {
      notify({ tone: 'danger', message: err.message })
    }
  }

  async function verify(field) {
    try {
      await api(`/employees/${id}/verify`, { method: 'POST', body: { field } })
      mutate()
      notify({ tone: 'success', message: 'Marked as verified' })
    } catch (err) {
      notify({ tone: 'danger', message: err.message })
    }
  }

  async function deleteVisa() {
    setBusy(true)
    try {
      await api(`/employees/${id}/visas/${removeVisa._id}`, { method: 'DELETE' })
      setRemoveVisa(null)
      mutate()
      notify({ tone: 'success', message: 'Visa removed' })
    } catch (err) {
      notify({ tone: 'danger', message: err.message })
    } finally {
      setBusy(false)
    }
  }

  const v = p?.validity
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Traveller Information & Documents"
        sub={
          <span className="flex items-center gap-1.5">
            <Lock className="size-3.5" aria-hidden />
            Sensitive information · Role restricted access
          </span>
        }
        actions={
          canEdit && (
            <>
              <Button variant="outline" icon={Pencil} onClick={() => setEditing('identity')}>
                Edit Profile
              </Button>
              <Button icon={Upload} onClick={() => setUploading(true)}>
                Upload Document
              </Button>
            </>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <Avatar name={e.name} size="lg" className="size-20 text-xl" />
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-2xl font-bold text-ink">{e.name}</h2>
              <StatusBadge status={e.status} />
            </div>
            <p className="text-sm text-muted">
              {e.designation} · {e.businessUnit?.name || e.department?.name}
            </p>
            <p className="text-xs text-muted">
              Last updated {fmtDateTime(t.updatedAt)}
              {t.updatedBy ? ` by ${t.updatedBy}` : ''}
            </p>
          </div>
        </Card>
        <Card className="flex flex-col gap-3 p-4">
          <dl className="grid grid-cols-2 gap-3">
            <KeyValue label="Employee ID" value={e.employeeCode} />
            <KeyValue label="Department" value={e.department?.name} />
            <KeyValue label="Branch" value={e.branch?.name} />
            <KeyValue label="Cost Centre" value={e.costCentre?.code} />
          </dl>
          <Link to={`/employees/${id}`}>
            <Button variant="outline" size="sm" className="w-full">
              View Employee Profile
            </Button>
          </Link>
        </Card>
      </div>

      <Card className="flex flex-col gap-5 p-5 md:flex-row md:items-center">
        <Ring value={r.percent} size={110} stroke={11} tone={`var(--color-${readinessTone(r.percent)})`}>
          <div className="flex flex-col">
            <span className="text-2xl font-bold text-ink">{r.percent}%</span>
            <span className="text-xs text-muted">Complete</span>
          </div>
        </Ring>
        <div className="flex flex-1 flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink">Traveller Profile Completion</h3>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {r.checks.map((c) => (
              <li key={c.key} className="flex items-center gap-2 text-sm">
                {c.done ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <AlertTriangle className={c.optional ? 'size-4 text-muted' : 'size-4 text-warning'} aria-hidden />}
                <span className={c.done ? 'text-ink' : 'text-muted'}>{c.label}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className={`flex max-w-xs flex-col gap-1 rounded-xl border p-4 ${r.complete ? 'border-success/30 bg-success/5' : 'border-warning/30 bg-warning/5'}`}>
          <p className="text-sm font-semibold text-ink">{r.complete ? 'Profile Ready for Travel' : 'Profile Incomplete'}</p>
          <p className="text-xs text-muted">{r.complete ? 'All mandatory information is complete and up to date.' : 'Complete the missing mandatory items before booking travel.'}</p>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr_280px]">
        <Card>
          <CardHeader
            title="Identity Information"
            action={
              canEdit && (
                <Button variant="ghost" size="sm" icon={Pencil} onClick={() => setEditing('personal')}>
                  Edit
                </Button>
              )
            }
          />
          <dl className="flex flex-col gap-3 p-4">
            <KeyValue label="Legal Name (as per ID)" value={t.legalName} />
            <KeyValue label="Date of Birth" value={e.dateOfBirth} />
            <KeyValue label="Nationality" value={e.nationality} />
            <KeyValue label="Gender" value={GENDERS[e.gender]} />
            <KeyValue label="Preferred Language" value={e.preferredLanguage} />
            <KeyValue label="Residential Address" value={e.address} />
            <KeyValue label="PAN" value={e.identity?.pan} />
            <KeyValue label="Aadhaar" value={e.identity?.aadhaar} />
          </dl>
          {t.nameVerifiedAt ? (
            <p className="mx-4 mb-4 flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-xs text-success">
              <ShieldCheck className="size-4" aria-hidden />
              Name verified on {fmtDate(t.nameVerifiedAt)}
            </p>
          ) : (
            isAdmin &&
            t.legalName && (
              <div className="px-4 pb-4">
                <Button variant="outline" size="sm" onClick={() => verify('legalName')}>
                  Mark legal name verified
                </Button>
              </div>
            )
          )}
        </Card>
        <Card>
          <CardHeader title="Passport Details" />
          {p ? (
            <dl className="flex flex-col gap-3 p-4">
              <KeyValue label="Passport Number" value={p.number} />
              <KeyValue label="Issuing Country" value={p.issuingCountry} />
              <KeyValue label="Date of Issue" value={fmtDate(p.issueDate)} />
              <KeyValue label="Date of Expiry" value={fmtDate(p.expiryDate)} />
              <KeyValue label="Passport Validity" value={v ? (v.expired ? 'Expired' : v.years >= 1 ? `${v.years} years left` : `${v.days} days left`) : ''} />
              <KeyValue label="Place of Issue" value={p.placeOfIssue} />
              <div className="flex items-center gap-2">
                {p.verified ? (
                  <Badge tone="success">Verified</Badge>
                ) : (
                  isAdmin && (
                    <Button variant="outline" size="sm" onClick={() => verify('passport')}>
                      Mark verified
                    </Button>
                  )
                )}
              </div>
            </dl>
          ) : (
            <p className="p-4 text-sm text-muted">No passport details added yet.</p>
          )}
        </Card>
        <Card className={`flex flex-col gap-2 p-4 ${v?.warning ? 'border-warning/40 bg-warning/5' : ''}`}>
          <AlertTriangle className="size-5 text-warning" aria-hidden />
          <p className="text-sm text-ink">Please ensure your passport is valid for at least 6 months beyond your travel dates.</p>
          {v?.warning && <p className="text-xs font-semibold text-warning">{v.expired ? 'This passport has expired.' : `Only ${v.days} days of validity remain.`}</p>}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Visa & Travel Authorisation"
          action={
            canEdit && (
              <Button variant="ghost" size="sm" icon={Plus} onClick={() => setEditing('visa')}>
                Add Visa / Authorisation
              </Button>
            )
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-y border-line bg-surface/70 text-xs font-semibold text-muted">
                {['Country', 'Visa Type', 'Visa Number', 'Date of Issue', 'Date of Expiry', 'Status', ''].map((h) => (
                  <th key={h} scope="col" className="px-4 py-2.5">
                    {h || <span className="sr-only">Actions</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(t.visas || []).length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-muted">
                    No visas recorded
                  </td>
                </tr>
              )}
              {(t.visas || []).map((visa) => (
                <tr key={visa._id} className="border-b border-line last:border-0">
                  <td className="px-4 py-2.5 text-ink">{visa.country}</td>
                  <td className="px-4 py-2.5">{visa.visaType}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{visa.number}</td>
                  <td className="px-4 py-2.5">{fmtDate(visa.issueDate)}</td>
                  <td className="px-4 py-2.5">{fmtDate(visa.expiryDate)}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone={visa.valid ? 'success' : 'danger'}>{visa.valid ? 'Valid' : 'Expired'}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {canEdit && (
                      <Button variant="ghost" size="sm" aria-label={`Remove ${visa.country} visa`} onClick={() => setRemoveVisa(visa)}>
                        <Trash2 className="size-4 text-danger" aria-hidden />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <DocumentsPanel entityType="employee" entity={id} title="Secure Document Vault" />

      <Card>
        <CardHeader
          title="Traveller Preferences"
          action={
            canEdit && (
              <Button variant="ghost" size="sm" icon={Pencil} onClick={() => setEditing('preferences')}>
                Edit
              </Button>
            )
          }
        />
        <dl className="grid gap-4 p-4 sm:grid-cols-3 lg:grid-cols-5">
          <KeyValue label="Seat Preference" value={pref.seat} />
          <KeyValue label="Meal Preference" value={pref.meal} />
          <KeyValue label="Frequent Flyer" value={t.frequentFlyerMasked} />
          <KeyValue label="Hotel Preference" value={pref.hotel} />
          <KeyValue label="Loyalty Programme" value={pref.loyalty} />
          <KeyValue label="Dietary Restrictions" value={pref.dietary} />
          <KeyValue label="Special Assistance" value={pref.specialAssistance} />
          <KeyValue label="Contact Channel" value={pref.contactChannel} />
          <KeyValue label="Remarks" value={pref.remarks} className="sm:col-span-2" />
        </dl>
        <p className="mx-4 mb-4 rounded-lg bg-primary-soft px-3 py-2 text-xs text-primary">Preferences will be applied to eligible bookings. These can be updated anytime.</p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Emergency / Travel Contact" />
          <dl className="grid gap-3 p-4 sm:grid-cols-2">
            <KeyValue label="Contact Name" value={e.emergencyContact?.nameMasked} />
            <KeyValue label="Relationship" value={e.emergencyContact?.relationship} />
            <KeyValue label="Mobile Number" value={e.emergencyContact?.phone} />
            <KeyValue label="Alternate Number" value={e.emergencyContact?.alternatePhone} />
            <KeyValue label="Email" value={e.emergencyContact?.email} />
            <KeyValue label="Address" value={e.emergencyContact?.address} />
          </dl>
        </Card>
        <Card>
          <CardHeader title="Document Access & Permissions" />
          <div className="flex flex-col gap-3 p-4 text-sm">
            <p className="text-muted">Documents are visible to the employee and to Corporate Admin, Travel Manager and Company Owner roles only.</p>
            <div className="flex flex-wrap gap-2">
              {['Corporate Admin', 'Travel Manager', 'Company Owner'].map((role) => (
                <Badge key={role}>{role}</Badge>
              ))}
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
              <span className="text-muted">Employee Consent</span>
              {t.consentAt ? (
                <Badge tone="success">Consented on {fmtDate(t.consentAt)}</Badge>
              ) : String(user?.employee) === String(e._id) ? (
                <Button size="sm" onClick={giveConsent}>
                  Give consent
                </Button>
              ) : (
                <Badge tone="warning">Not yet given</Badge>
              )}
            </div>
            <p className="text-xs text-muted">Data retention: documents are retained as per company policy.</p>
          </div>
        </Card>
      </div>

      <ActivityPanel path={`/employees/${id}/activity?limit=5`} title="Recent Document Activity" />

      {editing && (
        <SectionForm
          path={`/employees/${id}/${editing}`}
          {...forms[editing]}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            mutate()
            notify({ tone: 'success', message: 'Traveller profile updated' })
          }}
        />
      )}
      <UploadModal
        open={uploading}
        onClose={() => setUploading(false)}
        entityType="employee"
        entity={id}
        defaultType="Passport"
        onDone={() => {
          setUploading(false)
          mutate()
        }}
      />
      <Modal
        open={Boolean(removeVisa)}
        onClose={() => setRemoveVisa(null)}
        title="Remove visa?"
        footer={
          <>
            <Button variant="outline" onClick={() => setRemoveVisa(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={deleteVisa}>
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">The {removeVisa?.country} visa record will be removed from this traveller profile.</p>
      </Modal>
    </div>
  )
}

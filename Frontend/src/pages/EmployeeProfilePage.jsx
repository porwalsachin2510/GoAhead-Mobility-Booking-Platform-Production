import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import useSWR from 'swr'
import { Briefcase, CalendarDays, KeyRound, Lock, Mail, MapPin, Pencil, Phone, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { ROLE_LABELS, fmtDate, fmtDateTime } from '../lib/format'
import { APPROVAL_SCOPES, EMPLOYMENT_TYPES, GENDERS, GRADES, PROBATION, WORK_TYPES, readinessTone, refId, toDateInput } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Avatar, Badge, Button, Card, CardHeader, KeyValue, Modal, Ring, StatusBadge, Tabs, Textarea } from '../components/ui'
import { ActivityPanel, ChangeRequestsPanel, Loading, PageHeader, useOptions } from '../components/panels'
import { SectionForm } from '../components/SectionForm'

function Section({ title, onEdit, children, className }) {
  return (
    <Card className={className}>
      <CardHeader
        title={title}
        action={
          onEdit && (
            <Button variant="ghost" size="sm" icon={Pencil} onClick={onEdit}>
              Edit
            </Button>
          )
        }
      />
      <dl className="grid gap-4 p-4 sm:grid-cols-2">{children}</dl>
    </Card>
  )
}

const money = (n) => (n ? `₹${Number(n).toLocaleString('en-IN')}` : '–')
const yes = (v) => (v ? 'Yes' : 'No')

export default function EmployeeProfilePage() {
  const { id } = useParams()
  const { isAdmin, notify, user } = useAuth()
  const opts = useOptions()
  const { data: e, mutate, error } = useSWR(`/employees/${id}`)
  const [tab, setTab] = useState('overview')
  const [editing, setEditing] = useState(null)
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(false)

  if (error) return <p className="text-sm text-danger">{error.message}</p>
  if (!e) return <Loading />
  const isSelf = String(user?.employee) === String(e._id)
  const canEdit = isAdmin || isSelf
  const r = e.readiness || { percent: 0, checks: [] }

  const deptOpts = opts.departments.map((d) => [d._id, d.name])
  const empOpts = opts.employees.filter((x) => x._id !== e._id).map((x) => [x._id, `${x.firstName} ${x.lastName}`])

  const forms = {
    personal: {
      title: 'Edit Personal & Contact Details',
      fields: [
        { key: 'firstName', label: 'First name', required: true },
        { key: 'lastName', label: 'Last name', required: true },
        { key: 'preferredName', label: 'Preferred name' },
        { key: 'gender', label: 'Gender', type: 'select', options: GENDERS },
        { key: 'dateOfBirth', label: 'Date of birth', type: 'date', skipEmpty: true, hint: e.hasDateOfBirth ? 'Leave blank to keep the saved date' : '' },
        { key: 'nationality', label: 'Nationality' },
        { key: 'personalEmail', label: 'Personal email', type: 'email', skipEmpty: true, hint: 'Leave blank to keep the saved value' },
        { key: 'phone', label: 'Work phone', skipEmpty: true, hint: 'Digits only; leave blank to keep' },
        { key: 'alternatePhone', label: 'Alternate phone', skipEmpty: true },
        { key: 'preferredLanguage', label: 'Preferred language' },
        { key: 'address', label: 'Residential address', type: 'textarea' },
      ],
      initial: { firstName: e.firstName, lastName: e.lastName, preferredName: e.preferredName, gender: e.gender, nationality: e.nationality, preferredLanguage: e.preferredLanguage, address: e.address },
    },
    employment: {
      title: 'Edit Employment Details',
      fields: [
        { key: 'designation', label: 'Job title' },
        { key: 'grade', label: 'Grade', type: 'select', options: GRADES },
        { key: 'employmentType', label: 'Employment type', type: 'select', options: EMPLOYMENT_TYPES },
        { key: 'workType', label: 'Work type', type: 'select', options: WORK_TYPES },
        { key: 'workLocation', label: 'Work location' },
        { key: 'probationStatus', label: 'Probation', type: 'select', options: PROBATION },
        { key: 'joinedAt', label: 'Date of joining', type: 'date' },
        { key: 'confirmationDate', label: 'Confirmation date', type: 'date' },
        { key: 'exitDate', label: 'Exit date', type: 'date' },
      ],
      initial: { ...e, joinedAt: toDateInput(e.joinedAt), confirmationDate: toDateInput(e.confirmationDate), exitDate: toDateInput(e.exitDate) },
    },
    organisation: {
      title: 'Edit Organisation Assignment',
      fields: [
        { key: 'department', label: 'Department', type: 'select', options: deptOpts },
        { key: 'branch', label: 'Branch', type: 'select', options: opts.branches.map((b) => [b._id, b.name]) },
        { key: 'businessUnit', label: 'Business unit', type: 'select', options: opts.businessUnits.map((b) => [b._id, b.name]) },
        { key: 'costCentre', label: 'Cost centre', type: 'select', options: opts.costCentres.map((c) => [c._id, `${c.code} – ${c.name}`]) },
        { key: 'project', label: 'Primary project', type: 'select', options: (opts.projects || []).map((p) => [p._id, `${p.code} – ${p.name}`]) },
        { key: 'manager', label: 'Reporting manager', type: 'select', options: empOpts },
        { key: 'approver', label: 'Approver', type: 'select', options: empOpts },
        { key: 'backupApprover', label: 'Backup approver', type: 'select', options: empOpts },
      ],
      initial: Object.fromEntries(['department', 'branch', 'businessUnit', 'costCentre', 'project', 'manager', 'approver', 'backupApprover'].map((k) => [k, refId(e[k])])),
    },
    emergency: {
      title: 'Edit Emergency Contact',
      fields: [
        { key: 'name', label: 'Contact name' },
        { key: 'relationship', label: 'Relationship' },
        { key: 'phone', label: 'Contact number', skipEmpty: true, hint: 'Leave blank to keep the saved number' },
        { key: 'alternatePhone', label: 'Alternate number', skipEmpty: true },
        { key: 'email', label: 'Email', type: 'email' },
        { key: 'bloodGroup', label: 'Blood group' },
        { key: 'address', label: 'Address', type: 'textarea' },
        { key: 'medicalInfo', label: 'Medical information', type: 'textarea' },
      ],
      initial: { ...e.emergencyContact, phone: '', alternatePhone: '' },
    },
  }

  async function saveNote() {
    try {
      await api(`/employees/${id}/notes`, { method: 'POST', body: { text: note } })
      setNote('')
      mutate()
      notify({ tone: 'success', message: 'Note saved' })
    } catch (err) {
      notify({ tone: 'danger', message: err.message })
    }
  }

  async function runAction() {
    setBusy(true)
    try {
      if (confirm === 'reset') {
        const res = await api(`/employees/${id}/reset-password`, { method: 'POST' })
        if (res.devResetUrl) {
          const link = `${window.location.origin}${res.devResetUrl}`
          await navigator.clipboard?.writeText(link).catch(() => {})
          window.prompt('Email is not configured. Share this one-time reset link (valid 30 minutes) with the employee:', link)
        }
        notify({ tone: 'success', message: res.emailSent ? 'Password reset email sent' : 'Reset link created (email not delivered)' })
      } else {
        await api(`/employees/${id}/status`, { method: 'POST', body: { action: confirm } })
        notify({ tone: 'success', message: 'Account status updated' })
      }
      setConfirm(null)
      mutate()
    } catch (err) {
      notify({ tone: 'danger', message: err.message })
    } finally {
      setBusy(false)
    }
  }

  const tabs = [
    { value: 'overview', label: 'Overview' },
    { value: 'personal', label: 'Personal Details' },
    { value: 'employment', label: 'Employment' },
    { value: 'organisation', label: 'Organisation' },
    { value: 'access', label: 'Access & Security' },
    { value: 'activity', label: 'Activity' },
  ]
  const show = (k) => tab === 'overview' || tab === k

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Employee Profile & Details Management"
        sub="View and manage employee information, organisation assignment, access and traveller profile."
        actions={
          <>
            <Link to={`/employees/${id}/traveller`}>
              <Button variant="outline">Traveller Profile</Button>
            </Link>
            {isAdmin && (
              <Link to={`/employees/${id}/access`}>
                <Button icon={KeyRound}>Roles & Access</Button>
              </Link>
            )}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <Avatar name={e.name} size="lg" className="size-20 text-xl" />
              <div className="flex flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-2xl font-bold text-ink">{e.name}</h2>
                  <StatusBadge status={e.status} />
                </div>
                <p className="text-sm text-muted">{e.designation || e.roleName}</p>
                <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink">
                  <span className="flex items-center gap-1.5">
                    <Mail className="size-4 text-primary" aria-hidden />
                    {e.email}
                  </span>
                  {e.phone && (
                    <span className="flex items-center gap-1.5">
                      <Phone className="size-4 text-primary" aria-hidden />
                      {e.phoneCountryCode} {e.phone}
                    </span>
                  )}
                  <span className="flex items-center gap-1.5">
                    <MapPin className="size-4 text-primary" aria-hidden />
                    {e.workLocation || e.branch?.name || '–'}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Briefcase className="size-4 text-primary" aria-hidden />
                    {e.employeeCode}
                  </span>
                </div>
              </div>
            </div>
            <Tabs tabs={tabs} value={tab} onChange={setTab} />
          </Card>

          {show('personal') && (
            <Section title="Personal & Contact Details" onEdit={canEdit ? () => setEditing('personal') : null}>
              <KeyValue label="Full Name" value={e.name} />
              <KeyValue label="Preferred Name" value={e.preferredName} />
              <KeyValue label="Gender" value={GENDERS[e.gender]} />
              <KeyValue label="Date of Birth" value={e.dateOfBirth} />
              <KeyValue label="Nationality" value={e.nationality} />
              <KeyValue label="Work Email" value={`${e.email}${e.workEmailVerified ? ' (Verified)' : ''}`} />
              <KeyValue label="Work Phone" value={e.phone ? `${e.phoneCountryCode} ${e.phone}` : ''} />
              <KeyValue label="Alternate Phone" value={e.alternatePhone} />
              <KeyValue label="Personal Email" value={e.personalEmail} />
              <KeyValue label="Preferred Language" value={e.preferredLanguage} />
              <KeyValue label="Residential Address" value={e.address} className="sm:col-span-2" />
            </Section>
          )}

          {show('employment') && (
            <Section title="Employment Details" onEdit={isAdmin ? () => setEditing('employment') : null}>
              <KeyValue label="Employee ID" value={e.employeeCode} />
              <KeyValue label="Job Title" value={e.designation} />
              <KeyValue label="Grade" value={GRADES[e.grade]} />
              <KeyValue label="Employment Type" value={EMPLOYMENT_TYPES[e.employmentType]} />
              <KeyValue label="Employment Status" value={e.status} />
              <KeyValue label="Probation Period" value={PROBATION[e.probationStatus]} />
              <KeyValue label="Date of Joining" value={fmtDate(e.joinedAt)} />
              <KeyValue label="Confirmation Date" value={fmtDate(e.confirmationDate)} />
              <KeyValue label="Work Location" value={e.workLocation} />
              <KeyValue label="Work Type" value={WORK_TYPES[e.workType]} />
              <KeyValue label="Exit Date" value={fmtDate(e.exitDate)} />
            </Section>
          )}

          {show('organisation') && (
            <Section title="Organisation Assignment" onEdit={isAdmin ? () => setEditing('organisation') : null}>
              <KeyValue label="Department" value={e.department?.name} />
              <KeyValue label="Business Unit" value={e.businessUnit?.name} />
              <KeyValue label="Branch" value={e.branch?.name} />
              <KeyValue label="Reporting Manager" value={e.manager ? `${e.manager.name} (${e.manager.email})` : ''} />
              <KeyValue label="Cost Centre" value={e.costCentre ? `${e.costCentre.code} – ${e.costCentre.name}` : ''} />
              <KeyValue label="Approver" value={e.approver?.name} />
              <KeyValue label="Project" value={e.project ? `${e.project.code} – ${e.project.name}` : ''} />
              <KeyValue label="Backup Approver" value={e.backupApprover?.name} />
            </Section>
          )}

          {show('access') && (
            <>
              <Card>
                <CardHeader
                  title="Role & Permissions"
                  action={
                    isAdmin && (
                      <Link to={`/employees/${id}/access`}>
                        <Button variant="ghost" size="sm" icon={Pencil}>
                          Edit
                        </Button>
                      </Link>
                    )
                  }
                />
                <div className="grid gap-4 p-4 md:grid-cols-3">
                  <dl className="flex flex-col gap-3">
                    <KeyValue label="Assigned Role" value={e.roleName || ROLE_LABELS[e.role]} />
                    <KeyValue label="User Type" value="Corporate User" />
                    <KeyValue label="Booking Scope" value={e.bookingScope?.replace(/_/g, ' ')} />
                  </dl>
                  <dl className="flex flex-col gap-2 rounded-lg border border-line p-3">
                    <p className="text-xs font-semibold text-muted">Booking Permissions</p>
                    <KeyValue label="Book for self" value={yes(e.permissions?.bookSelf)} />
                    <KeyValue label="Book for others" value={yes(e.permissions?.bookOthers)} />
                    <KeyValue label="Cab requests" value={yes(e.permissions?.cabRequests)} />
                    <KeyValue label="Policy override" value={yes(e.permissions?.policyOverride)} />
                    <KeyValue label="Amend / cancel" value={yes(e.permissions?.amendCancel)} />
                  </dl>
                  <dl className="flex flex-col gap-2 rounded-lg border border-line p-3">
                    <p className="text-xs font-semibold text-muted">Approval Authority</p>
                    <KeyValue label="Can approve" value={yes(e.permissions?.canApprove)} />
                    <KeyValue label="Approval limit (per trip)" value={money(e.approvalLimit)} />
                    <KeyValue label="Daily approval limit" value={money(e.dailyApprovalLimit)} />
                    <KeyValue label="Approval scope" value={APPROVAL_SCOPES[e.approvalScope]} />
                    <KeyValue label="Delegation" value={e.delegationEnabled ? 'Enabled' : 'Disabled'} />
                  </dl>
                </div>
              </Card>

              <Card>
                <CardHeader title="Account & Security" />
                <div className="grid gap-4 p-4 md:grid-cols-[1fr_1fr_220px]">
                  <dl className="flex flex-col gap-3">
                    <KeyValue label="Invitation Email" value={e.invitation?.email || e.email} />
                    <KeyValue label="Invitation Date" value={fmtDateTime(e.invitation?.createdAt)} />
                    <KeyValue label="Account Activated" value={fmtDateTime(e.account?.createdAt)} />
                    <KeyValue label="Account Status" value={e.account?.exists ? e.account.status : 'No login account'} />
                  </dl>
                  <dl className="flex flex-col gap-3">
                    <KeyValue label="Last Login" value={fmtDateTime(e.account?.lastLoginAt)} />
                    <KeyValue label="Last Password Change" value={fmtDateTime(e.account?.passwordChangedAt)} />
                    <KeyValue label="Multi-Factor Authentication" value={e.account?.mfaEnabled ? 'Enabled' : 'Disabled'} />
                  </dl>
                  {isAdmin && (
                    <div className="flex flex-col gap-2">
                      <Button variant="outline" size="sm" disabled={!e.account?.exists} onClick={() => setConfirm('reset')}>
                        Reset Password
                      </Button>
                      {e.status === 'suspended' || e.status === 'inactive' ? (
                        <Button variant="outline" size="sm" onClick={() => setConfirm('reactivate')}>
                          Reactivate Account
                        </Button>
                      ) : (
                        <>
                          <Button variant="outline" size="sm" onClick={() => setConfirm('suspend')}>
                            Suspend Account
                          </Button>
                          <Button variant="danger" size="sm" onClick={() => setConfirm('deactivate')}>
                            Deactivate Account
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            </>
          )}

          {(tab === 'overview' || tab === 'personal') && (
            <Section title="Emergency Contact Details" onEdit={canEdit ? () => setEditing('emergency') : null}>
              <KeyValue label="Emergency Contact Name" value={e.emergencyContact?.nameMasked} />
              <KeyValue label="Relationship" value={e.emergencyContact?.relationship} />
              <KeyValue label="Contact Number" value={e.emergencyContact?.phone} />
              <KeyValue label="Alternate Contact Number" value={e.emergencyContact?.alternatePhone} />
              <KeyValue label="Blood Group" value={e.emergencyContact?.bloodGroup} />
              <KeyValue label="Medical Information" value={e.emergencyContact?.medicalInfo} />
            </Section>
          )}

          {(tab === 'overview' || tab === 'activity') && <ActivityPanel path={`/employees/${id}/activity?limit=${tab === 'activity' ? 25 : 5}`} title="Recent Changes / Audit History" />}
          {isAdmin && (tab === 'overview' || tab === 'access') && <ChangeRequestsPanel entityType="employee" entity={id} title="Pending Access Changes" onDecided={mutate} />}
        </div>

        <aside className="flex flex-col gap-6">
          <Card className="flex flex-col gap-3 p-4">
            <h3 className="text-sm font-semibold text-ink">Profile Summary</h3>
            <dl className="flex flex-col gap-2.5">
              <KeyValue label="Employee ID" value={e.employeeCode} />
              <KeyValue label="Role" value={e.roleName} />
              <KeyValue label="Department" value={e.department?.name} />
              <KeyValue label="Cost Centre" value={e.costCentre?.code} />
              <KeyValue label="Manager" value={e.manager?.name} />
            </dl>
            <div className="flex items-center gap-3 border-t border-line pt-3">
              <Ring value={r.percent} size={72} stroke={8} tone={`var(--color-${readinessTone(r.percent)})`}>
                <span className="text-sm font-bold text-ink">{r.percent}%</span>
              </Ring>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted">Traveller Profile</span>
                <Badge tone={r.complete ? 'success' : 'warning'}>{r.complete ? 'Ready for travel' : 'Incomplete'}</Badge>
              </div>
            </div>
            <Link to={`/employees/${id}/traveller`}>
              <Button variant="outline" size="sm" className="w-full">
                View Traveller Profile
              </Button>
            </Link>
          </Card>

          <Card className="flex flex-col gap-3 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <CalendarDays className="size-4 text-primary" aria-hidden />
              Key Dates
            </h3>
            <dl className="flex flex-col gap-2.5">
              <KeyValue label="Date of Joining" value={fmtDate(e.joinedAt)} />
              <KeyValue label="Invitation Date" value={fmtDate(e.invitation?.createdAt)} />
              <KeyValue label="Account Activated" value={fmtDate(e.account?.createdAt)} />
              <KeyValue label="Last Login" value={fmtDateTime(e.account?.lastLoginAt)} />
            </dl>
          </Card>

          {isAdmin && (
            <Card className="flex flex-col gap-3 p-4">
              <h3 className="text-sm font-semibold text-ink">Notes</h3>
              <Textarea rows={3} aria-label="Add a note" placeholder="Add a note..." value={note} onChange={(ev) => setNote(ev.target.value)} />
              <Button size="sm" disabled={!note.trim()} onClick={saveNote}>
                Save Note
              </Button>
              <ul className="flex flex-col gap-2">
                {(e.notes || []).map((n) => (
                  <li key={n._id || n.createdAt} className="rounded-lg bg-surface p-2.5 text-xs">
                    <p className="text-ink">{n.text}</p>
                    <p className="mt-1 text-muted">
                      {n.authorName} · {fmtDateTime(n.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="flex items-start gap-2 text-xs text-muted">
                <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Only authorised administrators can view and edit this information.
              </p>
            </Card>
          )}

          <Card className="flex items-start gap-2 p-4 text-xs text-muted">
            <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
            Sensitive information is masked and encrypted. Access is restricted by role and permission.
          </Card>
        </aside>
      </div>

      {editing && (
        <SectionForm
          {...forms[editing]}
          path={`/employees/${id}/${editing}`}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            mutate()
            notify({ tone: 'success', message: 'Changes saved' })
          }}
        />
      )}

      <Modal
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={{ reset: 'Send password reset?', suspend: 'Suspend account?', deactivate: 'Deactivate account?', reactivate: 'Reactivate account?' }[confirm] || ''}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button variant={confirm === 'deactivate' ? 'danger' : 'primary'} loading={busy} onClick={runAction}>
              Confirm
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          {confirm === 'reset'
            ? `A secure reset link will be emailed to ${e.email}.`
            : confirm === 'deactivate'
              ? 'The employee will lose access. Historical bookings and financial records are retained.'
              : confirm === 'suspend'
                ? 'The employee will be blocked from signing in until reactivated.'
                : 'The employee will be able to sign in again.'}
        </p>
      </Modal>
    </div>
  )
}

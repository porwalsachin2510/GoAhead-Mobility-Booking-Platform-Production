import { useState } from 'react'
import useSWR from 'swr'
import { AlertTriangle, CheckCircle2, Clock, Copy, Download, Mail, RotateCcw, Send, Upload, XCircle } from 'lucide-react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, qs } from '../lib/api'
import { fmtDate, fmtDateTime, fmtShort, ROLE_LABELS } from '../lib/format'
import { downloadCsv } from '../lib/corporate'
import { useAuth } from '../context/AuthContext'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Field, Input, Modal, Pagination, Select, StatCard, StatusBadge, Table, Tabs, Textarea } from '../components/ui'
import { PageHeader, useOptions } from '../components/panels'

const EMPTY_FILTERS = { search: '', status: '', department: '', role: '', branch: '', from: '', to: '' }
const EMPTY_INVITE = { fullName: '', email: '', department: '', role: 'employee', branch: '', costCentre: '', manager: '', message: '', expiryDays: 7 }
const INVITABLE = Object.entries(ROLE_LABELS).filter(([k]) => k !== 'company_owner')
const DELIVERY_TONE = { delivered: 'success', sent: 'info', opened: 'success', failed: 'danger', bounced: 'danger', queued: 'neutral' }

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return []
  const split = (l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()).slice(0, -1)
  const head = split(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z]/g, ''))
  const map = { fullname: 'fullName', name: 'fullName', email: 'email', corporateemail: 'email', department: 'department', role: 'role' }
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [map[head[i]] || head[i], v])))
}

function InviteForm({ opts, onSent }) {
  const { notify } = useAuth()
  const [form, setForm] = useState(EMPTY_INVITE)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState('')
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) })
  const expiry = new Date(Date.now() + Number(form.expiryDays) * 86400000)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ''))
      const res = await api('/invitations', { method: 'POST', body })
      notify({ tone: 'success', message: res.emailSent ? `Invitation sent to ${res.email}` : `Invitation created for ${res.email} (email not delivered)` })
      setLink(res.devActivationUrl ? `${window.location.origin}${res.devActivationUrl}` : '')
      setForm(EMPTY_INVITE)
      onSent()
    } catch (err) {
      setErrors(err.fields || { _: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Send New Invitation" icon={Send} />
      <form onSubmit={submit} className="flex flex-col gap-3 px-5 pb-5" noValidate>
        {errors._ && <Alert tone="danger">{errors._}</Alert>}
        <Field label="Employee Full Name" required error={errors.fullName}>
          <Input {...bind('fullName')} placeholder="Enter full name" required />
        </Field>
        <Field label="Corporate Email" required error={errors.email}>
          <Input type="email" {...bind('email')} placeholder="name@company.com" required />
        </Field>
        <Field label="Department" error={errors.department}>
          <Select {...bind('department')}>
            <option value="">Select department</option>
            {opts.departments.map((d) => (
              <option key={d._id} value={d._id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Role" required error={errors.role}>
          <Select {...bind('role')}>
            {INVITABLE.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Branch" error={errors.branch}>
          <Select {...bind('branch')}>
            <option value="">Select branch</option>
            {opts.branches.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Cost Centre" error={errors.costCentre}>
          <Select {...bind('costCentre')}>
            <option value="">Select cost centre</option>
            {opts.costCentres.map((c) => (
              <option key={c._id} value={c._id}>
                {c.code} – {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reporting Manager" error={errors.manager}>
          <Select {...bind('manager')}>
            <option value="">Select manager</option>
            {opts.employees.map((m) => (
              <option key={m._id} value={m._id}>
                {[m.firstName, m.lastName].filter(Boolean).join(' ')}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Personal Message (optional)" hint={`${form.message.length}/250`} error={errors.message}>
          <Textarea {...bind('message')} maxLength={250} placeholder="Add a personal message to the invitee" />
        </Field>
        <Field label="Invitation Expiry" required hint={`One-time link will expire on ${fmtDate(expiry)}`}>
          <Select {...bind('expiryDays')}>
            {[3, 7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {d} days{d === 7 ? ' (recommended)' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" icon={Send} loading={busy}>
          Send Invitation
        </Button>
        {link && (
          <Alert tone="info" title="Development activation link">
            <span className="break-all">{link}</span>
          </Alert>
        )}
      </form>
    </Card>
  )
}

function BulkImport({ onDone }) {
  const { notify } = useAuth()
  const [file, setFile] = useState('')
  const [rows, setRows] = useState([])
  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function load(f) {
    if (!f) return
    setError('')
    setPreview(null)
    if (!/\.csv$/i.test(f.name) || f.size > 5 * 1024 * 1024) return setError('Only CSV files up to 5MB are supported.')
    const parsed = parseCsv(await f.text())
    if (!parsed.length) return setError('The file has no data rows. Use the template headers: Full Name, Email, Department, Role.')
    setFile(f.name)
    setRows(parsed)
    try {
      setPreview(await api('/invitations/bulk/preview', { method: 'POST', body: { rows: parsed } }))
    } catch (e) {
      setError(e.message)
    }
  }

  async function importRows() {
    setBusy(true)
    try {
      const res = await api('/invitations/bulk', { method: 'POST', body: { rows } })
      notify({ tone: 'success', message: `Sent ${res.sent} invitations${res.failed.length ? `, ${res.failed.length} failed` : ''}` })
      setPreview(null)
      setRows([])
      setFile('')
      onDone()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  function template() {
    const blob = new Blob(['Full Name,Email,Department,Role\nArjun Patel,arjun.patel@company.com,Finance,employee\n'], { type: 'text/csv' })
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'invitation-template.csv' })
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <Card id="bulk-import">
      <CardHeader title="Bulk Import CSV" sub="Upload a CSV file to invite multiple employees." icon={Upload} action={<Button variant="ghost" size="sm" icon={Download} onClick={template}>Download Template</Button>} />
      <div className="grid gap-4 px-5 pb-5 lg:grid-cols-[16rem_1fr]">
        <label
          className="flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line bg-surface/60 p-4 text-center text-sm text-muted hover:border-primary"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            load(e.dataTransfer.files[0])
          }}
        >
          <Upload className="size-6 text-primary" aria-hidden />
          <span>Drag and drop your CSV here, or browse</span>
          <span className="text-xs">Only CSV files up to 5MB</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => load(e.target.files[0])} />
        </label>
        <div className="flex min-w-0 flex-col gap-3">
          {error && <Alert tone="danger">{error}</Alert>}
          {!preview && !error && <p className="text-sm text-muted">Columns: Full Name, Email, Department, Role. Duplicates and invalid rows are skipped automatically.</p>}
          {preview && (
            <>
              <p className="text-sm font-medium text-ink">Import summary ({file})</p>
              <div className="flex flex-wrap gap-6 text-sm">
                <span>
                  Total rows <b className="block text-xl">{preview.total}</b>
                </span>
                <span className="text-success">
                  Valid <b className="block text-xl">{preview.valid}</b>
                </span>
                <span className="text-warning">
                  Duplicates <b className="block text-xl">{preview.duplicates}</b>
                </span>
                <span className="text-danger">
                  Invalid <b className="block text-xl">{preview.invalid}</b>
                </span>
              </div>
              <Table
                rowKey={(r) => r.row}
                rows={preview.rows.slice(0, 10)}
                columns={[
                  { key: 'row', label: 'Row' },
                  { key: 'fullName', label: 'Name' },
                  { key: 'email', label: 'Email' },
                  { key: 'department', label: 'Department' },
                  { key: 'role', label: 'Role', render: (r) => ROLE_LABELS[r.role] || r.role },
                  { key: 'status', label: 'Status', render: (r) => <Badge tone={r.status === 'valid' ? 'success' : r.status === 'duplicate' ? 'warning' : 'danger'}>{r.error || 'Valid'}</Badge> },
                ]}
              />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setPreview(null)}>
                  Cancel
                </Button>
                <Button disabled={!preview.valid} loading={busy} onClick={importRows}>
                  Import {preview.valid} Valid Rows
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </Card>
  )
}

function InvitationDetail({ id, onClose, onChanged }) {
  const { notify } = useAuth()
  const { data, mutate } = useSWR(id ? `/invitations/${id}/detail` : null)
  const [tab, setTab] = useState('overview')
  const [busy, setBusy] = useState('')

  async function act(kind) {
    if (kind === 'revoke' && !window.confirm('Revoke this invitation? The link will stop working immediately.')) return
    setBusy(kind)
    try {
      const res = await api(`/invitations/${id}/${kind}`, { method: 'POST' })
      notify({ tone: 'success', message: kind === 'resend' ? 'Invitation resent with a new link' : 'Invitation revoked' })
      if (res.devActivationUrl) await navigator.clipboard?.writeText(`${window.location.origin}${res.devActivationUrl}`).catch(() => {})
      mutate()
      onChanged()
    } catch (e) {
      notify({ tone: 'danger', message: e.message })
    } finally {
      setBusy('')
    }
  }

  const open = data && ['pending', 'email_verified', 'expired'].includes(data.status)
  return (
    <Modal open={Boolean(id)} onClose={onClose} title="Invitation Details" size="lg">
      {!data ? (
        <p className="py-8 text-center text-sm text-muted">Loading...</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Avatar name={data.name} size="lg" />
            <div className="flex flex-col">
              <span className="font-semibold text-ink">{data.name}</span>
              <span className="text-sm text-muted">{ROLE_LABELS[data.role] || data.role}</span>
            </div>
            <StatusBadge status={data.status} className="ml-auto" />
          </div>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'overview', label: 'Overview' },
              { value: 'delivery', label: 'Delivery Diagnostics' },
              { value: 'audit', label: 'Audit Trail' },
            ]}
          />
          {tab === 'overview' && (
            <>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {[
                  ['Email', data.email],
                  ['Department', data.department?.name],
                  ['Branch', data.branch?.name],
                  ['Cost Centre', data.costCentre ? `${data.costCentre.code} – ${data.costCentre.name}` : null],
                  ['Invited By', data.invitedBy],
                  ['Sent On', fmtDateTime(data.sentOn)],
                  ['Expires On', fmtDateTime(data.expiresAt)],
                  ['Account Status', data.accountStatus],
                ].map(([l, v]) => (
                  <div key={l} className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{l}</dt>
                    <dd className="font-medium text-ink">{v || '–'}</dd>
                  </div>
                ))}
              </dl>
              <ol className="grid grid-cols-4 gap-2" aria-label="Account lifecycle">
                {data.lifecycle.map((s) => (
                  <li key={s.key} className="flex flex-col items-center gap-1 text-center">
                    <span className={`flex size-9 items-center justify-center rounded-full ${s.done ? 'bg-primary text-primary-foreground' : 'bg-surface text-muted'}`}>
                      {s.done ? <CheckCircle2 className="size-4" aria-hidden /> : <Clock className="size-4" aria-hidden />}
                    </span>
                    <span className="text-xs font-medium text-ink">{s.label}</span>
                    <span className="text-xs text-muted">{s.at ? fmtShort(s.at) : '–'}</span>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap gap-2">
                {open && (
                  <Button variant="outline" icon={RotateCcw} loading={busy === 'resend'} onClick={() => act('resend')}>
                    Resend Invitation
                  </Button>
                )}
                {data.status !== 'accepted' && data.status !== 'revoked' && (
                  <Button variant="danger" icon={XCircle} loading={busy === 'revoke'} onClick={() => act('revoke')}>
                    Revoke Invitation
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted">Activation links are one-time and are never displayed after sending. Resending issues a new link and invalidates the old one.</p>
            </>
          )}
          {tab === 'delivery' && (
            <Table
              rowKey={(r) => `${r.event}-${r.at}`}
              rows={data.deliveryEvents}
              empty="No delivery events recorded"
              columns={[
                { key: 'event', label: 'Event' },
                { key: 'status', label: 'Status', render: (r) => <Badge tone={r.status === 'success' ? 'success' : r.status === 'failed' ? 'danger' : 'neutral'}>{r.status}</Badge> },
                { key: 'provider', label: 'Provider' },
                { key: 'reason', label: 'Failure Reason', render: (r) => r.reason || '–' },
                { key: 'at', label: 'Time', render: (r) => fmtDateTime(r.at) },
                { key: 'providerRef', label: 'Provider Ref', render: (r) => r.providerRef || '–' },
              ]}
            />
          )}
          {tab === 'audit' && (
            <Table
              rows={data.audit}
              empty="No audit activity"
              columns={[
                { key: 'createdAt', label: 'Date & Time', render: (r) => fmtDateTime(r.createdAt) },
                { key: 'actorName', label: 'Actor', render: (r) => r.actorName || 'System' },
                { key: 'message', label: 'Action' },
              ]}
            />
          )}
        </div>
      )}
    </Modal>
  )
}

export default function InvitationsPage() {
  const opts = useOptions()
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [days, setDays] = useState(7)
  const [selected, setSelected] = useState(null)
  const query = qs({ ...filters, page, limit: 10 })
  const { data: stats, mutate: reloadStats } = useSWR(`/invitations/admin/stats?days=${days}`)
  const { data, mutate } = useSWR(`/invitations${query}`)
  const reload = () => {
    mutate()
    reloadStats()
  }
  const setFilter = (k) => (e) => {
    setFilters({ ...filters, [k]: e.target.value })
    setPage(1)
  }
  const pct = stats?.percent || {}

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Employee Invitations & Account Lifecycle"
        sub="Invite new employees, track invitations, manage account lifecycle and ensure secure access."
        actions={
          <>
            <Button variant="outline" icon={Upload} onClick={() => document.getElementById('bulk-import')?.scrollIntoView({ behavior: 'smooth' })}>
              Bulk Import CSV
            </Button>
            <Button variant="outline" icon={Download} onClick={() => downloadCsv(`/invitations/export${qs(filters)}`, 'invitations.csv')}>
              Export
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard icon={Mail} label="Total Invitations" value={stats?.total ?? '–'} sub="All time" />
        <StatCard icon={Clock} tone="warning" label="Pending" value={stats?.pending ?? '–'} sub={`${pct.pending ?? 0}% of total`} />
        <StatCard icon={CheckCircle2} tone="success" label="Accepted" value={stats?.accepted ?? '–'} sub={`${pct.accepted ?? 0}% of total`} />
        <StatCard icon={XCircle} tone="accent" label="Expired" value={stats?.expired ?? '–'} sub={`${pct.expired ?? 0}% of total`} />
        <StatCard icon={AlertTriangle} tone="sky" label="Delivery Failed" value={stats?.failed ?? '–'} sub={`${pct.failed ?? 0}% of total`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader
              title={`Invitation Activity (last ${days} days)`}
              action={
                <Select aria-label="Activity range" value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-32">
                  <option value={7}>Last 7 days</option>
                  <option value={14}>Last 14 days</option>
                  <option value={30}>Last 30 days</option>
                </Select>
              }
            />
            <div className="h-64 px-3 pb-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={(stats?.series || []).map((s) => ({ ...s, label: fmtShort(s.date) }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={28} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line dataKey="sent" name="Sent" stroke="var(--color-primary)" strokeWidth={2} />
                  <Line dataKey="accepted" name="Accepted" stroke="var(--color-success)" strokeWidth={2} />
                  <Line dataKey="expired" name="Expired" stroke="var(--color-danger)" strokeWidth={2} />
                  <Line dataKey="failed" name="Failed" stroke="var(--color-accent)" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card>
            <div className="grid gap-3 p-5 sm:grid-cols-3 lg:grid-cols-7">
              <Field label="Search" className="sm:col-span-3 lg:col-span-2">
                <Input value={filters.search} onChange={setFilter('search')} placeholder="Name or email" />
              </Field>
              <Field label="Status">
                <Select value={filters.status} onChange={setFilter('status')}>
                  <option value="">All</option>
                  {['pending', 'accepted', 'expired', 'failed', 'revoked'].map((s) => (
                    <option key={s} value={s} className="capitalize">
                      {s}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Department">
                <Select value={filters.department} onChange={setFilter('department')}>
                  <option value="">All</option>
                  {opts.departments.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Role">
                <Select value={filters.role} onChange={setFilter('role')}>
                  <option value="">All</option>
                  {INVITABLE.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="From">
                <Input type="date" value={filters.from} onChange={setFilter('from')} />
              </Field>
              <Field label="To">
                <Input type="date" value={filters.to} onChange={setFilter('to')} />
              </Field>
            </div>
            <CardHeader title={`Invitations Directory (${data?.total ?? 0})`} action={<Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY_FILTERS)}>Clear Filters</Button>} />
            <Table
              rows={data?.items}
              onRowClick={(r) => setSelected(r._id)}
              selectedKey={selected}
              empty="No invitations match these filters"
              columns={[
                {
                  key: 'name',
                  label: 'Employee',
                  render: (r) => (
                    <div className="flex flex-col">
                      <span className="font-medium text-ink">{r.name}</span>
                      <span className="text-xs text-muted">{r.email}</span>
                    </div>
                  ),
                },
                { key: 'department', label: 'Department', render: (r) => r.department?.name || '–' },
                { key: 'role', label: 'Role', render: (r) => ROLE_LABELS[r.role] || r.role },
                { key: 'invitedBy', label: 'Invited By' },
                { key: 'sentOn', label: 'Sent On', render: (r) => fmtDate(r.sentOn) },
                { key: 'expiresAt', label: 'Expires On', render: (r) => fmtDate(r.expiresAt) },
                { key: 'deliveryStatus', label: 'Delivery', render: (r) => <Badge tone={DELIVERY_TONE[r.deliveryStatus] || 'neutral'}>{r.deliveryStatus || 'queued'}</Badge> },
                { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                {
                  key: 'actions',
                  label: <span className="sr-only">Actions</span>,
                  render: (r) => (
                    <Button size="sm" variant="ghost" icon={Copy} aria-label={`Open ${r.name}`} onClick={(e) => (e.stopPropagation(), setSelected(r._id))}>
                      View
                    </Button>
                  ),
                },
              ]}
            />
            {data && <Pagination page={page} total={data.total} limit={10} onChange={setPage} label="invitations" />}
          </Card>
        </div>
        <InviteForm opts={opts} onSent={reload} />
      </div>
      <BulkImport onDone={reload} />
      <Alert tone="info" title="Security & Compliance">
        Invitations are tenant-scoped and role-restricted. One-time activation links expire automatically and are never exposed after sending.
      </Alert>
      <InvitationDetail id={selected} onClose={() => setSelected(null)} onChanged={reload} />
    </div>
  )
}

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { CircleMarker, MapContainer, TileLayer, Tooltip as MapTooltip } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { AlertTriangle, Building2, CheckCircle2, Clock, Mail, MapPin, Pencil, Phone, Plus, Search, Users } from 'lucide-react'
import { api, qs } from '../lib/api'
import { BRANCH_TYPES, fmtDate, fmtDateTime, personName } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Field, Input, KeyValue, Modal, Pagination, Ring, Select, StatCard, StatusBadge, Table, Tabs, Textarea } from '../components/ui'
import { ChangeRequestsPanel, DocumentsPanel, Loading, PageHeader, useOptions } from '../components/panels'

const COUNTRIES = ['India', 'United Arab Emirates', 'Kuwait', 'Nepal', 'Singapore', 'United Kingdom', 'United States']
const TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Kathmandu', 'Asia/Singapore', 'Europe/London', 'America/New_York']
const EMPTY = { name: '', code: '', type: '', country: '', city: '', state: '', postalCode: '', addressLine1: '', addressLine2: '', timezone: 'Asia/Kolkata', phoneCountryCode: '+91', phone: '', email: '', manager: '', parentBranch: '', status: 'active', lat: '', lng: '' }

function BranchForm({ initial, onClose, onSaved }) {
  const opts = useOptions()
  const editing = Boolean(initial?._id)
  const [form, setForm] = useState(() => (initial ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, initial[k]?._id || initial[k] || EMPTY[k]])) : EMPTY))
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function save() {
    setBusy(true)
    setError('')
    setErrors({})
    try {
      const res = await api(editing ? `/branches/${initial._id}` : '/branches', { method: editing ? 'PUT' : 'POST', body: form })
      onSaved(res, editing)
    } catch (e) {
      setError(e.message)
      setErrors(e.fields || {})
    } finally {
      setBusy(false)
    }
  }

  const field = (k, label, el, required) => (
    <Field label={label} required={required} htmlFor={`b-${k}`} error={errors[k]}>
      {el}
    </Field>
  )

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={editing ? `Edit ${initial.name}` : 'Add Branch'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            Save Branch
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{error}</Alert>}
        {editing && <Alert tone="info">Changes to name, code, type or manager require approval before they take effect.</Alert>}
        <div className="grid gap-4 sm:grid-cols-3">
          {field('name', 'Branch Name', <Input id="b-name" placeholder="Enter branch name" value={form.name} error={errors.name} onChange={set('name')} />, true)}
          {field('code', 'Branch Code', <Input id="b-code" placeholder="Enter unique code" value={form.code} error={errors.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />, true)}
          {field(
            'type',
            'Branch Type',
            <Select id="b-type" value={form.type} error={errors.type} onChange={set('type')}>
              <option value="">Select branch type</option>
              {Object.entries(BRANCH_TYPES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>,
            true,
          )}
          {field(
            'country',
            'Country',
            <Select id="b-country" value={form.country} error={errors.country} onChange={set('country')}>
              <option value="">Select country</option>
              {COUNTRIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>,
            true,
          )}
          {field('city', 'City', <Input id="b-city" placeholder="Enter city" value={form.city} error={errors.city} onChange={set('city')} />, true)}
          {field('state', 'State / Province', <Input id="b-state" placeholder="Enter state or province" value={form.state} error={errors.state} onChange={set('state')} />, true)}
          {field('postalCode', 'Postal / ZIP Code', <Input id="b-postalCode" placeholder="Enter postal code" value={form.postalCode} error={errors.postalCode} onChange={set('postalCode')} />, true)}
          {field('addressLine1', 'Address Line 1', <Input id="b-addressLine1" placeholder="Enter address line 1" value={form.addressLine1} error={errors.addressLine1} onChange={set('addressLine1')} />, true)}
          {field('addressLine2', 'Address Line 2', <Input id="b-addressLine2" placeholder="Optional" value={form.addressLine2} onChange={set('addressLine2')} />)}
          {field(
            'timezone',
            'Time Zone',
            <Select id="b-timezone" value={form.timezone} onChange={set('timezone')}>
              {TIMEZONES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>,
            true,
          )}
          {field(
            'phone',
            'Contact Phone',
            <div className="flex gap-2">
              <Select aria-label="Country code" className="w-24" value={form.phoneCountryCode} onChange={set('phoneCountryCode')}>
                {['+91', '+971', '+965', '+977', '+65', '+44', '+1'].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
              <Input id="b-phone" inputMode="numeric" placeholder="Enter phone number" value={form.phone} error={errors.phone} onChange={set('phone')} className="flex-1" />
            </div>,
            true,
          )}
          {field('email', 'Branch Email', <Input id="b-email" type="email" placeholder="Enter branch email" value={form.email} error={errors.email} onChange={set('email')} />)}
          {field(
            'manager',
            'Branch Manager',
            <Select id="b-manager" value={form.manager} onChange={set('manager')}>
              <option value="">Select branch manager</option>
              {opts.employees.map((e) => (
                <option key={e._id} value={e._id}>
                  {personName(e)} — {e.designation}
                </option>
              ))}
            </Select>,
          )}
          {field(
            'parentBranch',
            'Reporting To (Branch)',
            <Select id="b-parentBranch" value={form.parentBranch} onChange={set('parentBranch')}>
              <option value="">Select parent branch (optional)</option>
              {opts.branches
                .filter((b) => b._id !== initial?._id)
                .map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.name}
                  </option>
                ))}
            </Select>,
          )}
          {!editing &&
            field(
              'status',
              'Status',
              <Select id="b-status" value={form.status} onChange={set('status')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>,
            )}
          {field('lat', 'Latitude (map)', <Input id="b-lat" type="number" step="any" value={form.lat} error={errors.lat} onChange={set('lat')} />)}
          {field('lng', 'Longitude (map)', <Input id="b-lng" type="number" step="any" value={form.lng} error={errors.lng} onChange={set('lng')} />)}
        </div>
      </div>
    </Modal>
  )
}

function DeactivateModal({ branch, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function go() {
    setBusy(true)
    setError('')
    try {
      const res = await api(`/branches/${branch._id}/deactivate`, { method: 'POST', body: { reason } })
      onDone(res)
    } catch (e) {
      setError(e.fields?.reason || e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Deactivate ${branch.name}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={busy} onClick={go}>
            Deactivate Branch
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Alert tone="warning">Deactivating a branch will restrict access and stop new bookings from this branch. This action can be undone later.</Alert>
        <Field label="Reason" required htmlFor="deact-reason" error={error}>
          <Textarea id="deact-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

function BranchMap({ locations }) {
  const pts = (locations || []).filter((l) => Number.isFinite(l.lat) && Number.isFinite(l.lng))
  if (!pts.length) return <p className="px-5 pb-5 text-sm text-muted">Add latitude and longitude to branches to see them on the map.</p>
  return (
    <div className="h-56 overflow-hidden rounded-b-xl">
      <MapContainer center={[pts[0].lat, pts[0].lng]} zoom={3} scrollWheelZoom={false} className="size-full">
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {pts.map((p) => (
          <CircleMarker key={p._id || p.name} center={[p.lat, p.lng]} radius={7} pathOptions={{ color: '#1a5cff', fillOpacity: 0.85 }}>
            <MapTooltip>{p.name}</MapTooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  )
}

export default function BranchesPage() {
  const { isAdmin, notify } = useAuth()
  const opts = useOptions()
  const [filters, setFilters] = useState({ search: '', country: '', manager: '', status: '', page: 1 })
  const [search, setSearch] = useState('')
  const { data: list, mutate: mutateList } = useSWR(`/branches${qs({ ...filters, limit: 8 })}`)
  const { data: stats, mutate: mutateStats } = useSWR('/branches/stats')
  const [selectedId, setSelectedId] = useState(null)
  const { data: branch, mutate: mutateBranch } = useSWR(selectedId ? `/branches/${selectedId}` : null)
  const { data: audit } = useSWR(selectedId ? `/branches/${selectedId}/audit` : null)
  const [tab, setTab] = useState('overview')
  const [form, setForm] = useState(null)
  const [deactivating, setDeactivating] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => ({ ...f, search, page: 1 })), 300)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => {
    if (!selectedId && list?.items?.length) setSelectedId(list.items[0]._id)
  }, [list, selectedId])

  const refresh = () => {
    mutateList()
    mutateStats()
    mutateBranch()
  }

  async function activate() {
    try {
      await api(`/branches/${branch._id}/activate`, { method: 'POST' })
      notify({ title: 'Branch activated' })
      refresh()
    } catch (e) {
      notify({ tone: 'danger', title: 'Could not activate', message: e.message })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Branch Management"
        sub="Manage all your organisation branches, their details, managers, departments, employees and policies."
        actions={
          isAdmin && (
            <Button icon={Plus} onClick={() => setForm({})}>
              Add Branch
            </Button>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard icon={Building2} label="Total Branches" value={stats?.total ?? '–'} sub={`Across ${stats?.countries ?? 0} countries`} />
        <StatCard icon={CheckCircle2} tone="success" label="Active Branches" value={stats?.active ?? '–'} sub={stats?.total ? `${Math.round((stats.active / stats.total) * 100)}% of total` : ''} />
        <StatCard icon={Clock} tone="warning" label="Pending Approvals" value={stats?.pending ?? '–'} sub="New or updated" />
        <StatCard icon={Building2} tone="accent" label="Departments Mapped" value={stats?.departments ?? '–'} sub="Across all branches" />
        <StatCard icon={Users} label="Employees Assigned" value={stats?.employees ?? '–'} sub={`+${stats?.employeesThisMonth ?? 0} this month`} />
      </div>

      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Input aria-label="Search branch" icon={Search} placeholder="Search branch name or code..." value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-56 flex-1" />
        <Field label="Country" htmlFor="f-country">
          <Select id="f-country" value={filters.country} onChange={(e) => setFilters({ ...filters, country: e.target.value, page: 1 })}>
            <option value="">All</option>
            {COUNTRIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Branch Manager" htmlFor="f-manager">
          <Select id="f-manager" value={filters.manager} onChange={(e) => setFilters({ ...filters, manager: e.target.value, page: 1 })}>
            <option value="">All</option>
            {opts.employees.map((e) => (
              <option key={e._id} value={e._id}>
                {personName(e)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status" htmlFor="f-status">
          <Select id="f-status" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}>
            <option value="">All Status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="pending_approval">Pending Approval</option>
          </Select>
        </Field>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHeader title={`Branch Directory (${list?.total ?? 0})`} />
            {!list ? (
              <Loading />
            ) : (
              <>
                <Table
                  rows={list.items}
                  selectedKey={selectedId}
                  onRowClick={(b) => {
                    setSelectedId(b._id)
                    setTab('overview')
                  }}
                  empty="No branches match your filters"
                  columns={[
                    { key: 'name', label: 'Branch Name', render: (b) => <span className="flex flex-col"><span className="font-medium">{b.name}</span><span className="text-xs text-muted">{b.code}</span></span> },
                    { key: 'loc', label: 'Location', render: (b) => `${b.city}, ${b.state || b.country}` },
                    { key: 'manager', label: 'Branch Manager', render: (b) => (b.manager ? <span className="flex items-center gap-2"><Avatar name={personName(b.manager)} size="sm" />{personName(b.manager)}</span> : '–') },
                    { key: 'departments', label: 'Departments' },
                    { key: 'employees', label: 'Employees' },
                    { key: 'costCentres', label: 'Cost Centres' },
                    { key: 'status', label: 'Status', render: (b) => <StatusBadge status={b.status} /> },
                  ]}
                />
                <Pagination page={filters.page} total={list.total} limit={8} onChange={(page) => setFilters({ ...filters, page })} label="branches" />
              </>
            )}
          </Card>

          {branch && (
            <Card>
              <div className="flex flex-col gap-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <p className="text-xs text-muted">Selected Branch</p>
                    <h2 className="flex items-center gap-2 text-xl font-bold">
                      {branch.name} <StatusBadge status={branch.status} />
                    </h2>
                    <p className="text-sm text-muted">{branch.code}</p>
                    <p className="flex items-center gap-1.5 text-sm">
                      <MapPin className="size-4 text-muted" aria-hidden /> {branch.city}, {branch.state}, {branch.country} · {branch.timezone}
                    </p>
                  </div>
                  {branch.manager && (
                    <div className="flex items-center gap-3">
                      <Avatar name={personName(branch.manager)} />
                      <div className="flex flex-col text-sm">
                        <span className="text-xs text-muted">Branch Manager</span>
                        <span className="font-semibold">{personName(branch.manager)}</span>
                        <span className="text-xs text-muted">{branch.manager.designation}</span>
                        <a href={`mailto:${branch.manager.email}`} className="flex items-center gap-1 text-xs text-primary">
                          <Mail className="size-3" aria-hidden /> {branch.manager.email}
                        </a>
                      </div>
                    </div>
                  )}
                  {isAdmin && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" icon={Pencil} onClick={() => setForm(branch)}>
                        Edit Branch
                      </Button>
                      {branch.status === 'inactive' ? (
                        <Button size="sm" onClick={activate}>
                          Reactivate
                        </Button>
                      ) : (
                        branch.type !== 'head_office' && (
                          <Button size="sm" variant="danger" onClick={() => setDeactivating(true)}>
                            Deactivate
                          </Button>
                        )
                      )}
                    </div>
                  )}
                </div>
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { value: 'overview', label: 'Overview' },
                    { value: 'departments', label: 'Departments' },
                    { value: 'documents', label: 'Documents' },
                    { value: 'history', label: 'History' },
                  ]}
                />
                {tab === 'overview' && (
                  <div className="grid gap-5 lg:grid-cols-[1fr_2fr]">
                    <div className="flex flex-col gap-3">
                      <KeyValue label="Branch Type" value={BRANCH_TYPES[branch.type]} />
                      <KeyValue label="Established On" value={fmtDate(branch.createdAt)} />
                      <KeyValue label="Contact Phone" value={<span className="flex items-center gap-1"><Phone className="size-3.5" aria-hidden />{branch.phoneCountryCode} {branch.phone}</span>} />
                      <KeyValue label="Email" value={branch.email} />
                      <KeyValue label="Address" value={[branch.addressLine1, branch.addressLine2, branch.city, branch.postalCode].filter(Boolean).join(', ')} />
                      <KeyValue label="Reporting To" value={branch.parentBranch?.name} />
                    </div>
                    <div className="flex flex-col gap-4">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {[
                          ['Departments', branch.summary.departments],
                          ['Employees', branch.summary.employees],
                          ['Cost Centres', branch.summary.costCentres],
                          ['Active Bookings', branch.summary.activeBookings],
                        ].map(([l, v]) => (
                          <div key={l} className="rounded-lg border border-line bg-surface p-3">
                            <p className="text-xl font-bold">{v}</p>
                            <p className="text-xs text-muted">{l}</p>
                          </div>
                        ))}
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="flex flex-col gap-2">
                          <p className="text-sm font-semibold">Top Departments</p>
                          {branch.topDepartments.length === 0 && <p className="text-xs text-muted">No employees assigned yet.</p>}
                          {branch.topDepartments.map((d) => (
                            <p key={d.name} className="flex justify-between text-sm">
                              <span>{d.name}</span>
                              <span className="text-muted">{d.employees} Employees</span>
                            </p>
                          ))}
                        </div>
                        <div className="flex flex-col gap-2">
                          <p className="text-sm font-semibold">Top Cost Centres</p>
                          {branch.topCostCentres.length === 0 && <p className="text-xs text-muted">No cost centres yet.</p>}
                          {branch.topCostCentres.map((c) => (
                            <p key={c._id} className="flex justify-between text-sm">
                              <span>{c.code}</span>
                              <span className="text-muted">{c.name}</span>
                            </p>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                {tab === 'departments' && (
                  <Table
                    rows={branch.departmentsList}
                    empty="No departments in this branch"
                    columns={[
                      { key: 'name', label: 'Department' },
                      { key: 'code', label: 'Code' },
                      { key: 'status', label: 'Status', render: (d) => <StatusBadge status={d.status} /> },
                    ]}
                  />
                )}
                {tab === 'documents' && <DocumentsPanel entityType="branch" entity={branch._id} title="Branch documents" compact />}
                {tab === 'history' && (
                  <Table
                    rows={audit?.items || []}
                    empty="No activity yet"
                    columns={[
                      { key: 'at', label: 'Date & Time', render: (a) => fmtDateTime(a.createdAt) },
                      { key: 'message', label: 'Activity' },
                      { key: 'actorName', label: 'Performed By' },
                      { key: 'ip', label: 'IP Address', render: (a) => a.ip || '–' },
                    ]}
                  />
                )}
              </div>
            </Card>
          )}

          <ChangeRequestsPanel entityType="branch" title="Pending Branch Change Approvals" onDecided={refresh} />
        </div>

        <aside className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Branch Location Overview" />
            <BranchMap locations={stats?.locations} />
          </Card>
          {branch && (
            <Card className="flex flex-col gap-4 p-5">
              <h2 className="font-semibold">Branch Setup Completeness</h2>
              <div className="flex items-center gap-4">
                <Ring value={branch.completeness}>
                  <span className="font-bold">{branch.completeness}%</span>
                </Ring>
                <p className="text-sm text-muted">{branch.completeness === 100 ? 'Branch setup is complete.' : 'Complete remaining items to optimise branch setup.'}</p>
              </div>
              <ul className="flex flex-col gap-2.5">
                {branch.checklist.map((c) => (
                  <li key={c.key} className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-2">
                      {c.done ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : c.inProgress ? <AlertTriangle className="size-4 text-warning" aria-hidden /> : <Clock className="size-4 text-muted" aria-hidden />}
                      {c.label}
                    </span>
                    <Badge tone={c.done ? 'success' : c.inProgress ? 'warning' : 'neutral'}>{c.done ? 'Completed' : c.inProgress ? 'In Progress' : 'Pending'}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>

      {form && (
        <BranchForm
          initial={form._id ? form : null}
          onClose={() => setForm(null)}
          onSaved={(res, editing) => {
            setForm(null)
            if (!editing) setSelectedId(res._id)
            notify({ title: editing ? (res.changeRequest ? 'Change submitted for approval' : 'Branch updated') : 'Branch created' })
            refresh()
          }}
        />
      )}
      {deactivating && branch && (
        <DeactivateModal
          branch={branch}
          onClose={() => setDeactivating(false)}
          onDone={(res) => {
            setDeactivating(false)
            notify({ tone: res.upcomingBookings ? 'warning' : 'success', title: 'Branch deactivated', message: res.upcomingBookings ? `${res.upcomingBookings} upcoming bookings are still linked to this branch.` : undefined })
            refresh()
          }}
        />
      )}
    </div>
  )
}

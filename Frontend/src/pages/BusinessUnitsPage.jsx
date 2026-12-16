import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { Check, CheckCircle2, Clock, FolderTree, Minus, Pencil, Plus, Search, Users } from 'lucide-react'
import { api, qs } from '../lib/api'
import { fmtDate, personName } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { Alert, Avatar, Button, Card, CardHeader, Checkbox, Field, Input, KeyValue, Pagination, Select, StatCard, StatusBadge, Table, Tabs, Textarea, cn } from '../components/ui'
import { ActivityPanel, ChangeRequestsPanel, DocumentsPanel, Loading, PageHeader, useOptions } from '../components/panels'

const EMPTY = { name: '', code: '', parent: '', owner: '', assistantOwner: '', branches: [], departments: [], primaryCostCentre: '', secondaryCostCentres: [], travelPolicy: '', effectiveFrom: '', description: '' }
const idOf = (v) => (v && typeof v === 'object' ? v._id : v || '')

function MultiPick({ id, label, required, options, value, onChange, error }) {
  return (
    <Field label={label} required={required} htmlFor={id} error={error}>
      <div id={id} role="group" aria-label={label} className={cn('flex max-h-36 flex-col gap-1.5 overflow-y-auto rounded-lg border p-2.5', error ? 'border-danger' : 'border-line')}>
        {options.length === 0 && <span className="text-xs text-muted">No options available</span>}
        {options.map((o) => (
          <Checkbox key={o.value} label={o.label} checked={value.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value))} />
        ))}
      </div>
    </Field>
  )
}

function BuForm({ initial, onCancel, onSaved }) {
  const opts = useOptions()
  const editing = Boolean(initial?._id)
  const [form, setForm] = useState(() =>
    initial
      ? {
          ...EMPTY,
          name: initial.name,
          code: initial.code,
          parent: idOf(initial.parent),
          owner: idOf(initial.owner),
          assistantOwner: idOf(initial.assistantOwner),
          branches: (initial.branches || []).map(idOf),
          departments: (initial.departmentsList || []).map(idOf),
          primaryCostCentre: idOf(initial.primaryCostCentre),
          secondaryCostCentres: (initial.secondaryCostCentres || []).map(idOf),
          travelPolicy: idOf(initial.travelPolicy),
          effectiveFrom: initial.effectiveFrom ? initial.effectiveFrom.slice(0, 10) : '',
          description: initial.description || '',
        }
      : EMPTY,
  )
  const [submit, setSubmit] = useState(true)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const employees = opts.employees.map((e) => ({ value: e._id, label: personName(e) }))

  async function save(asSubmit) {
    setBusy(asSubmit ? 'submit' : 'draft')
    setError('')
    setErrors({})
    try {
      const res = await api(editing ? `/business-units/${initial._id}` : '/business-units', { method: editing ? 'PUT' : 'POST', body: { ...form, submit: asSubmit } })
      onSaved(res, asSubmit)
    } catch (e) {
      setError(e.message)
      setErrors(e.fields || {})
    } finally {
      setBusy('')
    }
  }

  const select = (k, label, options, required) => (
    <Field label={label} required={required} htmlFor={`bu-${k}`} error={errors[k]}>
      <Select id={`bu-${k}`} value={form[k]} error={errors[k]} onChange={set(k)}>
        <option value="">Select</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </Field>
  )

  return (
    <Card className="flex flex-col gap-4 p-5">
      <CardHeader title={editing ? `Edit ${initial.name}` : 'Create Business Unit'} className="p-0" action={<Button size="sm" variant="ghost" onClick={onCancel}>Close</Button>} />
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label="Business Unit Name" required htmlFor="bu-name" error={errors.name}>
        <Input id="bu-name" placeholder="Enter business unit name" value={form.name} error={errors.name} onChange={set('name')} />
      </Field>
      <Field label="Business Unit Code" required htmlFor="bu-code" error={errors.code}>
        <Input id="bu-code" placeholder="e.g. BU-TECH" value={form.code} error={errors.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
      </Field>
      {select('parent', 'Parent Unit', opts.businessUnits.filter((b) => b._id !== initial?._id).map((b) => ({ value: b._id, label: b.name })), submit)}
      {select('owner', 'Business Unit Owner', employees, submit)}
      {select('assistantOwner', 'Assistant Owner (Optional)', employees)}
      <MultiPick id="bu-branches" label="Mapped Branches" required={submit} error={errors.branches} options={opts.branches.map((b) => ({ value: b._id, label: b.name }))} value={form.branches} onChange={(v) => setForm({ ...form, branches: v })} />
      <MultiPick id="bu-depts" label="Mapped Departments" required={submit} error={errors.departments} options={opts.departments.filter((d) => !form.branches.length || form.branches.includes(String(d.branch))).map((d) => ({ value: d._id, label: d.name }))} value={form.departments} onChange={(v) => setForm({ ...form, departments: v })} />
      {select('primaryCostCentre', 'Primary Cost Centre', opts.costCentres.map((c) => ({ value: c._id, label: `${c.code} — ${c.name}` })), submit)}
      <MultiPick id="bu-scc" label="Secondary Cost Centres (Optional)" options={opts.costCentres.filter((c) => c._id !== form.primaryCostCentre).map((c) => ({ value: c._id, label: `${c.code} — ${c.name}` }))} value={form.secondaryCostCentres} onChange={(v) => setForm({ ...form, secondaryCostCentres: v })} />
      {select('travelPolicy', 'Travel Policy', opts.policies.map((p) => ({ value: p._id, label: `${p.name} v${p.version}` })), submit)}
      <Field label="Effective From" required={submit} htmlFor="bu-eff" error={errors.effectiveFrom}>
        <Input id="bu-eff" type="date" value={form.effectiveFrom} error={errors.effectiveFrom} onChange={set('effectiveFrom')} />
      </Field>
      <Field label="Description (Optional)" htmlFor="bu-desc">
        <Textarea id="bu-desc" rows={3} placeholder="Enter description" value={form.description} onChange={set('description')} />
      </Field>
      <Checkbox label="Send for approval after saving" checked={submit} onChange={(e) => setSubmit(e.target.checked)} />
      <div className="flex gap-2">
        <Button variant="outline" loading={busy === 'draft'} onClick={() => save(false)} className="flex-1">
          Save Draft
        </Button>
        <Button loading={busy === 'submit'} disabled={!submit} onClick={() => save(true)} className="flex-1">
          Submit for Approval
        </Button>
      </div>
      <p className="text-xs text-muted">Fields marked with * are mandatory when submitting for approval.</p>
    </Card>
  )
}

function Hierarchy({ nodes, depth = 0 }) {
  if (!nodes?.length) return null
  return (
    <ul className={cn('flex flex-col gap-1.5', depth && 'border-l border-line pl-4')}>
      {nodes.map((n) => (
        <li key={n._id} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 rounded-md border border-line bg-card px-3 py-1.5 text-sm">
            <FolderTree className="size-4 text-primary" aria-hidden />
            <span className="font-medium">{n.name}</span>
            <span className="text-xs text-muted">{n.code}</span>
            <span className="ml-auto">
              <StatusBadge status={n.status} />
            </span>
          </div>
          {n.departments?.length > 0 && <p className="pl-6 text-xs text-muted">{n.departments.map((d) => d.name).join(' · ')}</p>}
          <Hierarchy nodes={n.children} depth={depth + 1} />
        </li>
      ))}
    </ul>
  )
}

export default function BusinessUnitsPage() {
  const { isAdmin, notify } = useAuth()
  const opts = useOptions()
  const [filters, setFilters] = useState({ search: '', status: '', parent: '', owner: '', page: 1 })
  const [search, setSearch] = useState('')
  const { data: list, mutate: mutateList } = useSWR(`/business-units${qs({ ...filters, limit: 10 })}`)
  const { data: stats, mutate: mutateStats } = useSWR('/business-units/stats')
  const { data: hierarchy, mutate: mutateTree } = useSWR('/business-units/hierarchy')
  const [selectedId, setSelectedId] = useState(null)
  const { data: bu, mutate: mutateBu } = useSWR(selectedId ? `/business-units/${selectedId}` : null)
  const [tab, setTab] = useState('overview')
  const [form, setForm] = useState(null)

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
    mutateTree()
    mutateBu()
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Business Units"
        sub="Manage your organisation's business units, owners, mappings, employees and policies."
        actions={
          isAdmin && (
            <Button icon={Plus} onClick={() => setForm({})}>
              Create business unit
            </Button>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={FolderTree} label="Total business units" value={stats?.total ?? '–'} sub={`Across ${stats?.levels ?? 0} levels`} />
        <StatCard icon={CheckCircle2} tone="success" label="Active business units" value={stats?.active ?? '–'} sub={stats?.total ? `${((stats.active / stats.total) * 100).toFixed(1)}% of total` : ''} />
        <StatCard icon={Users} tone="accent" label="Employees assigned" value={stats?.employees ?? '–'} sub="Across all units" />
        <StatCard icon={Clock} tone="warning" label="Pending changes" value={stats?.pending ?? '–'} sub="Awaiting approval" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <CardHeader title={`Business Unit Directory (${list?.total ?? 0})`} />
            <div className="flex flex-wrap items-end gap-3 px-5 pb-4">
              <Input aria-label="Search business unit" icon={Search} placeholder="Search business unit or code..." value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-48 flex-1" />
              <Field label="Status" htmlFor="buf-status">
                <Select id="buf-status" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}>
                  <option value="">All</option>
                  <option value="active">Active</option>
                  <option value="draft">Draft</option>
                  <option value="pending_approval">Pending Approval</option>
                  <option value="inactive">Inactive</option>
                </Select>
              </Field>
              <Field label="Parent unit" htmlFor="buf-parent">
                <Select id="buf-parent" value={filters.parent} onChange={(e) => setFilters({ ...filters, parent: e.target.value, page: 1 })}>
                  <option value="">All</option>
                  {opts.businessUnits.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Owner" htmlFor="buf-owner">
                <Select id="buf-owner" value={filters.owner} onChange={(e) => setFilters({ ...filters, owner: e.target.value, page: 1 })}>
                  <option value="">All</option>
                  {opts.employees.map((e) => (
                    <option key={e._id} value={e._id}>
                      {personName(e)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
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
                  empty="No business units match your filters"
                  columns={[
                    { key: 'name', label: 'Business unit', render: (b) => <span className="font-medium">{b.name}</span> },
                    { key: 'code', label: 'Code' },
                    { key: 'parent', label: 'Parent unit', render: (b) => b.parent?.name || 'Head Office' },
                    { key: 'owner', label: 'Owner', render: (b) => (b.owner ? <span className="flex items-center gap-2"><Avatar name={personName(b.owner)} size="sm" />{personName(b.owner)}</span> : '–') },
                    { key: 'branchCount', label: 'Branches' },
                    { key: 'employees', label: 'Employees' },
                    { key: 'status', label: 'Status', render: (b) => <StatusBadge status={b.status} /> },
                    { key: 'updatedAt', label: 'Updated', render: (b) => fmtDate(b.updatedAt) },
                  ]}
                />
                <Pagination page={filters.page} total={list.total} limit={10} onChange={(page) => setFilters({ ...filters, page })} label="business units" />
              </>
            )}
          </Card>

          {bu && (
            <Card className="flex flex-col gap-5 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <h2 className="flex items-center gap-2 text-xl font-bold">
                    {bu.name} <StatusBadge status={bu.status} />
                  </h2>
                  <p className="text-sm text-muted">{bu.code}</p>
                </div>
                {isAdmin && (
                  <Button size="sm" variant="outline" icon={Pencil} onClick={() => setForm(bu)}>
                    Edit unit
                  </Button>
                )}
              </div>
              <Tabs
                value={tab}
                onChange={setTab}
                tabs={[
                  { value: 'overview', label: 'Overview' },
                  { value: 'mapping', label: 'Branches & Departments' },
                  { value: 'employees', label: 'Employees' },
                  { value: 'costCentres', label: 'Cost Centres' },
                  { value: 'documents', label: 'Documents' },
                  { value: 'history', label: 'History' },
                ]}
              />
              {tab === 'overview' && (
                <div className="grid gap-5 lg:grid-cols-3">
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      ['Branches', bu.summary.branches],
                      ['Employees', bu.summary.employees],
                      ['Active Bookings', bu.summary.activeBookings],
                      ['Cost Centres', bu.summary.primaryCostCentres + bu.summary.secondaryCostCentres],
                    ].map(([l, v]) => (
                      <div key={l} className="rounded-lg border border-line bg-surface p-3">
                        <p className="text-xl font-bold">{v}</p>
                        <p className="text-xs text-muted">{l}</p>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-3">
                    <KeyValue label="Parent unit" value={bu.parent?.name || 'Head Office'} />
                    <KeyValue label="Owner" value={bu.owner ? `${personName(bu.owner)} (${bu.owner.designation})` : '–'} />
                    <KeyValue label="Assistant owner" value={personName(bu.assistantOwner)} />
                    <KeyValue label="Effective from" value={fmtDate(bu.effectiveFrom)} />
                  </div>
                  <div className="flex flex-col gap-3">
                    <KeyValue label="Travel policy" value={bu.travelPolicy ? `${bu.travelPolicy.name} v${bu.travelPolicy.version}` : '–'} />
                    <KeyValue label="Child units" value={bu.children.map((c) => c.name).join(', ') || '–'} />
                    <KeyValue label="Description" value={bu.description} />
                  </div>
                </div>
              )}
              {tab === 'mapping' &&
                (bu.mapping.length === 0 || bu.departmentsList.length === 0 ? (
                  <p className="text-sm text-muted">Map branches and departments to see the coverage matrix.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-line text-left text-xs text-muted">
                          <th className="py-2 pr-4 font-medium">Branch</th>
                          {bu.departmentsList.map((d) => (
                            <th key={d._id} className="px-2 py-2 text-center font-medium">
                              {d.name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {bu.mapping.map((m) => (
                          <tr key={m.branch._id} className="border-b border-line">
                            <td className="py-2 pr-4 font-medium">{m.branch.name}</td>
                            {m.departments.map((d) => (
                              <td key={d._id} className="px-2 py-2 text-center">
                                {d.mapped ? <Check className="mx-auto size-4 text-success" aria-label="Mapped" /> : <Minus className="mx-auto size-4 text-muted" aria-label="Not mapped" />}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              {tab === 'employees' && (
                <Table
                  rows={bu.employeesPreview}
                  empty="No employees assigned"
                  columns={[
                    { key: 'name', label: 'Employee', render: (e) => <span className="flex items-center gap-2"><Avatar name={personName(e)} size="sm" />{personName(e)}</span> },
                    { key: 'designation', label: 'Role' },
                    { key: 'department', label: 'Department', render: (e) => e.department?.name || '–' },
                    { key: 'branch', label: 'Branch', render: (e) => e.branch?.name || '–' },
                  ]}
                />
              )}
              {tab === 'costCentres' && (
                <Table
                  rows={bu.costCentresList}
                  empty="No cost centres mapped"
                  columns={[
                    { key: 'code', label: 'Cost Centre Code' },
                    { key: 'name', label: 'Cost Centre Name' },
                    { key: 'type', label: 'Type', render: (c) => <span className="capitalize">{c.type}</span> },
                    { key: 'status', label: 'Status', render: (c) => <StatusBadge status={c.status} /> },
                  ]}
                />
              )}
              {tab === 'documents' && <DocumentsPanel entityType="businessUnit" entity={bu._id} title="Business Unit Documents" compact />}
              {tab === 'history' && <ActivityPanel path={`/business-units/${bu._id}/activity`} title="Recent Activity & Audit Log" />}
            </Card>
          )}

          <ChangeRequestsPanel entityType="businessUnit" title="Pending Change Approvals" onDecided={refresh} />
        </div>

        <aside className="flex flex-col gap-5">
          {form && (
            <BuForm
              key={form._id || 'new'}
              initial={form._id ? form : null}
              onCancel={() => setForm(null)}
              onSaved={(res, submitted) => {
                setForm(null)
                setSelectedId(res.businessUnit._id)
                notify({ title: submitted ? 'Submitted for approval' : 'Draft saved' })
                refresh()
              }}
            />
          )}
          <Card>
            <CardHeader title="Parent-Child Hierarchy" />
            <div className="px-5 pb-5">{hierarchy?.tree?.length ? <Hierarchy nodes={hierarchy.tree} /> : <p className="text-sm text-muted">No business units yet.</p>}</div>
          </Card>
        </aside>
      </div>
    </div>
  )
}

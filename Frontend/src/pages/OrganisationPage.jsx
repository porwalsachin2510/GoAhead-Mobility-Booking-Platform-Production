import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import useSWR from 'swr'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { Building, Building2, ChevronDown, ChevronRight, FolderTree, Layers, Search, Users, Wallet } from 'lucide-react'
import { BRANCH_TYPES } from '../lib/format'
import { Badge, Button, Card, CardHeader, Input, StatCard, StatusBadge, Table } from '../components/ui'
import { ActivityPanel, ChangeRequestsPanel, Loading, PageHeader } from '../components/panels'

const COLORS = ['var(--color-primary)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-accent)', 'var(--color-sky)', 'var(--color-muted)']

function TreeNode({ label, icon: Icon, meta, badge, children, defaultOpen, depth = 0 }) {
  const [open, setOpen] = useState(defaultOpen)
  const has = Boolean(children)
  return (
    <li className="flex flex-col">
      <div className="flex items-center gap-2 rounded-md py-1.5 pr-2 hover:bg-surface" style={{ paddingLeft: depth * 20 }}>
        {has ? (
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`} className="text-muted">
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
        ) : (
          <span className="size-4" aria-hidden />
        )}
        {Icon && <Icon className="size-4 text-primary" aria-hidden />}
        <span className="text-sm font-medium">{label}</span>
        {meta && <span className="text-xs text-muted">{meta}</span>}
        {badge && <span className="ml-auto">{badge}</span>}
      </div>
      {has && open && <ul className="flex flex-col">{children}</ul>}
    </li>
  )
}

export default function OrganisationPage() {
  const { data } = useSWR('/org-structure/summary')
  const [search, setSearch] = useState('')
  const [expandKey, setExpandKey] = useState(0)
  const [expandAll, setExpandAll] = useState(false)

  const tree = useMemo(() => {
    if (!data) return []
    const q = search.trim().toLowerCase()
    if (!q) return data.tree
    const match = (s) => s?.toLowerCase().includes(q)
    return data.tree
      .map((b) => ({
        ...b,
        businessUnits: b.businessUnits.map((u) => ({ ...u, departments: u.departments.filter((d) => match(d.name)) })).filter((u) => match(u.name) || u.departments.length),
        departments: b.departments.filter((d) => match(d.name)),
      }))
      .filter((b) => match(b.name) || b.businessUnits.length || b.departments.length)
  }, [data, search])

  if (!data) return <Loading />
  const c = data.counts
  const summary = [
    { label: 'Head Office', value: c.headOffice, color: COLORS[0] },
    { label: 'Branches', value: c.branches, color: COLORS[1] },
    { label: 'Departments', value: c.departments, color: COLORS[2] },
    { label: 'Business Units', value: c.businessUnits, color: COLORS[3] },
    { label: 'Cost Centres', value: c.costCentres, color: COLORS[5] },
  ]
  const totalEmp = data.employeeDistribution.reduce((s, x) => s + x.count, 0)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Organisation Structure"
        sub="Manage branches, departments, business units and cost centres across your organisation."
        actions={
          <>
            <Link to="/organisation/branches">
              <Button variant="outline" icon={Building2}>
                Add Branch
              </Button>
            </Link>
            <Link to="/organisation/departments">
              <Button icon={Layers}>Add Department</Button>
            </Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard icon={Building2} label="Branches" value={c.branches} sub="Active branches" link={{ to: '/organisation/branches', label: 'View all branches' }} />
        <StatCard icon={Layers} tone="success" label="Departments" value={c.departments} sub="Across all branches" link={{ to: '/organisation/departments', label: 'View all departments' }} />
        <StatCard icon={FolderTree} tone="accent" label="Business Units" value={c.businessUnits} sub="Strategic units" link={{ to: '/organisation/business-units', label: 'View all units' }} />
        <StatCard icon={Wallet} tone="warning" label="Cost Centres" value={c.costCentres} sub="Active cost centres" />
        <StatCard icon={Users} label="Employees" value={c.employees} sub={`+${c.newEmployees} in last 30 days`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader
            title="Organisation Hierarchy"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => { setExpandAll(true); setExpandKey((k) => k + 1) }}>
                  Expand all
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setExpandAll(false); setExpandKey((k) => k + 1) }}>
                  Collapse all
                </Button>
                <Input aria-label="Search in hierarchy" icon={Search} placeholder="Search in hierarchy" value={search} onChange={(e) => setSearch(e.target.value)} className="w-48" />
              </div>
            }
          />
          <div className="grid gap-5 px-5 pb-5 lg:grid-cols-[1.4fr_1fr]">
            <ul key={`${expandKey}-${search}`} className="flex flex-col rounded-lg border border-line p-2">
              <TreeNode label={data.organization.name} icon={Building} badge={<Badge tone="info">Head Office</Badge>} defaultOpen>
                {tree.length === 0 && <li className="p-3 text-sm text-muted">No matching branches or departments.</li>}
                {tree.map((b) => (
                  <TreeNode
                    key={b._id}
                    depth={1}
                    label={b.name}
                    icon={Building2}
                    meta={[b.city, b.state].filter(Boolean).join(', ')}
                    badge={b.type === 'head_office' ? <Badge tone="info">HO</Badge> : <Badge>{b.departmentCount} Departments</Badge>}
                    defaultOpen={expandAll || Boolean(search) || b.type === 'head_office'}
                  >
                    {b.businessUnits.length || b.departments.length
                      ? [
                          ...b.businessUnits.map((u) => (
                            <TreeNode key={u._id} depth={2} label={u.name} icon={FolderTree} defaultOpen={expandAll || Boolean(search) || b.type === 'head_office'}>
                              {u.departments.map((d) => (
                                <TreeNode key={d._id} depth={3} label={d.name} badge={<StatusBadge status={d.status} />} />
                              ))}
                            </TreeNode>
                          )),
                          ...b.departments.map((d) => <TreeNode key={d._id} depth={2} label={d.name} icon={Layers} badge={<StatusBadge status={d.status} />} />),
                        ]
                      : null}
                  </TreeNode>
                ))}
              </TreeNode>
            </ul>
            <div className="flex flex-col gap-4 rounded-lg border border-line p-4">
              <p className="font-semibold">Hierarchy Summary</p>
              <div className="relative mx-auto size-40">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={summary.filter((s) => s.value)} dataKey="value" nameKey="label" innerRadius={48} outerRadius={70}>
                      {summary.filter((s) => s.value).map((s) => (
                        <Cell key={s.label} fill={s.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xs text-muted">Total</span>
                  <span className="text-2xl font-bold">{c.totalNodes}</span>
                  <span className="text-xs text-muted">Nodes</span>
                </div>
              </div>
              <ul className="flex flex-col gap-2 text-sm">
                {summary.map((s) => (
                  <li key={s.label} className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ background: s.color }} aria-hidden />
                    <span>{s.label}</span>
                    <span className="ml-auto font-semibold">{s.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Employee Assignment Summary" />
          <div className="flex flex-col items-center gap-4 px-5 pb-5 sm:flex-row">
            <div className="relative size-40 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={data.employeeDistribution} dataKey="count" nameKey="name" innerRadius={48} outerRadius={70}>
                    {data.employeeDistribution.map((e, i) => (
                      <Cell key={e.name} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold">{totalEmp}</span>
                <span className="text-xs text-muted">Total employees</span>
              </div>
            </div>
            <ul className="flex w-full flex-col gap-2 text-sm">
              {data.employeeDistribution.map((e, i) => (
                <li key={e.name} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: COLORS[i % COLORS.length] }} aria-hidden />
                  <span>{e.name}</span>
                  <span className="ml-auto text-muted">
                    {e.count} ({totalEmp ? ((e.count / totalEmp) * 100).toFixed(1) : 0}%)
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Branches" action={<Link to="/organisation/branches" className="text-sm font-semibold text-primary">Manage branches</Link>} />
        <Table
          rows={data.tree}
          columns={[
            { key: 'name', label: 'Branch Name', render: (b) => <span className="font-medium">{b.name}</span> },
            { key: 'loc', label: 'Location', render: (b) => [b.city, b.state].filter(Boolean).join(', ') },
            { key: 'type', label: 'Type', render: (b) => BRANCH_TYPES[b.type] || b.type },
            { key: 'departmentCount', label: 'Departments' },
            { key: 'status', label: 'Status', render: (b) => <StatusBadge status={b.status} /> },
          ]}
        />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChangeRequestsPanel title="Pending Change Approvals" />
        <ActivityPanel path="/org-structure/activity?limit=8" title="Recent Organisation Activity" />
      </div>
    </div>
  )
}

import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import useSWR from 'swr'
import { Area, AreaChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, BarChart3, Bed, Building2, Car, CheckSquare, Clock, FileText, Plane, Receipt, TrendingDown, TrendingUp, UserPlus, Wallet } from 'lucide-react'
import { api } from '../lib/api'
import { compactInr, fmtDate, fmtDateTime, fmtShort, inr, personName } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Empty, Field, Input, Modal, Progress, Ring, StatusBadge, Table, Textarea, cn } from '../components/ui'
import { Loading, PageHeader } from '../components/panels'

const MIX = { flight: { label: 'Flights', color: 'var(--color-primary)', icon: Plane }, hotel: { label: 'Hotels', color: 'var(--color-accent)', icon: Bed }, ground: { label: 'Ground Transport', color: 'var(--color-success)', icon: Car } }
const iso = (d) => d.toISOString().slice(0, 10)

function Kpi({ icon: Icon, tone, label, value, change, spark, suffix }) {
  const up = change >= 0
  const tones = { info: 'bg-primary text-card', success: 'bg-success text-card', warning: 'bg-warning text-card', accent: 'bg-accent text-card' }
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2.5">
        <span className={cn('flex size-8 items-center justify-center rounded-full', tones[tone])}>
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="text-sm font-medium">{label}</span>
      </div>
      <p className="text-2xl font-bold tracking-tight">{value}</p>
      {change !== undefined && (
        <p className={cn('flex items-center gap-1 text-xs', up ? 'text-success' : 'text-danger')}>
          {up ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
          {suffix ? `${Math.round(Math.abs(change) * 10) / 10}%` : Math.round(Math.abs(change))} <span className="text-muted">vs previous period</span>
        </p>
      )}
      {spark && (
        <div className="h-8">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={spark.map((v, i) => ({ i, v }))}>
              <Area dataKey="v" type="monotone" stroke="var(--color-primary)" fill="var(--color-primary-soft)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}

function ApprovalReview({ approval, onClose, onDone }) {
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function decide(decision) {
    setBusy(decision)
    setError('')
    try {
      await api(`/dashboard/approvals/${approval._id}/decision`, { method: 'POST', body: { decision, comment: comment || undefined } })
      onDone(decision)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }
  const out = approval?.policyStatus === 'out_of_policy'
  return (
    <Modal
      open={Boolean(approval)}
      onClose={onClose}
      title="Review travel request"
      footer={
        <>
          <Button variant="danger" loading={busy === 'reject'} onClick={() => decide('reject')}>
            Reject
          </Button>
          <Button loading={busy === 'approve'} onClick={() => decide('approve')}>
            Approve
          </Button>
        </>
      }
    >
      {approval && (
        <div className="flex flex-col gap-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted">Traveller</p>
              <p className="font-medium">{personName(approval.traveller)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Route</p>
              <p className="font-medium">
                {approval.booking?.origin} → {approval.booking?.destination}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted">Amount</p>
              <p className="font-medium">{inr(approval.amount)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Policy check</p>
              <StatusBadge status={approval.policyStatus} />
            </div>
          </div>
          {out && <Alert tone="warning">This trip is out of policy. A justification comment is required to approve it.</Alert>}
          <Field label="Comment" hint={out ? 'Required' : 'Required when rejecting'} error={error}>
            <Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
          </Field>
        </div>
      )}
    </Modal>
  )
}

export default function DashboardPage() {
  const { user, notify } = useAuth()
  const navigate = useNavigate()
  const now = new Date()
  const [range, setRange] = useState({ from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)) })
  const { data, mutate, error } = useSWR(`/dashboard?from=${range.from}&to=${range.to}`)
  const [reviewing, setReviewing] = useState(null)

  if (error) return <Alert tone="danger">{error.message}</Alert>
  if (!data) return <Loading />
  const k = data.kpis
  const mixTotal = data.mix.reduce((s, m) => s + m.amount, 0)
  const deptTotal = data.departments.reduce((s, d) => s + d.amount, 0) || 1

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Corporate Dashboard"
        sub={`Welcome back, ${user?.firstName || 'there'}! Here's your corporate travel overview.`}
        actions={
          <div className="flex items-end gap-2">
            <Field label="From" htmlFor="from">
              <Input id="from" type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} />
            </Field>
            <Field label="To" htmlFor="to">
              <Input id="to" type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} />
            </Field>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi icon={Wallet} tone="info" label="Total Travel Spend" value={inr(k.totalSpend.value)} change={k.totalSpend.change} suffix spark={k.totalSpend.spark} />
        <Kpi icon={CheckSquare} tone="success" label="Active Bookings" value={k.activeBookings.value} change={k.activeBookings.change} />
        <Kpi icon={Clock} tone="warning" label="Pending Approvals" value={k.pendingApprovals.value} change={k.pendingApprovals.change} />
        <Kpi icon={Plane} tone="accent" label="Upcoming Trips" value={k.upcomingTrips.value} change={k.upcomingTrips.change} />
        <Card className="flex items-center justify-between gap-3 p-4">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Budget Utilisation</span>
            <p className="text-2xl font-bold">{k.budget.pct}%</p>
            <p className="text-xs text-muted">
              {compactInr(k.budget.utilised)} / {compactInr(k.budget.total)}
            </p>
          </div>
          <Ring value={k.budget.pct} size={64} stroke={7} tone="var(--color-success)" />
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr_0.8fr]">
        <Card>
          <CardHeader title="Travel Spend Trend" sub="This period vs same months last year" />
          <div className="h-64 px-2 pb-4">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.trend} margin={{ left: 8, right: 16, top: 8 }}>
                <CartesianGrid stroke="var(--color-line)" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'var(--color-muted)' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={compactInr} tick={{ fontSize: 12, fill: 'var(--color-muted)' }} axisLine={false} tickLine={false} width={60} />
                <Tooltip formatter={(v) => inr(v)} />
                <Line dataKey="current" name="This period" stroke="var(--color-primary)" strokeWidth={2.5} dot={{ r: 3 }} />
                <Line dataKey="previous" name="Last period" stroke="var(--color-muted)" strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Booking Mix (Spend)" />
          {mixTotal === 0 ? (
            <Empty title="No spend in this period" />
          ) : (
            <div className="flex flex-col items-center gap-4 px-5 pb-5 sm:flex-row">
              <div className="relative size-40 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.mix} dataKey="amount" innerRadius={50} outerRadius={70} paddingAngle={2}>
                      {data.mix.map((m) => (
                        <Cell key={m.type} fill={MIX[m.type].color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xs text-muted">Total</span>
                  <span className="text-sm font-bold">{compactInr(mixTotal)}</span>
                </div>
              </div>
              <ul className="flex flex-1 flex-col gap-3 text-sm">
                {data.mix.map((m) => (
                  <li key={m.type} className="flex items-start gap-2">
                    <span className="mt-1.5 size-2.5 rounded-full" style={{ background: MIX[m.type].color }} aria-hidden />
                    <span className="flex flex-col">
                      <span>{MIX[m.type].label}</span>
                      <span className="text-xs text-muted">
                        {inr(m.amount)} ({mixTotal ? ((m.amount / mixTotal) * 100).toFixed(1) : 0}%)
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        <Card>
          <CardHeader title="Quick Actions" />
          <div className="flex flex-col gap-2 px-5 pb-5">
            {[
              { icon: Building2, label: 'Company Profile', sub: 'Review company details', to: '/company-profile' },
              { icon: UserPlus, label: 'Organisation', sub: 'Branches & departments', to: '/organisation' },
              { icon: Receipt, label: 'Pay Invoices', sub: 'Settle with card', to: '/finance/invoices' },
              { icon: BarChart3, label: 'Business Units', sub: 'Units & cost centres', to: '/organisation/business-units' },
            ].map((a) => (
              <Link key={a.label} to={a.to} className="flex items-center gap-3 rounded-lg border border-line p-3 hover:border-primary hover:bg-primary-soft/40">
                <a.icon className="size-5 text-primary" aria-hidden />
                <span className="flex flex-col">
                  <span className="text-sm font-semibold">{a.label}</span>
                  <span className="text-xs text-muted">{a.sub}</span>
                </span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[2fr_0.8fr]">
        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Upcoming Travel" />
            <Table
              empty="No upcoming trips"
              rows={data.upcoming}
              columns={[
                {
                  key: 'traveller',
                  label: 'Traveller',
                  render: (b) => (
                    <div className="flex items-center gap-2.5">
                      <Avatar name={personName(b.traveller)} size="sm" />
                      <span className="flex flex-col">
                        <span className="font-medium">{personName(b.traveller)}</span>
                        <span className="text-xs text-muted">{b.traveller?.designation}</span>
                      </span>
                    </div>
                  ),
                },
                { key: 'route', label: 'Trip / Destination', render: (b) => <span className="flex flex-col"><span>{b.type === 'hotel' ? b.hotelName || b.destination : `${b.origin} → ${b.destination}`}</span><span className="text-xs text-muted">{b.purpose}</span></span> },
                { key: 'dates', label: 'Dates', render: (b) => `${fmtShort(b.startDate)} – ${fmtShort(b.endDate || b.startDate)}` },
                { key: 'status', label: 'Status', render: (b) => <StatusBadge status={b.status} /> },
                { key: 'type', label: 'Type', render: (b) => { const I = MIX[b.type]?.icon || Plane; return <I className="size-4 text-primary" aria-label={MIX[b.type]?.label} /> } },
              ]}
            />
          </Card>

          <Card id="approvals">
            <CardHeader title={<span className="flex items-center gap-2">Pending Approvals <Badge tone="danger">{k.pendingApprovals.value}</Badge></span>} />
            <Table
              empty="No pending approvals"
              rows={data.approvals}
              columns={[
                { key: 't', label: 'Traveller', render: (a) => <span className="flex flex-col"><span className="font-medium">{personName(a.traveller)}</span><span className="text-xs text-muted">{a.traveller?.designation}</span></span> },
                { key: 'r', label: 'Trip / Route', render: (a) => <span className="flex flex-col"><span>{a.booking?.origin} → {a.booking?.destination}</span><span className="text-xs text-muted">{a.booking?.purpose}</span></span> },
                { key: 'amount', label: 'Amount', render: (a) => inr(a.amount) },
                { key: 'p', label: 'Policy Check', render: (a) => <StatusBadge status={a.policyStatus} /> },
                { key: 'd', label: 'Requested On', render: (a) => fmtDate(a.requestedAt) },
                { key: 'x', label: 'Action', render: (a) => <Button size="sm" variant="outline" onClick={() => setReviewing(a)}>Review</Button> },
              ]}
            />
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Spend by Department" sub="This period" />
              {data.departments.length === 0 ? (
                <Empty title="No department spend yet" />
              ) : (
                <ul className="flex flex-col gap-3 px-5 pb-5">
                  {data.departments.map((d) => (
                    <li key={d.name} className="grid grid-cols-[1fr_2fr_auto] items-center gap-3 text-sm">
                      <span className="truncate">{d.name}</span>
                      <Progress value={(d.amount / deptTotal) * 100} />
                      <span className="text-xs text-muted">{inr(d.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card id="budget">
              <CardHeader title="Budget vs Actual" sub="Year to date" />
              <div className="flex flex-col gap-4 px-5 pb-5">
                <div className="flex items-end justify-between">
                  <p className="text-2xl font-bold">{k.budget.pct}%</p>
                  <p className="text-xs text-muted">
                    {compactInr(k.budget.utilised)} of {compactInr(k.budget.total)}
                  </p>
                </div>
                <Progress value={k.budget.pct} tone="success" />
                {data.budgetVsActual.map((b) => (
                  <div key={b.type} className="grid grid-cols-[1fr_1.5fr_auto] items-center gap-3 text-sm">
                    <span>{MIX[b.type].label}</span>
                    <Progress value={b.budget ? (b.actual / b.budget) * 100 : 0} tone="success" />
                    <span className="text-xs text-muted">
                      {compactInr(b.actual)} / {compactInr(b.budget)}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Ground Transport Requests" />
              <div className="grid grid-cols-3 gap-3 px-5 pb-3">
                {[
                  ['Request Received', data.ground.received, 'info'],
                  ['Supplier Confirmed', data.ground.supplierConfirmed, 'accent'],
                  ['Booking Confirmed', data.ground.confirmed, 'success'],
                ].map(([l, v, t]) => (
                  <div key={l} className="flex flex-col gap-2 rounded-lg border border-line p-3">
                    <Badge tone={t} className="self-start text-[10px]">
                      {l}
                    </Badge>
                    <p className="text-2xl font-bold">{v}</p>
                  </div>
                ))}
              </div>
              <p className="px-5 pb-5 text-xs text-muted">Cab is a request-and-fulfilment workflow. Confirmation is subject to supplier availability.</p>
            </Card>
            <Card id="invoices">
              <CardHeader title="Invoices & Payments" action={<Link to="/finance/invoices" className="text-xs font-semibold text-primary">View all</Link>} />
              <div className="grid grid-cols-2 gap-3 px-5 sm:grid-cols-4">
                {[
                  ['Total', data.invoices.total, 'text-ink'],
                  ['Paid', data.invoices.paid, 'text-success'],
                  ['Pending', data.invoices.pending, 'text-warning'],
                  ['Overdue', data.invoices.overdue, 'text-danger'],
                ].map(([l, v, c]) => (
                  <div key={l} className="flex flex-col items-center gap-1 rounded-lg border border-line p-3 text-center">
                    <span className={cn('text-xs font-semibold', c)}>{l}</span>
                    <span className="text-xl font-bold">{v.count}</span>
                    <span className="text-[11px] text-muted">{compactInr(v.amount)}</span>
                  </div>
                ))}
              </div>
              {data.invoices.nextDue && (
                <div className="m-5 flex items-center justify-between gap-3 rounded-lg bg-surface p-3 text-sm">
                  <span>
                    Next payment due on <span className="font-semibold">{fmtDate(data.invoices.nextDue.date)}</span>
                  </span>
                  <span className="font-bold">{inr(data.invoices.nextDue.amount)}</span>
                  <Button size="sm" variant="outline" onClick={() => navigate('/finance/invoices')}>
                    Pay now
                  </Button>
                </div>
              )}
            </Card>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Alerts & Notifications" />
            {data.alerts.length === 0 ? (
              <Empty title="No alerts" />
            ) : (
              <ul className="flex flex-col gap-4 px-5 pb-5">
                {data.alerts.map((a) => (
                  <li key={a.title} className="flex gap-3">
                    <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
                    <div className="flex flex-col gap-0.5 text-sm">
                      <p className="font-semibold">{a.title}</p>
                      <p className="text-xs text-muted">{a.message}</p>
                      <a href={a.link === '#invoices' ? '/finance/invoices' : a.link} className="text-xs font-semibold text-primary">
                        {a.cta}
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Recent Booking Activity" />
            {data.recentActivity.length === 0 ? (
              <Empty title="No recent activity" />
            ) : (
              <ol className="flex flex-col gap-4 px-5 pb-5">
                {data.recentActivity.map((e, i) => {
                  const I = MIX[e.bookingType]?.icon || FileText
                  return (
                    <li key={`${e.reference}-${i}`} className="flex gap-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft">
                        <I className="size-4 text-primary" aria-hidden />
                      </span>
                      <div className="flex flex-col gap-0.5 text-sm">
                        <p className="font-semibold">{e.message}</p>
                        <p className="text-xs text-muted">{e.route}</p>
                        <p className="text-xs text-muted">
                          {e.reference} · {fmtDateTime(e.at || e.createdAt)}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </Card>
        </div>
      </div>

      <ApprovalReview
        approval={reviewing}
        onClose={() => setReviewing(null)}
        onDone={(d) => {
          setReviewing(null)
          notify({ title: d === 'approve' ? 'Trip approved' : 'Trip rejected' })
          mutate()
        }}
      />
    </div>
  )
}

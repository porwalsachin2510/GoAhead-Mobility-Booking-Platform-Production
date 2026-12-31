import { Link } from 'react-router-dom'
import { AlertTriangle, Building2, CircleDollarSign, ClipboardList, Plug, RefreshCw, Users } from 'lucide-react'
import { Button } from '../../components/ui'
import { Assurance, Bar, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, age, d, dt, label, money, num, useAdmin, useAdminAction } from '../kit'

const ROLE_LABEL = {
  platform_super_admin: 'Super Admin', platform_site_admin: 'Site Admin', platform_finance: 'Finance Manager', platform_operations: 'Operations Manager',
  platform_supplier_manager: 'Supplier Manager', platform_support: 'Support Agent', platform_analyst: 'Analyst / Read-only', platform_auditor: 'Auditor',
}

function ViewAll({ to, children = 'View all' }) {
  return <Link to={to} className="text-xs font-medium text-primary hover:underline">{children}</Link>
}

export default function OverviewPage() {
  const { data, error, mutate, isValidating } = useAdmin('/overview/overview')
  const act = useAdminAction()
  return (
    <Loader data={data} error={error}>
      {data && (
        <>
          <PageHeader
            title="Platform administration"
            sub="Govern access, transactions, integrations and platform health across GoAhead Mobility."
            actions={
              <>
                <span className="text-xs text-muted">Last updated {dt(data.updatedAt)}</span>
                <Button variant="subtle" size="sm" icon={RefreshCw} loading={isValidating} onClick={() => mutate()}>Refresh</Button>
              </>
            }
          />
          <KpiGrid>
            <Kpi icon={Building2} label="Active organisations" value={num(data.kpis.activeOrganisations.value)} delta={data.kpis.activeOrganisations.delta} />
            <Kpi icon={Users} tone="success" label="Active users" value={num(data.kpis.activeUsers.value)} delta={data.kpis.activeUsers.delta} />
            <Kpi icon={ClipboardList} tone="warning" label="Bookings requiring attention" value={num(data.kpis.bookingsAttention.value)} delta={data.kpis.bookingsAttention.delta} invert />
            <Kpi icon={Plug} tone="sky" label="Supplier integrations" value={num(data.kpis.supplierIntegrations.value)} sub={`Online ${data.kpis.supplierIntegrations.online} · Degraded ${data.kpis.supplierIntegrations.degraded} · Off ${data.kpis.supplierIntegrations.off}`} />
            <Kpi icon={AlertTriangle} tone="danger" label="Open escalations" value={num(data.kpis.escalations.value)} sub={`P1 ${data.kpis.escalations.p1} · P2 ${data.kpis.escalations.p2} · P3 ${data.kpis.escalations.p3}`} />
            <Kpi icon={CircleDollarSign} tone="accent" label="Finance exceptions" value={num(data.kpis.financeExceptions.value)} sub="Recon + refunds pending" />
          </KpiGrid>

          <Panel title="System health" sub="(monitored systems)" action={<ViewAll to="/admin/monitoring">View system status</ViewAll>}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {data.health.map((h) => (
                <div key={h.key} className="flex flex-col gap-1.5 rounded-lg border border-line p-3">
                  <p className="text-sm font-semibold text-ink">{h.label}</p>
                  <p className="truncate text-xs text-muted">{h.detail}</p>
                  <div className="flex items-center justify-between gap-2">
                    <Pill value={h.status} />
                    <span className="text-xs font-medium text-ink">{h.metric}</span>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_260px]">
            <Panel title="Operations overview" sub="(requires attention)" action={<ViewAll to="/admin/operations" />}>
              <MiniTable
                rows={data.operations}
                empty="No operational exceptions right now."
                columns={[
                  { key: 'category', label: 'Category' },
                  { key: 'reference', label: 'Reference', render: (r) => <Link className="font-medium text-primary hover:underline" to={`/admin/bookings?q=${r.reference}`}>{r.reference}</Link> },
                  { key: 'product', label: 'Product', render: (r) => label(r.product) },
                  { key: 'organisation', label: 'Organisation' },
                  { key: 'state', label: 'State', render: (r) => <Pill value={r.state} /> },
                  { key: 'team', label: 'Team' },
                  { key: 'age', label: 'Age', render: (r) => age(r.ageMin) },
                ]}
              />
            </Panel>
            <Panel title="Quick actions">
              <div className="flex flex-col gap-2">
                {[['/admin/operations', 'View all exceptions'], ['/admin/bookings', 'Operations queue'], ['/admin/support', 'Support cases'], ['/admin/notifications', 'Communication center']].map(([to, l]) => (
                  <Link key={to} to={to} className="rounded-lg border border-line px-3 py-2.5 text-sm font-medium text-primary hover:bg-primary-soft">{l}</Link>
                ))}
              </div>
            </Panel>
          </div>

          <Panel title="Organisation & tenant management" action={<ViewAll to="/admin/organisations">Manage organisations</ViewAll>}>
            <MiniTable
              rows={data.tenants}
              columns={[
                { key: 'name', label: 'Organisation', render: (r) => <Link className="font-medium text-ink hover:text-primary" to={`/admin/organisations?id=${r.id}`}>{r.name}</Link> },
                { key: 'legalName', label: 'Legal entity' },
                { key: 'domain', label: 'Domain', render: (r) => <span className="flex items-center gap-2">{r.domain || '–'} {r.domainStatus && <Pill value={r.domainStatus} />}</span> },
                { key: 'products', label: 'Products', render: (r) => (r.products?.length ? r.products.map(label).join(', ') : '–') },
                { key: 'status', label: 'Account', render: (r) => <Pill value={r.status} /> },
                { key: 'contract', label: 'Contract', render: (r) => <span className="flex flex-col"><Pill value={r.contractStatus} />{r.contractEnd && <span className="text-[11px] text-muted">Ends {d(r.contractEnd)}</span>}</span> },
              ]}
            />
          </Panel>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Panel title="Users & role governance" action={<ViewAll to="/admin/users">Review permissions</ViewAll>}>
              <MiniTable
                rows={data.roles.map((r) => ({ id: r._id, ...r }))}
                columns={[
                  { key: 'role', label: 'Role', render: (r) => <span className="font-medium text-primary">{ROLE_LABEL[r.id] || label(r.id)}</span> },
                  { key: 'mfa', label: 'MFA', render: (r) => { const rec = ['platform_analyst', 'platform_support'].includes(r.id); return <Pill tone={rec ? 'info' : 'success'}>{rec ? 'Recommended' : 'Required'}</Pill> } },
                  { key: 'n', label: 'Assigned users', render: (r) => num(r.n) },
                ]}
              />
              <p className="mt-3 text-xs text-muted">All actions are backend-authorised with least-privilege access.</p>
            </Panel>
            <Panel title="Finance oversight" action={<ViewAll to="/admin/finance">View finance center</ViewAll>}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-2 rounded-lg border border-line p-3 sm:col-span-2">
                  <p className="text-xs text-muted">Credit exposure</p>
                  <p className="text-lg font-bold text-ink">{money(data.finance.creditUsed, data.finance.currency)}</p>
                  <p className="text-xs text-muted">Limit {money(data.finance.creditLimit, data.finance.currency)}</p>
                  <Bar value={data.finance.creditLimit ? (data.finance.creditUsed / data.finance.creditLimit) * 100 : 0} tone="bg-primary" />
                </div>
                {[
                  ['Overdue invoices', money(data.finance.overdueAmount, data.finance.currency), `${data.finance.overdueCount} invoices`],
                  ['Refunds pending', money(data.finance.refundsPending, data.finance.currency), `${data.finance.refundsCount} refunds`],
                  ['Statement mismatches', money(data.finance.statementMismatch, data.finance.currency), `${data.finance.mismatchCount} mismatches`],
                  ['Fee / markup (30d)', money(data.finance.feeMarkup30d, data.finance.currency), 'Revenue recognised'],
                ].map(([t, v, s]) => (
                  <div key={t} className="flex flex-col gap-1 rounded-lg border border-line p-3">
                    <p className="text-xs text-muted">{t}</p>
                    <p className="text-base font-bold text-ink">{v}</p>
                    <p className="text-xs text-muted">{s}</p>
                  </div>
                ))}
              </div>
            </Panel>
          </div>

          <Panel title="Supplier & integration overview" action={<ViewAll to="/admin/integrations">View all providers</ViewAll>}>
            <MiniTable
              rows={data.providers}
              columns={[
                { key: 'name', label: 'Provider', render: (r) => <span className="font-medium">{r.name} <span className="text-muted">({r.code})</span></span> },
                { key: 'vertical', label: 'Product area', render: (r) => label(r.vertical) },
                { key: 'environment', label: 'Environment', render: (r) => <Pill value={r.environment} /> },
                { key: 'health', label: 'Connection', render: (r) => (r.configured ? <Pill value={r.health} /> : <Pill tone="neutral">Not configured</Pill>) },
                { key: 'cap', label: 'Capabilities', render: (r) => `${Object.values(r.capabilities || {}).filter(Boolean).length} enabled` },
                { key: 'rate', label: 'Rate / Timeout', render: (r) => `${r.rateLimitPerSec || '–'} req/s · ${Math.round((r.timeoutMs || 0) / 1000)}s` },
                { key: 'review', label: 'Contract review', render: (r) => d(r.contractReviewAt) },
              ]}
            />
          </Panel>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Panel title="Support escalations" sub="(open)" action={<ViewAll to="/admin/support" />}>
              <MiniTable
                rows={data.escalationList}
                empty="No open escalations."
                columns={[
                  { key: 'caseId', label: 'Case ID', render: (r) => <Link className="font-medium text-primary hover:underline" to={`/admin/support?id=${r.id}`}>{r.caseId}</Link> },
                  { key: 'priority', label: 'Urgency', render: (r) => <Pill value={r.priority} /> },
                  { key: 'organisation', label: 'Organisation' },
                  { key: 'bookingRef', label: 'Booking' },
                  { key: 'owner', label: 'Owner', render: (r) => r.owner || 'Unassigned' },
                  { key: 'slaDueAt', label: 'SLA target', render: (r) => dt(r.slaDueAt) },
                ]}
              />
            </Panel>
            <Panel title="Security & audit activity" action={<ViewAll to="/admin/audit">View full audit log</ViewAll>}>
              <MiniTable
                rows={data.audit}
                columns={[
                  { key: 'at', label: 'Timestamp', render: (r) => dt(r.at) },
                  { key: 'actor', label: 'Actor' },
                  { key: 'action', label: 'Action', render: (r) => label(r.action) },
                  { key: 'resource', label: 'Resource' },
                  { key: 'outcome', label: 'Outcome', render: (r) => <Pill value={r.outcome} /> },
                ]}
              />
            </Panel>
          </div>

          <Panel title="Platform controls & settings" sub="(Super Admin only)" action={<ViewAll to="/admin/settings">View all settings</ViewAll>}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                ['Feature flags', `${data.controls.flagsEnabled} / ${data.controls.flagsTotal} enabled`, '/admin/settings?tab=flags'],
                ['Provider environment', label(data.controls.providerEnvironment), '/admin/settings?tab=integrations'],
                ['Notifications & comms', `${data.controls.emailConfigured ? 'Email ✓' : 'Email ✗'} · ${data.controls.smsConfigured ? 'SMS ✓' : 'SMS ✗'}`, '/admin/notifications'],
                ['Maintenance mode', data.controls.maintenance ? 'On' : 'Off', '/admin/settings?tab=infrastructure'],
                ['Emergency controls', data.controls.bookingsFrozen ? 'Bookings frozen' : 'Normal operations', '/admin/settings?tab=security'],
              ].map(([t, v, to]) => (
                <Link key={t} to={to} className="flex flex-col gap-1 rounded-lg border border-line p-3 hover:border-primary">
                  <p className="text-xs text-muted">{t}</p>
                  <p className="text-sm font-semibold text-ink">{v}</p>
                </Link>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">All sensitive changes require a reason and create an audit event.</p>
          </Panel>

          <Panel title="Recent background jobs & reconciliation queue" action={<ViewAll to="/admin/monitoring">View all jobs</ViewAll>}>
            <MiniTable
              rows={data.jobs}
              empty="No jobs have run yet."
              columns={[
                { key: 'type', label: 'Job type', render: (r) => label(r.type) },
                { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
                { key: 'attempts', label: 'Attempts', render: (r) => `${r.attempts || 0} / ${r.maxAttempts || 1}` },
                { key: 'lastRun', label: 'Last run', render: (r) => dt(r.lastRun) },
                { key: 'owner', label: 'Owner', render: (r) => r.owner || 'System' },
                { key: 'discrepancies', label: 'Discrepancies', render: (r) => r.discrepancies ?? '–' },
                { key: 'act', label: '', render: (r) => (['failed', 'dead_letter'].includes(r.status) ? <Button size="sm" variant="subtle" onClick={() => act(`/overview/jobs/${r.id}/retry`, { success: 'Job retried' })}>Retry</Button> : null) },
              ]}
            />
          </Panel>
          <Assurance>All admin actions are authorised on the server, tenant-scoped and written to the immutable audit log.</Assurance>
        </>
      )}
    </Loader>
  )
}

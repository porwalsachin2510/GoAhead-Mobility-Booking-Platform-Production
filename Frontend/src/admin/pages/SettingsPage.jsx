import { useState } from 'react'
import { AlertOctagon, CheckCircle2, Flag, KeyRound, Plug, Server, Wrench, XCircle } from 'lucide-react'
import { Button, Input, Select, Tabs } from '../../components/ui'
import { Assurance, Detail, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, dt, label, num, useAdmin, useAdminAction, useReason } from '../kit'

const SECTIONS = {
  general: ['platformName', 'timezone', 'locale', 'supportEmail', 'supportPhone', 'dateFormat', 'timeFormat'],
  localization: ['baseCurrency', 'displayCurrency', 'supportedCurrencies', 'currencyPrecision', 'exchangeRateSource'],
  tax: ['taxHandling', 'defaultMarkupModel', 'defaultMarkupPercent', 'serviceFee'],
  booking: ['enabledVerticals', 'bookingHold', 'priceRevalidation', 'policyValidation', 'autoCancelUnpaid'],
  security: ['mfaPrivileged', 'sessionIdleMinutes', 'sessionAbsoluteHours', 'lockoutAttempts', 'passwordMinLength'],
  notifications: ['defaultChannels', 'quietHours', 'marketingOptIn'],
}

function SectionEditor({ section, live, draft, save }) {
  const keys = [...new Set([...(SECTIONS[section] || []), ...Object.keys(live || {}), ...Object.keys(draft || {})])]
  const [values, setValues] = useState(() => Object.fromEntries(keys.map((k) => [k, draft?.[k] ?? live?.[k] ?? ''])))
  const toValue = (k, v) => {
    const original = live?.[k]
    if (Array.isArray(original)) return String(v).split(',').map((s) => s.trim()).filter(Boolean)
    if (typeof original === 'number') return Number(v)
    if (typeof original === 'boolean') return v === true || v === 'true'
    return v
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {keys.map((k) => {
          const v = values[k]
          const changed = draft && k in draft && JSON.stringify(draft[k]) !== JSON.stringify(live?.[k])
          return (
            <label key={k} className="flex flex-col gap-1 text-xs">
              <span className="flex items-center gap-2 font-medium text-ink">{label(k)}{changed && <Pill value="draft" tone="warning" />}</span>
              {typeof (live?.[k] ?? v) === 'boolean' ? (
                <Select value={String(v)} onChange={(e) => setValues({ ...values, [k]: e.target.value === 'true' })}><option value="true">Enabled</option><option value="false">Disabled</option></Select>
              ) : (
                <Input value={Array.isArray(v) ? v.join(', ') : v} onChange={(e) => setValues({ ...values, [k]: e.target.value })} />
              )}
            </label>
          )
        })}
      </div>
      <div><Button variant="outline" onClick={() => save(section, Object.fromEntries(keys.map((k) => [k, toValue(k, values[k])])))}>Save {label(section)} to draft</Button></div>
    </div>
  )
}

export default function SettingsPage() {
  const act = useAdminAction()
  const [ask, modal] = useReason()
  const [tab, setTab] = useState('general')
  const { data, error } = useAdmin('/settings')
  const s = data?.settings || {}
  const flags = (data?.flags || []).map((f) => ({ ...f, id: f._id }))
  const integrations = (data?.integrations || []).map((p) => ({ ...p, id: p._id }))
  const envRows = (data?.envStatus || []).map((e) => ({ ...e, id: e.key }))
  const missing = envRows.filter((e) => !e.configured).length
  const draftCount = Object.values(s.draft || {}).reduce((n, sec) => n + Object.keys(sec || {}).length, 0)
  const saveDraft = (section, values) => act('/settings/draft', { method: 'PUT', body: { [section]: values }, success: `${label(section)} saved to draft` })
  const env = data?.environment || {}
  return (
    <>
      <PageHeader crumbs={['Platform', 'Settings']} title="System Settings & Platform Configuration" sub="Platform defaults, integrations, security, feature flags and operational controls. Changes are drafted, then published with a reason."
        actions={<>
          <Button variant="outline" disabled={!draftCount} onClick={() => act('/settings/draft', { method: 'DELETE', success: 'Draft discarded' })}>Discard changes</Button>
          <Button disabled={!draftCount} onClick={() => ask({ title: `Publish ${draftCount} setting change(s)`, onConfirm: (reason) => act('/settings/publish', { body: { reason }, success: 'Settings published' }) })}>Publish changes{draftCount ? ` (${draftCount})` : ''}</Button>
        </>} />
      <Loader data={data} error={error}>
        <KpiGrid>
          <Kpi icon={Server} label="Platform environment" value={label(env.nodeEnv)} sub={`v${env.version || '–'} • config v${s.version || 1}`} />
          <Kpi icon={Plug} tone="success" label="Configured integrations" value={`${integrations.filter((i) => i.configured).length} / ${integrations.length}`} />
          <Kpi icon={Flag} tone="accent" label="Active feature flags" value={`${flags.filter((f) => f.enabled).length} / ${flags.length}`} />
          <Kpi icon={KeyRound} tone={missing ? 'warning' : 'success'} label="Environment variables" value={missing ? `${missing} missing` : 'All set'} sub="Central server .env" />
          <Kpi icon={Wrench} tone={s.maintenance?.enabled ? 'warning' : 'success'} label="Maintenance mode" value={s.maintenance?.enabled ? 'On' : 'Off'} />
          <Kpi icon={AlertOctagon} tone={s.emergency?.bookingsFrozen ? 'danger' : 'success'} label="Bookings" value={s.emergency?.bookingsFrozen ? 'Frozen' : 'Open'} />
        </KpiGrid>
        <Tabs value={tab} onChange={setTab} tabs={[...Object.keys(SECTIONS).map((k) => ({ value: k, label: label(k) })), { value: 'flags', label: 'Feature flags' }, { value: 'integrations', label: 'Integrations' }, { value: 'infrastructure', label: 'Infrastructure & .env' }, { value: 'controls', label: 'Operational controls' }]} />
        {SECTIONS[tab] && (
          <Panel title={`${label(tab)} settings`} sub={s.draft?.[tab] ? '(has unpublished draft)' : ''}>
            <SectionEditor key={`${tab}-${s.version}-${JSON.stringify(s.draft?.[tab] || {})}`} section={tab} live={s[tab]} draft={s.draft?.[tab]} save={saveDraft} />
          </Panel>
        )}
        {tab === 'flags' && (
          <Panel title="Feature flags">
            <MiniTable rows={flags} empty="No feature flags defined" columns={[
              { key: 'key', label: 'Feature', render: (r) => <span className="flex flex-col"><span className="font-medium text-ink">{r.name || label(r.key)}</span><code className="text-[10px] text-muted">{r.key}</code></span> },
              { key: 'environment', label: 'Environment', render: (r) => label(r.environment) },
              { key: 'rollout', label: 'Rollout', render: (r) => `${r.rollout ?? 100}%` },
              { key: 'owner', label: 'Owner', render: (r) => r.owner || '–' },
              { key: 'updatedAt', label: 'Updated', render: (r) => dt(r.updatedAt) },
              { key: 'enabled', label: 'Status', render: (r) => (
                <Button size="sm" variant={r.enabled ? 'subtle' : 'outline'} onClick={() => ask({ title: `${r.enabled ? 'Disable' : 'Enable'} ${r.key}`, onConfirm: (reason) => act(`/settings/flags/${r._id}`, { method: 'PATCH', body: { enabled: !r.enabled, reason }, success: 'Flag updated' }) })}>{r.enabled ? 'On' : 'Off'}</Button>
              ) },
            ]} />
          </Panel>
        )}
        {tab === 'integrations' && (
          <Panel title="Integration registry">
            <MiniTable rows={integrations} empty="No providers registered" columns={[
              { key: 'name', label: 'Provider', render: (r) => `${r.name} (${r.code})` }, { key: 'vertical', label: 'Vertical', render: (r) => label(r.vertical) },
              { key: 'environment', label: 'Environment', render: (r) => <Pill value={r.environment} /> }, { key: 'adapter', label: 'Adapter', render: (r) => r.adapter || '–' },
              { key: 'envKey', label: '.env key', render: (r) => <code className="text-[11px]">{r.envKey || '–'}</code> },
              { key: 'rate', label: 'Rate / timeout', render: (r) => `${r.rateLimitPerSec || '–'} rps • ${r.timeoutMs ? `${r.timeoutMs / 1000}s` : '–'}` },
              { key: 'configured', label: 'Credentials', render: (r) => <Pill value={r.configured ? 'configured' : 'not_configured'} tone={r.configured ? 'success' : 'warning'} /> },
            ]} />
          </Panel>
        )}
        {tab === 'infrastructure' && (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[360px_1fr]">
            <Panel title="Runtime environment">
              <Detail rows={[['Node environment', env.nodeEnv], ['App version', env.version], ['Frontend URL', env.frontendUrl], ['Backend URL', env.backendUrl], ['Timezone', env.timezone], ['Sandbox providers', env.sandboxProviders ? 'Enabled' : 'Disabled'], ['Background jobs', env.jobs ? 'Enabled' : 'Disabled']]} />
            </Panel>
            <Panel title="Central .env status" sub={`(${num(envRows.length)} keys)`}>
              <MiniTable rows={envRows} columns={[
                { key: 'key', label: 'Setting', render: (r) => <code className="text-[11px]">{r.key}</code> },
                { key: 'configured', label: 'Status', render: (r) => r.configured ? <span className="flex items-center gap-1 text-success"><CheckCircle2 className="size-3.5" aria-hidden />Set</span> : <span className="flex items-center gap-1 text-warning"><XCircle className="size-3.5" aria-hidden />Missing</span> },
                { key: 'value', label: 'Value', render: (r) => r.value === undefined ? (r.configured ? <span className="text-muted">•••••• (secret)</span> : '–') : String(r.value) || '–' },
              ]} />
              <p className="mt-3 text-[11px] text-muted">Secrets (API keys, passwords, tokens, connection strings) are never returned by the API. Edit them in <code>Backend/.env</code> (see <code>Backend/.env.example</code>) or your hosting provider's environment settings.</p>
            </Panel>
          </div>
        )}
        {tab === 'controls' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Panel title="Maintenance mode">
              <div className="flex flex-col gap-3 text-xs">
                <Detail rows={[['Status', <Pill key="m" value={s.maintenance?.enabled ? 'on' : 'off'} tone={s.maintenance?.enabled ? 'warning' : 'success'} />], ['Message', s.maintenance?.message || '–'], ['Window', s.maintenance?.window || '–']]} />
                <Button variant="outline" onClick={() => ask({ title: s.maintenance?.enabled ? 'Disable maintenance mode' : 'Enable maintenance mode', onConfirm: (reason) => act('/settings/maintenance', { body: { enabled: !s.maintenance?.enabled, reason }, success: 'Maintenance mode updated' }) })}>{s.maintenance?.enabled ? 'Turn off' : 'Turn on'}</Button>
              </div>
            </Panel>
            <Panel title="Default provider environment">
              <div className="flex flex-col gap-3 text-xs">
                <Detail rows={[['Current default', <Pill key="e" value={s.defaultProviderEnvironment || 'sandbox'} />]]} />
                <div className="flex flex-wrap gap-2">
                  {['sandbox', 'test', 'live'].filter((e) => e !== (s.defaultProviderEnvironment || 'sandbox')).map((e) => (
                    <Button key={e} size="sm" variant="outline" onClick={() => ask({ title: `Switch default provider environment to ${e}`, danger: e === 'live', onConfirm: (reason) => act('/settings/provider-environment', { body: { environment: e, reason }, success: `Default set to ${e}` }) })}>Use {label(e)}</Button>
                  ))}
                </div>
              </div>
            </Panel>
            <Panel title="Emergency controls" sub="(Super Admin only)">
              <div className="flex flex-col gap-3 text-xs">
                <Detail rows={[['Bookings', <Pill key="b" value={s.emergency?.bookingsFrozen ? 'frozen' : 'open'} tone={s.emergency?.bookingsFrozen ? 'danger' : 'success'} />], ['Last change', s.emergency?.by ? `${s.emergency.by} • ${dt(s.emergency.at)}` : '–'], ['Reason', s.emergency?.reason || '–']]} />
                <Button variant={s.emergency?.bookingsFrozen ? 'outline' : 'danger'} onClick={() => ask({ title: s.emergency?.bookingsFrozen ? 'Unfreeze all bookings' : 'Freeze all new bookings', danger: !s.emergency?.bookingsFrozen, onConfirm: (reason) => act('/settings/emergency', { body: { bookingsFrozen: !s.emergency?.bookingsFrozen, reason }, success: 'Emergency control updated' }) })}>{s.emergency?.bookingsFrozen ? 'Unfreeze bookings' : 'Freeze bookings'}</Button>
              </div>
            </Panel>
          </div>
        )}
        <Panel title="Recent settings changes">
          <MiniTable rows={(data?.changes || []).map((c, i) => ({ ...c, id: i }))} empty="No settings changes yet" columns={[
            { key: 'at', label: 'Time', render: (r) => dt(r.at) }, { key: 'actor', label: 'Actor' }, { key: 'action', label: 'Action', render: (r) => label(r.action) }, { key: 'entity', label: 'Entity' },
            { key: 'changes', label: 'Change summary', render: (r) => (r.changes || []).slice(0, 2).map((c) => `${c.field}: ${JSON.stringify(c.from) ?? '–'} → ${JSON.stringify(c.to)}`).join('; ') || '–' },
            { key: 'reason', label: 'Reason', render: (r) => r.reason || '–' },
          ]} />
        </Panel>
      </Loader>
      {modal}
      <Assurance>Secrets are managed only in the server environment and never returned to the browser. Every published change needs a reason and creates an audit event.</Assurance>
    </>
  )
}

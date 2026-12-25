import { useState } from 'react'
import useSWR from 'swr'
import { api } from '../../lib/api'
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertOctagon, Bell, CheckCircle2, Clock, Eye, MailOpen, Plus, RefreshCw, Send } from 'lucide-react'
import { Button, Checkbox, Field, Input, Modal, Pagination, Select, Tabs, Textarea } from '../../components/ui'
import { Assurance, CHART, Detail, Donut, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, dt, label, num, pct, useAdmin, useAdminAction } from '../kit'

const CHANNELS = ['email', 'sms', 'whatsapp', 'in_app']
const EMPTY_TPL = { key: '', name: '', language: 'en', channels: ['email'], subject: '', body: '', status: 'draft' }

function TemplateModal({ template, onClose }) {
  const act = useAdminAction()
  const [t, setT] = useState(template?._id ? { ...template } : EMPTY_TPL)
  const [busy, setBusy] = useState(false)
  const toggle = (c) => setT({ ...t, channels: t.channels.includes(c) ? t.channels.filter((x) => x !== c) : [...t.channels, c] })
  const save = async () => {
    setBusy(true)
    try {
      const { key, name, language, channels, subject, body, status } = t
      if (template?._id) await act(`/notifications/templates/${template._id}`, { method: 'PATCH', body: { name, language, channels, subject, body, status }, success: 'Template updated' })
      else await act('/notifications/templates', { body: { key, name, language, channels, subject, body, status }, success: 'Template created' })
      onClose()
    } catch { /* toast shown */ } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} size="lg" title={template?._id ? `Edit ${template.key}` : 'Create template'} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save template</Button></>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Template key"><Input value={t.key} disabled={Boolean(template?._id)} onChange={(e) => setT({ ...t, key: e.target.value.toUpperCase() })} placeholder="BOK-01" /></Field>
        <Field label="Name"><Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field>
        <Field label="Language"><Input value={t.language} onChange={(e) => setT({ ...t, language: e.target.value })} /></Field>
        <Field label="Status"><Select value={t.status} onChange={(e) => setT({ ...t, status: e.target.value })}><option value="draft">Draft</option><option value="published">Published</option></Select></Field>
        <div className="flex flex-wrap gap-4 sm:col-span-2">{CHANNELS.map((c) => <Checkbox key={c} label={label(c)} checked={t.channels.includes(c)} onChange={() => toggle(c)} />)}</div>
        <div className="sm:col-span-2"><Field label="Subject"><Input value={t.subject} onChange={(e) => setT({ ...t, subject: e.target.value })} placeholder="Your booking is confirmed - {{bookingRef}}" /></Field></div>
        <div className="sm:col-span-2"><Field label="Body" hint="Use {{travellerName}}, {{bookingRef}}, {{organisation}} placeholders"><Textarea rows={8} value={t.body} onChange={(e) => setT({ ...t, body: e.target.value })} /></Field></div>
      </div>
    </Modal>
  )
}

function TestModal({ rules, onClose }) {
  const act = useAdminAction()
  const [f, setF] = useState({ event: rules[0]?.event || 'booking_confirmed', recipient: '', channel: 'email' })
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try { await act('/notifications/test', { body: f, success: `Test sent to ${f.recipient}` }); onClose() } catch { /* toast shown */ } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Send test notification" footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button icon={Send} loading={busy} disabled={!f.recipient} onClick={send}>Send test</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="Event"><Select value={f.event} onChange={(e) => setF({ ...f, event: e.target.value })}>{rules.map((r) => <option key={r._id} value={r.event}>{label(r.event)}</option>)}</Select></Field>
        <Field label="Channel"><Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{['email', 'sms', 'whatsapp'].map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
        <Field label="Recipient email"><Input type="email" value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

function Deliveries() {
  const act = useAdminAction()
  const [f, setF] = useState({ status: '', channel: '', q: '' })
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState(null)
  const { data, error } = useAdmin('/notifications/deliveries', { ...f, page, limit: 10 })
  const items = (data?.items || []).map((d) => ({ ...d, id: d._id }))
  const current = items.find((d) => d.id === sel)
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_380px]">
      <Panel title="Delivery logs" action={
        <span className="flex flex-wrap gap-2">
          <Input aria-label="Search deliveries" className="h-8 w-44 text-xs" placeholder="Recipient, ID…" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage(1) }} />
          <Select aria-label="Status" className="h-8 text-xs" value={f.status} onChange={(e) => { setF({ ...f, status: e.target.value }); setPage(1) }}><option value="">All statuses</option>{['queued', 'sent', 'delivered', 'retrying', 'failed', 'bounced'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
          <Select aria-label="Channel" className="h-8 text-xs" value={f.channel} onChange={(e) => { setF({ ...f, channel: e.target.value }); setPage(1) }}><option value="">All channels</option>{CHANNELS.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select>
        </span>
      }>
        <Loader data={data} error={error}>
          <MiniTable rows={items} selected={sel} onRowClick={(r) => setSel(r.id)} empty="No deliveries match" columns={[
            { key: 'createdAt', label: 'Time', render: (r) => dt(r.createdAt) },
            { key: 'notificationId', label: 'Notification ID', render: (r) => <code className="text-[11px]">{r.notificationId}</code> },
            { key: 'event', label: 'Event', render: (r) => label(r.event) },
            { key: 'recipient', label: 'Recipient' },
            { key: 'channel', label: 'Channel', render: (r) => label(r.channel) },
            { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
            { key: 'act', label: '', render: (r) => ['failed', 'retrying', 'queued'].includes(r.status) && <Button size="sm" variant="outline" icon={RefreshCw} onClick={(e) => { e.stopPropagation(); act(`/notifications/deliveries/${r._id}/retry`, { success: 'Retry sent' }) }}>Retry</Button> },
          ]} />
          <Pagination page={page} total={data?.total || 0} limit={10} onChange={setPage} label="logs" />
        </Loader>
      </Panel>
      <Panel title="Log details">
        {current ? (
          <Detail rows={[
            ['Notification ID', current.notificationId], ['Event', label(current.event)], ['Template', current.templateKey || '–'], ['Recipient', current.recipient], ['Channel', label(current.channel)],
            ['Status', <Pill key="s" value={current.status} />], ['Provider', current.provider || '–'], ['Provider message ID', current.providerMessageId || '–'], ['Attempts', current.attempts || 0],
            ['Last attempt', dt(current.lastAttemptAt || current.updatedAt)], ['Provider response', current.error || current.providerResponse || '–'],
          ]} />
        ) : <p className="text-xs text-muted">Select a delivery to inspect its provider response and retry history.</p>}
      </Panel>
    </div>
  )
}

export default function NotificationsPage() {
  const act = useAdminAction()
  const [tab, setTab] = useState('overview')
  const [editing, setEditing] = useState(null)
  const [testing, setTesting] = useState(false)
  const [previewId, setPreviewId] = useState(null)
  const { data, error } = useAdmin('/notifications')
  const k = data?.kpis || {}
  const templates = (data?.templates || []).map((t) => ({ ...t, id: t._id }))
  const rules = (data?.rules || []).map((r) => ({ ...r, id: r._id }))
  const previewTpl = templates.find((t) => t.id === previewId) || templates[0]
  return (
    <>
      <PageHeader crumbs={['Operations', 'Notifications']} title="Notifications & Communication Management" sub="Configure event-driven communications, monitor delivery and manage provider settings."
        actions={<><Button icon={Plus} onClick={() => setEditing({})}>Create template</Button><Button variant="outline" icon={Send} onClick={() => setTesting(true)}>Send test</Button></>} />
      <Loader data={data} error={error}>
        <KpiGrid>
          <Kpi icon={Bell} label="Notifications today" value={num(k.total)} />
          <Kpi icon={CheckCircle2} tone="success" label="Delivered" value={num(k.delivered)} sub={`${pct(k.deliveryRate)} success rate`} />
          <Kpi icon={AlertOctagon} tone="danger" label="Delivery failed" value={num(k.failed)} />
          <Kpi icon={Clock} tone="warning" label="Pending / retrying" value={num(k.pending)} />
          <Kpi icon={MailOpen} tone="accent" label="Opened" value={num(k.opened)} />
        </KpiGrid>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Panel title="Channel health">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 xl:grid-cols-1">
              {(data?.providers || []).map((p) => (
                <div key={p.channel} className="flex items-center justify-between rounded-lg border border-line p-3 text-xs">
                  <div className="flex flex-col"><span className="font-semibold text-ink">{label(p.channel)}</span><span className="text-muted">{label(p.provider)} {p.from ? `• ${p.from}` : ''}</span></div>
                  <Pill value={p.configured ? 'healthy' : 'not_configured'} />
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-muted">Provider credentials are read from the central server <code>.env</code> and never shown here.</p>
          </Panel>
          <Panel title="Notification activity" sub="(last 7 days)">
            <div className="h-52">
              {data?.trend?.length ? (
                <ResponsiveContainer>
                  <AreaChart data={data.trend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={36} allowDecimals={false} />
                    <Tooltip /><Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area type="monotone" dataKey="sent" name="Sent" stroke={CHART[0]} fill={CHART[0]} fillOpacity={0.12} />
                    <Area type="monotone" dataKey="delivered" name="Delivered" stroke={CHART[1]} fill={CHART[1]} fillOpacity={0.12} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : <p className="py-10 text-center text-xs text-muted">No notifications sent in the last 7 days</p>}
            </div>
          </Panel>
          <Panel title="Delivery by channel" sub="(today)">
            <Donut center={num(k.total)} sub="Total sent" data={(data?.byChannel || []).map((c) => ({ name: label(c.channel), value: c.count }))} />
          </Panel>
        </div>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Event rules & templates' }, { value: 'logs', label: 'Delivery logs' }, { value: 'audit', label: 'Failures & audit' }]} />
        {tab === 'overview' && (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_1fr_380px]">
            <Panel title="Event trigger rules">
              <MiniTable rows={rules} empty="No rules configured" columns={[
                { key: 'event', label: 'Event', render: (r) => label(r.event) },
                { key: 'recipient', label: 'Recipient', render: (r) => r.recipients?.join(', ') || label(r.recipient) || '–' },
                { key: 'channels', label: 'Channels', render: (r) => (r.channels || []).map(label).join(', ') },
                { key: 'templateKey', label: 'Template', render: (r) => r.templateKey || '–' },
                { key: 'active', label: 'Status', render: (r) => (
                  <Button size="sm" variant={r.active ? 'subtle' : 'outline'} onClick={() => act(`/notifications/rules/${r._id}`, { method: 'PATCH', body: { active: !r.active }, success: r.active ? 'Rule paused' : 'Rule activated' })}>{r.active ? 'Active' : 'Paused'}</Button>
                ) },
              ]} />
            </Panel>
            <Panel title="Template library">
              <MiniTable rows={templates} selected={previewTpl?.id} onRowClick={(r) => setPreviewId(r.id)} empty="No templates yet" columns={[
                { key: 'name', label: 'Template', render: (r) => <span className="flex flex-col"><span className="font-medium text-ink">{r.name}</span><code className="text-[10px] text-muted">{r.key}</code></span> },
                { key: 'channels', label: 'Channels', render: (r) => (r.channels || []).map(label).join(', ') },
                { key: 'version', label: 'Version', render: (r) => `v${r.version || 1}` },
                { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
                { key: 'edit', label: '', render: (r) => <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setEditing(r) }}>Edit</Button> },
              ]} />
            </Panel>
            <TemplatePreview template={previewTpl} />
          </div>
        )}
        {tab === 'logs' && <Deliveries />}
        {tab === 'audit' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Failed jobs" sub="(needs attention, 7 days)">
              <MiniTable rows={(data?.failed || []).map((f, i) => ({ ...f, id: i }))} empty="No failed deliveries" columns={[
                { key: 'template', label: 'Template', render: (r) => r.template || '–' }, { key: 'channel', label: 'Channel', render: (r) => label(r.channel) }, { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> }, { key: 'count', label: 'Count', className: 'text-right' },
              ]} />
            </Panel>
            <Panel title="Audit trail" sub="(recent changes)">
              <MiniTable rows={(data?.audit || []).map((a, i) => ({ ...a, id: i }))} empty="No notification changes yet" columns={[
                { key: 'action', label: 'Action', render: (r) => label(r.action) }, { key: 'entity', label: 'Entity' }, { key: 'actor', label: 'Actor' }, { key: 'at', label: 'Time', render: (r) => dt(r.at) },
              ]} />
            </Panel>
          </div>
        )}
      </Loader>
      {editing && <TemplateModal template={editing} onClose={() => setEditing(null)} />}
      {testing && <TestModal rules={rules} onClose={() => setTesting(false)} />}
      <Assurance>Communications are transactional unless a traveller has opted in to marketing. Permanent bounces are suppressed, personal data is masked and every rule or template change is audited.</Assurance>
    </>
  )
}

function TemplatePreview({ template }) {
  const { data: out } = useSWR(template ? `/admin/notifications/templates/${template._id}/preview?v=${template.version || 1}` : null, (key) => api(key.split('?')[0], { method: 'POST', body: {} }))
  return (
    <Panel title="Template preview" action={template && <Pill value={template.status} />}>
      {!template ? <p className="text-xs text-muted">Create a template to preview it.</p> : !out ? <p className="text-xs text-muted">Rendering…</p> : (
        <div className="flex flex-col gap-3 text-sm">
          <span className="flex items-center gap-2 text-xs text-muted"><Eye className="size-3.5" aria-hidden />Rendered with sample traveller data</span>
          <div className="rounded-lg border border-line p-3"><span className="text-xs text-muted">Subject</span><p className="font-semibold text-ink">{out.subject || '(no subject)'}</p></div>
          <div className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-surface-2 p-3 text-xs leading-relaxed text-ink">{out.body}</div>
        </div>
      )}
    </Panel>
  )
}

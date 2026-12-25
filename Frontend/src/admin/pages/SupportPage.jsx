import { useState } from 'react'
import { AlertTriangle, Inbox, Plus, Siren, Truck } from 'lucide-react'
import { Button, Input, Modal, Pagination, Select, Tabs, Textarea } from '../../components/ui'
import { Assurance, Bar, Detail, Donut, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, age, dt, label, useAdmin, useAdminAction } from '../kit'

const VIEWS = [
  ['all', 'All cases'], ['unassigned', 'Unassigned'], ['mine', 'My queue'], ['waiting_customer', 'Waiting on customer'],
  ['waiting_supplier', 'Waiting on supplier'], ['escalated', 'Escalated'], ['resolved', 'Resolved'],
]
const PRIORITIES = ['low', 'medium', 'high', 'critical']
const CHANNELS = ['email', 'web', 'phone', 'whatsapp', 'other']
const EMPTY = { q: '', priority: '', channel: '', category: '' }

function NewCase({ open, onClose }) {
  const act = useAdminAction()
  const [f, setF] = useState({ title: '', category: '', priority: 'medium', channel: 'web', bookingRef: '', summary: '', requesterName: '', requesterEmail: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async () => {
    await act('/support', { body: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')), success: 'Case created' })
    onClose()
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create support case"
      footer={<><Button variant="subtle" onClick={onClose}>Cancel</Button><Button disabled={f.title.length < 3 || f.category.length < 2} onClick={submit}>Create case</Button></>}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">Title<Input value={f.title} onChange={set('title')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Category<Input value={f.category} onChange={set('category')} placeholder="e.g. Flight change request" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Booking reference<Input value={f.bookingRef} onChange={set('bookingRef')} placeholder="Optional" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Priority<Select value={f.priority} onChange={set('priority')}>{PRIORITIES.map((p) => <option key={p} value={p}>{label(p)}</option>)}</Select></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Channel<Select value={f.channel} onChange={set('channel')}>{CHANNELS.map((p) => <option key={p} value={p}>{label(p)}</option>)}</Select></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Requester name<Input value={f.requesterName} onChange={set('requesterName')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Requester email<Input type="email" value={f.requesterEmail} onChange={set('requesterEmail')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">Issue summary<Textarea value={f.summary} onChange={set('summary')} /></label>
      </div>
    </Modal>
  )
}

function CaseDetail({ id, me }) {
  const { data, error } = useAdmin(`/support/${id}`)
  const act = useAdminAction()
  const [tab, setTab] = useState('details')
  const [note, setNote] = useState('')
  const [assignee, setAssignee] = useState('')
  const c = data?.case
  const patch = (body, success) => act(`/support/${id}`, { method: 'PATCH', body, success })
  const closed = c?.status === 'closed'
  return (
    <Panel title={c?.caseId || 'Case'} className="xl:sticky xl:top-4">
      <Loader data={data} error={error}>
        {c && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-ink">{c.title}</span>
              <Pill value={c.priority} />
              <Pill value={c.status} />
            </div>
            <Tabs value={tab} onChange={setTab} tabs={[{ value: 'details', label: 'Case details' }, { value: 'timeline', label: 'Timeline' }, { value: 'messages', label: `Messages (${c.messages?.length || 0})` }]} />
            {tab === 'details' && (
              <Detail
                rows={[
                  ['Organisation', c.organization?.legalName],
                  ['Linked booking', c.booking ? `${c.booking.reference} · ${label(c.booking.type)}` : c.bookingRef],
                  c.booking && ['Trip', c.booking.hotelName || `${c.booking.origin || '–'} → ${c.booking.destination || '–'}`],
                  ['Supplier', c.supplierName],
                  ['Requester', `${c.requesterName || '–'}${c.requesterEmail ? ` · ${c.requesterEmail}` : ''}`],
                  ['Channel', label(c.channel)],
                  ['Category', c.category],
                  ['Assigned to', c.assignedTo || 'Unassigned'],
                  ['Team', c.team],
                  ['Escalation level', c.escalationLevel || 0],
                  ['SLA due', `${dt(c.slaDueAt)}${!c.resolvedAt && c.slaDueAt ? ` (${new Date(c.slaDueAt) > Date.now() ? `${age((new Date(c.slaDueAt) - Date.now()) / 60000)} left` : 'breached'})` : ''}`],
                  ['Created', dt(c.createdAt)],
                  c.summary && ['Issue summary', c.summary],
                  c.impact && ['Impact', c.impact],
                ]}
              />
            )}
            {tab === 'timeline' && (
              <ol className="flex flex-col gap-2 border-l border-line pl-3 text-xs">
                {[...(c.timeline || [])].reverse().map((t, i) => (
                  <li key={i} className="flex flex-col">
                    <span className="text-ink">{t.message}</span>
                    <span className="text-[11px] text-muted">{dt(t.at || t.createdAt)} · {t.by}</span>
                  </li>
                ))}
              </ol>
            )}
            {tab === 'messages' && (
              <ul className="flex flex-col gap-2 text-xs">
                {(c.messages || []).length === 0 && <li className="text-muted">No messages yet</li>}
                {(c.messages || []).map((m, i) => (
                  <li key={i} className="flex flex-col gap-1 rounded-lg border border-line p-2">
                    <span className="flex items-center gap-2 font-medium text-ink">{m.author}{m.internal && <Pill tone="neutral">Internal</Pill>}</span>
                    <span className="leading-relaxed text-muted">{m.body}</span>
                    <span className="text-[11px] text-muted">{dt(m.at || m.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
            {!closed && (
              <div className="flex flex-col gap-3 border-t border-line pt-4">
                <div className="flex gap-2">
                  <Input aria-label="Assign to agent" value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="Agent name" />
                  <Button size="sm" variant="outline" disabled={!assignee.trim()} onClick={() => patch({ assignedTo: assignee.trim() }, 'Case reassigned')}>Reassign</Button>
                  <Button size="sm" variant="subtle" onClick={() => patch({ assignedTo: `${me.firstName} ${me.lastName}` }, 'Assigned to you')}>Take</Button>
                </div>
                <Textarea aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add an internal note or resolution summary" />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={!note.trim()} onClick={async () => { await patch({ note: note.trim() }, 'Note added'); setNote('') }}>Add internal note</Button>
                  <Button size="sm" variant="outline" onClick={() => patch({ status: 'waiting_customer', note: note.trim() || undefined }, 'Requested more info')}>Request info</Button>
                  <Button size="sm" variant="outline" onClick={() => patch({ escalate: true }, 'Case escalated')}>Escalate</Button>
                  <Select aria-label="Change priority" className="h-8 w-auto text-xs" value="" onChange={(e) => e.target.value && patch({ priority: e.target.value }, 'Priority updated')}>
                    <option value="">Priority…</option>
                    {PRIORITIES.map((p) => <option key={p} value={p}>{label(p)}</option>)}
                  </Select>
                  <Button size="sm" onClick={async () => { await patch({ status: 'resolved', note: note.trim() || undefined }, 'Case resolved'); setNote('') }}>Resolve case</Button>
                  {c.status === 'resolved' && <Button size="sm" variant="subtle" onClick={() => patch({ status: 'closed' }, 'Case closed')}>Close case</Button>}
                </div>
              </div>
            )}
          </div>
        )}
      </Loader>
    </Panel>
  )
}

export default function SupportPage() {
  const { data: me } = useAdmin('/me')
  const [view, setView] = useState('all')
  const [draft, setDraft] = useState(EMPTY)
  const [applied, setApplied] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [sel, setSel] = useState(null)
  const [creating, setCreating] = useState(false)
  const { data, error } = useAdmin('/support', { ...applied, view, page, limit: 10 })
  const items = (data?.items || []).map((c) => ({ ...c, id: c._id }))
  const selected = sel || items[0]?.id
  const k = data?.kpis || {}
  const tabs = data?.tabs || {}
  const maxCat = Math.max(1, ...(data?.byCategory || []).map((c) => c.count))
  const maxLoad = Math.max(1, ...(data?.workload || []).map((c) => c.count))

  return (
    <>
      <PageHeader
        crumbs={['Operations', 'Support Cases']}
        title="Customer Support & Service Operations"
        sub="Resolve traveller issues, coordinate suppliers and monitor service commitments across all booking channels."
        actions={<Button icon={Plus} onClick={() => setCreating(true)}>New case</Button>}
      />
      <KpiGrid cols={4}>
        <Kpi icon={Inbox} label="Open cases" value={k.open ?? '–'} />
        <Kpi icon={Siren} tone="danger" label="Urgent / Critical" value={k.urgent ?? '–'} />
        <Kpi icon={AlertTriangle} tone="warning" label="SLA at risk (4h)" value={k.atRisk ?? '–'} />
        <Kpi icon={Truck} tone="accent" label="Awaiting supplier" value={k.supplier ?? '–'} />
      </KpiGrid>
      <Tabs
        value={view}
        onChange={(v) => { setView(v); setPage(1); setSel(null) }}
        tabs={VIEWS.map(([value, l]) => ({ value, label: value === 'all' || value === 'mine' ? l : `${l} (${tabs[value] || 0})` }))}
      />
      <Filters onReset={() => { setDraft(EMPTY); setApplied(EMPTY); setPage(1) }}>
        <FilterField label="Search"><Input value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} placeholder="Case ID, booking ref, requester" /></FilterField>
        <FilterField label="Severity">
          <Select value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })}>
            <option value="">All severities</option>
            {PRIORITIES.map((p) => <option key={p} value={p}>{label(p)}</option>)}
          </Select>
        </FilterField>
        <FilterField label="Channel">
          <Select value={draft.channel} onChange={(e) => setDraft({ ...draft, channel: e.target.value })}>
            <option value="">All channels</option>
            {CHANNELS.map((p) => <option key={p} value={p}>{label(p)}</option>)}
          </Select>
        </FilterField>
        <Button size="sm" onClick={() => { setApplied(draft); setPage(1); setSel(null) }}>Apply filters</Button>
      </Filters>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_420px]">
        <Panel title="Cases" sub={data ? `(${data.total})` : ''}>
          <Loader data={data} error={error}>
            <MiniTable
              rows={items}
              selected={selected}
              onRowClick={(r) => setSel(r.id)}
              empty="No cases in this view"
              columns={[
                { key: 'caseId', label: 'Case ID', render: (r) => <span className="font-medium text-primary">{r.caseId}</span> },
                { key: 'priority', label: 'Priority', render: (r) => <Pill value={r.priority} /> },
                { key: 'category', label: 'Category' },
                { key: 'bookingRef', label: 'Booking ref' },
                { key: 'org', label: 'Organisation', render: (r) => r.organization?.legalName || '–' },
                { key: 'channel', label: 'Channel', render: (r) => label(r.channel) },
                { key: 'assignedTo', label: 'Assigned to', render: (r) => r.assignedTo || 'Unassigned' },
                { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
                { key: 'slaDueAt', label: 'SLA due', render: (r) => dt(r.slaDueAt) },
              ]}
            />
            {data && <div className="mt-3"><Pagination page={data.page} total={data.total} limit={data.limit} onChange={setPage} label="cases" /></div>}
          </Loader>
        </Panel>
        {selected && me && <CaseDetail key={selected} id={selected} me={me.user || me} />}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="SLA performance" sub="(7 days)">
          <Donut
            center={data?.sla?.total ? `${Math.round((data.sla.met / data.sla.total) * 100)}%` : '–'}
            sub="Met SLA"
            data={[
              { name: 'Met SLA', value: data?.sla?.met || 0, color: 'var(--color-success)' },
              { name: 'Breached', value: data?.sla?.breached || 0, color: 'var(--color-danger)' },
              { name: 'Open in SLA', value: Math.max(0, (data?.sla?.total || 0) - (data?.sla?.met || 0) - (data?.sla?.breached || 0)), color: 'var(--color-warning)' },
            ]}
          />
        </Panel>
        <Panel title="Case volume by category" sub="(7 days)">
          <ul className="flex flex-col gap-2 text-xs">
            {(data?.byCategory || []).map((c) => (
              <li key={c.category} className="flex flex-col gap-1">
                <span className="flex justify-between"><span className="text-ink">{c.category}</span><span className="text-muted">{c.count}</span></span>
                <Bar value={(c.count / maxCat) * 100} tone="bg-primary" />
              </li>
            ))}
            {!data?.byCategory?.length && <li className="text-muted">No cases this week</li>}
          </ul>
        </Panel>
        <Panel title="Cases by channel" sub="(7 days)">
          <Donut center={(data?.byChannel || []).reduce((s, c) => s + c.count, 0)} sub="Total" data={(data?.byChannel || []).map((c) => ({ name: label(c.channel), value: c.count }))} />
        </Panel>
        <Panel title="Agent workload">
          <ul className="flex flex-col gap-2 text-xs">
            {(data?.workload || []).map((w) => (
              <li key={w.agent} className="flex flex-col gap-1">
                <span className="flex justify-between"><span className="text-ink">{w.agent}</span><span className="text-muted">{w.count}</span></span>
                <Bar value={(w.count / maxLoad) * 100} tone="bg-primary" />
              </li>
            ))}
            {!data?.workload?.length && <li className="text-muted">No assigned open cases</li>}
          </ul>
        </Panel>
        <Panel title="Supplier escalation queue">
          <MiniTable rows={(data?.supplierQueue || []).map((s) => ({ ...s, id: s.supplier }))} empty="No supplier escalations" columns={[{ key: 'supplier', label: 'Supplier' }, { key: 'count', label: 'Escalated cases', className: 'text-right' }]} />
        </Panel>
        <Panel title="Recently resolved" sub="(7 days)">
          <MiniTable rows={(data?.resolved || []).map((r) => ({ ...r, id: r._id }))} empty="Nothing resolved this week" columns={[{ key: 'caseId', label: 'Case' }, { key: 'title', label: 'Title' }, { key: 'resolvedAt', label: 'Resolved', render: (r) => dt(r.resolvedAt) }]} />
        </Panel>
        <Panel title="Customer feedback" className="md:col-span-2">
          {data?.feedback?.count ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex flex-col">
                <span className="text-3xl font-bold text-ink">{data.feedback.average}<span className="text-base text-muted"> / 5</span></span>
                <span className="text-xs text-muted">Based on {data.feedback.count} ratings</span>
              </div>
              <ul className="flex flex-1 flex-col gap-1 text-xs">
                {[5, 4, 3, 2, 1].map((s) => {
                  const n = data.feedback.distribution.find((x) => x.stars === s)?.count || 0
                  return (
                    <li key={s} className="flex items-center gap-2">
                      <span className="w-6 text-muted">{s}</span>
                      <Bar value={(n / data.feedback.count) * 100} tone="bg-primary" />
                      <span className="w-10 text-right text-muted">{Math.round((n / data.feedback.count) * 100)}%</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-muted">No feedback ratings yet</p>
          )}
        </Panel>
      </div>
      <NewCase open={creating} onClose={() => setCreating(false)} />
      <Assurance>All case actions, communications and manual interventions are audited. Traveller data is masked and access is role-restricted.</Assurance>
    </>
  )
}

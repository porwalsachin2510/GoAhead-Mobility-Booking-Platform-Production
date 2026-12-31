import { useState } from 'react'
import { Bar as RBar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, CreditCard, Download, FileWarning, Plus, Receipt, RotateCcw, Wallet } from 'lucide-react'
import { Button, Input, Modal, Pagination, Select, Tabs } from '../../components/ui'
import { Assurance, Bar, CHART, Detail, Donut, FilterField, Filters, Kpi, KpiGrid, Loader, MiniTable, PageHeader, Panel, Pill, d, download, label, money, num, qs, useAdmin, useAdminAction, useReason } from '../kit'

const EMPTY = { organization: '', currency: '', status: '', from: '', to: '', q: '' }
const INV_STATUS = ['issued', 'due', 'partially_paid', 'overdue', 'paid', 'void']
const LEDGER_TYPES = ['credit_note', 'adjustment', 'journal', 'write_off']

function InvoiceDetail({ id }) {
  const { data, error } = useAdmin(`/finance/invoices/${id}`)
  const inv = data?.invoice
  return (
    <Panel title="Selected invoice" className="xl:sticky xl:top-4">
      <Loader data={data} error={error}>
        {inv && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-ink">{inv.number}</span>
              <Pill value={inv.status} />
            </div>
            <Detail
              rows={[
                ['Invoice date', d(inv.issuedAt)],
                ['Due date', d(inv.dueDate)],
                ['Billing entity', inv.billingEntity],
                ['Billing address', inv.billingAddress],
                ['Tax ID', inv.taxId || '–'],
                inv.description && ['Description', inv.description],
                ['Total amount', money(inv.amount, inv.currency)],
                ['Amount paid', money(inv.paid, inv.currency)],
                ['Amount due', <span key="due" className={inv.due > 0 ? 'text-danger' : 'text-success'}>{money(inv.due, inv.currency)}</span>],
                ['Ageing', inv.ageingDays > 0 ? `${inv.ageingDays} days overdue` : 'Not overdue'],
              ]}
            />
            <div className="flex flex-col gap-2 border-t border-line pt-3">
              <span className="text-xs font-semibold text-ink">Payments ({data.payments.length})</span>
              {data.payments.length === 0 && <span className="text-xs text-muted">No payments recorded against this invoice</span>}
              {data.payments.map((p) => (
                <div key={p._id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-ink">{p.reference} · {label(p.provider)}</span>
                  <span className="flex items-center gap-2">{money(p.amount, p.currency)} <Pill value={p.settlementStatus} /></span>
                </div>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed text-muted">Invoice snapshots are immutable and preserved for audit. Corrections are posted as credit notes or adjustments.</p>
          </div>
        )}
      </Loader>
    </Panel>
  )
}

function LedgerModal({ open, onClose, orgs }) {
  const act = useAdminAction()
  const [f, setF] = useState({ organization: '', type: 'credit_note', relatedRef: '', amount: '', currency: 'INR', reason: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const valid = f.organization && Number(f.amount) !== 0 && !Number.isNaN(Number(f.amount)) && f.currency.length === 3 && f.reason.trim().length >= 5
  const submit = async () => {
    await act('/finance/ledger', { body: { ...f, amount: Number(f.amount), currency: f.currency.toUpperCase(), relatedRef: f.relatedRef || undefined, reason: f.reason.trim() }, success: 'Ledger entry posted' })
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title="Post ledger entry" footer={<><Button variant="subtle" onClick={onClose}>Cancel</Button><Button disabled={!valid} onClick={submit}>Post entry</Button></>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">Organisation
          <Select value={f.organization} onChange={set('organization')}><option value="">Select organisation</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Type
          <Select value={f.type} onChange={set('type')}>{LEDGER_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Related invoice / booking<Input value={f.relatedRef} onChange={set('relatedRef')} placeholder="Optional" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Amount (negative for credits)<Input type="number" step="0.01" value={f.amount} onChange={set('amount')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">Currency<Input maxLength={3} value={f.currency} onChange={set('currency')} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted sm:col-span-2">Reason (audited)<Input value={f.reason} onChange={set('reason')} placeholder="Minimum 5 characters" /></label>
      </div>
    </Modal>
  )
}

export default function FinancePage() {
  const { data: me } = useAdmin('/me')
  const orgs = me?.organisations || []
  const [draft, setDraft] = useState(EMPTY)
  const [applied, setApplied] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [payPage, setPayPage] = useState(1)
  const [sel, setSel] = useState(null)
  const [tab, setTab] = useState('refunds')
  const [ledgerOpen, setLedgerOpen] = useState(false)
  const [ask, reasonModal] = useReason()
  const act = useAdminAction()

  const scope = applied.organization ? { organization: applied.organization } : {}
  const { data: sum, error: sumErr } = useAdmin('/finance/summary', scope)
  const { data: inv, error: invErr } = useAdmin('/finance/invoices', { ...applied, page, limit: 10 })
  const { data: pay } = useAdmin('/finance/payments', { ...scope, page: payPage, limit: 5 })
  const { data: refunds } = useAdmin('/finance/refunds', { ...scope, limit: 8 })
  const { data: ledger } = useAdmin('/finance/ledger', { ...scope, limit: 8 })
  const { data: stmts } = useAdmin('/finance/statements')

  const k = sum?.kpis || {}
  const invoices = inv?.items || []
  const selected = sel || invoices[0]?.id
  const exportCsv = () => download(`/finance/invoices/export${qs(applied)}`, 'invoices.csv')

  const refundAction = (r, action) =>
    ask({
      title: action === 'reject' ? 'Reject refund' : action === 'process' ? 'Process refund' : 'Confirm supplier refund',
      description: action === 'process' ? `Processing issues a credit note of ${money(r.requested, r.currency)} for ${r.bookingRef}.` : `Refund ${r.reference} for booking ${r.bookingRef}.`,
      danger: action === 'reject',
      confirmLabel: label(action === 'supplier_confirmed' ? 'mark_supplier_confirmed' : action),
      onConfirm: (reason) => act(`/finance/refunds/${r._id}`, { method: 'PATCH', body: { action, reason }, success: 'Refund updated' }),
    })

  const statementAction = (s, status) =>
    ask({
      title: `Mark statement ${label(status)}`,
      description: `${s.supplierName} · ${s.period} · variance ${money(s.variance, s.currency)}`,
      onConfirm: (reason) => act(`/finance/statements/${s._id}`, { method: 'PATCH', body: { status, reason }, success: 'Statement updated' }),
    })

  return (
    <>
      <PageHeader
        crumbs={['Finance']}
        title="Platform-wide finance administration"
        sub="Monitor company credit, invoices, payments, refunds and supplier reconciliation across organisations."
        actions={
          <>
            <Button variant="outline" icon={Download} onClick={exportCsv}>Export CSV</Button>
            <Button icon={Plus} onClick={() => setLedgerOpen(true)}>Ledger entry</Button>
          </>
        }
      />
      <Loader data={sum} error={sumErr}>
        <KpiGrid>
          <Kpi icon={Wallet} label="Total outstanding" value={money(k.outstanding)} sub={`${num(k.invoices)} open invoices`} />
          <Kpi icon={CreditCard} tone="success" label="Credit exposure" value={money(k.creditExposure)} sub="Combined limits" />
          <Kpi icon={FileWarning} tone="warning" label="Overdue invoices" value={money(k.overdue)} sub={`${num(k.overdueCount)} invoices`} />
          <Kpi icon={RotateCcw} tone="accent" label="Refunds pending" value={money(k.refundsPending)} sub={`${num(k.refundsCount)} refunds`} />
          <Kpi icon={AlertTriangle} tone="danger" label="Reconciliation exceptions" value={money(k.reconciliation)} sub={`${num(k.reconCount)} statements`} />
          <Kpi icon={Receipt} tone="sky" label="Payments requiring review" value={num(k.paymentsReview)} sub="Failed or exceptions" />
        </KpiGrid>
      </Loader>

      <Filters onReset={() => { setDraft(EMPTY); setApplied(EMPTY); setPage(1); setSel(null) }}>
        <FilterField label="Organisation">
          <Select value={draft.organization} onChange={(e) => setDraft({ ...draft, organization: e.target.value })}>
            <option value="">All organisations</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </FilterField>
        <FilterField label="Billing currency">
          <Select value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })}>
            <option value="">All currencies</option>
            {['INR', 'USD', 'SGD', 'AED', 'EUR', 'GBP', 'KWD', 'NPR'].map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </FilterField>
        <FilterField label="Invoice status">
          <Select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
            <option value="">All</option>
            {INV_STATUS.filter((s) => s !== 'overdue').map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </Select>
        </FilterField>
        <FilterField label="Issued from"><Input type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></FilterField>
        <FilterField label="Issued to"><Input type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></FilterField>
        <FilterField label="Search"><Input value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} placeholder="Invoice number" /></FilterField>
        <Button size="sm" onClick={() => { setApplied(draft); setPage(1); setSel(null) }}>Apply filters</Button>
      </Filters>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-4">
          <Panel title="Invoices & receivables" sub={inv ? `(${num(inv.total)})` : ''}>
            <Loader data={inv} error={invErr}>
              <MiniTable
                rows={invoices}
                selected={selected}
                onRowClick={(r) => setSel(r.id)}
                empty="No invoices match these filters"
                columns={[
                  { key: 'number', label: 'Invoice no.', render: (r) => <span className="font-medium text-primary">{r.number}</span> },
                  { key: 'organisation', label: 'Organisation' },
                  { key: 'issuedAt', label: 'Issue date', render: (r) => d(r.issuedAt) },
                  { key: 'dueDate', label: 'Due date', render: (r) => d(r.dueDate) },
                  { key: 'amount', label: 'Amount', className: 'text-right', render: (r) => money(r.amount, r.currency) },
                  { key: 'paid', label: 'Paid', className: 'text-right', render: (r) => money(r.paid, r.currency) },
                  { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
                  { key: 'ageingDays', label: 'Ageing', render: (r) => (r.ageingDays > 0 ? <span className="text-danger">{r.ageingDays} days</span> : '–') },
                ]}
              />
              {inv && <div className="mt-3"><Pagination page={inv.page} total={inv.total} limit={inv.limit} onChange={setPage} label="invoices" /></div>}
            </Loader>
          </Panel>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Credit exposure overview">
              {sum && (
                <div className="flex flex-col gap-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col"><span className="text-muted">Credit limit</span><span className="text-base font-bold text-ink">{money(sum.credit.limit)}</span></div>
                    <div className="flex flex-col"><span className="text-muted">Used credit</span><span className="text-base font-bold text-ink">{money(sum.credit.used)}</span></div>
                  </div>
                  <Bar value={sum.credit.utilisation} tone="bg-primary" />
                  <span className="text-muted">{sum.credit.utilisation}% utilised · {money(sum.credit.available)} available</span>
                </div>
              )}
            </Panel>
            <Panel title="Receivables ageing">
              <Donut
                center={money(sum?.kpis?.outstanding || 0)}
                sub="Outstanding"
                data={(sum?.ageing || []).map((a, i) => ({ name: a.label, value: a.amount, display: money(a.amount), color: ['var(--color-success)', 'var(--color-primary)', 'var(--color-warning)', 'var(--color-accent)', 'var(--color-danger)'][i] }))}
              />
            </Panel>
          </div>
        </div>
        {selected && <InvoiceDetail key={selected} id={selected} />}
      </div>

      <Panel title="Payment transactions" sub={pay ? `(${num(pay.total)})` : ''}>
        <MiniTable
          rows={(pay?.items || []).map((p) => ({ ...p, id: p._id }))}
          empty="No payments recorded"
          columns={[
            { key: 'reference', label: 'Payment ref', render: (r) => <span className="font-medium text-primary">{r.reference}</span> },
            { key: 'bookingRef', label: 'Booking ref' },
            { key: 'org', label: 'Organisation', render: (r) => r.organization?.tradingName || r.organization?.legalName || '–' },
            { key: 'provider', label: 'Provider / method', render: (r) => `${label(r.provider)}${r.method ? ` (${label(r.method)})` : ''}` },
            { key: 'amount', label: 'Amount', className: 'text-right', render: (r) => money(r.amount, r.currency) },
            { key: 'authStatus', label: 'Auth', render: (r) => <Pill value={r.authStatus} /> },
            { key: 'settlementStatus', label: 'Settlement', render: (r) => <Pill value={r.settlementStatus} /> },
            { key: 'reconciliation', label: 'Reconciliation', render: (r) => <Pill value={r.reconciliation} /> },
          ]}
        />
        {pay && pay.total > pay.limit && <div className="mt-3"><Pagination page={pay.page} total={pay.total} limit={pay.limit} onChange={setPayPage} label="payments" /></div>}
      </Panel>

      <Card2Tabs tab={tab} setTab={setTab} refunds={refunds} ledger={ledger} stmts={stmts} refundAction={refundAction} statementAction={statementAction} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Payment status distribution">
          <Donut center={num((sum?.paymentStatus || []).reduce((s, p) => s + p.count, 0))} sub="Total payments" data={(sum?.paymentStatus || []).map((p) => ({ name: label(p.status), value: p.count }))} />
        </Panel>
        <Panel title="Monthly billing vs supplier spend">
          <div className="h-56">
            {sum?.monthly?.length ? (
              <ResponsiveContainer>
                <BarChart data={sum.monthly}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={60} />
                  <Tooltip formatter={(v) => money(v)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <RBar dataKey="billed" name="Billed" fill={CHART[0]} radius={[3, 3, 0, 0]} />
                  <RBar dataKey="collected" name="Collected" fill={CHART[1]} radius={[3, 3, 0, 0]} />
                  <RBar dataKey="supplier" name="Supplier spend" fill={CHART[2]} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="py-10 text-center text-xs text-muted">No invoices in the last six months</p>
            )}
          </div>
        </Panel>
      </div>

      <LedgerModal open={ledgerOpen} onClose={() => setLedgerOpen(false)} orgs={orgs} />
      {reasonModal}
      <Assurance>Card data is never stored; hosted payment fields are used. Payment status is independent of booking status, refund requests are not money returned until supplier confirmation, and every finance action is audited.</Assurance>
    </>
  )
}

function Card2Tabs({ tab, setTab, refunds, ledger, stmts, refundAction, statementAction }) {
  return (
    <Panel title="Refunds, ledger & supplier statements">
      <div className="flex flex-col gap-3">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'refunds', label: `Refund queue (${refunds?.total ?? 0})` }, { value: 'ledger', label: 'Credit notes & ledger' }, { value: 'statements', label: 'Supplier statements' }]} />
        {tab === 'refunds' && (
          <MiniTable
            rows={(refunds?.items || []).map((r) => ({ ...r, id: r._id }))}
            empty="No refunds"
            columns={[
              { key: 'reference', label: 'Refund ref', render: (r) => <span className="font-medium text-primary">{r.reference}</span> },
              { key: 'bookingRef', label: 'Booking ref' },
              { key: 'org', label: 'Organisation', render: (r) => r.organization?.tradingName || r.organization?.legalName || '–' },
              { key: 'requested', label: 'Requested', className: 'text-right', render: (r) => money(r.requested, r.currency) },
              { key: 'processed', label: 'Processed', className: 'text-right', render: (r) => (r.processed ? money(r.processed, r.currency) : '–') },
              { key: 'reason', label: 'Reason' },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
              {
                key: 'actions', label: 'Actions', render: (r) =>
                  ['processed', 'rejected'].includes(r.status) ? '–' : (
                    <span className="flex gap-1">
                      {!r.supplierConfirmed && <Button size="sm" variant="outline" onClick={() => refundAction(r, 'supplier_confirmed')}>Supplier confirmed</Button>}
                      {r.supplierConfirmed && <Button size="sm" onClick={() => refundAction(r, 'process')}>Process</Button>}
                      <Button size="sm" variant="subtle" onClick={() => refundAction(r, 'reject')}>Reject</Button>
                    </span>
                  ),
              },
            ]}
          />
        )}
        {tab === 'ledger' && (
          <MiniTable
            rows={(ledger?.items || []).map((r) => ({ ...r, id: r._id }))}
            empty="No ledger entries"
            columns={[
              { key: 'reference', label: 'Ref no.', render: (r) => <span className="font-medium text-primary">{r.reference}</span> },
              { key: 'type', label: 'Type', render: (r) => label(r.type) },
              { key: 'org', label: 'Organisation', render: (r) => r.organization?.tradingName || r.organization?.legalName || '–' },
              { key: 'relatedRef', label: 'Related invoice / booking' },
              { key: 'amount', label: 'Amount', className: 'text-right', render: (r) => money(r.amount, r.currency) },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
              { key: 'createdAt', label: 'Date', render: (r) => d(r.createdAt) },
            ]}
          />
        )}
        {tab === 'statements' && (
          <MiniTable
            rows={(stmts?.items || []).map((r) => ({ ...r, id: r._id }))}
            empty="No supplier statements imported"
            columns={[
              { key: 'supplierName', label: 'Supplier' },
              { key: 'period', label: 'Period' },
              { key: 'providerAmount', label: 'Provider statement', className: 'text-right', render: (r) => money(r.providerAmount, r.currency) },
              { key: 'internalAmount', label: 'Internal ledger', className: 'text-right', render: (r) => money(r.internalAmount, r.currency) },
              { key: 'variance', label: 'Variance', className: 'text-right', render: (r) => <span className={r.variance ? 'text-danger' : 'text-success'}>{money(r.variance, r.currency)}</span> },
              { key: 'status', label: 'Status', render: (r) => <Pill value={r.status} /> },
              {
                key: 'actions', label: 'Actions', render: (r) =>
                  r.status === 'matched' || r.status === 'resolved' ? '–' : (
                    <span className="flex gap-1">
                      {r.status !== 'investigating' && <Button size="sm" variant="outline" onClick={() => statementAction(r, 'investigating')}>Investigate</Button>}
                      <Button size="sm" onClick={() => statementAction(r, r.variance ? 'resolved' : 'matched')}>{r.variance ? 'Resolve' : 'Match'}</Button>
                    </span>
                  ),
              },
            ]}
          />
        )}
      </div>
    </Panel>
  )
}

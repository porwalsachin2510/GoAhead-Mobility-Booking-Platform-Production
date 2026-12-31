import { fmtDateTime } from '../../../lib/format'
import { CANCEL_REASONS, money } from '../../../lib/booking'
import { Badge, Card, CardHeader, Table } from '../../../components/ui'
import { Tracker } from '../../../components/booking'

const ORDER = ['not_initiated', 'supplier_initiated', 'supplier_received', 'reconciliation', 'processing', 'completed']

export default function RefundSection({ booking: b }) {
  const c = b.cancellation
  const r = b.refund
  const cur = b.currency
  const idx = r ? ORDER.indexOf(r.status) : -1
  const state = (i) => (idx >= i ? 'done' : idx + 1 === i ? 'current' : 'todo')
  const outstanding = r ? Math.max(0, (r.approvedAmount || 0) - (r.refundedAmount || 0)) : 0
  const rows = r
    ? [
        ['A', 'Original Customer Payable', r.originalAmount, 'Amount paid by the company'],
        ['B', 'Supplier Refundable Amount', r.supplierRefundable, 'As per supplier refund rules'],
        ['C', 'Cancellation Penalty (Supplier)', -r.supplierPenalty, 'Per passenger'],
        ['D', 'Non-refundable Taxes & Airline Charges', -((r.nonRefundableTaxes || 0) + (r.airlineFee || 0)), 'Airport & government taxes'],
        ['E', 'GoAhead Service Fee Treatment', -(r.serviceFee || 0), 'Non-refundable as per policy'],
        ['F', 'Approved Refund Amount', r.approvedAmount, 'B - C - D - E'],
        ['G', 'Actual Refunded Amount', r.refundedAmount || 0, 'Refunded so far'],
        ['H', 'Outstanding Refund Balance', outstanding, 'Yet to be refunded'],
      ]
    : []

  return (
    <>
      <Card className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
        <h2 className="col-span-2 text-base font-semibold text-ink sm:col-span-4">Cancellation Outcome Summary</h2>
        {[
          ['Cancellation reference', c.reference],
          ['Cancellation type', CANCEL_REASONS[c.reason] || c.reason],
          ['Cancelled by', `${c.requestedBy} (${(c.requestedByRole || '').replace(/_/g, ' ')})`],
          ['Requested on', fmtDateTime(c.requestedAt)],
          ['Scope', c.scope],
          ['Supplier cancellation ref', c.supplierRef || 'Awaiting supplier'],
          ['Confirmed on', c.confirmedAt ? fmtDateTime(c.confirmedAt) : '–'],
          ['Reconciliation ref', r?.reconciliationRef || '–'],
        ].map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <span className="text-xs text-muted">{k}</span>
            <span className="text-sm font-medium capitalize text-ink">{v}</span>
          </div>
        ))}
        {c.notes && <p className="col-span-2 rounded-lg bg-surface p-3 text-sm text-ink sm:col-span-4">{c.notes}</p>}
      </Card>

      {r && (
        <>
          <Card className="flex flex-col gap-4 p-5">
            <h2 className="text-base font-semibold text-ink">Refund Lifecycle Tracker</h2>
            <Tracker
              steps={[
                { n: 1, label: 'Cancellation Confirmed', state: c.status === 'confirmed' ? 'done' : 'current' },
                { n: 2, label: 'Supplier Refund Initiated', state: state(1) },
                { n: 3, label: 'Supplier Refund Received', state: state(2) },
                { n: 4, label: 'Finance Reconciliation', state: state(3) },
                { n: 5, label: 'Corporate Refund Processing', state: state(4) },
                { n: 6, label: 'Customer Notified', state: state(5) },
              ]}
            />
          </Card>
          <Card className="pb-2">
            <CardHeader title="Refund Calculation (per booking)" sub="Refund amounts are subject to supplier confirmation and currency settlement." />
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-y border-line bg-surface/70 text-left text-xs text-muted">
                    <th className="px-4 py-2 font-semibold" scope="col">
                      #
                    </th>
                    <th className="px-4 py-2 font-semibold" scope="col">
                      Description
                    </th>
                    <th className="px-4 py-2 text-right font-semibold" scope="col">
                      Amount ({cur})
                    </th>
                    <th className="px-4 py-2 font-semibold" scope="col">
                      Notes
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([k, label, amt, note]) => (
                    <tr key={k} className={k === 'F' ? 'bg-success-soft/60 font-semibold' : 'border-b border-line'}>
                      <td className="px-4 py-2 text-muted">{k}</td>
                      <td className="px-4 py-2 text-ink">{label}</td>
                      <td className={amt < 0 ? 'px-4 py-2 text-right text-danger' : 'px-4 py-2 text-right text-ink'}>{money(amt, cur)}</td>
                      <td className="px-4 py-2 text-xs text-muted">{note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card className="pb-2">
            <CardHeader title="Refund Transaction History" />
            <div className="mt-3">
              <Table
                rowKey={(t) => t.id}
                rows={r.transactions || []}
                empty="No refund transactions yet"
                columns={[
                  { key: 'id', label: 'Transaction ID' },
                  { key: 'at', label: 'Date & Time', render: (t) => (t.at ? fmtDateTime(t.at) : '–') },
                  { key: 'amount', label: 'Amount', render: (t) => money(t.amount, cur) },
                  { key: 'type', label: 'Refund Type' },
                  { key: 'method', label: 'Method' },
                  { key: 'reference', label: 'Payment Ref', render: (t) => t.reference || '–' },
                  { key: 'status', label: 'Status', render: (t) => <Badge tone={t.status === 'completed' ? 'success' : t.status === 'cancelled' ? 'danger' : 'warning'}>{t.status}</Badge> },
                ]}
              />
            </div>
          </Card>
        </>
      )}
    </>
  )
}

import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import useSWR from 'swr'
import { CreditCard, Receipt } from 'lucide-react'
import { api } from '../lib/api'
import { fmtDate, inr } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { Alert, Button, Card, CardHeader, StatusBadge, Table, Tabs, cn } from '../components/ui'
import { Loading, PageHeader } from '../components/panels'

const PAYABLE = ['issued', 'due', 'overdue', 'partially_paid']

export default function InvoicesPage() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const [status, setStatus] = useState('')
  const { data, error } = useSWR(`/invoices${status ? `?status=${status}` : ''}`)
  const [paying, setPaying] = useState(null)
  const [payError, setPayError] = useState('')
  const canPay = ['company_owner', 'corporate_admin', 'finance_admin'].includes(user?.role)

  async function pay(invoice) {
    setPaying(invoice._id)
    setPayError('')
    try {
      const { url } = await api(`/invoices/${invoice._id}/checkout`, { method: 'POST' })
      const target = window.self !== window.top ? window.open(url, '_blank', 'noopener') : null
      if (!target) window.location.assign(url)
    } catch (e) {
      setPayError(e.message)
    } finally {
      setPaying(null)
    }
  }

  if (error) return <Alert tone="danger">{error.message}</Alert>
  if (!data) return <Loading />
  const s = data.summary

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Invoices & Payments" sub="Review your GoAhead Mobility invoices and pay outstanding balances securely by card." />
      {params.get('payment') === 'cancelled' && <Alert tone="warning">Payment was cancelled. No charge was made.</Alert>}
      {!data.paymentsEnabled && <Alert tone="info">Online card payments are not configured yet. Contact GoAhead Mobility finance to settle invoices.</Alert>}
      {payError && <Alert tone="danger">{payError}</Alert>}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ['Total Invoices', s.total, 'text-ink'],
          ['Paid', s.paid, 'text-success'],
          ['Pending', s.pending, 'text-warning'],
          ['Overdue', s.overdue, 'text-danger'],
        ].map(([l, v, c]) => (
          <Card key={l} className="flex flex-col gap-1 p-4">
            <span className={cn('text-sm font-semibold', c)}>{l}</span>
            <span className="text-2xl font-bold">{v.count}</span>
            <span className="text-xs text-muted">{inr(v.amount)}</span>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Invoices" icon={Receipt} />
        <div className="px-5">
          <Tabs
            value={status}
            onChange={setStatus}
            tabs={[
              { value: '', label: 'All' },
              { value: 'pending', label: 'Pending' },
              { value: 'overdue', label: 'Overdue' },
              { value: 'paid', label: 'Paid' },
            ]}
          />
        </div>
        <Table
          rows={data.items}
          empty="No invoices found"
          columns={[
            { key: 'number', label: 'Invoice #', render: (i) => <span className="font-medium">{i.number}</span> },
            { key: 'issued', label: 'Issued', render: (i) => fmtDate(i.issueDate || i.createdAt) },
            { key: 'due', label: 'Due date', render: (i) => fmtDate(i.dueDate) },
            { key: 'amount', label: 'Amount', render: (i) => inr(i.amount) },
            { key: 'outstanding', label: 'Outstanding', render: (i) => <span className={i.outstanding > 0 ? 'font-semibold' : 'text-muted'}>{inr(i.outstanding)}</span> },
            { key: 'status', label: 'Status', render: (i) => <StatusBadge status={i.status} /> },
            {
              key: 'action',
              label: 'Action',
              render: (i) =>
                PAYABLE.includes(i.status) && i.outstanding > 0 && canPay && data.paymentsEnabled ? (
                  <Button size="sm" icon={CreditCard} loading={paying === i._id} onClick={() => pay(i)}>
                    Pay now
                  </Button>
                ) : (
                  <span className="text-xs text-muted">–</span>
                ),
            },
          ]}
        />
      </Card>
    </div>
  )
}

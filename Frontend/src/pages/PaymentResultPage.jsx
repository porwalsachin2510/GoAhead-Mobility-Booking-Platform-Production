import { Link, useSearchParams } from 'react-router-dom'
import useSWR from 'swr'
import { CheckCircle2, Clock, XCircle } from 'lucide-react'
import { inr } from '../lib/format'
import { Logo } from '../components/Brand'
import { Card, Spinner } from '../components/ui'

export default function PaymentResultPage() {
  const [params] = useSearchParams()
  const sessionId = params.get('session_id')
  const { data, error } = useSWR(sessionId ? `/invoices/verify?session_id=${encodeURIComponent(sessionId)}` : null, { revalidateOnFocus: false })

  let body
  if (!sessionId || error) {
    body = (
      <>
        <XCircle className="size-14 text-danger" aria-hidden />
        <h1 className="text-2xl font-bold">We could not confirm this payment</h1>
        <p className="text-sm text-muted">{error?.message || 'The payment link is missing a session reference.'}</p>
      </>
    )
  } else if (!data) {
    body = <Spinner label="Confirming your payment" />
  } else if (data.status === 'paid') {
    body = (
      <>
        <CheckCircle2 className="size-14 text-success" aria-hidden />
        <h1 className="text-2xl font-bold">Payment successful</h1>
        <p className="text-sm text-muted">
          {inr(data.amount)} has been applied to invoice <span className="font-semibold text-ink">{data.invoice.number}</span>.
        </p>
      </>
    )
  } else {
    body = (
      <>
        <Clock className="size-14 text-warning" aria-hidden />
        <h1 className="text-2xl font-bold">Payment is being processed</h1>
        <p className="text-sm text-muted">We will update invoice {data.invoice?.number} as soon as your bank confirms the payment.</p>
      </>
    )
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-navy px-4 py-10">
      <Logo />
      <Card className="flex w-full max-w-md flex-col items-center gap-4 p-8 text-center">
        {body}
        <Link to="/finance/invoices" className="mt-2 font-semibold text-primary hover:underline">
          Back to invoices
        </Link>
      </Card>
    </div>
  )
}

import { useState } from 'react'
import { Send, Trash2, Undo2 } from 'lucide-react'
import { api } from '../../../lib/api'
import { useAuth } from '../../../context/AuthContext'
import { CANCEL_REASONS, CHANGE_TYPES, money } from '../../../lib/booking'
import { Alert, Button, Card, Checkbox, Field, Input, Select, Textarea } from '../../../components/ui'
import { apiErrorMessage } from '../../../components/governance'

function useAction(onDone) {
  const { notify } = useAuth()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = async (path, body, message) => {
    setBusy(true)
    setErr('')
    try {
      const r = await api(path, { method: 'POST', body })
      notify({ tone: 'success', message })
      await onDone?.()
      return r
    } catch (e) {
      setErr(apiErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, err, run }
}

export function WithdrawPanel({ id, onDone }) {
  const [reason, setReason] = useState('')
  const { busy, err, run } = useAction(onDone)
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h2 className="text-sm font-semibold text-ink">Withdraw Request</h2>
      <p className="text-xs text-muted">You can withdraw this request until the first approval action is taken.</p>
      <Field label="Reason" htmlFor="wr">
        <Input id="wr" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Trip no longer required" />
      </Field>
      {err && <Alert tone="danger">{err}</Alert>}
      <Button variant="danger" icon={Undo2} loading={busy} disabled={reason.trim().length < 3} onClick={() => run(`/bookings/${id}/withdraw`, { reason }, 'Request withdrawn')}>
        Withdraw Request
      </Button>
    </Card>
  )
}

export function AmendPanel({ booking, onDone }) {
  const types = booking.type === 'flight' ? ['date_change', 'time_change', 'reroute', 'name_correction', 'other'] : booking.type === 'hotel' ? ['date_change', 'room_change', 'name_correction', 'other'] : ['pickup_change', 'time_change', 'other']
  const [f, setF] = useState({ changeType: '', preferredDate: '', preferredTime: 'Any time', reason: '' })
  const { busy, err, run } = useAction(onDone)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const open = booking.amendments?.some((a) => ['requested', 'in_review'].includes(a.status))
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h2 className="text-sm font-semibold text-ink">Request Amendment / Change</h2>
      {open ? (
        <p className="text-xs text-muted">An amendment request is already open. GoAhead operations will confirm the supplier charge.</p>
      ) : (
        <>
          <Field label="Change Type" required htmlFor="ct">
            <Select id="ct" value={f.changeType} onChange={set('changeType')}>
              <option value="">Select change type</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {CHANGE_TYPES[t]}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Preferred new date" htmlFor="pd">
              <Input id="pd" type="date" value={f.preferredDate} onChange={set('preferredDate')} />
            </Field>
            <Field label="Preferred time" htmlFor="ptm">
              <Select id="ptm" value={f.preferredTime} onChange={set('preferredTime')}>
                {['Any time', 'Morning', 'Afternoon', 'Evening'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Reason for change" required htmlFor="rc" hint={`${f.reason.length}/300`}>
            <Textarea id="rc" rows={3} maxLength={300} value={f.reason} onChange={set('reason')} />
          </Field>
          <p className="rounded-lg bg-primary-soft/60 p-2 text-xs text-ink">The final amount will be shown after supplier confirmation. Change fees and fare difference may apply.</p>
          {err && <Alert tone="danger">{err}</Alert>}
          <Button icon={Send} loading={busy} disabled={!f.changeType || f.reason.trim().length < 5} onClick={() => run(`/bookings/${booking.id}/amend`, f, 'Change request submitted')}>
            Request Change
          </Button>
        </>
      )}
    </Card>
  )
}

export function CancelPanel({ booking, estimate, onDone, withdrawOnly }) {
  const [f, setF] = useState({ scope: 'entire', reason: 'change_of_plans', notes: '', acknowledged: false })
  const { busy, err, run } = useAction(onDone)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const c = booking.currency

  if (withdrawOnly)
    return (
      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-sm font-semibold text-ink">Cancellation awaiting supplier</h2>
        <p className="text-xs text-muted">The supplier has not confirmed yet. You can still withdraw the cancellation request.</p>
        {err && <Alert tone="danger">{err}</Alert>}
        <Button variant="danger" icon={Undo2} loading={busy} onClick={() => run(`/bookings/${booking.id}/cancel/withdraw`, {}, 'Cancellation request withdrawn')}>
          Withdraw Cancellation Request
        </Button>
      </Card>
    )

  return (
    <Card className="flex flex-col gap-3 border-danger/30 p-4">
      <h2 className="text-sm font-semibold text-danger">Request Cancellation</h2>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-xs font-medium text-ink">Cancellation scope</legend>
        {[
          ['entire', 'Entire booking'],
          ['passenger', 'Selected passenger'],
          ['segment', 'Selected segment (if supported by supplier)'],
        ].map(([v, l]) => (
          <label key={v} className="flex items-center gap-2 text-sm text-ink">
            <input type="radio" name="scope" value={v} checked={f.scope === v} onChange={set('scope')} className="accent-primary" /> {l}
          </label>
        ))}
      </fieldset>
      <Field label="Reason for cancellation" required htmlFor="cr">
        <Select id="cr" value={f.reason} onChange={set('reason')}>
          {Object.entries(CANCEL_REASONS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Notes / Remarks" required htmlFor="cn" hint={`${f.notes.length}/500`}>
        <Textarea id="cn" rows={3} maxLength={500} value={f.notes} onChange={set('notes')} placeholder="e.g. Client meeting cancelled. Please process the applicable refund." />
      </Field>
      {estimate && (
        <dl className="flex flex-col gap-1 rounded-lg border border-line p-3 text-xs">
          <div className="flex justify-between">
            <dt className="text-muted">Original amount</dt>
            <dd className="font-medium text-ink">{money(estimate.originalAmount, c)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Estimated supplier penalty</dt>
            <dd className="font-medium text-danger">- {money(estimate.supplierPenalty, c)}</dd>
          </div>
          {estimate.airlineFee > 0 && (
            <div className="flex justify-between">
              <dt className="text-muted">Airline cancellation fee</dt>
              <dd className="font-medium text-danger">- {money(estimate.airlineFee, c)}</dd>
            </div>
          )}
          {estimate.nonRefundableTaxes > 0 && (
            <div className="flex justify-between">
              <dt className="text-muted">Non-refundable taxes</dt>
              <dd className="font-medium text-danger">- {money(estimate.nonRefundableTaxes, c)}</dd>
            </div>
          )}
          <div className="flex justify-between border-t border-line pt-1">
            <dt className="font-semibold text-ink">Estimated refundable</dt>
            <dd className="font-bold text-success">{money(booking.providerRef ? estimate.approvedAmount : estimate.originalAmount, c)}</dd>
          </div>
        </dl>
      )}
      <Checkbox label="I have reviewed the supplier cancellation rules and estimated charges. The final refund will be as per supplier confirmation." checked={f.acknowledged} onChange={set('acknowledged')} />
      {err && <Alert tone="danger">{err}</Alert>}
      <Button variant="dangerSolid" icon={Trash2} loading={busy} disabled={!f.acknowledged || f.notes.trim().length < 5} onClick={() => run(`/bookings/${booking.id}/cancel`, f, 'Cancellation request submitted')}>
        Submit Cancellation Request
      </Button>
      <p className="text-xs text-danger">Cancellation is a request. Confirmation is provided after the supplier responds.</p>
    </Card>
  )
}

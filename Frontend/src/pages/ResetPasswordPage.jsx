import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import useSWR from 'swr'
import { CheckCircle2, Lock, RefreshCw, XCircle } from 'lucide-react'
import { api } from '../lib/api'
import { AuthShell } from '../components/AuthShell'
import { PasswordStrength, isStrongPassword } from '../components/PasswordStrength'
import { Alert, Button, Card, Field, PasswordInput, Spinner } from '../components/ui'
import { RecoveryAside, StillNeedHelp } from './ForgotPasswordPage'

export default function ResetPasswordPage() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const navigate = useNavigate()
  const { data, isLoading, error: loadError } = useSWR(token ? `/auth/reset-password/${token}` : null)
  const [form, setForm] = useState({ password: '', confirmPassword: '' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const invalid = !token || loadError || (data && !data.valid)

  async function submit(e) {
    e.preventDefault()
    const next = {}
    if (!isStrongPassword(form.password)) next.password = 'Password does not meet all requirements'
    if (form.password !== form.confirmPassword) next.confirmPassword = 'Passwords do not match'
    setErrors(next)
    if (Object.keys(next).length) return
    setBusy(true)
    setError('')
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, ...form } })
      setDone(true)
    } catch (err) {
      setError(err.message)
      setErrors(err.fields || {})
    } finally {
      setBusy(false)
    }
  }

  let body
  if (isLoading) body = <Spinner />
  else if (done)
    body = (
      <Card className="flex flex-col items-center gap-4 p-10 text-center">
        <CheckCircle2 className="size-16 text-success" aria-hidden />
        <h2 className="text-2xl font-bold">Password reset successful</h2>
        <p className="text-sm text-muted">Your password has been updated successfully. You can now sign in with your new password.</p>
        <Button size="lg" icon={Lock} onClick={() => navigate('/login', { replace: true })}>
          Return to sign in
        </Button>
      </Card>
    )
  else if (invalid)
    body = (
      <Card className="flex flex-col items-center gap-4 p-10 text-center">
        <XCircle className="size-16 text-danger" aria-hidden />
        <h2 className="text-2xl font-bold">Link expired or invalid?</h2>
        <p className="text-sm leading-relaxed text-muted">This reset link is either expired or invalid. For your security, reset links expire after 30 minutes or can only be used once.</p>
        <Link to="/forgot-password" className="inline-flex items-center gap-2 rounded-lg border border-primary/40 px-4 py-2.5 text-sm font-semibold text-primary hover:bg-primary-soft">
          <RefreshCw className="size-4" aria-hidden /> Request a new reset link
        </Link>
      </Card>
    )
  else
    body = (
      <Card className="flex flex-col gap-5 p-6 sm:p-10">
        <div className="flex flex-col gap-2">
          <h2 className="text-3xl font-bold">Create a new password</h2>
          <p className="text-sm text-muted">Choose a strong password you have not used before.</p>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="New password" htmlFor="np" error={errors.password}>
            <PasswordInput id="np" icon={Lock} autoComplete="new-password" placeholder="Enter new password" value={form.password} error={errors.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          <Field label="Confirm new password" htmlFor="cnp" error={errors.confirmPassword}>
            <PasswordInput id="cnp" icon={Lock} autoComplete="new-password" placeholder="Confirm new password" value={form.confirmPassword} error={errors.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} />
          </Field>
          <PasswordStrength password={form.password} />
          <Button type="submit" size="lg" icon={Lock} loading={busy}>
            Update password
          </Button>
        </form>
      </Card>
    )

  return (
    <AuthShell aside={<RecoveryAside current={done ? 3 : 2} />}>
      <div className="flex w-full max-w-3xl flex-col gap-5">
        {body}
        <StillNeedHelp />
      </div>
    </AuthShell>
  )
}

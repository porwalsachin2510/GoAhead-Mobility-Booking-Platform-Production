import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import useSWR from 'swr'
import { Building, CalendarDays, CheckCircle2, CircleHelp, IdCard, Lock, Mail, MailCheck, Phone, RefreshCw, ShieldCheck, User } from 'lucide-react'
import { api } from '../lib/api'
import { ROLE_LABELS, fmtDateTime, relativeDays } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { AuthShell, StepRail } from '../components/AuthShell'
import { PasswordStrength, isStrongPassword } from '../components/PasswordStrength'
import { Alert, Badge, Button, Card, Checkbox, Field, Input, PasswordInput, Select, Spinner } from '../components/ui'

const STEPS = [
  { title: 'Review invitation', sub: 'Invitation verified successfully' },
  { title: 'Verify email', sub: 'Confirm your email with 6-digit code' },
  { title: 'Set up account', sub: 'Create your password and profile' },
  { title: 'Complete activation', sub: 'Accept terms and activate account' },
]

function useCountdown(target) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const left = target ? Math.max(0, Math.ceil((new Date(target) - now) / 1000)) : 0
  return { left, label: `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` }
}

function CodeInput({ value, onChange, disabled }) {
  const refs = useRef([])
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '')
  const set = (i, d) => {
    const next = digits.slice()
    next[i] = d
    onChange(next.join(''))
  }
  return (
    <div className="flex gap-2 sm:gap-3" role="group" aria-label="6-digit verification code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => (refs.current[i] = el)}
          value={d}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          aria-label={`Digit ${i + 1}`}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(-1)
            set(i, v)
            if (v && i < 5) refs.current[i + 1]?.focus()
          }}
          onKeyDown={(e) => e.key === 'Backspace' && !d && i > 0 && refs.current[i - 1]?.focus()}
          onPaste={(e) => {
            const p = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
            if (p) {
              e.preventDefault()
              onChange(p)
              refs.current[Math.min(5, p.length)]?.focus()
            }
          }}
          className="size-12 rounded-lg border border-line bg-card text-center text-lg font-semibold outline-none focus:border-primary disabled:bg-surface sm:size-14"
        />
      ))}
    </div>
  )
}

export default function ActivatePage() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const navigate = useNavigate()
  const { refresh } = useAuth()
  const { data: invite, error: loadError, isLoading, mutate } = useSWR(token ? `/invitations/token/${token}` : null)
  const [code, setCode] = useState('')
  const [ticket, setTicket] = useState('')
  const [codeMsg, setCodeMsg] = useState({})
  const [sending, setSending] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [resendAt, setResendAt] = useState(null)
  const [form, setForm] = useState({ firstName: '', lastName: '', phoneCountryCode: '+91', phone: '', password: '', confirmPassword: '', acceptTerms: false, marketingOptIn: false })
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const countdown = useCountdown(resendAt || invite?.resendAvailableAt)
  const verified = Boolean(ticket)
  const current = verified ? 3 : 2

  async function sendCode() {
    setSending(true)
    setCodeMsg({})
    try {
      const res = await api(`/invitations/token/${token}/send-code`, { method: 'POST' })
      setResendAt(res.resendAvailableAt)
      setCodeMsg({ info: res.emailSent === false ? 'We could not deliver the email right now. Please try again shortly.' : 'We’ve sent a 6-digit code to your email. The code will expire in 10 minutes.', dev: res.devCode })
    } catch (e) {
      setCodeMsg({ error: e.message })
    } finally {
      setSending(false)
    }
  }

  async function verify() {
    if (!/^\d{6}$/.test(code)) return setCodeMsg({ error: 'Enter the 6-digit code' })
    setVerifying(true)
    try {
      const res = await api(`/invitations/token/${token}/verify`, { method: 'POST', body: { code } })
      setTicket(res.ticket)
      setCodeMsg({})
      mutate(res, { revalidate: false })
    } catch (e) {
      setCodeMsg({ error: e.message })
    } finally {
      setVerifying(false)
    }
  }

  async function accept(e) {
    e.preventDefault()
    const next = {}
    if (!form.firstName.trim()) next.firstName = 'First name is required'
    if (!form.lastName.trim()) next.lastName = 'Last name is required'
    if (!/^\d{6,14}$/.test(form.phone)) next.phone = 'Enter a valid mobile number'
    if (!isStrongPassword(form.password)) next.password = 'Password does not meet all requirements'
    if (form.password !== form.confirmPassword) next.confirmPassword = 'Passwords do not match'
    if (!form.acceptTerms) next.acceptTerms = 'You must accept the Terms of Use and Privacy Notice'
    setErrors(next)
    if (Object.keys(next).length) return
    setSubmitting(true)
    setSubmitError('')
    try {
      const res = await api(`/invitations/token/${token}/accept`, { method: 'POST', body: { ...form, ticket } })
      await refresh()
      navigate(res.needsOnboarding ? '/onboarding' : '/dashboard', { replace: true })
    } catch (err) {
      setSubmitError(err.message)
      setErrors(err.fields || {})
    } finally {
      setSubmitting(false)
    }
  }

  const aside = (
    <div className="flex flex-col gap-8">
      <span className="flex size-16 items-center justify-center rounded-full bg-primary-soft">
        <MailCheck className="size-8 text-primary" aria-hidden />
      </span>
      <div className="flex flex-col gap-3">
        <h1 className="text-balance text-3xl font-bold leading-tight">Activate your corporate account</h1>
        <p className="leading-relaxed text-card/80">You have been invited to join your organisation on GoAhead Mobility. Complete the steps to activate your account and start booking travel.</p>
      </div>
      {invite && (
        <div className="flex flex-col rounded-xl border border-card/15 bg-navy-2/80">
          <div className="flex flex-col gap-1.5 border-b border-card/15 p-4">
            <p className="text-xs text-card/60">Organisation / Tenant</p>
            <p className="font-semibold">{invite.organization?.name}</p>
            <p className="flex items-center gap-2 text-sm text-card/80">
              <Building className="size-4" aria-hidden /> {invite.organization?.portal}
            </p>
          </div>
          <div className="flex flex-col gap-3 p-4">
            <div className="flex flex-col gap-1">
              <p className="text-xs text-card/60">Invitation email</p>
              <p className="font-medium">{invite.maskedEmail}</p>
            </div>
            <p className="flex items-center gap-2 rounded-lg bg-success/20 px-3 py-2 text-sm font-medium text-success-soft">
              <CheckCircle2 className="size-4" aria-hidden /> Invitation verified
            </p>
          </div>
        </div>
      )}
      <StepRail steps={STEPS} current={current} completed={verified ? [1, 2] : [1]} />
      <div className="flex gap-3 border-t border-card/15 pt-6">
        <ShieldCheck className="size-8 shrink-0 text-sky" aria-hidden />
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Trusted & Secure Access</p>
          <p className="text-sm leading-relaxed text-card/75">Your security is our priority. Access to the platform is limited to authorised users of your organisation.</p>
        </div>
      </div>
    </div>
  )

  if (!token || loadError) {
    return (
      <AuthShell aside={aside}>
        <Card className="flex w-full max-w-2xl flex-col items-center gap-4 p-10 text-center">
          <h2 className="text-xl font-bold">This invitation link is invalid or has expired</h2>
          <p className="text-sm text-muted">{loadError?.message || 'No invitation token was provided.'} Ask your administrator to send a new invitation.</p>
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Back to sign in
          </Link>
        </Card>
      </AuthShell>
    )
  }

  return (
    <AuthShell aside={aside}>
      <div className="flex w-full max-w-3xl flex-col gap-5">
        {isLoading || !invite ? (
          <Spinner />
        ) : (
          <>
            <Card className="flex flex-col gap-5 p-6 sm:p-8">
              <div className="flex items-center justify-between">
                <Badge tone="info">Step {current} of 4</Badge>
                <a href="mailto:support@goaheadmobility.com" className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                  <CircleHelp className="size-4" aria-hidden /> Need help?
                </a>
              </div>
              <div className="flex flex-col gap-1">
                <h2 className="text-2xl font-bold">Verify your invitation</h2>
                <p className="text-sm text-muted">Enter the 6-digit verification code sent to your invitation email address.</p>
              </div>
              <Field label="Invitation email">
                <Input icon={Mail} value={invite.maskedEmail} readOnly disabled />
              </Field>
              {verified ? (
                <Alert tone="success" title="Email verified">
                  Your email has been confirmed. Set up your account below.
                </Alert>
              ) : (
                <>
                  <div className="flex flex-col gap-2">
                    <span className="text-sm font-medium">Enter 6-digit verification code</span>
                    <CodeInput value={code} onChange={setCode} disabled={!invite.codeSentAt && !resendAt} />
                  </div>
                  {codeMsg.info && <p className="text-sm text-muted">{codeMsg.info}</p>}
                  {codeMsg.dev && <Alert tone="warning">Development code: {codeMsg.dev}</Alert>}
                  {codeMsg.error && <Alert tone="danger">{codeMsg.error}</Alert>}
                  <button type="button" onClick={sendCode} disabled={sending || countdown.left > 0} className="flex items-center gap-2 self-start text-sm font-semibold text-primary disabled:text-muted">
                    <RefreshCw className={`size-4 ${sending ? 'animate-spin' : ''}`} aria-hidden />
                    {invite.codeSentAt || resendAt ? 'Resend code' : 'Send verification code'}
                    {countdown.left > 0 && <span className="font-normal text-muted">(available in {countdown.label})</span>}
                  </button>
                  <Button size="lg" icon={Lock} loading={verifying} onClick={verify} disabled={code.length !== 6}>
                    Verify & Continue
                  </Button>
                </>
              )}
            </Card>

            <Card className={`flex flex-col gap-5 p-6 sm:p-8 ${verified ? '' : 'pointer-events-none opacity-60'}`} aria-disabled={!verified}>
              <Badge tone="accent" className="self-start">
                {verified ? 'Current step' : 'Next step'}
              </Badge>
              <div className="flex flex-col gap-1">
                <h2 className="text-xl font-bold">Set up your account</h2>
                <p className="text-sm text-muted">After email verification, create your account to access the corporate portal.</p>
              </div>
              {submitError && <Alert tone="danger">{submitError}</Alert>}
              <form onSubmit={accept} noValidate className="flex flex-col gap-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="First name" required htmlFor="fn" error={errors.firstName}>
                    <Input id="fn" icon={User} placeholder="Enter first name" value={form.firstName} error={errors.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
                  </Field>
                  <Field label="Last name" required htmlFor="ln" error={errors.lastName}>
                    <Input id="ln" icon={User} placeholder="Enter last name" value={form.lastName} error={errors.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
                  </Field>
                </div>
                <Field label="Phone number" required htmlFor="ph" error={errors.phone}>
                  <div className="flex gap-2">
                    <Select aria-label="Country code" value={form.phoneCountryCode} onChange={(e) => setForm({ ...form, phoneCountryCode: e.target.value })} className="w-28">
                      {['+91', '+971', '+965', '+977', '+1', '+44', '+65'].map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </Select>
                    <Input id="ph" icon={Phone} inputMode="numeric" placeholder="Enter mobile number" value={form.phone} error={errors.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '') })} className="flex-1" />
                  </div>
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Create password" required htmlFor="pw" error={errors.password}>
                    <PasswordInput id="pw" icon={Lock} autoComplete="new-password" placeholder="Enter password" value={form.password} error={errors.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                  </Field>
                  <Field label="Confirm password" required htmlFor="cpw" error={errors.confirmPassword}>
                    <PasswordInput id="cpw" icon={Lock} autoComplete="new-password" placeholder="Confirm password" value={form.confirmPassword} error={errors.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} />
                  </Field>
                </div>
                <PasswordStrength password={form.password} />
                <div className="flex flex-col gap-3">
                  <Checkbox
                    checked={form.acceptTerms}
                    onChange={(e) => setForm({ ...form, acceptTerms: e.target.checked })}
                    label={
                      <span>
                        I have read and agree to the company <span className="font-semibold text-primary">Terms of Use</span> and <span className="font-semibold text-primary">Privacy Notice</span>. <span className="text-danger">*</span>
                      </span>
                    }
                  />
                  {errors.acceptTerms && <p className="text-sm text-danger">{errors.acceptTerms}</p>}
                  <Checkbox checked={form.marketingOptIn} onChange={(e) => setForm({ ...form, marketingOptIn: e.target.checked })} label="I would like to receive product updates, travel tips and offers (You can unsubscribe anytime)." />
                </div>
                <Button type="submit" size="lg" loading={submitting} disabled={!verified}>
                  Activate account
                </Button>
              </form>
            </Card>

            <Card className="flex gap-4 p-6">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft">
                <IdCard className="size-6 text-primary" aria-hidden />
              </span>
              <div className="grid flex-1 gap-4 sm:grid-cols-2">
                <h3 className="font-bold sm:col-span-2">Your invitation details</h3>
                <div className="flex flex-col gap-1">
                  <p className="text-xs text-muted">Invited role</p>
                  <Badge tone="accent" className="self-start">
                    {ROLE_LABELS[invite.role] || invite.role}
                  </Badge>
                </div>
                <div className="flex flex-col gap-1">
                  <p className="text-xs text-muted">Company name</p>
                  <p className="font-semibold">{invite.organization?.name}</p>
                </div>
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs text-muted">Invited by</p>
                  <p className="font-semibold">{invite.invitedBy?.name}</p>
                  <p className="text-xs text-muted">{invite.invitedBy?.email}</p>
                </div>
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs text-muted">Invitation expiry</p>
                  <p className="flex items-center gap-1.5 text-sm font-medium">
                    <CalendarDays className="size-4" aria-hidden /> {fmtDateTime(invite.expiresAt)}
                  </p>
                  <p className="text-xs text-muted">({Math.max(0, relativeDays(invite.expiresAt))} days remaining)</p>
                </div>
              </div>
            </Card>
          </>
        )}
      </div>
    </AuthShell>
  )
}

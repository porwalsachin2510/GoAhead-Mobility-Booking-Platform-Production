import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Clock, Headphones, Info, Lock, Mail, MailCheck, RefreshCw, ShieldCheck, UserCheck, Users } from 'lucide-react'
import { api } from '../lib/api'
import { AuthShell, StepRail } from '../components/AuthShell'
import { Alert, Button, Card, Field, Input } from '../components/ui'

export const RECOVERY_STEPS = [
  { title: 'Verify corporate email', sub: "We'll send a secure reset link to your email address." },
  { title: 'Create new password', sub: 'Choose a strong password for your account.' },
  { title: 'Confirm access', sub: 'Sign in with your new password and continue.' },
]

export function RecoveryAside({ current = 1 }) {
  const items = [
    { icon: ShieldCheck, title: 'Role-based access', text: 'Access is limited to authorised corporate users only.' },
    { icon: Lock, title: 'Encrypted & secure', text: 'All password resets are securely encrypted end-to-end.' },
    { icon: UserCheck, title: 'Account protection', text: 'We never share your details or confirm account existence.' },
    { icon: Clock, title: '24/7 Support', text: 'Need help? Our support team is always here for you.' },
  ]
  return (
    <div className="flex flex-col gap-8">
      <span className="flex size-16 items-center justify-center rounded-full bg-navy-3">
        <Lock className="size-8 text-card" aria-hidden />
      </span>
      <div className="flex flex-col gap-3">
        <h1 className="text-balance text-3xl font-bold leading-tight">Recover access to your account</h1>
        <p className="leading-relaxed text-card/80">{"We're here to help you securely reset your password and get back to managing your travel."}</p>
      </div>
      <StepRail steps={RECOVERY_STEPS} current={current} completed={Array.from({ length: current - 1 }, (_, i) => i + 1)} />
      <div className="flex flex-col gap-5 border-t border-card/15 pt-6">
        <p className="font-semibold text-sky">Your security is our priority</p>
        {items.map((i) => (
          <div key={i.title} className="flex gap-3">
            <i.icon className="size-6 shrink-0 text-sky" aria-hidden />
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-semibold">{i.title}</p>
              <p className="text-sm leading-relaxed text-card/70">{i.text}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function StillNeedHelp() {
  return (
    <Card className="flex flex-col gap-5 p-6">
      <div className="flex flex-col gap-1">
        <h3 className="font-bold">Still need help?</h3>
        <p className="text-sm leading-relaxed text-muted">If you no longer have access to your corporate email or need further assistance, contact your organisation administrator or our support team.</p>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <div className="flex gap-3">
          <Headphones className="size-6 shrink-0 text-primary" aria-hidden />
          <div className="flex flex-col gap-0.5 text-sm">
            <p className="font-semibold">Contact Support</p>
            <a href="mailto:support@goaheadmobility.com" className="text-xs text-primary">
              support@goaheadmobility.com
            </a>
            <a href="tel:+912212345678" className="text-xs text-primary">
              +91 22 1234 5678
            </a>
          </div>
        </div>
        <div className="flex gap-3">
          <Users className="size-6 shrink-0 text-primary" aria-hidden />
          <div className="flex flex-col gap-0.5 text-sm">
            <p className="font-semibold">Contact Administrator</p>
            <p className="text-xs leading-relaxed text-muted">Reach out to your corporate administrator for help.</p>
          </div>
        </div>
        <div className="flex gap-3">
          <Info className="size-6 shrink-0 text-primary" aria-hidden />
          <div className="flex flex-col gap-0.5 text-sm">
            <p className="font-semibold">Security Tip</p>
            <p className="text-xs leading-relaxed text-muted">Never share your password or reset link with anyone.</p>
          </div>
        </div>
      </div>
    </Card>
  )
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(null)
  const [wait, setWait] = useState(0)

  useEffect(() => {
    if (!wait) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  async function submit(e) {
    e?.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Enter a valid corporate email address')
    setBusy(true)
    setError('')
    try {
      const res = await api('/auth/forgot-password', { method: 'POST', body: { email } })
      setSent(res)
      setWait(45)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell aside={<RecoveryAside current={1} />}>
      <div className="flex w-full max-w-3xl flex-col gap-5">
        <Card className="flex flex-col gap-5 p-6 sm:p-10">
          <div className="flex flex-col gap-2">
            <h2 className="text-3xl font-bold">Reset your password</h2>
            <p className="text-sm text-muted">{"Enter your corporate email address and we'll send you a secure link to reset your password."}</p>
          </div>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <Field label="Corporate email address" htmlFor="email" error={error}>
              <Input id="email" type="email" icon={Mail} autoComplete="email" placeholder="name@yourcompany.com" value={email} error={error} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Button type="submit" size="lg" icon={Mail} loading={busy}>
              Send secure reset link
            </Button>
          </form>
          <Link to="/login" className="flex items-center gap-2 self-start text-sm font-semibold text-primary hover:underline">
            <ArrowLeft className="size-4" aria-hidden /> Back to sign in
          </Link>
          <Alert tone="info">For your security, we do not confirm whether an email address exists in our system. If the email is registered, you will receive a reset link shortly.</Alert>
        </Card>

        {sent && (
          <Card className="flex flex-col gap-4 p-6">
            <h3 className="font-bold">Check your email</h3>
            <div className="flex items-center gap-4">
              <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary-soft">
                <MailCheck className="size-8 text-primary" aria-hidden />
              </span>
              <div className="flex flex-col gap-1 text-sm">
                <p className="text-muted">Reset link sent to</p>
                <p className="font-semibold">{sent.maskedEmail}</p>
                <p className="text-muted">{"If your email is registered, you'll receive a password reset link."}</p>
              </div>
            </div>
            <p className="flex items-center gap-2 text-sm text-muted">
              <Clock className="size-4" aria-hidden /> Link expires in <span className="font-semibold text-primary">{sent.expiresInMinutes} minutes</span>
            </p>
            {sent.devResetUrl && (
              <Alert tone="warning">
                Development link:{' '}
                <Link to={sent.devResetUrl} className="font-semibold underline">
                  open reset page
                </Link>
              </Alert>
            )}
            <Button variant="outline" icon={RefreshCw} disabled={wait > 0} loading={busy} onClick={submit} className="self-start">
              Resend link {wait > 0 && `(00:${String(wait).padStart(2, '0')})`}
            </Button>
          </Card>
        )}
        <StillNeedHelp />
      </div>
    </AuthShell>
  )
}

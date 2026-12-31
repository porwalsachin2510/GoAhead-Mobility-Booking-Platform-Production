import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Building2, Clock, KeyRound, Lock, Mail, ShieldCheck, User, UserCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/api'
import { AuthShell } from '../components/AuthShell'
import { Alert, Button, Checkbox, Field, Input, PasswordInput, Tabs } from '../components/ui'

const PILLARS = [
  { icon: ShieldCheck, title: 'Secure & Compliant', text: 'Enterprise-grade security with role-based access' },
  { icon: Lock, title: 'Your Data, Your Control', text: "Your organisation's data is private and never shared" },
  { icon: Clock, title: 'Always Here for You', text: '24/7 support for your travel and booking needs' },
]

const STEPS = [
  { icon: Mail, text: 'Open your company invitation email' },
  { icon: ShieldCheck, text: 'Verify your corporate email address' },
  { icon: Lock, text: 'Set your password & accept company terms' },
  { icon: User, text: 'Sign in and start booking travel' },
]

function Aside() {
  return (
    <div className="flex flex-col gap-10 lg:pt-16">
      <div className="flex flex-col gap-5">
        <h1 className="text-balance text-4xl font-bold leading-tight">
          Business travel, managed with <span className="text-sky">confidence</span>
        </h1>
        <span className="h-1 w-16 rounded-full bg-sky" aria-hidden />
        <p className="max-w-sm text-pretty leading-relaxed text-card/85">One secure platform for flights, hotels, ground transport, approvals and travel spend—built for your organisation.</p>
      </div>
      <ul className="flex flex-col gap-6">
        {PILLARS.map((p) => (
          <li key={p.title} className="flex gap-4">
            <p.icon className="size-8 shrink-0 text-sky" aria-hidden />
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-semibold">{p.title}</p>
              <p className="text-sm leading-relaxed text-card/75">{p.text}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function SignInForm() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState({ email: '', password: '', remember: false })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ssoNote, setSsoNote] = useState(false)

  async function submit(e) {
    e.preventDefault()
    const next = {}
    if (!/^\S+@\S+\.\S+$/.test(form.email)) next.email = 'Enter a valid corporate email address'
    if (!form.password) next.password = 'Enter your password'
    setErrors(next)
    if (Object.keys(next).length) return
    setBusy(true)
    setError('')
    try {
      const session = await login(form)
      const pendingOnboarding = session.user.role === 'company_owner' && session.organization?.onboardingStatus === 'draft'
      const home = session.user.isPlatform ? '/admin' : '/dashboard'
      navigate(pendingOnboarding ? '/onboarding' : location.state?.from || home, { replace: true })
    } catch (err) {
      setError(err.message)
      setErrors(err.fields || {})
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row">
      <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-5">
        <h2 className="text-lg font-bold text-ink">Sign in to your corporate account</h2>
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Corporate email address" htmlFor="email" error={errors.email}>
          <Input id="email" type="email" icon={Mail} autoComplete="email" placeholder="name@yourcompany.com" value={form.email} error={errors.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password}>
          <PasswordInput id="password" icon={Lock} autoComplete="current-password" placeholder="Enter your password" value={form.password} error={errors.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <div className="flex items-center justify-between gap-3">
          <Checkbox label="Remember this device" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} />
          <Link to="/forgot-password" className="text-sm font-semibold text-primary hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" size="lg" icon={Lock} loading={busy}>
          Sign in securely
        </Button>
        <div className="flex items-center gap-3 text-sm text-muted">
          <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
        </div>
        <div className="flex flex-col items-center gap-1.5">
          <Button variant="subtle" size="lg" icon={Building2} className="w-full text-primary" onClick={() => setSsoNote(true)}>
            Continue with company SSO
          </Button>
          <span className="text-xs text-muted">when enabled by your organisation</span>
        </div>
        {ssoNote && <Alert tone="info">Single sign-on has not been enabled for your organisation yet. Please sign in with your email and password.</Alert>}
      </form>
      <aside className="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface p-6 text-center lg:w-64">
        <span className="flex size-14 items-center justify-center rounded-full bg-primary-soft">
          <ShieldCheck className="size-7 text-primary" aria-hidden />
        </span>
        <p className="font-semibold text-ink">We keep your account secure</p>
        <p className="text-sm leading-relaxed text-muted">{"A verification step may be requested based on your organisation's security settings."}</p>
        <div className="mt-2 flex w-36 flex-col items-center gap-2 rounded-2xl border-4 border-line bg-card px-3 py-4">
          <span className="text-[10px] text-muted">Authenticator App</span>
          <KeyRound className="size-6 text-primary" aria-hidden />
          <span className="text-[10px] text-muted">One-time code</span>
          <span className="font-mono text-lg font-bold tracking-widest text-primary">••• •••</span>
        </div>
      </aside>
    </div>
  )
}

function ActivateForm() {
  const navigate = useNavigate()
  const [link, setLink] = useState('')
  const [email, setEmail] = useState('')
  const [linkError, setLinkError] = useState('')
  const [resend, setResend] = useState({ busy: false, message: '', error: '' })

  function openInvitation(e) {
    e.preventDefault()
    const match = link.trim().match(/token=([A-Za-z0-9_-]{16,})/) || link.trim().match(/^([A-Za-z0-9_-]{16,})$/)
    if (!match) return setLinkError('Paste the full invitation link or code from your email')
    navigate(`/activate?token=${match[1]}`)
  }

  async function resendInvitation(e) {
    e.preventDefault()
    setResend({ busy: true, message: '', error: '' })
    try {
      const res = await api('/invitations/resend', { method: 'POST', body: { email } })
      setResend({ busy: false, message: res.message || 'If an invitation exists for this email, a new one has been sent.', error: '' })
    } catch (err) {
      setResend({ busy: false, message: '', error: err.message })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={openInvitation} noValidate className="flex flex-col gap-4">
        <h2 className="text-lg font-bold text-ink">Activate your invitation</h2>
        <p className="text-sm leading-relaxed text-muted">Open the link in your invitation email, or paste it below to continue activating your corporate account.</p>
        <Field label="Invitation link" htmlFor="inv-link" error={linkError}>
          <Input id="inv-link" icon={Mail} placeholder="https://.../activate?token=..." value={link} error={linkError} onChange={(e) => setLink(e.target.value)} />
        </Field>
        <Button type="submit" size="lg" icon={UserCheck}>
          Continue activation
        </Button>
      </form>
      <form onSubmit={resendInvitation} noValidate className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
        <p className="text-sm font-semibold text-ink">{"Didn't receive an invitation?"}</p>
        {resend.message && <Alert tone="success">{resend.message}</Alert>}
        {resend.error && <Alert tone="danger">{resend.error}</Alert>}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input aria-label="Corporate email" type="email" icon={Mail} placeholder="name@yourcompany.com" value={email} onChange={(e) => setEmail(e.target.value)} className="flex-1" />
          <Button type="submit" variant="outline" loading={resend.busy}>
            Resend invitation
          </Button>
        </div>
      </form>
    </div>
  )
}

export default function LoginPage() {
  const [tab, setTab] = useState('signin')
  return (
    <AuthShell aside={<Aside />}>
      <div className="flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-card shadow-xl">
        <div className="flex flex-col gap-6 p-6 sm:p-10">
          <Tabs
            value={tab}
            onChange={setTab}
            className="justify-center"
            tabs={[
              { value: 'signin', label: 'Sign in', icon: User },
              { value: 'activate', label: 'Activate invitation', icon: Mail },
            ]}
          />
          {tab === 'signin' ? <SignInForm /> : <ActivateForm />}
        </div>
        <div className="flex flex-col gap-6 bg-surface px-6 py-8 sm:px-10">
          <div className="flex flex-col gap-1">
            <h2 className="font-bold text-ink">New to GoAhead Mobility?</h2>
            <p className="text-sm text-muted">Activate your corporate account using your invitation email.</p>
          </div>
          <ol className="grid grid-cols-2 gap-6 md:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.text} className="flex flex-col items-center gap-3 text-center">
                <span className="flex size-14 items-center justify-center rounded-full bg-primary-soft">
                  <s.icon className="size-6 text-primary" aria-hidden />
                </span>
                <span className="text-sm leading-relaxed text-ink">
                  {i + 1}. {s.text}
                </span>
              </li>
            ))}
          </ol>
          {tab === 'signin' && (
            <div className="flex items-center justify-center gap-3 text-sm">
              <span className="text-ink">{"Didn't receive an invitation?"}</span>
              <Button variant="outline" onClick={() => setTab('activate')}>
                Resend invitation
              </Button>
            </div>
          )}
        </div>
      </div>
    </AuthShell>
  )
}

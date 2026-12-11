import { CheckCircle2, Circle } from 'lucide-react'

export const passwordRules = [
  { label: 'Minimum 8 characters', test: (p) => p.length >= 8 },
  { label: 'At least 1 uppercase letter', test: (p) => /[A-Z]/.test(p) },
  { label: 'At least 1 number', test: (p) => /\d/.test(p) },
  { label: 'At least 1 special character', test: (p) => /[^A-Za-z0-9]/.test(p) },
]

export const isStrongPassword = (p) => passwordRules.every((r) => r.test(p))

export function PasswordStrength({ password }) {
  const score = passwordRules.filter((r) => r.test(password)).length
  const label = score <= 1 ? 'Weak' : score <= 3 ? 'Medium' : 'Strong'
  const color = score <= 1 ? 'bg-danger' : score <= 3 ? 'bg-warning' : 'bg-success'
  const text = score <= 1 ? 'text-danger' : score <= 3 ? 'text-warning' : 'text-success'
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-ink">
          Password strength: <span className={`font-semibold ${password ? text : 'text-muted'}`}>{password ? label : '–'}</span>
        </p>
        <div className="flex gap-1.5" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i < score ? color : 'bg-line'}`} />
          ))}
        </div>
      </div>
      <ul className="flex flex-col gap-1.5">
        {passwordRules.map((r) => {
          const ok = r.test(password)
          return (
            <li key={r.label} className={`flex items-center gap-2 text-xs ${ok ? 'text-success' : 'text-muted'}`}>
              {ok ? <CheckCircle2 className="size-4" aria-hidden /> : <Circle className="size-4" aria-hidden />}
              {r.label}
              <span className="sr-only">{ok ? '(met)' : '(not met)'}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

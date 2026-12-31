import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useSWR from 'swr'
import { Building2, Car, Info, Plane, Search, User, Users } from 'lucide-react'
import { qs } from '../../../lib/api'
import { money, PURPOSES } from '../../../lib/booking'
import { Alert, Avatar, Badge, Button, Card, CardHeader, Field, Input, Progress, Select, cn } from '../../../components/ui'

const SERVICES = [
  ['flight', 'Flight', 'Book domestic or international flights', Plane],
  ['hotel', 'Hotel', 'Book hotels across destinations', Building2],
  ['ground', 'Ground Transport', 'Airport transfers, local travel & outstation', Car],
]

function Choice({ active, onClick, icon: Icon, title, sub }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn('flex flex-1 items-start gap-3 rounded-xl border p-4 text-left transition-colors', active ? 'border-primary bg-primary-soft' : 'border-line bg-card hover:bg-surface')}
    >
      <Icon className={cn('mt-0.5 size-5 shrink-0', active ? 'text-primary' : 'text-muted')} aria-hidden />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold text-ink">{title}</span>
        <span className="text-xs leading-relaxed text-muted">{sub}</span>
      </span>
    </button>
  )
}

export default function TravellerStep({ w, update, ctx, next }) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const { data } = useSWR(`/bookings/travellers${qs({ q })}`)
  const canOthers = data?.canBookForOthers
  const t = ctx?.traveller
  const budget = ctx?.budget
  const policy = ctx?.policy
  const used = budget ? Math.round(((budget.spent + budget.committed) / (budget.amount || 1)) * 100) : 0

  const pick = (id) => update({ travellerId: id, costCentre: '', project: '' })
  const ready = w.travellerId && w.service && w.purpose

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex flex-col gap-6">
        <Card className="flex flex-col gap-4 pb-5">
          <CardHeader title="1. Who are you booking for?" />
          <div className="flex flex-col gap-3 px-5 sm:flex-row">
            {canOthers && <Choice active={w.mode === 'employee'} onClick={() => update({ mode: 'employee', travellerId: undefined })} icon={Users} title="Book for an employee" sub="Select from employees in your organisation" />}
            <Choice
              active={w.mode === 'self' || !canOthers}
              onClick={() => {
                update({ mode: 'self' })
                if (data?.self) pick(data.self)
              }}
              icon={User}
              title="Book for myself"
              sub={data?.self ? 'Book travel for your own trip' : 'Your login is not linked to an employee profile'}
            />
          </div>
          {canOthers && w.mode === 'employee' && (
            <div className="flex flex-col gap-3 px-5">
              <Field label="Search & select employee" htmlFor="tq">
                <Input id="tq" icon={Search} placeholder="Search by name, employee ID, email, designation" value={q} onChange={(e) => setQ(e.target.value)} />
              </Field>
              {!t && (
                <ul className="flex max-h-72 flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line">
                  {(data?.travellers || []).map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => pick(p.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface">
                        <Avatar name={p.name} size="sm" />
                        <span className="flex flex-1 flex-col">
                          <span className="text-sm font-semibold text-ink">{p.name}</span>
                          <span className="text-xs text-muted">
                            {p.code} · {p.designation} · {p.department}
                          </span>
                        </span>
                        <span className="text-xs text-muted">{p.profile}% profile</span>
                      </button>
                    </li>
                  ))}
                  {data && !data.travellers.length && <li className="px-4 py-3 text-sm text-muted">No employees match “{q}”.</li>}
                </ul>
              )}
            </div>
          )}
          {t && (
            <div className="mx-5 flex flex-col gap-4 rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-center gap-3">
                <Avatar name={t.name} size="lg" />
                <div className="flex flex-1 flex-col">
                  <span className="flex items-center gap-2 text-base font-semibold text-ink">
                    {t.name} <Badge tone="success">{t.status === 'active' ? 'Active' : t.status}</Badge>
                  </span>
                  <span className="text-xs text-muted">
                    {t.code} · {t.designation}
                  </span>
                </div>
                {canOthers && (
                  <Button variant="outline" size="sm" onClick={() => update({ travellerId: undefined })}>
                    Change Traveller
                  </Button>
                )}
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                {[
                  ['Department', t.department],
                  ['Manager', t.manager],
                  ['Cost Centre', t.costCentre?.code],
                  ['Email', t.email],
                  ['Phone', t.phone],
                ].map(([k, v]) => (
                  <div key={k} className="flex flex-col">
                    <dt className="text-xs text-muted">{k}</dt>
                    <dd className="truncate font-medium text-ink">{v || '–'}</dd>
                  </div>
                ))}
                <div className="flex flex-col gap-1">
                  <dt className="text-xs text-muted">Traveller Profile</dt>
                  <dd className="flex items-center gap-2 text-sm font-medium text-ink">
                    <Progress value={t.profile} tone={t.profile >= 70 ? 'success' : 'warning'} className="w-20" /> {t.profile}%
                  </dd>
                </div>
              </dl>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary-soft/60 px-3 py-2 text-xs text-ink">
                <span className="flex items-center gap-1.5">
                  <Info className="size-3.5 text-primary" aria-hidden /> Traveller profile is used for compliance, policies and approver routing.
                </span>
                <button type="button" className="font-semibold text-primary hover:underline" onClick={() => navigate(`/employees/${t.id}/traveller`)}>
                  View / Update Profile
                </button>
              </div>
            </div>
          )}
        </Card>

        <Card className="flex flex-col gap-4 pb-5">
          <CardHeader title="2. Select travel service" sub="Choose the type of travel you want to book." />
          <div className="flex flex-col gap-3 px-5 sm:flex-row">
            {SERVICES.map(([v, title, sub, Icon]) => (
              <Choice key={v} active={w.service === v} onClick={() => update({ service: v, criteria: undefined, search: undefined, offer: undefined })} icon={Icon} title={title} sub={sub} />
            ))}
          </div>
        </Card>

        <Card className="grid gap-4 p-5 sm:grid-cols-3">
          <Field label="3. Trip purpose" htmlFor="tp" required>
            <Select id="tp" value={w.purpose} onChange={(e) => update({ purpose: e.target.value })}>
              {PURPOSES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </Select>
          </Field>
          <Field label="4. Cost centre" htmlFor="tcc" hint="Defaults to the traveller’s cost centre">
            <Select id="tcc" value={w.costCentre || ''} onChange={(e) => update({ costCentre: e.target.value })} disabled={!ctx}>
              <option value="">{t?.costCentre ? `${t.costCentre.code} (default)` : 'Select cost centre'}</option>
              {(ctx?.costCentres || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} - {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Project code (optional)" htmlFor="tpr">
            <Select id="tpr" value={w.project || ''} onChange={(e) => update({ project: e.target.value })} disabled={!ctx}>
              <option value="">No project</option>
              {(ctx?.projects || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} - {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </Card>
      </div>

      <aside className="flex flex-col gap-4">
        <Card className="flex flex-col gap-4 p-4">
          <h2 className="text-base font-semibold text-ink">Policy & budget summary</h2>
          {!ctx ? (
            <p className="text-sm text-muted">Select a traveller to see the applicable travel policy and budget.</p>
          ) : (
            <>
              <div className="flex flex-col gap-1 rounded-lg border border-success/30 bg-success-soft p-3">
                <span className="text-xs text-muted">Assigned Travel Policy</span>
                <span className="text-sm font-semibold text-ink">{policy ? `${policy.name} v${policy.version || 1}` : 'No policy assigned'}</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted">Approval threshold</span>
                <span className="text-lg font-bold text-ink">{policy?.approvalThreshold ? money(policy.approvalThreshold) : 'Per policy rules'}</span>
                <span className="text-xs text-muted">Above this amount approval is required.</span>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-muted">Department budget (FY {budget?.fiscalYear || '–'})</span>
                {budget ? (
                  <>
                    <span className="text-lg font-bold text-ink">
                      {money(budget.available)} <span className="text-xs font-normal text-muted">of {money(budget.amount)}</span>
                    </span>
                    <Progress value={100 - used} tone={used > 85 ? 'danger' : used > 70 ? 'warning' : 'success'} />
                    <span className="text-xs text-muted">{100 - used}% available</span>
                  </>
                ) : (
                  <span className="text-sm text-muted">No active budget for this department</span>
                )}
              </div>
              <div className="border-t border-line pt-3 text-sm">
                <span className="text-xs text-muted">Requested by</span>
                <p className="font-semibold text-ink">{ctx.requester?.name}</p>
                <p className="text-xs text-muted">{ctx.requester?.email}</p>
              </div>
            </>
          )}
        </Card>
        <Alert tone="info" title="Before you continue">
          Policy, budget and approval validation happens in the next steps. A booking is not confirmed until all approvals and the supplier confirmation are complete.
        </Alert>
      </aside>

      <div className="flex flex-wrap justify-end gap-3 lg:col-span-2">
        <Button variant="subtle" onClick={() => navigate('/bookings')}>
          Cancel
        </Button>
        <Button onClick={next} disabled={!ready}>
          Continue to Trip Details
        </Button>
      </div>
    </div>
  )
}

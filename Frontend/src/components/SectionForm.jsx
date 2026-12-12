import { useState } from 'react'
import { api } from '../lib/api'
import { Alert, Button, Checkbox, Field, Input, Modal, Select, Textarea } from './ui'

/**
 * Generic modal for editing one section of a record.
 * fields: [{ key, label, type: 'text'|'date'|'number'|'select'|'textarea'|'checkbox', options: {value: label} | [[value,label]], required, hint }]
 */
export function SectionForm({ title, fields, initial, path, method = 'PATCH', onClose, onSaved, submitLabel = 'Save Changes', note }) {
  const [form, setForm] = useState(() => Object.fromEntries(fields.map((f) => [f.key, initial?.[f.key] ?? (f.type === 'checkbox' ? false : '')])))
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    setError('')
    setErrors({})
    try {
      const body = {}
      for (const f of fields) {
        const v = form[f.key]
        if (f.skipEmpty && (v === '' || v == null)) continue
        body[f.key] = f.type === 'number' ? (v === '' ? 0 : Number(v)) : v
      }
      const res = await api(path, { method, body })
      onSaved?.(res)
    } catch (e) {
      setError(e.message)
      setErrors(e.fields || {})
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={save}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger">{error}</Alert>}
        {note && <Alert tone="info">{note}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((f) => {
            const id = `sf-${f.key}`
            const set = (v) => setForm((s) => ({ ...s, [f.key]: v }))
            if (f.type === 'checkbox')
              return (
                <div key={f.key} className="flex items-end sm:col-span-1">
                  <Checkbox label={f.label} checked={Boolean(form[f.key])} onChange={(e) => set(e.target.checked)} />
                </div>
              )
            const opts = Array.isArray(f.options) ? f.options : Object.entries(f.options || {})
            return (
              <Field key={f.key} label={f.label} required={f.required} htmlFor={id} error={errors[f.key]} hint={f.hint} className={f.type === 'textarea' || f.wide ? 'sm:col-span-2' : ''}>
                {f.type === 'select' ? (
                  <Select id={id} value={form[f.key] ?? ''} error={errors[f.key]} onChange={(e) => set(e.target.value)}>
                    <option value="">{f.placeholder || 'Select'}</option>
                    {opts.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                ) : f.type === 'textarea' ? (
                  <Textarea id={id} rows={3} value={form[f.key] ?? ''} error={errors[f.key]} onChange={(e) => set(e.target.value)} />
                ) : (
                  <Input id={id} type={f.type || 'text'} value={form[f.key] ?? ''} error={errors[f.key]} placeholder={f.placeholder} onChange={(e) => set(f.upper ? e.target.value.toUpperCase() : e.target.value)} />
                )}
              </Field>
            )
          })}
        </div>
      </div>
    </Modal>
  )
}

export function AuditTable({ items, empty = 'No activity yet' }) {
  if (!items?.length) return <p className="px-4 py-6 text-sm text-muted">{empty}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-y border-line bg-surface/70 text-xs font-semibold text-muted">
            <th scope="col" className="px-4 py-2.5">
              Date & Time
            </th>
            <th scope="col" className="px-4 py-2.5">
              Performed By
            </th>
            <th scope="col" className="px-4 py-2.5">
              Action
            </th>
            <th scope="col" className="px-4 py-2.5">
              Details
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a._id} className="border-b border-line last:border-0">
              <td className="whitespace-nowrap px-4 py-2.5 text-muted">{new Date(a.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
              <td className="px-4 py-2.5 text-ink">{a.actorName || 'System'}</td>
              <td className="px-4 py-2.5 text-ink">{humanAction(a.action)}</td>
              <td className="px-4 py-2.5 text-muted">{a.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function humanAction(action = '') {
  const last = action.split('.').pop() || ''
  return last.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase())
}

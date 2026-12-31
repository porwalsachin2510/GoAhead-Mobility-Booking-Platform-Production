import { useRef, useState } from 'react'
import useSWR from 'swr'
import { Download, Eye, Upload } from 'lucide-react'
import { api } from '../lib/api'
import { fmtDate, fmtDateTime } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { Button, Card, CardHeader, Empty, Field, Input, Modal, Select, Spinner, StatusBadge, Table, Textarea, cn } from './ui'

export function PageHeader({ title, sub, actions }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-1">
        <h1 className="text-balance text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
        {sub && <p className="text-pretty text-sm leading-relaxed text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function useOptions() {
  const { data } = useSWR('/lookups/options')
  return data || { branches: [], departments: [], businessUnits: [], employees: [], costCentres: [], policies: [] }
}

export function Loading() {
  return (
    <div className="flex min-h-64 items-center justify-center">
      <Spinner />
    </div>
  )
}

export function ChangeRequestsPanel({ entityType, entity, title = 'Pending Change Approvals', onDecided }) {
  const { notify, isAdmin } = useAuth()
  const key = `/change-requests?${new URLSearchParams({ ...(entityType && { entityType }), ...(entity && { entity }) })}`
  const { data, mutate } = useSWR(key)
  const [reviewing, setReviewing] = useState(null)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function decide(decision) {
    setBusy(true)
    setError('')
    try {
      await api(`/change-requests/${reviewing._id}/decision`, { method: 'POST', body: { decision, comment: comment || undefined } })
      notify({ title: decision === 'approve' ? 'Request approved' : 'Request rejected', message: reviewing.label })
      setReviewing(null)
      setComment('')
      mutate()
      onDecided?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const items = data?.items || []
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2">{title} {data?.total > 0 && <span className="rounded-full bg-danger-soft px-2 text-xs font-bold text-danger">{data.total}</span>}</span>} />
      <Table
        empty="No pending changes"
        rows={items}
        columns={[
          { key: 'label', label: 'Request type', render: (r) => <span className="font-medium">{r.label}</span> },
          { key: 'entityName', label: 'Item' },
          { key: 'requestedByName', label: 'Requested by' },
          { key: 'createdAt', label: 'Requested on', render: (r) => fmtDateTime(r.createdAt) },
          { key: 'summary', label: 'Details', render: (r) => <span className="text-muted">{r.summary}</span> },
          {
            key: 'action',
            label: 'Action',
            render: (r) =>
              r.requiresPlatformApproval ? (
                <span className="text-xs text-muted">GoAhead review</span>
              ) : (
                <Button size="sm" variant="outline" disabled={!isAdmin} onClick={() => setReviewing(r)}>
                  Review
                </Button>
              ),
          },
        ]}
      />
      <Modal
        open={Boolean(reviewing)}
        onClose={() => setReviewing(null)}
        title={reviewing?.label}
        footer={
          <>
            <Button variant="danger" loading={busy} onClick={() => decide('reject')}>
              Reject
            </Button>
            <Button loading={busy} onClick={() => decide('approve')}>
              Approve
            </Button>
          </>
        }
      >
        {reviewing && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              {reviewing.summary} — requested by <span className="font-medium text-ink">{reviewing.requestedByName}</span>
            </p>
            {reviewing.changes?.length > 0 && (
              <ul className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
                {reviewing.changes.map((c) => (
                  <li key={c.field} className="flex flex-wrap gap-2">
                    <span className="font-medium">{c.label || c.field}:</span>
                    <span className="text-muted line-through">{String(c.from ?? '–')}</span>
                    <span>→ {String(c.to ?? '–')}</span>
                  </li>
                ))}
              </ul>
            )}
            <Field label="Comment" hint="Required when rejecting" error={error}>
              <Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
            </Field>
          </div>
        )}
      </Modal>
    </Card>
  )
}

export function ActivityPanel({ path, title = 'Recent Activity', className }) {
  const { data } = useSWR(path)
  const items = data?.items || []
  return (
    <Card className={className}>
      <CardHeader title={title} />
      {items.length === 0 ? (
        <Empty title="No activity yet" />
      ) : (
        <ol className="flex flex-col gap-4 px-5 pb-5">
          {items.map((a) => (
            <li key={a._id} className="flex gap-3">
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden />
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="text-sm font-medium text-ink">{a.message}</p>
                <p className="text-xs text-muted">
                  {a.actorName || 'System'} · {fmtDateTime(a.createdAt)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}

const DOC_TYPES = ['Certificate of Incorporation', 'GST Registration Certificate', 'PAN Card', 'Tax Registration Certificate', 'Corporate Contract', 'Policy', 'Org Chart', 'Budget Reference', 'Passport', 'Visa', 'National ID (Aadhaar)', 'Driving Licence', 'Vaccination Certificate', 'Other']

export function DocumentsPanel({ entityType, entity, title = 'Documents', compact }) {
  const { isAdmin, notify } = useAuth()
  const { data, mutate } = useSWR(entity ? `/documents?entityType=${entityType}&entity=${entity}` : null)
  const [open, setOpen] = useState(false)
  const items = data?.items || []
  return (
    <Card>
      <CardHeader
        title={title}
        action={
          isAdmin && (
            <Button size="sm" variant="outline" icon={Upload} onClick={() => setOpen(true)}>
              Upload document
            </Button>
          )
        }
      />
      <Table
        empty="No documents uploaded"
        rows={items}
        columns={[
          { key: 'docType', label: 'Document type', render: (d) => <span className="font-medium">{d.docType}</span> },
          { key: 'fileName', label: 'File name', render: (d) => <span className="text-muted">{d.fileName}</span> },
          { key: 'createdAt', label: 'Uploaded', render: (d) => fmtDate(d.createdAt) },
          ...(compact ? [] : [{ key: 'status', label: 'Verification', render: (d) => <StatusBadge status={d.status} /> }, { key: 'expiryDate', label: 'Expiry', render: (d) => fmtDate(d.expiryDate) }]),
          {
            key: 'actions',
            label: 'Actions',
            render: (d) => (
              <div className="flex gap-1">
                <a href={`/api/documents/${d._id}/file`} target="_blank" rel="noreferrer" className="rounded-md p-1.5 text-muted hover:bg-surface hover:text-primary" aria-label={`View ${d.fileName}`}>
                  <Eye className="size-4" aria-hidden />
                </a>
                <a href={`/api/documents/${d._id}/file?download=1`} className="rounded-md p-1.5 text-muted hover:bg-surface hover:text-primary" aria-label={`Download ${d.fileName}`}>
                  <Download className="size-4" aria-hidden />
                </a>
              </div>
            ),
          },
        ]}
      />
      <UploadModal
        open={open}
        onClose={() => setOpen(false)}
        entityType={entityType}
        entity={entity}
        onDone={() => {
          mutate()
          notify({ title: 'Document uploaded', message: 'It has been sent for verification.' })
        }}
      />
    </Card>
  )
}

export function UploadModal({ open, onClose, entityType, entity, onDone, defaultType = DOC_TYPES[0] }) {
  const [docType, setDocType] = useState(defaultType)
  const [expiryDate, setExpiryDate] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef(null)

  async function submit() {
    if (!file) return setError('Choose a file to upload')
    if (file.size > 5 * 1024 * 1024) return setError('Files must be 5 MB or smaller')
    setBusy(true)
    setError('')
    const form = new FormData()
    form.append('file', file)
    form.append('entityType', entityType)
    form.append('entity', entity)
    form.append('docType', docType)
    if (expiryDate) form.append('expiryDate', expiryDate)
    try {
      await api('/documents', { method: 'POST', form })
      onDone?.()
      setFile(null)
      setExpiryDate('')
      onClose()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload document"
      footer={
        <>
          <Button variant="subtle" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} icon={Upload} onClick={submit}>
            Upload
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Document type" required htmlFor="doc-type">
          <Select id="doc-type" value={docType} onChange={(e) => setDocType(e.target.value)}>
            {DOC_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Expiry date" hint="Optional" htmlFor="doc-expiry">
          <Input id="doc-expiry" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
        </Field>
        <button
          type="button"
          onClick={() => input.current?.click()}
          className={cn('flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center', error ? 'border-danger' : 'border-line hover:border-primary')}
        >
          <Upload className="size-6 text-primary" aria-hidden />
          <span className="text-sm font-medium text-primary">{file ? file.name : 'Click to choose a file'}</span>
          <span className="text-xs text-muted">PDF, JPG, PNG or XLSX up to 5 MB</span>
        </button>
        <input ref={input} type="file" className="sr-only" accept=".pdf,.png,.jpg,.jpeg,.xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} aria-label="Choose file" />
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  )
}

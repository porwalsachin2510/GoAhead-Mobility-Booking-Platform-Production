import { AuditLog } from '../models/Operations.js'

export function actorName(user) {
  if (!user) return 'System'
  return `${user.firstName} ${user.lastName}`
}

export async function audit(req, { action, entityType, entity, entityName, message, meta }) {
  try {
    await AuditLog.create({
      organization: req.orgId,
      actor: req.user?._id,
      actorName: actorName(req.user),
      action,
      entityType,
      entity,
      entityName,
      message,
      meta,
      ip: req.ip,
    })
  } catch (err) {
    console.error('Audit log failed', err.message)
  }
}

export function diffFields(before, after, labels = {}) {
  const changes = []
  for (const [field, to] of Object.entries(after)) {
    const from = before?.[field]
    const fromStr = from === undefined || from === null ? '' : String(from)
    const toStr = to === undefined || to === null ? '' : String(to)
    if (fromStr !== toStr) changes.push({ field, label: labels[field] || field, from: fromStr, to: toStr })
  }
  return changes
}

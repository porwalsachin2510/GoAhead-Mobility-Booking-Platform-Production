import mongoose from 'mongoose'
import { escapeRegex, HttpError, paginate } from '../../utils/http.js'

export async function listPage(Model, filter, req, { sort = { createdAt: -1 }, populate, select, map } = {}) {
  const { page, limit, skip } = paginate(req.query)
  let q = Model.find(filter).sort(sort).skip(skip).limit(limit)
  if (populate) q = q.populate(populate)
  if (select) q = q.select(select)
  const [items, total] = await Promise.all([q.lean(), Model.countDocuments(filter)])
  return { items: map ? items.map(map) : items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) }
}

export function textFilter(value, fields) {
  const s = String(value || '').trim()
  if (!s) return {}
  const rx = new RegExp(escapeRegex(s.slice(0, 80)), 'i')
  return { $or: fields.map((f) => ({ [f]: rx })) }
}

export function dateRange(req, field = 'createdAt') {
  const { from, to } = req.query
  if (!from && !to) return {}
  const r = {}
  if (from && !Number.isNaN(Date.parse(from))) r.$gte = new Date(from)
  if (to && !Number.isNaN(Date.parse(to))) r.$lte = new Date(new Date(to).getTime() + 86399999)
  return Object.keys(r).length ? { [field]: r } : {}
}

export function oid(value, label = 'id') {
  if (!mongoose.isValidObjectId(value)) throw new HttpError(400, `Invalid ${label}`)
  return new mongoose.Types.ObjectId(String(value))
}

export function orgFilter(req, field = 'organization') {
  const org = req.query.organization
  return org && org !== 'all' && mongoose.isValidObjectId(org) ? { [field]: new mongoose.Types.ObjectId(org) } : {}
}

export function eq(value, field) {
  return value && value !== 'all' ? { [field]: value } : {}
}

export function toCsv(rows, columns) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v)
    // Neutralise spreadsheet formula injection.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return [columns.map((c) => c.label).join(','), ...rows.map((r) => columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(','))].join('\n')
}

export function sendCsv(res, filename, rows, columns) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`)
  res.send(toCsv(rows, columns))
}

export const daysAgo = (n) => new Date(Date.now() - n * 86400000)

export function trend(current, previous) {
  if (!previous) return current ? 100 : 0
  return Math.round(((current - previous) / previous) * 1000) / 10
}

export async function dailySeries(Model, match, days = 7, field = 'createdAt', extraGroup = {}) {
  const since = daysAgo(days - 1)
  since.setHours(0, 0, 0, 0)
  const rows = await Model.aggregate([
    { $match: { ...match, [field]: { $gte: since } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: `$${field}` } }, count: { $sum: 1 }, ...extraGroup } },
  ])
  const byDay = Object.fromEntries(rows.map((r) => [r._id, r]))
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(since.getTime() + i * 86400000).toISOString().slice(0, 10)
    return { date: d, ...(byDay[d] || { count: 0 }), _id: undefined }
  })
}

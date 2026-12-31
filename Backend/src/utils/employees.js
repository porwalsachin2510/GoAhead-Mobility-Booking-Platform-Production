export const STAFF_ROLES = ['company_owner', 'corporate_admin', 'travel_manager', 'finance_manager']

export function maskMiddle(value, start = 2, end = 2, char = '*') {
  const s = String(value || '')
  if (!s) return ''
  if (s.length <= start + end) return char.repeat(s.length)
  return `${s.slice(0, start)}${char.repeat(Math.max(4, s.length - start - end))}${s.slice(-end)}`
}

export const maskPhone = (p) => {
  const s = String(p || '').replace(/\s+/g, '')
  if (s.length < 6) return s ? '****' : ''
  return `${s.slice(0, 2)}*** **${s.slice(-3)}`
}

export const maskAadhaar = (a) => {
  const s = String(a || '').replace(/\D/g, '')
  return s ? `XXXX XXXX ${s.slice(-4)}` : ''
}

export const maskDob = (d) => (d ? `${String(new Date(d).getDate()).padStart(2, '0')} ** ****` : '')

export const fullName = (e) => (e ? `${e.firstName || ''} ${e.lastName || ''}`.trim() : '')

// Mandatory traveller fields drive readiness; frequent flyer is optional and never lowers the score.
export function travellerReadiness(emp) {
  const t = emp?.traveller || {}
  const checks = [
    { key: 'legalName', label: 'Legal Name (As per ID)', done: Boolean(t.legalName) },
    { key: 'dateOfBirth', label: 'Date of Birth', done: Boolean(emp?.dateOfBirth) },
    { key: 'nationality', label: 'Nationality', done: Boolean(emp?.nationality) },
    { key: 'passport', label: 'Passport Information', done: Boolean(t.passport?.number && t.passport?.expiryDate) },
    { key: 'emergency', label: 'Emergency Contact', done: Boolean(emp?.emergencyContact?.name && emp?.emergencyContact?.phone) },
    { key: 'preferences', label: 'Travel Preferences', done: Boolean(t.preferences?.seat || t.preferences?.meal) },
  ]
  const optional = [{ key: 'frequentFlyer', label: 'Frequent Flyer (Optional)', done: Boolean(t.preferences?.frequentFlyer), optional: true }]
  const doneCount = checks.filter((c) => c.done).length
  const percent = Math.round((doneCount / checks.length) * 100)
  return { percent, complete: percent === 100, checks: [...checks.slice(0, 4), ...optional, ...checks.slice(4)] }
}

export function passportValidity(expiry) {
  if (!expiry) return null
  const days = Math.floor((new Date(expiry).getTime() - Date.now()) / 86400000)
  return { days, years: Math.floor(days / 365), expired: days < 0, warning: days < 180 }
}

export function employeeRow(e) {
  const readiness = travellerReadiness(e)
  return {
    _id: e._id,
    employeeCode: e.employeeCode,
    firstName: e.firstName,
    lastName: e.lastName,
    name: fullName(e),
    email: e.email,
    phone: e.phone,
    designation: e.designation,
    role: e.role,
    status: e.status,
    department: e.department ? { _id: e.department._id, name: e.department.name } : null,
    branch: e.branch ? { _id: e.branch._id, name: e.branch.name, city: e.branch.city } : null,
    businessUnit: e.businessUnit ? { _id: e.businessUnit._id, name: e.businessUnit.name } : null,
    costCentre: e.costCentre ? { _id: e.costCentre._id, code: e.costCentre.code, name: e.costCentre.name } : null,
    manager: e.manager ? { _id: e.manager._id, name: fullName(e.manager) } : null,
    readiness: readiness.percent,
  }
}

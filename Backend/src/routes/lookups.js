import { Router } from 'express'
import mongoose from 'mongoose'
import { Employee, CostCentre, TravelPolicy, Branch, Department, BusinessUnit } from '../models/Structure.js'
import { Booking } from '../models/Operations.js'
import { Project } from '../models/Corporate.js'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler, escapeRegex, paginate } from '../utils/http.js'

const router = Router()
router.use(requireAuth)

router.get(
  '/employees',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate({ ...req.query, limit: req.query.limit || 50 })
    const filter = { organization: req.orgId }
    if (req.query.search) {
      const rx = new RegExp(escapeRegex(req.query.search), 'i')
      filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }, { designation: rx }]
    }
    for (const key of ['department', 'branch', 'businessUnit']) if (req.query[key] && mongoose.isValidObjectId(req.query[key])) filter[key] = req.query[key]
    const [items, total] = await Promise.all([
      Employee.find(filter).sort({ firstName: 1 }).skip(skip).limit(limit).select('firstName lastName email designation grade department branch businessUnit').populate('department', 'name').populate('branch', 'name').lean(),
      Employee.countDocuments(filter),
    ])
    res.json({ items, total, page, limit })
  }),
)

router.get(
  '/cost-centres',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = paginate({ ...req.query, limit: req.query.limit || 100 })
    const filter = { organization: req.orgId }
    if (req.query.search) {
      const rx = new RegExp(escapeRegex(req.query.search), 'i')
      filter.$or = [{ code: rx }, { name: rx }]
    }
    if (req.query.department && mongoose.isValidObjectId(req.query.department)) filter.department = req.query.department
    const [items, total] = await Promise.all([
      CostCentre.find(filter).sort({ code: 1 }).skip(skip).limit(limit).populate('department', 'name').populate('owner', 'firstName lastName').lean(),
      CostCentre.countDocuments(filter),
    ])
    res.json({ items, total, page, limit })
  }),
)

router.get(
  '/travel-policies',
  asyncHandler(async (req, res) => {
    const items = await TravelPolicy.find({ organization: req.orgId }).sort({ name: 1 }).lean()
    res.json({ items })
  }),
)

router.get(
  '/options',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const [branches, departments, businessUnits, employees, costCentres, policies, projects] = await Promise.all([
      Branch.find({ organization: org }).select('name code status type').sort({ name: 1 }).lean(),
      Department.find({ organization: org }).select('name code branch businessUnit status').sort({ name: 1 }).lean(),
      BusinessUnit.find({ organization: org }).select('name code status level').sort({ name: 1 }).lean(),
      Employee.find({ organization: org, status: 'active' }).select('firstName lastName designation').sort({ firstName: 1 }).limit(500).lean(),
      CostCentre.find({ organization: org }).select('code name type department').sort({ code: 1 }).lean(),
      TravelPolicy.find({ organization: org, status: 'active' }).select('name code version').lean(),
      Project.find({ organization: org, status: { $in: ['active', 'on_hold', 'draft'] } }).select('code name').sort({ code: 1 }).lean(),
    ])
    res.json({ branches, departments, businessUnits, employees, costCentres, policies, projects })
  }),
)

router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim()
    if (q.length < 2) return res.json({ results: [] })
    const rx = new RegExp(escapeRegex(q), 'i')
    const org = req.orgId
    const [employees, branches, departments, bookings] = await Promise.all([
      Employee.find({ organization: org, $or: [{ firstName: rx }, { lastName: rx }, { email: rx }] }).select('firstName lastName designation').limit(5).lean(),
      Branch.find({ organization: org, $or: [{ name: rx }, { code: rx }] }).select('name code').limit(5).lean(),
      Department.find({ organization: org, $or: [{ name: rx }, { code: rx }] }).select('name code').limit(5).lean(),
      Booking.find({ organization: org, $or: [{ reference: rx }, { destination: rx }, { pnr: rx }] }).select('reference origin destination type').limit(5).lean(),
    ])
    res.json({
      results: [
        ...employees.map((e) => ({ type: 'Employee', id: e._id, label: `${e.firstName} ${e.lastName}`, sub: e.designation, href: '/organisation/departments' })),
        ...branches.map((b) => ({ type: 'Branch', id: b._id, label: b.name, sub: b.code, href: `/organisation/branches?id=${b._id}` })),
        ...departments.map((d) => ({ type: 'Department', id: d._id, label: d.name, sub: d.code, href: `/organisation/departments?id=${d._id}` })),
        ...bookings.map((b) => ({ type: 'Booking', id: b._id, label: b.reference, sub: `${b.origin || ''} → ${b.destination || ''}`, href: '/dashboard' })),
      ],
    })
  }),
)

export default router

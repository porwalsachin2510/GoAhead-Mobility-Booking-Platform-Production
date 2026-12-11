import { Router } from 'express'
import { Branch, Department, BusinessUnit, CostCentre, Employee } from '../models/Structure.js'
import { Organization } from '../models/Organization.js'
import { AuditLog, ChangeRequest } from '../models/Operations.js'
import { requireAuth } from '../middleware/auth.js'
import { asyncHandler } from '../utils/http.js'
import { REQUEST_LABELS } from '../utils/changeRequests.js'

const router = Router()
router.use(requireAuth)

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const org = req.orgId
    const lastMonth = new Date(Date.now() - 30 * 86400000)
    const [organization, branches, departments, businessUnits, costCentres, employees, newEmployees] = await Promise.all([
      Organization.findById(org).select('legalName'),
      Branch.find({ organization: org }).select('name code city state type status').lean(),
      Department.find({ organization: org }).select('name code branch businessUnit status').lean(),
      BusinessUnit.find({ organization: org }).select('name code status').lean(),
      CostCentre.countDocuments({ organization: org, status: 'active' }),
      Employee.countDocuments({ organization: org }),
      Employee.countDocuments({ organization: org, createdAt: { $gte: lastMonth } }),
    ])
    const units = Object.fromEntries(businessUnits.map((u) => [String(u._id), u]))
    const sortedBranches = [...branches].sort((a, b) => (a.type === 'head_office' ? -1 : b.type === 'head_office' ? 1 : a.name.localeCompare(b.name)))
    const tree = sortedBranches.map((b) => {
      const branchDepts = departments.filter((d) => String(d.branch) === String(b._id))
      const groups = {}
      const ungrouped = []
      for (const d of branchDepts) {
        if (d.businessUnit && units[String(d.businessUnit)]) {
          const key = String(d.businessUnit)
          groups[key] ||= { ...units[key], departments: [] }
          groups[key].departments.push(d)
        } else ungrouped.push(d)
      }
      return { ...b, businessUnits: Object.values(groups), departments: ungrouped, departmentCount: branchDepts.length }
    })
    const byBranch = await Employee.aggregate([{ $match: { organization: org } }, { $group: { _id: '$branch', n: { $sum: 1 } } }, { $sort: { n: -1 } }])
    const branchNames = Object.fromEntries(branches.map((b) => [String(b._id), b.name]))
    const top = byBranch.slice(0, 5).map((x) => ({ name: branchNames[String(x._id)] || 'Unassigned', count: x.n }))
    const others = byBranch.slice(5).reduce((s, x) => s + x.n, 0)
    if (others) top.push({ name: 'Others', count: others })
    res.json({
      organization: { id: org, name: organization?.legalName },
      counts: {
        branches: branches.filter((b) => b.status === 'active').length,
        departments: departments.length,
        businessUnits: businessUnits.length,
        costCentres,
        employees,
        newEmployees,
        headOffice: branches.filter((b) => b.type === 'head_office').length,
        totalNodes: 1 + branches.length + departments.length + businessUnits.length,
      },
      tree,
      employeeDistribution: top,
    })
  }),
)

router.get(
  '/pending',
  asyncHandler(async (req, res) => {
    const filter = { organization: req.orgId, status: 'pending', entityType: { $in: ['branch', 'department', 'businessUnit', 'costCentre'] } }
    const [items, total] = await Promise.all([ChangeRequest.find(filter).sort({ createdAt: -1 }).limit(Number(req.query.limit) || 5).lean(), ChangeRequest.countDocuments(filter)])
    res.json({ items: items.map((i) => ({ ...i, label: REQUEST_LABELS[i.requestType] || i.requestType })), total })
  }),
)

router.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const types = req.query.entityType ? [String(req.query.entityType)] : ['branch', 'department', 'businessUnit', 'costCentre', 'employee']
    const items = await AuditLog.find({ organization: req.orgId, entityType: { $in: types } }).sort({ createdAt: -1 }).limit(Math.min(50, Number(req.query.limit) || 5)).lean()
    res.json({ items })
  }),
)

export default router

import { Router } from 'express'
import { requireAuth } from '../../middleware/auth.js'
import { PLATFORM_PERMISSIONS, PLATFORM_ROLE_META, requirePlatform } from '../../middleware/platform.js'
import { Organization } from '../../models/Organization.js'
import { SupportCase } from '../../models/Platform.js'
import { asyncHandler } from '../../utils/http.js'
import audit from './audit.js'
import bookings from './bookings.js'
import finance from './finance.js'
import monitoring from './monitoring.js'
import notifications from './notifications.js'
import organisations from './organisations.js'
import overview from './overview.js'
import policies from './policies.js'
import reports from './reports.js'
import settings from './settings.js'
import suppliers from './suppliers.js'
import support from './support.js'
import users from './users.js'
import operations from './operations.js'
import travellers from './travellers.js'

const router = Router()
router.use(requireAuth, requirePlatform)

router.get('/me', asyncHandler(async (req, res) => {
  const [organisations, openCases] = await Promise.all([
    Organization.find({ kind: { $ne: 'platform' } }).select('legalName tradingName').sort({ legalName: 1 }).limit(500).lean(),
    SupportCase.countDocuments({ status: { $nin: ['resolved', 'closed'] } }),
  ])
  res.json({
    user: req.user.toSafeJSON(),
    role: { key: req.user.role, ...PLATFORM_ROLE_META[req.user.role] },
    permissions: PLATFORM_PERMISSIONS[req.user.role] || {},
    organisations: organisations.map((o) => ({ id: o._id, name: o.tradingName || o.legalName })),
    badges: { support: openCases },
  })
}))

router.use('/overview', overview)
router.use('/organisations', organisations)
router.use('/users', users)
router.use('/bookings', bookings)
router.use('/policies', policies)
router.use('/finance', finance)
router.use('/suppliers', suppliers)
router.use('/support', support)
router.use('/notifications', notifications)
router.use('/reports', reports)
router.use('/audit', audit)
router.use('/settings', settings)
router.use('/monitoring', monitoring)
router.use('/travellers', travellers)
router.use('/operations', operations)

export default router

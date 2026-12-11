import { Router } from 'express'
import mongoose from 'mongoose'
import { z } from 'zod'
import { ChangeRequest } from '../models/Operations.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'
import { applyChangeRequest, REQUEST_LABELS } from '../utils/changeRequests.js'

const router = Router()
router.use(requireAuth)

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = { organization: req.orgId }
    if (req.query.entityType) filter.entityType = String(req.query.entityType)
    if (req.query.entity && mongoose.isValidObjectId(req.query.entity)) filter.entity = req.query.entity
    filter.status = req.query.status ? String(req.query.status) : 'pending'
    if (filter.status === 'all') delete filter.status
    const limit = Math.min(50, Number(req.query.limit) || 10)
    const [items, total] = await Promise.all([ChangeRequest.find(filter).sort({ createdAt: -1 }).limit(limit).lean(), ChangeRequest.countDocuments(filter)])
    res.json({ items: items.map((i) => ({ ...i, label: REQUEST_LABELS[i.requestType] || i.requestType })), total })
  }),
)

router.post(
  '/:id/decision',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const { decision, comment } = validate(z.object({ decision: z.enum(['approve', 'reject']), comment: z.string().trim().max(500).optional() }), req.body)
    if (decision === 'reject' && !comment) throw new HttpError(422, 'A comment is required when rejecting', { comment: 'Required for rejection' })
    const cr = await ChangeRequest.findOne({ _id: req.params.id, organization: req.orgId })
    if (!cr) throw new HttpError(404, 'Request not found')
    if (cr.status !== 'pending') throw new HttpError(409, `This request was already ${cr.status}`)
    if (cr.requestedBy && String(cr.requestedBy) === String(req.user._id)) throw new HttpError(403, 'You cannot review your own request')
    await applyChangeRequest(cr, decision === 'approve')
    cr.status = decision === 'approve' ? 'approved' : 'rejected'
    cr.decidedBy = actorName(req.user)
    cr.decidedAt = new Date()
    cr.decisionComment = comment
    await cr.save()
    await audit(req, { action: `changeRequest.${cr.status}`, entityType: cr.entityType, entity: cr.entity, entityName: cr.entityName, message: `${REQUEST_LABELS[cr.requestType] || cr.requestType} ${cr.status}`, meta: { comment } })
    res.json(cr)
  }),
)

export default router

import { Router } from 'express'
import multer from 'multer'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Document } from '../models/Operations.js'
import { Branch, Department, BusinessUnit, Employee } from '../models/Structure.js'
import { requireAuth, requireRole, ADMIN_ROLES } from '../middleware/auth.js'
import { asyncHandler, HttpError, validate, assertObjectId } from '../utils/http.js'
import { audit, actorName } from '../utils/audit.js'
import { uploadPrivateFile, signedFileUrl, deleteFile } from '../utils/storage.js'

const router = Router()
router.use(requireAuth)

const ALLOWED = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [0x50, 0x4b, 0x03, 0x04],
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => (ALLOWED[file.mimetype] ? cb(null, true) : cb(new HttpError(422, 'Only PDF, JPG, PNG or XLSX files are allowed'))),
})

const ENTITY = { branch: Branch, department: Department, businessUnit: BusinessUnit, employee: Employee }
const TRAVEL_DOC_ROLES = [...ADMIN_ROLES, 'travel_manager']

// Traveller documents are personal: only the employee and travel-admin roles may see or add them.
function assertEmployeeDocAccess(req, entityType, entity) {
  if (entityType !== 'employee') return
  const self = req.user.employee && String(req.user.employee) === String(entity)
  if (!self && !TRAVEL_DOC_ROLES.includes(req.user.role)) throw new HttpError(403, 'You do not have access to these documents')
}

function requireUploadRole(req, _res, next) {
  if (req.body?.entityType === 'employee') return next()
  if (!ADMIN_ROLES.includes(req.user.role)) return next(new HttpError(403, 'You do not have permission to do this'))
  next()
}

async function assertEntity(orgId, entityType, entity) {
  if (entityType === 'organization') {
    if (String(entity) !== String(orgId)) throw new HttpError(403, 'Not allowed')
    return
  }
  const Model = ENTITY[entityType]
  if (!Model || !(await Model.exists({ _id: entity, organization: orgId }))) throw new HttpError(404, 'Target not found')
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { entityType, entity } = req.query
    if (!entityType || !mongoose.isValidObjectId(entity)) throw new HttpError(400, 'entityType and entity are required')
    assertEmployeeDocAccess(req, String(entityType), entity)
    await assertEntity(req.orgId, String(entityType), entity)
    const items = await Document.find({ organization: req.orgId, entityType, entity }).sort({ createdAt: -1 }).lean()
    res.json({ items })
  }),
)

router.post(
  '/',
  upload.single('file'),
  requireUploadRole,
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(422, 'Choose a file to upload')
    const sig = ALLOWED[req.file.mimetype]
    if (!sig.every((byte, i) => req.file.buffer[i] === byte)) throw new HttpError(422, 'File content does not match its type')
    const data = validate(
      z.object({
        entityType: z.enum(['organization', 'branch', 'department', 'businessUnit', 'employee']),
        entity: z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid entity'),
        docType: z.string().trim().min(2, 'Document type is required').max(120),
        category: z.string().trim().max(60).optional(),
        expiryDate: z.coerce.date().optional().or(z.literal('').transform(() => undefined)),
      }),
      req.body,
    )
    assertEmployeeDocAccess(req, data.entityType, data.entity)
    await assertEntity(req.orgId, data.entityType, data.entity)
    const safeName = req.file.originalname.replace(/[^\w.\- ]+/g, '_').slice(0, 150)
    const stored = await uploadPrivateFile(req.file.buffer, { mimeType: req.file.mimetype, folder: `${req.orgId}/${data.entityType}`, fileName: safeName })
    const doc = await Document.create({
      ...data,
      organization: req.orgId,
      fileName: safeName,
      mimeType: req.file.mimetype,
      size: req.file.size,
      storage: { provider: 'cloudinary', ...stored },
      uploadedBy: actorName(req.user),
      category: data.category || (req.file.mimetype.includes('sheet') ? 'Spreadsheet' : 'Document'),
    })
    await audit(req, { action: 'document.uploaded', entityType: data.entityType, entity: data.entity, entityName: safeName, message: `Document uploaded: ${safeName}` })
    const { data: _omit, ...json } = doc.toObject()
    res.status(201).json(json)
  }),
)

router.get(
  '/:id/file',
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const doc = await Document.findOne({ _id: req.params.id, organization: req.orgId }).select('+data')
    if (!doc) throw new HttpError(404, 'Document not found')
    let body = doc.data
    if (doc.storage?.provider === 'cloudinary') {
      const upstream = await fetch(signedFileUrl(doc.storage))
      if (!upstream.ok) throw new HttpError(502, 'Could not retrieve the file from storage')
      body = Buffer.from(await upstream.arrayBuffer())
    }
    if (!body) throw new HttpError(404, 'File content is unavailable')
    const disposition = req.query.download ? 'attachment' : 'inline'
    res.setHeader('Content-Type', doc.mimeType)
    res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(doc.fileName)}"`)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'")
    res.send(body)
  }),
)

router.delete(
  '/:id',
  requireRole(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    assertObjectId(req.params.id)
    const doc = await Document.findOne({ _id: req.params.id, organization: req.orgId })
    if (!doc) throw new HttpError(404, 'Document not found')
    if (doc.status === 'verified') throw new HttpError(409, 'Verified documents cannot be deleted')
    await doc.deleteOne()
    if (doc.storage?.provider === 'cloudinary') await deleteFile(doc.storage)
    await audit(req, { action: 'document.deleted', entityType: doc.entityType, entity: doc.entity, entityName: doc.fileName, message: `Document deleted: ${doc.fileName}` })
    res.json({ ok: true })
  }),
)

export default router

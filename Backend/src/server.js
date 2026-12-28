import { env } from './config/env.js'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import morgan from 'morgan'
import multer from 'multer'
import mongoose from 'mongoose'
import { connectDB } from './config/db.js'
import { HttpError } from './utils/http.js'
import authRoutes from './routes/auth.js'
import invitationRoutes from './routes/invitations.js'
import organizationRoutes from './routes/organization.js'
import branchRoutes from './routes/branches.js'
import departmentRoutes from './routes/departments.js'
import businessUnitRoutes from './routes/businessUnits.js'
import lookupRoutes from './routes/lookups.js'
import changeRequestRoutes from './routes/changeRequests.js'
import orgStructureRoutes from './routes/orgStructure.js'
import dashboardRoutes from './routes/dashboard.js'
import documentRoutes from './routes/documents.js'
import invoiceRoutes from './routes/invoices.js'
import employeeRoutes from './routes/employees.js'
import costCentreRoutes from './routes/costCentres.js'
import projectRoutes from './routes/projects.js'
import travelPolicyRoutes from './routes/travelPolicies.js'
import roleRoutes from './routes/roles.js'
import budgetRoutes from './routes/budgets.js'
import policyAssignmentRoutes from './routes/policyAssignments.js'
import budgetRuleRoutes from './routes/budgetRules.js'
import supplierRoutes from './routes/suppliers.js'
import approvalRoutes from './routes/approvals.js'
import adminRoutes from './routes/admin/index.js'
import delegationRoutes from './routes/delegations.js'
import bookingRoutes from './routes/bookings.js'

const app = express()
app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
app.use(cors({ origin: env.clientOrigin.split(','), credentials: true }))
app.use(express.json({ limit: '200kb' }))
app.use(cookieParser())
if (!env.isProduction) app.use(morgan('dev'))

app.get('/api/health', (_req, res) => res.json({ ok: true, db: mongoose.connection.readyState === 1 }))
app.use('/api/admin', adminRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/invitations', invitationRoutes)
app.use('/api/organization', organizationRoutes)
app.use('/api/branches', branchRoutes)
app.use('/api/departments', departmentRoutes)
app.use('/api/business-units', businessUnitRoutes)
app.use('/api/lookups', lookupRoutes)
app.use('/api/change-requests', changeRequestRoutes)
app.use('/api/org-structure', orgStructureRoutes)
app.use('/api/dashboard', dashboardRoutes)
app.use('/api/documents', documentRoutes)
app.use('/api/invoices', invoiceRoutes)
app.use('/api/employees', employeeRoutes)
app.use('/api/cost-centres', costCentreRoutes)
app.use('/api/projects', projectRoutes)
app.use('/api/travel-policies', travelPolicyRoutes)
app.use('/api/budget-rules', budgetRuleRoutes)
app.use('/api/suppliers', supplierRoutes)
app.use('/api/approvals', approvalRoutes)
app.use('/api/delegations', delegationRoutes)
app.use('/api/bookings', bookingRoutes)
app.use('/api/roles', roleRoutes)
app.use('/api/budgets', budgetRoutes)
app.use('/api/policy-assignments', policyAssignmentRoutes)

app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Endpoint not found')))

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    return res.status(422).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File must be 5 MB or smaller' : err.message })
  }
  if (err?.code === 11000) return res.status(409).json({ error: 'A record with these details already exists' })
  if (err instanceof mongoose.Error.ValidationError) {
    return res.status(422).json({ error: 'Validation failed', fields: Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v.message])) })
  }
  const status = err.status || 500
  if (status >= 500) console.error(err)
  res.status(status).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : err.message, fields: err.details })
})

connectDB()
  .then(() => app.listen(env.port, () => console.log(`GoAhead API listening on http://localhost:${env.port}`)))
  .catch((err) => {
    console.error('Failed to start server:', err.message)
    process.exit(1)
  })

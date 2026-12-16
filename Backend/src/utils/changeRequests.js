import { Branch, Department, BusinessUnit, CostCentre, Employee, TravelPolicy } from '../models/Structure.js'
import { Project, Role } from '../models/Corporate.js'
import { Organization } from '../models/Organization.js'
import { ChangeRequest } from '../models/Operations.js'
import { HttpError } from './http.js'
import { actorName } from './audit.js'

export const ENTITY_MODELS = {
  branch: Branch,
  department: Department,
  businessUnit: BusinessUnit,
  costCentre: CostCentre,
  organization: Organization,
  project: Project,
  role: Role,
  employee: Employee,
  travelPolicy: TravelPolicy,
}

export const REQUEST_LABELS = {
  create_branch: 'New Branch Creation',
  update_branch: 'Branch Details Update',
  change_branch_manager: 'Branch Manager Change',
  create_department: 'Create Department',
  update_department: 'Update Department Details',
  change_department_head: 'Change Department Head',
  add_cost_centre: 'Add Cost Centre',
  create_business_unit: 'Create Business Unit',
  update_business_unit: 'Update Unit Details',
  change_business_unit_owner: 'Change Business Unit Head',
  credit_limit_change: 'Credit limit increase',
  commercial_update: 'Contract update',
  deactivate: 'Deactivation',
  budget_increase: 'Increase Budget',
  budget_decrease: 'Decrease Budget',
  budget_transfer: 'Transfer Budget',
  project_budget_increase: 'Budget Increase Request',
  change_project_owner: 'Change Project Owner',
  extend_project_timeline: 'Extend Project Timeline',
  create_role: 'Role Creation',
  role_permission_update: 'Permission Update',
  role_assignment: 'Role Assignment',
  approval_limit_change: 'Approval Limit Increase',
  scope_change: 'Scope Change',
  cost_centre_update: 'Cost Centre Update',
  project_assignment: 'Project Assignment',
}

export async function createChangeRequest(req, { entityType, entity, entityName, requestType, summary, set, changes, createdEntity }) {
  return ChangeRequest.create({
    organization: req.orgId,
    entityType,
    entity,
    entityName,
    requestType,
    summary,
    payload: { set: set || {}, createdEntity: Boolean(createdEntity) },
    changes: changes || [],
    requestedBy: req.user._id,
    requestedByName: actorName(req.user),
  })
}

// Applies an approved request to its target. Create-type requests activate the draft entity they reference.
export async function applyChangeRequest(cr, approve) {
  const Model = ENTITY_MODELS[cr.entityType]
  if (!Model) throw new HttpError(400, 'Unsupported change request')
  if (cr.requiresPlatformApproval) throw new HttpError(403, 'This request is reviewed by GoAhead Mobility')
  const doc = await Model.findOne({ _id: cr.entity, organization: cr.organization })
  if (!doc) throw new HttpError(404, 'The target record no longer exists')
  if (approve) {
    if (cr.payload?.createdEntity) doc.status = 'active'
    if (cr.payload?.set) for (const [key, value] of Object.entries(cr.payload.set)) doc.set(key, value)
  } else if (cr.payload?.createdEntity) {
    doc.status = 'rejected'
  }
  await doc.save()
  return doc
}

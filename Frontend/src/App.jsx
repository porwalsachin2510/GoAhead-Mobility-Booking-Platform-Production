import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import { Spinner } from './components/ui'
import { AppShell } from './components/AppShell'
import LoginPage from './pages/LoginPage'
import ActivatePage from './pages/ActivatePage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import OnboardingPage from './pages/OnboardingPage'
import DashboardPage from './pages/DashboardPage'
import CompanyProfilePage from './pages/CompanyProfilePage'
import OrganisationPage from './pages/OrganisationPage'
import BranchesPage from './pages/BranchesPage'
import DepartmentsPage from './pages/DepartmentsPage'
import BusinessUnitsPage from './pages/BusinessUnitsPage'
import InvoicesPage from './pages/InvoicesPage'
import CostCentresPage from './pages/CostCentresPage'
import ProjectsPage from './pages/ProjectsPage'
import EmployeesPage from './pages/EmployeesPage'
import InvitationsPage from './pages/InvitationsPage'
import EmployeeProfilePage from './pages/EmployeeProfilePage'
import TravellerProfilePage from './pages/TravellerProfilePage'
import EmployeeAccessPage from './pages/EmployeeAccessPage'
import TravelPoliciesPage from './pages/TravelPoliciesPage'
import PolicyEditorPage from './pages/PolicyEditorPage'
import PolicyAssignmentsPage from './pages/PolicyAssignmentsPage'
import BudgetsPage from './pages/BudgetsPage'
import BudgetRulesPage from './pages/BudgetRulesPage'
import SuppliersPage from './pages/SuppliersPage'
import ApprovalsPage from './pages/ApprovalsPage'
import ApprovalDetailPage from './pages/ApprovalDetailPage'
import DelegationsPage from './pages/DelegationsPage'
import PolicyExceptionsPage from './pages/PolicyExceptionsPage'
import ApprovalHistoryPage from './pages/ApprovalHistoryPage'
import BookingsPage from './pages/bookings/BookingsPage'
import CreateBookingPage from './pages/bookings/CreateBookingPage'
import BookingDetailPage from './pages/bookings/BookingDetailPage'
import RolesPage from './pages/RolesPage'
import PaymentResultPage from './pages/PaymentResultPage'
import { AdminShell } from './admin/AdminShell'
import AdminOverviewPage from './admin/pages/OverviewPage'
import AdminOrganisationsPage from './admin/pages/OrganisationsPage'
import AdminUsersPage from './admin/pages/UsersPage'
import AdminBookingsPage from './admin/pages/BookingsPage'
import { FlightsPage, GroundPage, HotelsPage } from './admin/pages/VerticalPages'
import AdminPoliciesPage from './admin/pages/PoliciesPage'
import AdminSupportPage from './admin/pages/SupportPage'
import AdminFinancePage from './admin/pages/FinancePage'
import { SupplierContractsPage, SupplierOnboardingPage, SupplierPerformancePage } from './admin/pages/SupplierPages'
import AdminIntegrationsPage from './admin/pages/IntegrationsPage'
import AdminAuditPage from './admin/pages/AuditPage'
import AdminMonitoringPage from './admin/pages/MonitoringPage'
import AdminNotificationsPage from './admin/pages/NotificationsPage'
import AdminReportsPage from './admin/pages/ReportsPage'
import AdminSettingsPage from './admin/pages/SettingsPage'
import AdminTravellersPage from './admin/pages/TravellersPage'
import AdminOperationsPage from './admin/pages/OperationsPage'

function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface">
      <Spinner label="Loading your workspace" />
    </div>
  )
}

function RequireAuth() {
  const { user, organization, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  const needsOnboarding = user.role === 'company_owner' && organization?.onboardingStatus === 'draft'
  if (needsOnboarding && location.pathname !== '/onboarding' && !location.pathname.startsWith('/payments')) return <Navigate to="/onboarding" replace />
  return <Outlet />
}

function PublicOnly() {
  const { user, loading } = useAuth()
  if (loading) return <FullScreenLoader />
  if (user) return <Navigate to="/dashboard" replace />
  return <Outlet />
}

export default function App() {
  return (
    <Routes>
      <Route element={<PublicOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      </Route>
      <Route path="/activate" element={<ActivatePage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/payments/result" element={<PaymentResultPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route element={<AppShell />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/company-profile" element={<CompanyProfilePage />} />
          <Route path="/organisation" element={<OrganisationPage />} />
          <Route path="/organisation/branches" element={<BranchesPage />} />
          <Route path="/organisation/departments" element={<DepartmentsPage />} />
          <Route path="/organisation/business-units" element={<BusinessUnitsPage />} />
          <Route path="/organisation/cost-centres" element={<CostCentresPage />} />
          <Route path="/organisation/projects" element={<ProjectsPage />} />
          <Route path="/employees" element={<EmployeesPage />} />
          <Route path="/employees/invitations" element={<InvitationsPage />} />
          <Route path="/employees/:id" element={<EmployeeProfilePage />} />
          <Route path="/employees/:id/traveller" element={<TravellerProfilePage />} />
          <Route path="/employees/:id/access" element={<EmployeeAccessPage />} />
          <Route path="/travel-policies" element={<TravelPoliciesPage />} />
          <Route path="/travel-policies/new" element={<PolicyEditorPage />} />
          <Route path="/travel-policies/assignments" element={<PolicyAssignmentsPage />} />
          <Route path="/travel-policies/budgets" element={<BudgetsPage />} />
          <Route path="/travel-policies/budget-rules" element={<BudgetRulesPage />} />
          <Route path="/travel-policies/suppliers" element={<SuppliersPage />} />
          <Route path="/approvals" element={<ApprovalsPage />} />
          <Route path="/approvals/delegations" element={<DelegationsPage />} />
          <Route path="/approvals/exceptions" element={<PolicyExceptionsPage />} />
          <Route path="/approvals/history" element={<ApprovalHistoryPage />} />
          <Route path="/bookings" element={<BookingsPage />} />
          <Route path="/bookings/new" element={<CreateBookingPage />} />
          <Route path="/bookings/:id" element={<BookingDetailPage />} />
          <Route path="/approvals/:id" element={<ApprovalDetailPage />} />
          <Route path="/travel-policies/:id/edit" element={<PolicyEditorPage />} />
          <Route path="/settings/roles" element={<RolesPage />} />
          <Route path="/finance/invoices" element={<InvoicesPage />} />
        </Route>
        <Route path="/admin" element={<AdminShell />}>
          <Route index element={<AdminOverviewPage />} />
          <Route path="organisations" element={<AdminOrganisationsPage />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="bookings" element={<AdminBookingsPage />} />
          <Route path="flights" element={<FlightsPage />} />
          <Route path="hotels" element={<HotelsPage />} />
          <Route path="ground" element={<GroundPage />} />
          <Route path="travel-policies" element={<AdminPoliciesPage />} />
          <Route path="support" element={<AdminSupportPage />} />
          <Route path="finance" element={<AdminFinancePage />} />
          <Route path="suppliers" element={<SupplierContractsPage />} />
          <Route path="suppliers/onboarding" element={<SupplierOnboardingPage />} />
          <Route path="suppliers/performance" element={<SupplierPerformancePage />} />
          <Route path="integrations" element={<AdminIntegrationsPage />} />
          <Route path="audit" element={<AdminAuditPage />} />
          <Route path="monitoring" element={<AdminMonitoringPage />} />
          <Route path="notifications" element={<AdminNotificationsPage />} />
          <Route path="reports" element={<AdminReportsPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
          <Route path="travellers" element={<AdminTravellersPage />} />
          <Route path="operations" element={<AdminOperationsPage />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}

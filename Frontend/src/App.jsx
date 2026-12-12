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
import PaymentResultPage from './pages/PaymentResultPage'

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
          <Route path="/finance/invoices" element={<InvoicesPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}

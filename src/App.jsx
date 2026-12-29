import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import PublicLayout from './components/PublicLayout';
import FullPageLoader from './components/LoadingStates';
import Home from './pages/Home';
import NotFound from './pages/NotFound';
import Privacy from './pages/Privacy';

// Everything behind staff login — including AuthProvider and Supabase — is
// split into lazy chunks so the public search stays light on slow networks.
const StaffArea = lazy(() => import('./StaffArea'));
const Login = lazy(() => import('./pages/Login'));
const SignUp = lazy(() => import('./pages/SignUp'));
const CheckEmail = lazy(() => import('./pages/CheckEmail'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const AuthCallback = lazy(() => import('./pages/AuthCallback'));
const Profile = lazy(() => import('./pages/Profile'));
const StaffDashboard = lazy(() => import('./pages/StaffDashboard'));
const Admin = lazy(() => import('./pages/Admin'));
const AdminPlatform = lazy(() => import('./pages/AdminPlatform'));
const PatientDashboard = lazy(() => import('./pages/PatientDashboard'));
const DoctorDashboard = lazy(() => import('./pages/DoctorDashboard'));
const HospitalDashboard = lazy(() => import('./pages/HospitalDashboard'));

function StaffAreaBoundary() {
  return (
    <Suspense fallback={<FullPageLoader label="Loading staff area…" />}>
      <StaffArea />
    </Suspense>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<Home />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      {/* Layout route: AuthProvider + auth gate live inside the lazy StaffArea. */}
      <Route element={<StaffAreaBoundary />}>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<SignUp />} />
        <Route path="/check-email" element={<CheckEmail />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/staff" element={<StaffDashboard />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/admin/platform" element={<AdminPlatform />} />
        <Route path="/patient" element={<PatientDashboard />} />
        <Route path="/doctor" element={<DoctorDashboard />} />
        <Route path="/hospital" element={<HospitalDashboard />} />
      </Route>
    </Routes>
  );
}

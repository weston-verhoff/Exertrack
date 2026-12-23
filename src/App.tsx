import React, { Suspense, lazy } from 'react';
import {
  BrowserRouter,
  Navigate,
  Routes,
  Route,
  useLocation,
  useParams,
} from 'react-router-dom';
import { GlobalHeader } from './components/GlobalHeader';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ThemeSandboxRoute } from './components/ThemeSandboxRoute';
import { getGlobalHeaderVariant } from './utils/header';
import { SystemAlertProvider } from './context/SystemAlertContext';
import { getLegacyRunnerRedirect } from './utils/routes';
import './index.css';

const Dashboard = lazy(() => import('./pages/index'));
const PlanSession = lazy(() => import('./pages/plan'));
const Templates = lazy(() => import('./pages/templates'));
const Recap = lazy(() => import('./pages/recap'));
const PastWorkouts = lazy(() => import('./pages/past'));
const Account = lazy(() => import('./pages/account'));
const PastDetail = lazy(() => import('./pages/past_detail'));
const WorkoutRecap = lazy(() => import('./pages/workout'));
const ActiveWorkout = lazy(() => import('./pages/active_workout'));
const Login = lazy(() => import('./pages/login'));
const Onboarding = lazy(() => import('./pages/onboarding'));
const ThemeSandbox = lazy(() => import('./pages/theme-sandbox'));
const ThemeSandboxPreview = lazy(() => import('./pages/theme-sandbox-preview'));

function RouteAwareGlobalHeader() {
  const { pathname } = useLocation();

  if (pathname === '/onboarding' || pathname === '/theme-sandbox/preview') return null;

  return <GlobalHeader variant={getGlobalHeaderVariant(pathname)} />;
}

export function LegacyRunnerRedirect() {
  const { id } = useParams();

  return <Navigate to={getLegacyRunnerRedirect(id)} replace />;
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider syncTheme={window.location.pathname !== '/theme-sandbox/preview'}>
        <SystemAlertProvider>
          <RouteAwareGlobalHeader />

          <main>
            <Suspense fallback={<div className="page-loading">Loading...</div>}>
              <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/theme-sandbox/preview" element={
                <ProtectedRoute><ThemeSandboxRoute><ThemeSandboxPreview /></ThemeSandboxRoute></ProtectedRoute>
              } />
              <Route path="/theme-sandbox" element={
                <ProtectedRoute><ThemeSandboxRoute><ThemeSandbox /></ThemeSandboxRoute></ProtectedRoute>
              } />
              <Route
                path="/onboarding"
                element={
                  <ProtectedRoute allowIncompleteOnboarding>
                    <Onboarding />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <Dashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/templates/:id/edit"
                element={
                  <ProtectedRoute>
                    <PlanSession />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/plan"
                element={
                  <ProtectedRoute>
                    <PlanSession />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/templates"
                element={
                  <ProtectedRoute>
                    <Templates />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/runner"
                element={
                  <ProtectedRoute>
                    <LegacyRunnerRedirect />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/recap"
                element={
                  <ProtectedRoute>
                    <Recap />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/past"
                element={
                  <ProtectedRoute>
                    <PastWorkouts />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/account"
                element={
                  <ProtectedRoute>
                    <Account />
                  </ProtectedRoute>
                }
              />
              <Route path="/analytics" element={<Navigate to="/#training-volume" replace />} />
              <Route
                path="/past/:id"
                element={
                  <ProtectedRoute>
                    <PastDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/workout/:id"
                element={
                  <ProtectedRoute>
                    <WorkoutRecap />
                  </ProtectedRoute>
                }
              />
              <Route path="/workout/:id/active" element={<ProtectedRoute><ActiveWorkout /></ProtectedRoute>} />
              <Route
                path="/runner/:id"
                element={
                  <ProtectedRoute>
                    <LegacyRunnerRedirect />
                  </ProtectedRoute>
                }
              />
              </Routes>
            </Suspense>
          </main>
        </SystemAlertProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;

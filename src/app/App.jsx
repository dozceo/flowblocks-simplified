import React, { Suspense, lazy, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import ErrorBoundary from '../components/ErrorBoundary.jsx';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import { AuthProvider } from '../features/auth/AuthContext.jsx';
import LandingPage from '../pages/LandingPage.jsx';
import LoginPage from '../pages/LoginPage.jsx';
import ToastHost from '../components/ui/Toast.jsx';
import LaunchScreen from '../components/ui/LaunchScreen.jsx';
import NotFoundPage from '../pages/NotFoundPage.jsx';
import { loadEditorPage } from './routes.js';

// Route-level code splitting: first paint only pays for the landing/login shell. The editor (graph
// engine, canvas, AI, memory) is by far the largest chunk; the dashboard preloads it when idle.
const DashboardPage = lazy(() => import('../pages/DashboardPage.jsx'));
const EditorPage = lazy(loadEditorPage);
const ShellPage = lazy(() => import('../pages/ShellPage.jsx'));
const AdminRoute = lazy(() => import('../components/AdminRoute.jsx')); // qrcode + admin service
const AdminPage = lazy(() => import('../pages/AdminPage.jsx'));
const PlansPage = lazy(() => import('../pages/PlansPage.jsx'));
const TrialConfirmPage = lazy(() => import('../pages/TrialConfirmPage.jsx'));
const PaymentPage = lazy(() => import('../pages/PaymentPage.jsx'));
const PaymentProcessingPage = lazy(() => import('../pages/PaymentProcessingPage.jsx'));
const PaymentSuccessPage = lazy(() => import('../pages/PaymentSuccessPage.jsx'));
const BillingPage = lazy(() => import('../pages/BillingPage.jsx'));
const BillingErrorPage = lazy(() => import('../pages/BillingErrorPage.jsx'));

/** Full-bleed editor/landing routes run their own launch → content handoff (LaunchScreen), so they
 * skip the page fade. */
const isFrameRoute = (path) => path === '/' || /^\/app\/[^/]+/.test(path);

/** The classic iframe editor is retired; old /legacy/:id links open the native editor. */
function LegacyEditorRedirect() {
  const { projectId } = useParams();
  return <Navigate to={`/app/${projectId}`} replace />;
}

/** Soft opacity fade between shell pages. Keyed on the path so each navigation replays it once.
 * The very first page skips it: the boot splash → LaunchScreen handoff must not blink. */
function RouteStage({ children }) {
  const { pathname } = useLocation();
  const initialPath = useRef(pathname);
  const navigated = useRef(false);
  if (pathname !== initialPath.current) navigated.current = true;
  if (isFrameRoute(pathname)) return children;
  return <div className={navigated.current ? 'route-stage' : undefined} key={pathname}>{children}</div>;
}

export default function App() {
  return <ErrorBoundary><AuthProvider><ToastHost /><BrowserRouter><RouteStage><Suspense fallback={<LaunchScreen label="Loading…" />}><Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/app" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
    <Route path="/app/:projectId" element={<ProtectedRoute><EditorPage /></ProtectedRoute>} />
    <Route path="/legacy/:projectId" element={<LegacyEditorRedirect />} />
    <Route path="/settings" element={<ProtectedRoute><ShellPage page="settings" /></ProtectedRoute>} />
    <Route path="/plans" element={<ProtectedRoute><PlansPage /></ProtectedRoute>} />
    <Route path="/plans/confirm" element={<ProtectedRoute><TrialConfirmPage /></ProtectedRoute>} />
    <Route path="/billing" element={<ProtectedRoute><BillingPage /></ProtectedRoute>} />
    <Route path="/billing/pay" element={<ProtectedRoute><PaymentPage /></ProtectedRoute>} />
    <Route path="/billing/processing" element={<ProtectedRoute><PaymentProcessingPage /></ProtectedRoute>} />
    <Route path="/billing/success" element={<ProtectedRoute><PaymentSuccessPage /></ProtectedRoute>} />
    <Route path="/billing/error/:kind" element={<ProtectedRoute><BillingErrorPage /></ProtectedRoute>} />
    <Route path="/admin" element={<AdminRoute><AdminPage /></AdminRoute>} />
    <Route path="*" element={<NotFoundPage />} />
  </Routes></Suspense></RouteStage></BrowserRouter></AuthProvider></ErrorBoundary>;
}

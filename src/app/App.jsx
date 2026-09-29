import React, { useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import ErrorBoundary from '../components/ErrorBoundary.jsx';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import AdminRoute from '../components/AdminRoute.jsx';
import { AuthProvider } from '../features/auth/AuthContext.jsx';
import LandingPage from '../pages/LandingPage.jsx';
import LoginPage from '../pages/LoginPage.jsx';
import DashboardPage from '../pages/DashboardPage.jsx';
import EditorPage from '../pages/EditorPage.jsx';
import ShellPage from '../pages/ShellPage.jsx';
import ToastHost from '../components/ui/Toast.jsx';
import AdminPage from '../pages/AdminPage.jsx';
import NotFoundPage from '../pages/NotFoundPage.jsx';
import PlansPage from '../pages/PlansPage.jsx';
import TrialConfirmPage from '../pages/TrialConfirmPage.jsx';
import PaymentPage from '../pages/PaymentPage.jsx';
import PaymentProcessingPage from '../pages/PaymentProcessingPage.jsx';
import PaymentSuccessPage from '../pages/PaymentSuccessPage.jsx';
import BillingPage from '../pages/BillingPage.jsx';
import BillingErrorPage from '../pages/BillingErrorPage.jsx';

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
  return <ErrorBoundary><AuthProvider><ToastHost /><BrowserRouter><RouteStage><Routes>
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
  </Routes></RouteStage></BrowserRouter></AuthProvider></ErrorBoundary>;
}

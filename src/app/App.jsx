import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import ErrorBoundary from '../components/ErrorBoundary.jsx';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import AdminRoute from '../components/AdminRoute.jsx';
import { AuthProvider } from '../features/auth/AuthContext.jsx';
import LandingPage from '../pages/LandingPage.jsx';
import LoginPage from '../pages/LoginPage.jsx';
import DashboardPage from '../pages/DashboardPage.jsx';
import EditorPage from '../pages/EditorPage.jsx';
import ShellPage from '../pages/ShellPage.jsx';
import AdminPage from '../pages/AdminPage.jsx';
import NotFoundPage from '../pages/NotFoundPage.jsx';

export default function App() {
  return <ErrorBoundary><AuthProvider><BrowserRouter><Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/app" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
    <Route path="/app/:projectId" element={<ProtectedRoute><EditorPage /></ProtectedRoute>} />
    <Route path="/settings" element={<ProtectedRoute><ShellPage page="settings" /></ProtectedRoute>} />
    <Route path="/billing" element={<ProtectedRoute><ShellPage page="billing" /></ProtectedRoute>} />
    <Route path="/admin" element={<AdminRoute><AdminPage /></AdminRoute>} />
    <Route path="*" element={<NotFoundPage />} />
  </Routes></BrowserRouter></AuthProvider></ErrorBoundary>;
}

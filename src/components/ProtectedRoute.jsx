import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import Button from './ui/Button.jsx';
import LaunchScreen from './ui/LaunchScreen.jsx';
import StatePage from './ui/StatePage.jsx';

export default function ProtectedRoute({ children }) {
  const { user, profile, loading, error, configured, retrySetup } = useAuth();
  const location = useLocation();
  if (!configured) return <StatePage tone="info" title="Firebase setup needed" message="Copy .env.example to .env and add your Firebase web configuration." />;
  if (loading) return <LaunchScreen label="Loading your workspace…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (error || !profile) return <StatePage title="Workspace unavailable" message={error?.message || 'Could not load your workspace.'}><Button type="button" variant="primary" onClick={retrySetup}>Retry</Button></StatePage>;
  return children;
}

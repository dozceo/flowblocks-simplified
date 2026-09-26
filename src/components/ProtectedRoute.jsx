import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';

export default function ProtectedRoute({ children }) {
  const { user, profile, loading, error, configured, retrySetup } = useAuth();
  const location = useLocation();
  if (!configured) return <main className="shell-page"><h1>Firebase setup needed</h1><p>Copy .env.example to .env and add your Firebase web configuration.</p></main>;
  if (loading) return <main className="shell-page" role="status"><p>Loading your workspace…</p></main>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (error || !profile) return <main className="shell-page"><h1>Workspace unavailable</h1><p>{error?.message || 'Could not load your workspace.'}</p><button onClick={retrySetup}>Retry</button></main>;
  return children;
}

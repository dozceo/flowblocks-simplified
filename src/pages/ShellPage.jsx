import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { entitlementsFor } from '../features/entitlements.js';

export default function ShellPage({ page }) {
  const { user, profile, logout } = useAuth();
  const plan = profile?.plan || 'free';
  const entitlements = entitlementsFor(plan);

  return (
    <main className="shell-page">
      <nav>
        <Link className="brand" to="/">FlowBlocks</Link>
        <Link to="/app">Workspace</Link>
      </nav>
      <section>
        {page === 'settings' && (
          <>
            <h1>Account settings</h1>
            <p>Your account is connected. Editor preferences remain available inside the workspace.</p>
            <div style={{ margin: '20px 0', padding: '16px', background: '#f5f5f7', borderRadius: '10px' }}>
              <p style={{ margin: '0 0 8px', fontWeight: 600 }}>Email: {user?.email}</p>
              <p style={{ margin: '0 0 8px' }}>Workspace: <code>{profile?.personalWorkspaceId}</code></p>
              <p style={{ margin: 0 }}>Active Plan: <strong>{plan.toUpperCase()}</strong></p>
            </div>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <button onClick={logout}>Log out</button>
              <Link className="primary-link" to="/app">Open workspace</Link>
            </div>
          </>
        )}

        {page === 'billing' && (
          <>
            <h1>Plan and usage</h1>
            <p>Manage your FlowBlocks subscription and view feature entitlements.</p>
            <div style={{ margin: '20px 0', padding: '16px', background: '#f5f5f7', borderRadius: '10px' }}>
              <p style={{ margin: '0 0 8px' }}>Current Plan: <strong>{plan.toUpperCase()}</strong></p>
              <p style={{ margin: '0 0 8px' }}>AI Entitlement: <strong>{entitlements.ai ? `Enabled (${entitlements.aiUsageTier})` : 'Disabled (Free Tier)'}</strong></p>
              <p style={{ margin: 0 }}>3D WebGL Engine: <strong>Enabled</strong></p>
            </div>
            <p style={{ fontSize: '13px', color: '#6e6e73' }}>
              Razorpay subscription checkout will be available shortly for beta users.
            </p>
            <Link className="primary-link" to="/app">Return to workspace</Link>
          </>
        )}
      </section>
    </main>
  );
}

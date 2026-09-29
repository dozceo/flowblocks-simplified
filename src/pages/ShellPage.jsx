import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import Button from '../components/ui/Button.jsx';
import Panel from '../components/ui/Panel.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';

const SIGN_IN_METHOD_LABEL = { 'google.com': 'Signed in with Google', password: 'Signed in with email' };
function signInMethodLabel(user) {
  const providerId = user?.providerData?.[0]?.providerId;
  return SIGN_IN_METHOD_LABEL[providerId] || 'Signed in';
}

/** Account settings only — plan, usage, and billing now live on their own pages
 * (PlansPage/BillingPage) since the subscription flow outgrew a shared shell. */
export default function ShellPage({ page }) {
  const { user, profile, logout } = useAuth();
  const plan = profile?.plan || 'free';
  const [supportIdCopied, setSupportIdCopied] = useState(false);

  async function copySupportId() {
    try {
      await navigator.clipboard.writeText(profile?.personalWorkspaceId || '');
      setSupportIdCopied(true);
      setTimeout(() => setSupportIdCopied(false), 2000);
    } catch (_) { /* clipboard unavailable */ }
  }

  return (
    <main className="shell-page">
      <Toolbar
        left={<Link to="/"><Logo /></Link>}
        right={<Button as={Link} to="/app" variant="plain">Workspace</Button>}
      />
      <div className="shell-content">
        <Panel>
          {page === 'settings' && (
            <>
              <h1>Account settings</h1>
              <p>{signInMethodLabel(user)}. Editor preferences remain available inside the workspace.</p>
              <dl className="info-list">
                <div><dt>Email</dt><dd>{user?.email}</dd></div>
                <div><dt>Active plan</dt><dd><strong>{plan.toUpperCase()}</strong></dd></div>
              </dl>
              <div className="shell-actions">
                <Button as={Link} to="/app" variant="primary">Open workspace</Button>
                <Button as={Link} to="/billing" variant="plain">Billing</Button>
                <Button type="button" variant="plain" onClick={logout}>Log out</Button>
              </div>
              <p className="support-id-row">
                Contacting support? <button type="button" className="support-id-link" aria-live="polite" onClick={copySupportId}>{supportIdCopied ? 'Copied' : 'Copy support ID'}</button>
              </p>
            </>
          )}
        </Panel>
      </div>
    </main>
  );
}

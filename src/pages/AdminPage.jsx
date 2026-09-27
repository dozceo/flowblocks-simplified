import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { AdminService } from '../features/admin/adminService.js';
import Button from '../components/ui/Button.jsx';
import Panel from '../components/ui/Panel.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';

/** Admin console shell. Access is already gated by AdminRoute (email + TOTP) before this
 * ever renders — the tools here are placeholders for the coupon/billing-override/entitlement
 * management described in SUBSCRIPTION_PLAN.md, none of which is built yet. */
export default function AdminPage() {
  const { user } = useAuth();
  const [resetCode, setResetCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function lockNow() {
    setBusy(true); setMessage('');
    try { await AdminService.lock(); window.location.reload(); }
    catch (err) { setMessage(err.message || 'Could not lock.'); setBusy(false); }
  }

  async function resetAuthenticator() {
    if (resetCode.length !== 6) return;
    setBusy(true); setMessage('');
    try { await AdminService.reset(resetCode); window.location.reload(); }
    catch (err) { setMessage(err.message || 'Could not reset.'); setBusy(false); }
  }

  return (
    <main className="shell-page">
      <Toolbar left={<Link to="/"><Logo /></Link>} right={<Button as={Link} to="/app" variant="plain">Workspace</Button>} />
      <div className="shell-content">
        <Panel>
          <h1>Admin console</h1>
          <p>Signed in as <strong>{user?.email}</strong>, verified with your authenticator app.</p>
          <div className="shell-actions">
            <Button type="button" variant="plain" disabled={busy} onClick={lockNow}>Lock admin session</Button>
          </div>
        </Panel>

        <Panel style={{ marginTop: 16 }}>
          <h1>Reset authenticator</h1>
          <p>Enter a current code to disenroll this authenticator (e.g. you're switching devices). You'll set up a new one on next admin sign-in.</p>
          <label>Current 6-digit code
            <input className="field" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              value={resetCode} onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          {message && <p className="notice error" role="alert">{message}</p>}
          <Button type="button" variant="danger" disabled={busy || resetCode.length !== 6} onClick={resetAuthenticator}>
            Reset authenticator
          </Button>
        </Panel>
      </div>
    </main>
  );
}

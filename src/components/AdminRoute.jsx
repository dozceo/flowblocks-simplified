import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { AdminService } from '../features/admin/adminService.js';
import Button from './ui/Button.jsx';
import Panel from './ui/Panel.jsx';
import LaunchScreen from './ui/LaunchScreen.jsx';
import StatePage from './ui/StatePage.jsx';
import { LoadingRow } from './ui/Spinner.jsx';

/** Gates /admin behind (1) an admin account and (2) a TOTP authenticator app (Google
 * Authenticator/Authy) as a second factor. The client doesn't know who the admins are — it asks
 * adminTotpStatus, which refuses anyone not in the server's ADMIN_EMAILS (functions/admin.js).
 * The TOTP secret/session never reach this client, so there is nothing to bypass into. */
export default function AdminRoute({ children }) {
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = useState({ phase: 'checking', error: '', sessionExpiresAt: null });
  const [qr, setQr] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const refreshStatus = useCallback(async () => {
    setState({ phase: 'checking', error: '', sessionExpiresAt: null });
    try {
      const status = await AdminService.status();
      if (!status.enrolled) setState({ phase: 'enroll', error: '', sessionExpiresAt: null });
      else if (!status.sessionValid) setState({ phase: 'verify', error: '', sessionExpiresAt: null });
      else setState({ phase: 'ready', error: '', sessionExpiresAt: status.sessionExpiresAt });
    } catch (err) {
      if (err?.code === 'functions/permission-denied') setState({ phase: 'denied', error: '', sessionExpiresAt: null });
      else setState({ phase: 'error', error: err.message || 'Could not check admin access.', sessionExpiresAt: null });
    }
  }, []);

  useEffect(() => { if (!authLoading && user) refreshStatus(); }, [authLoading, user, refreshStatus]);

  useEffect(() => {
    if (state.phase !== 'enroll' || qr || busy) return;
    (async () => {
      setBusy(true);
      try {
        const { otpauthUrl, secretBase32 } = await AdminService.enroll();
        const dataUrl = await QRCode.toDataURL(otpauthUrl, { margin: 1, scale: 6 });
        setQr({ dataUrl, secretBase32 });
      } catch (err) {
        setState((s) => ({ ...s, error: err.message || 'Could not start enrollment.' }));
      } finally { setBusy(false); }
    })();
  }, [state.phase, qr, busy]);

  async function submitCode() {
    setBusy(true);
    setState((s) => ({ ...s, error: '' }));
    try {
      const { sessionExpiresAt } = await AdminService.verify(code);
      setCode('');
      setQr(null);
      setState({ phase: 'ready', error: '', sessionExpiresAt });
    } catch (err) {
      setState((s) => ({ ...s, error: err.message || 'Incorrect code.' }));
    } finally { setBusy(false); }
  }

  if (authLoading) return <LaunchScreen label="Loading…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: '/admin' }} />;
  if (state.phase === 'denied') {
    return <StatePage title="Not authorized" message="This account does not have admin access.">
      <Button as={Link} to="/app" variant="primary">Return to workspace</Button>
    </StatePage>;
  }

  if (state.phase === 'checking') return <LaunchScreen label="Checking admin access…" />;

  if (state.phase === 'error') {
    return <StatePage title="Admin access unavailable" message={<span role="alert">{state.error}</span>}>
      <Button type="button" variant="primary" onClick={refreshStatus}>Retry</Button>
    </StatePage>;
  }

  if (state.phase === 'enroll') {
    return <main className="shell-page"><Panel className="auth-card">
      <h1>Set up your authenticator</h1>
      <p>Scan this with Google Authenticator, Authy, or any TOTP app. This is a one-time setup for this admin account.</p>
      {qr ? <>
        <img src={qr.dataUrl} alt="Authenticator QR code" width={220} height={220} style={{ margin: '12px 0' }} />
        <p>Can’t scan? Enter this key manually: <code>{qr.secretBase32}</code></p>
        <label>Enter the 6-digit code to confirm
          <input className="field" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        </label>
        {state.error && <p className="notice error" role="alert">{state.error}</p>}
        <Button type="button" variant="primary" className="block" loading={busy} disabled={code.length !== 6} onClick={submitCode}>
          {busy ? 'Verifying…' : 'Confirm and continue'}
        </Button>
      </> : <LoadingRow>Preparing your authenticator…</LoadingRow>}
    </Panel></main>;
  }

  if (state.phase === 'verify') {
    return <main className="shell-page"><Panel className="auth-card">
      <h1>Verify it’s you</h1>
      <p>Enter the 6-digit code from your authenticator app.</p>
      <label>Authenticator code
        <input className="field" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter' && code.length === 6) submitCode(); }} />
      </label>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      <Button type="button" variant="primary" className="block" loading={busy} disabled={code.length !== 6} onClick={submitCode}>
        {busy ? 'Verifying…' : 'Unlock admin'}
      </Button>
    </Panel></main>;
  }

  return children;
}

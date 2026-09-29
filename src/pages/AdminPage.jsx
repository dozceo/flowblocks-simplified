import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { AdminService } from '../features/admin/adminService.js';
import Button from '../components/ui/Button.jsx';
import Panel from '../components/ui/Panel.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';
import { LoadingRow } from '../components/ui/Spinner.jsx';

function OverviewPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    AdminService.overview()
      .then((res) => { if (active) setData(res); })
      .catch((err) => { if (active) setError(err.message || 'Could not load overview.'); });
    return () => { active = false; };
  }, []);

  return (
    <Panel>
      <h1>Overview</h1>
      {error && <p className="notice error" role="alert">{error}</p>}
      {!data && !error && <LoadingRow>Loading…</LoadingRow>}
      {data && <dl className="info-list">
        <div><dt>Total users</dt><dd>{data.users.total}</dd></div>
        <div><dt>Free</dt><dd>{data.users.free}</dd></div>
        <div><dt>Pro</dt><dd>{data.users.pro}</dd></div>
        <div><dt>Max</dt><dd>{data.users.max}</dd></div>
        <div><dt>AI requests this billing period</dt><dd>{data.aiRequestsThisPeriod}</dd></div>
        <div><dt>Gemini key configured</dt><dd>{data.geminiKeyConfigured ? 'Yes' : 'No'}</dd></div>
      </dl>}
    </Panel>
  );
}

function UsersPanel() {
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');
  const [busyUid, setBusyUid] = useState(null);

  async function load(term) {
    setError('');
    try { const res = await AdminService.listUsers({ search: term || undefined }); setUsers(res.users); }
    catch (err) { setError(err.message || 'Could not load users.'); }
  }

  useEffect(() => { load(''); }, []);

  async function changePlan(uid, plan) {
    setBusyUid(uid); setError('');
    try {
      // The server returns the effective plan: revoking a comp falls back to what the user pays for.
      const res = await AdminService.setUserPlan(uid, plan);
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, plan: res?.plan || plan, compPlan: res?.compPlan ?? null } : u)));
    } catch (err) { setError(err.message || 'Could not update plan.'); }
    finally { setBusyUid(null); }
  }

  return (
    <Panel style={{ marginTop: 16 }}>
      <h1>Users</h1>
      <form onSubmit={(e) => { e.preventDefault(); load(search); }} className="shell-actions">
        <input className="field" placeholder="Search by email prefix" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button type="submit" variant="plain">Search</Button>
      </form>
      {error && <p className="notice error" role="alert">{error}</p>}
      {!users && !error && <LoadingRow>Loading…</LoadingRow>}
      {users && users.length === 0 && <p>No users found.</p>}
      {users && users.length > 0 && <table className="admin-table">
        <thead><tr><th>Email</th><th>Plan</th><th>Signed up</th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.uid}>
              <td>{u.email || u.uid}</td>
              <td>
                <select className="field" value={u.compPlan || (u.plan === 'free' ? 'free' : '')} disabled={busyUid === u.uid} onChange={(e) => changePlan(u.uid, e.target.value)} aria-label={`Comp plan for ${u.email || u.uid}`}>
                  {!u.compPlan && u.plan !== 'free' ? <option value="">{u.plan === 'max' ? 'Max' : 'Pro'} (paid)</option> : null}
                  <option value="free">{u.compPlan ? 'Revoke comp' : 'Free'}</option>
                  <option value="pro">Comp Pro</option>
                  <option value="max">Comp Max</option>
                </select>
                {u.compPlan ? <span className="help"> effective: {u.plan}</span> : null}
              </td>
              <td>{u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>}
    </Panel>
  );
}

function ApiKeyPanel() {
  const [status, setStatus] = useState(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function refresh() {
    AdminService.keyStatus().then(setStatus).catch((err) => setError(err.message || 'Could not load key status.'));
  }
  useEffect(refresh, []);

  async function save() {
    if (!key.trim()) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await AdminService.setKey(key.trim());
      setKey('');
      setMessage('Key saved. Redeploy Cloud Functions for aiGateway to pick it up.');
      refresh();
    } catch (err) { setError(err.message || 'Could not save key.'); }
    finally { setBusy(false); }
  }

  return (
    <Panel style={{ marginTop: 16 }}>
      <h1>Gemini API key</h1>
      {status && <p>
        {status.configured ? 'A key is configured.' : 'No key configured yet.'}
        {status.updatedAt && ` Last updated ${new Date(status.updatedAt).toLocaleString()} by ${status.updatedBy || 'unknown'}.`}
      </p>}
      <label>New key
        <input className="field" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="AIza…" />
      </label>
      <p className="notice">Rotating here writes a new Secret Manager version but does not redeploy the functions that use it — aiGateway keeps using the version it was deployed with until you run a functions redeploy.</p>
      {message && <p role="status">{message}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      <Button type="button" variant="primary" disabled={busy || !key.trim()} onClick={save}>Save key</Button>
    </Panel>
  );
}

/** Admin console shell. Access is already gated by AdminRoute (email + TOTP) before this ever
 * renders. Overview/Users/API-key panels read from the already-built gateway/billing/metering
 * backend (functions/ai.js, metering.js, billing.js) — this page only adds an admin-facing
 * read/override layer on top of it, per PLAN.md. */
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

        <OverviewPanel />
        <UsersPanel />
        <ApiKeyPanel />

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

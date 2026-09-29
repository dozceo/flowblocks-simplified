import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import Button from '../components/ui/Button.jsx';
import Panel from '../components/ui/Panel.jsx';
import Logo from '../components/ui/Logo.jsx';

export default function LoginPage() {
  const { user, configured, register, login, googleLogin, resetPassword } = useAuth();
  const navigate = useNavigate(); const location = useLocation();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [messageIsError, setMessageIsError] = useState(false);
  const destination = location.state?.from || '/app';
  if (user) return <Navigate to={destination} replace />;
  async function perform(action) {
    setBusy(true); setMessage(''); setMessageIsError(false);
    try { await action(); if (mode !== 'reset') navigate(destination, { replace: true }); else setMessage('Password reset email sent.'); }
    catch (err) { setMessage(err.message || 'Authentication failed.'); setMessageIsError(true); }
    finally { setBusy(false); }
  }
  function submit(event) {
    event.preventDefault();
    if (mode === 'reset') return perform(() => resetPassword(email));
    return perform(() => mode === 'register' ? register(email, password) : login(email, password));
  }
  const submitLabel = busy ? 'Please wait…' : mode === 'register' ? 'Create account' : mode === 'reset' ? 'Send reset email' : 'Sign in';
  return <main className="auth-page"><Panel as="div" className="auth-card">
    <Link to="/"><Logo /></Link>
    <p className="auth-tagline">A visual systems IDE for building big things with AI. Runs in your browser.</p>
    <h1>{mode === 'register' ? 'Create account' : mode === 'reset' ? 'Reset password' : 'Welcome back'}</h1>
    {!configured && <p role="alert" className="auth-message">Firebase is not configured. Add the variables in .env.example to .env.</p>}
    <form onSubmit={submit}>
      <label>Email<input className="field" required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      {mode !== 'reset' && <label>Password<input className="field" required minLength={mode === 'register' ? 6 : undefined} type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
      <Button type="submit" variant="primary" className="block" loading={busy} disabled={!configured}>{submitLabel}</Button>
    </form>
    {mode !== 'reset' && <Button type="button" className="block" style={{ marginTop: 12 }} disabled={busy || !configured} onClick={() => perform(googleLogin)}>Continue with Google</Button>}
    {message && <p role={messageIsError ? 'alert' : 'status'} className="auth-message" style={{ marginTop: 16 }}>{message}</p>}
    <div className="auth-options">
      {mode !== 'login' && <Button type="button" variant="plain" onClick={() => { setMode('login'); setMessage(''); }}>Sign in</Button>}
      {mode !== 'register' && <Button type="button" variant="plain" onClick={() => { setMode('register'); setMessage(''); }}>Create account</Button>}
      {mode !== 'reset' && <Button type="button" variant="plain" onClick={() => { setMode('reset'); setMessage(''); }}>Forgot password?</Button>}
    </div>
  </Panel></main>;
}

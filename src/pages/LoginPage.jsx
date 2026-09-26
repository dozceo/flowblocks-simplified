import React, { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';

export default function LoginPage() {
  const { user, configured, register, login, googleLogin, resetPassword } = useAuth();
  const navigate = useNavigate(); const location = useLocation();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const destination = location.state?.from || '/app';
  if (user) return <Navigate to={destination} replace />;
  async function perform(action) {
    setBusy(true); setMessage('');
    try { await action(); if (mode !== 'reset') navigate(destination, { replace: true }); else setMessage('Password reset email sent.'); }
    catch (err) { setMessage(err.message || 'Authentication failed.'); }
    finally { setBusy(false); }
  }
  function submit(event) {
    event.preventDefault();
    if (mode === 'reset') return perform(() => resetPassword(email));
    return perform(() => mode === 'register' ? register(email, password) : login(email, password));
  }
  return <main className="auth-page"><div className="auth-card">
    <a href="/" className="brand">FlowBlocks</a>
    <h1>{mode === 'register' ? 'Create account' : mode === 'reset' ? 'Reset password' : 'Welcome back'}</h1>
    {!configured && <p role="alert">Firebase is not configured. Add the variables in .env.example to .env.</p>}
    <form onSubmit={submit}>
      <label>Email<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      {mode !== 'reset' && <label>Password<input required minLength={mode === 'register' ? 6 : undefined} type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
      <button type="submit" disabled={busy || !configured}>{busy ? 'Please wait…' : mode === 'register' ? 'Create account' : mode === 'reset' ? 'Send reset email' : 'Sign in'}</button>
    </form>
    {mode !== 'reset' && <button className="secondary" disabled={busy || !configured} onClick={() => perform(googleLogin)}>Continue with Google</button>}
    {message && <p role="status" className="auth-message">{message}</p>}
    <div className="auth-options">
      {mode !== 'login' && <button onClick={() => { setMode('login'); setMessage(''); }}>Sign in</button>}
      {mode !== 'register' && <button onClick={() => { setMode('register'); setMessage(''); }}>Create account</button>}
      {mode !== 'reset' && <button onClick={() => { setMode('reset'); setMessage(''); }}>Forgot password?</button>}
    </div>
  </div></main>;
}

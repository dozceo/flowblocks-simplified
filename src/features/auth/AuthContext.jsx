import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { browserLocalPersistence, createUserWithEmailAndPassword, GoogleAuthProvider, onAuthStateChanged, sendPasswordResetEmail, setPersistence, signInWithEmailAndPassword, signInWithPopup, signOut } from 'firebase/auth';
import { auth, firebaseConfigured } from '../../firebase/config.js';
import { ensurePersonalWorkspace } from '../../services/workspaceService.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(firebaseConfigured);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!auth) return;
    let active = true;
    let generation = 0;
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      const current = ++generation;
      if (!active) return;
      setLoading(true); setError(null); setUser(nextUser); setProfile(null);
      if (!nextUser) { setLoading(false); return; }
      try {
        const nextProfile = await ensurePersonalWorkspace(nextUser);
        if (active && current === generation) {
          setProfile(nextProfile);
          try { localStorage.setItem(`fb.profile.${nextUser.uid}`, JSON.stringify(nextProfile)); } catch (_) { /* storage blocked */ }
        }
      } catch (err) {
        if (active && current === generation) {
          let cached = null;
          try { cached = JSON.parse(localStorage.getItem(`fb.profile.${nextUser.uid}`) || 'null'); } catch (_) { /* blocked storage */ }
          if (cached?.uid === nextUser.uid) setProfile(cached);
          else setError(err);
        }
      } finally { if (active && current === generation) setLoading(false); }
    }, (err) => { if (active) { setError(err); setLoading(false); } });
    return () => { active = false; unsubscribe(); };
  }, [retry]);

  const value = useMemo(() => ({
    user, profile, loading, error, configured: firebaseConfigured,
    retrySetup: () => setRetry((n) => n + 1),
    async register(email, password) { await setPersistence(auth, browserLocalPersistence); return createUserWithEmailAndPassword(auth, email, password); },
    async login(email, password) { await setPersistence(auth, browserLocalPersistence); return signInWithEmailAndPassword(auth, email, password); },
    async googleLogin() { await setPersistence(auth, browserLocalPersistence); return signInWithPopup(auth, new GoogleAuthProvider()); },
    async resetPassword(email) { return sendPasswordResetEmail(auth, email); },
    async logout() { return signOut(auth); }
  }), [user, profile, loading, error]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

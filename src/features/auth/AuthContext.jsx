import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { browserLocalPersistence, createUserWithEmailAndPassword, GoogleAuthProvider, onAuthStateChanged, sendPasswordResetEmail, setPersistence, signInWithEmailAndPassword, signInWithPopup, signOut } from 'firebase/auth';
import { auth, firebaseConfigured } from '../../firebase/config.js';
import { ensurePersonalWorkspace, watchProfile } from '../../services/workspaceService.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(firebaseConfigured);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);
  const stopProfileWatch = useRef(null);

  useEffect(() => {
    if (!auth) return;
    let active = true;
    let generation = 0;
    const stopWatch = () => { stopProfileWatch.current?.(); stopProfileWatch.current = null; };
    const cacheProfile = (uid, data) => { try { localStorage.setItem(`fb.profile.${uid}`, JSON.stringify(data)); } catch (_) { /* storage blocked */ } };
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      const current = ++generation;
      stopWatch();
      if (!active) return;
      setLoading(true); setError(null); setUser(nextUser); setProfile(null);
      if (!nextUser) { setLoading(false); return; }
      try {
        const nextProfile = await ensurePersonalWorkspace(nextUser);
        if (active && current === generation) {
          setProfile(nextProfile);
          cacheProfile(nextUser.uid, nextProfile);
          stopProfileWatch.current = watchProfile(nextUser.uid, (live) => {
            if (!active || current !== generation) return;
            setProfile(live);
            cacheProfile(nextUser.uid, live);
          });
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
    return () => { active = false; stopWatch(); unsubscribe(); };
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

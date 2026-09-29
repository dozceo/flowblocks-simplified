import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { firebaseConfigured } from '../../firebase/env.js';

const AuthContext = createContext(null);

/** The Firebase SDK (auth + app config + workspace bootstrap) loads after first paint, so the
 * landing and login pages don't download it up front. Started by AuthProvider on mount; every auth
 * action awaits the same promise, which has usually resolved long before a click. */
let sdk = null;
export function loadAuthSdk() {
  if (!sdk) {
    sdk = Promise.all([import('firebase/auth'), import('../../firebase/config.js'), import('../../services/workspaceService.js')])
      .then(([authLib, config, workspace]) => ({ ...authLib, auth: config.auth, ensurePersonalWorkspace: workspace.ensurePersonalWorkspace, watchProfile: workspace.watchProfile }))
      .catch((err) => { sdk = null; throw err; }); // allow a retry after a failed chunk load
  }
  return sdk;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(firebaseConfigured);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);
  const stopProfileWatch = useRef(null);

  useEffect(() => {
    if (!firebaseConfigured) return undefined;
    let active = true;
    let generation = 0;
    let unsubscribe = null;
    const stopWatch = () => { stopProfileWatch.current?.(); stopProfileWatch.current = null; };
    const cacheProfile = (uid, data) => { try { localStorage.setItem(`fb.profile.${uid}`, JSON.stringify(data)); } catch (_) { /* storage blocked */ } };
    loadAuthSdk().then(({ auth, onAuthStateChanged, ensurePersonalWorkspace, watchProfile }) => {
      if (!active || !auth) { if (active) setLoading(false); return; }
      unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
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
    }).catch((err) => { if (active) { setError(err); setLoading(false); } });
    return () => { active = false; stopWatch(); unsubscribe?.(); };
  }, [retry]);

  const value = useMemo(() => ({
    user, profile, loading, error, configured: firebaseConfigured,
    retrySetup: () => setRetry((n) => n + 1),
    async register(email, password) { const f = await loadAuthSdk(); await f.setPersistence(f.auth, f.browserLocalPersistence); return f.createUserWithEmailAndPassword(f.auth, email, password); },
    async login(email, password) { const f = await loadAuthSdk(); await f.setPersistence(f.auth, f.browserLocalPersistence); return f.signInWithEmailAndPassword(f.auth, email, password); },
    async googleLogin() { const f = await loadAuthSdk(); await f.setPersistence(f.auth, f.browserLocalPersistence); return f.signInWithPopup(f.auth, new f.GoogleAuthProvider()); },
    async resetPassword(email) { const f = await loadAuthSdk(); return f.sendPasswordResetEmail(f.auth, email); },
    async logout() { const f = await loadAuthSdk(); return f.signOut(f.auth); }
  }), [user, profile, loading, error]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

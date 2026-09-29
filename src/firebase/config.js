import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyDSqziVqVLMLw51SbvgloPzlQwyww-2qQU',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'flowblockss.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'flowblockss',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'flowblockss.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '109735553623',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:109735553623:web:0e2cdb901b11b51cbd1112',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-YEVYSV9P82'
};

export const firebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.authDomain &&
  firebaseConfig.projectId &&
  firebaseConfig.appId
);

export const firebaseApp = firebaseConfigured ? initializeApp(firebaseConfig) : null;
export const auth = firebaseApp ? getAuth(firebaseApp) : null;
export const db = firebaseApp ? getFirestore(firebaseApp) : null;
export const functions = firebaseApp ? getFunctions(firebaseApp, import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || 'us-central1') : null;

// Analytics loads after first paint in its own chunk; it defines window.gtag, which the editor's
// track() uses. Never needed for the app to work.
export let analytics = null;
if (firebaseApp && typeof window !== 'undefined' && firebaseConfig.measurementId) {
  const start = () => import('firebase/analytics')
    .then(async ({ getAnalytics, isSupported }) => { if (await isSupported()) analytics = getAnalytics(firebaseApp); })
    .catch(() => { /* unavailable or blocked by tracking protection */ });
  if (typeof requestIdleCallback === 'function') requestIdleCallback(start, { timeout: 5000 });
  else setTimeout(start, 2000);
}

if (firebaseApp && import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true') {
  const host = typeof location !== 'undefined' ? location.hostname : '127.0.0.1';
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(functions, host, 5001);
}

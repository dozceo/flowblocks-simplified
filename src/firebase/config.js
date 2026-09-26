import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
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

export let analytics = null;
if (firebaseApp && typeof window !== 'undefined') {
  isSupported().then((supported) => {
    if (supported) {
      analytics = getAnalytics(firebaseApp);
    }
  }).catch(() => {
    // Analytics unavailable or blocked by browser extensions/tracking protection
  });
}

if (firebaseApp && import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true') {
  const host = typeof location !== 'undefined' ? location.hostname : '127.0.0.1';
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(functions, host, 5001);
}

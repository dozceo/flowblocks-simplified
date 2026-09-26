// Firebase configuration is intentionally deferred until local editor parity is verified.
// Vite exposes VITE_* values to the browser: never put service-account keys here.
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || ''
};

export const firebaseConfigured = Object.values(firebaseConfig).every(Boolean);

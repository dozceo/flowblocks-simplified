/* Firebase web config from the environment — no SDK import, so code on the first-paint path (the
 * auth provider, the login page) can check it without downloading Firebase. The SDK itself is
 * initialized in ./config.js, which only lazily loaded code imports. */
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

import { httpsCallable } from 'firebase/functions';
import { functions } from '../../firebase/config.js';

/** Thin wrapper over the adminTotp* Cloud Functions (functions/admin.js). The TOTP secret and
 * session state live only in Firestore, written only by the Admin SDK — this client never sees
 * or stores them beyond the single otpauth:// URI returned at enroll time (used to render a QR
 * code locally, once, for the authenticator app to scan). */
function call(name, data) {
  if (!functions) return Promise.reject(new Error('Firebase Functions is unavailable.'));
  return httpsCallable(functions, name)(data).then((res) => res.data);
}

export const AdminService = {
  status: () => call('adminTotpStatus'),
  enroll: () => call('adminTotpEnroll'),
  verify: (code) => call('adminTotpVerify', { code }),
  reset: (code) => call('adminTotpReset', { code }),
  lock: () => call('adminLock'),

  overview: () => call('adminGetOverview'),
  listUsers: (opts) => call('adminListUsers', opts),
  setUserPlan: (uid, plan) => call('adminSetUserPlan', { uid, plan }),
  keyStatus: () => call('adminGetGeminiKeyStatus'),
  setKey: (key) => call('adminSetGeminiKey', { key })
};

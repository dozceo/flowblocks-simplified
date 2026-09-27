import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore } from 'firebase-admin/firestore';
import * as OTPAuth from 'otpauth';

/**
 * Admin console access: restricted to a single hardcoded account, gated by a
 * TOTP authenticator app (Google Authenticator/Authy) as a second factor.
 * The TOTP secret and session state never leave Cloud Functions — the client
 * only ever sees an otpauth:// URI (to render its own QR code) at enroll time
 * and a session expiry timestamp afterwards. Firestore rules block all direct
 * client access to `adminAuth`/`adminSessions`; only the Admin SDK used here
 * can read or write them.
 */
const ADMIN_EMAIL = 'dozschizo@gmail.com';
const SESSION_MS = 12 * 60 * 60 * 1000; // re-verify with the authenticator every 12 hours
const BACKOFF_MS = [0, 0, 0, 30e3, 120e3, 600e3, 3600e3];
const ISSUER = 'FlowBlocks Admin';

function requireAdminCaller(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const token = request.auth.token || {};
  if ((token.email || '').toLowerCase() !== ADMIN_EMAIL || !token.email_verified) {
    throw new HttpsError('permission-denied', 'This account is not the FlowBlocks administrator.');
  }
  return request.auth.uid;
}

function totpFor(secretBase32, email) {
  return new OTPAuth.TOTP({
    issuer: ISSUER, label: email, algorithm: 'SHA1', digits: 6, period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32)
  });
}

export const adminTotpStatus = onCall({ region: 'us-central1' }, async (request) => {
  const uid = requireAdminCaller(request);
  const db = getFirestore();
  const [authSnap, sessionSnap] = await Promise.all([
    db.collection('adminAuth').doc(uid).get(),
    db.collection('adminSessions').doc(uid).get()
  ]);
  const authData = authSnap.exists ? authSnap.data() : null;
  const session = sessionSnap.exists ? sessionSnap.data() : null;
  return {
    enrolled: !!(authData && authData.confirmed),
    sessionValid: !!(session && session.expiresAt > Date.now()),
    sessionExpiresAt: session ? session.expiresAt : null
  };
});

export const adminTotpEnroll = onCall({ region: 'us-central1' }, async (request) => {
  const uid = requireAdminCaller(request);
  const db = getFirestore();
  const ref = db.collection('adminAuth').doc(uid);
  const existing = await ref.get();
  if (existing.exists && existing.data().confirmed) {
    throw new HttpsError('already-exists', 'An authenticator is already enrolled. Reset it first to re-enroll.');
  }
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = totpFor(secret.base32, request.auth.token.email);
  await ref.set({ secret: secret.base32, confirmed: false, failedAttempts: 0, lockoutUntil: 0, createdAt: Date.now() });
  return { secretBase32: secret.base32, otpauthUrl: totp.toString() };
});

export const adminTotpVerify = onCall({ region: 'us-central1' }, async (request) => {
  const uid = requireAdminCaller(request);
  const code = String((request.data || {}).code || '').trim();
  if (!/^\d{6}$/.test(code)) throw new HttpsError('invalid-argument', 'Enter the 6-digit code from your authenticator app.');
  const db = getFirestore();
  const ref = db.collection('adminAuth').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('failed-precondition', 'No authenticator is enrolled yet.');
  const data = snap.data();
  const remaining = Math.max(0, (data.lockoutUntil || 0) - Date.now());
  if (remaining > 0) throw new HttpsError('resource-exhausted', `Too many attempts. Try again in ${Math.ceil(remaining / 1000)}s.`);
  const delta = totpFor(data.secret, request.auth.token.email).validate({ token: code, window: 1 });
  if (delta === null) {
    const failedAttempts = (data.failedAttempts || 0) + 1;
    const backoff = BACKOFF_MS[Math.min(failedAttempts, BACKOFF_MS.length - 1)];
    await ref.update({ failedAttempts, lockoutUntil: backoff > 0 ? Date.now() + backoff : 0 });
    throw new HttpsError('invalid-argument', 'Incorrect code.');
  }
  const expiresAt = Date.now() + SESSION_MS;
  await Promise.all([
    ref.update({ confirmed: true, failedAttempts: 0, lockoutUntil: 0 }),
    db.collection('adminSessions').doc(uid).set({ verifiedAt: Date.now(), expiresAt })
  ]);
  return { sessionExpiresAt: expiresAt };
});

/** Requires a valid code from the CURRENT authenticator before wiping it, so a merely
 * signed-in session can't strip 2FA on its own — only someone holding the authenticator can. */
export const adminTotpReset = onCall({ region: 'us-central1' }, async (request) => {
  const uid = requireAdminCaller(request);
  const code = String((request.data || {}).code || '').trim();
  const db = getFirestore();
  const ref = db.collection('adminAuth').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('failed-precondition', 'No authenticator is enrolled.');
  if (totpFor(snap.data().secret, request.auth.token.email).validate({ token: code, window: 1 }) === null) {
    throw new HttpsError('invalid-argument', 'Incorrect code — cannot reset without verifying the current authenticator.');
  }
  await Promise.all([ref.delete(), db.collection('adminSessions').doc(uid).delete()]);
  return { reset: true };
});

export const adminLock = onCall({ region: 'us-central1' }, async (request) => {
  const uid = requireAdminCaller(request);
  await getFirestore().collection('adminSessions').doc(uid).delete();
  return { locked: true };
});

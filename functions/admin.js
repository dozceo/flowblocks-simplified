import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineString } from 'firebase-functions/params';
import { getFirestore } from 'firebase-admin/firestore';
import { SecretManagerServiceClient } from '@google-cloud/secret-manager';
import * as OTPAuth from 'otpauth';

/**
 * Admin console access: restricted to the ADMIN_EMAILS accounts (verified email), gated by a
 * TOTP authenticator app (Google Authenticator/Authy) as a second factor.
 * The TOTP secret and session state never leave Cloud Functions — the client
 * only ever sees an otpauth:// URI (to render its own QR code) at enroll time
 * and a session expiry timestamp afterwards. Firestore rules block all direct
 * client access to `adminAuth`/`adminSessions`; only the Admin SDK used here
 * can read or write them.
 */
// Comma-separated, case-insensitive. Set per project in functions/.env.<projectId> (or as a
// secret-backed env var); the default keeps the existing single-admin setup working on deploy.
// The client never knows this list — /admin asks adminTotpStatus, which refuses non-admins.
const ADMIN_EMAILS = defineString('ADMIN_EMAILS', { default: 'dozschizo@gmail.com' });
const adminEmails = () => new Set(String(ADMIN_EMAILS.value() || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));
const SESSION_MS = 12 * 60 * 60 * 1000; // re-verify with the authenticator every 12 hours
const BACKOFF_MS = [0, 0, 0, 30e3, 120e3, 600e3, 3600e3];
const ISSUER = 'FlowBlocks Admin';

function requireAdminCaller(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const token = request.auth.token || {};
  if (!token.email_verified || !adminEmails().has(String(token.email || '').toLowerCase())) {
    throw new HttpsError('permission-denied', 'This account is not the FlowBlocks administrator.');
  }
  return request.auth.uid;
}

/** Stricter than requireAdminCaller: also requires a currently-live TOTP session, not just
 * "signed in as the admin email". Every function below exposes real user data or a secret,
 * so a plain Google sign-in as the admin account must not be enough to call them — only the
 * TOTP-verified bootstrap functions above (which establish/tear down the session itself) use
 * the weaker check, since requiring a session here would be circular for those. */
export async function requireAdminSession(request) {
  const uid = requireAdminCaller(request);
  const snap = await getFirestore().collection('adminSessions').doc(uid).get();
  const session = snap.exists ? snap.data() : null;
  if (!session || session.expiresAt <= Date.now()) {
    throw new HttpsError('permission-denied', 'Your admin session has expired. Verify with your authenticator again.');
  }
  return uid;
}

const GEMINI_SECRET_ID = 'GEMINI_API_KEY';
const secretManager = new SecretManagerServiceClient();

async function geminiKeyConfigured() {
  const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
  try {
    await secretManager.getSecret({ name: `projects/${projectId}/secrets/${GEMINI_SECRET_ID}` });
    return true;
  } catch (err) {
    if (err.code === 5) return false; // NOT_FOUND
    throw err;
  }
}

/**
 * One authenticator-code attempt, atomically. Verify and reset both go through here, so both share
 * the lockout/backoff — reset used to allow unlimited guesses, and a stolen admin Google session
 * could brute-force it to strip 2FA. The transaction serializes concurrent attempts on the
 * adminAuth doc, so a parallel burst can't all read "no lockout". A code is accepted at most once
 * (lastUsedCounter), so an observed code can't be replayed within its 30-second window.
 * Returns { ok: true, data } or { ok: false } — throws only for lockout / not-enrolled.
 * Exported for the emulator test.
 */
export async function consumeTotpAttempt(db, uid, code, email, now = Date.now()) {
  const ref = db.collection('adminAuth').doc(uid);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('failed-precondition', 'No authenticator is enrolled yet.');
    const data = snap.data();
    const remaining = Math.max(0, (data.lockoutUntil || 0) - now);
    if (remaining > 0) throw new HttpsError('resource-exhausted', `Too many attempts. Try again in ${Math.ceil(remaining / 1000)}s.`);
    const totp = totpFor(data.secret, email);
    const delta = /^\d{6}$/.test(code) ? totp.validate({ token: code, window: 1, timestamp: now }) : null;
    const counter = delta === null ? null : totp.counter({ timestamp: now }) + delta;
    if (delta === null || (data.lastUsedCounter != null && counter <= data.lastUsedCounter)) {
      const failedAttempts = (data.failedAttempts || 0) + 1;
      const backoff = BACKOFF_MS[Math.min(failedAttempts, BACKOFF_MS.length - 1)];
      tx.update(ref, { failedAttempts, lockoutUntil: backoff > 0 ? now + backoff : 0 });
      return { ok: false };
    }
    tx.update(ref, { failedAttempts: 0, lockoutUntil: 0, lastUsedCounter: counter });
    return { ok: true, data };
  });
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
  const attempt = await consumeTotpAttempt(db, uid, code, request.auth.token.email);
  if (!attempt.ok) throw new HttpsError('invalid-argument', 'Incorrect code.');
  const ref = db.collection('adminAuth').doc(uid);
  const expiresAt = Date.now() + SESSION_MS;
  await Promise.all([
    ref.update({ confirmed: true }),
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
  const attempt = await consumeTotpAttempt(db, uid, code, request.auth.token.email);
  if (!attempt.ok) throw new HttpsError('invalid-argument', 'Incorrect code — cannot reset without verifying the current authenticator.');
  await Promise.all([ref.delete(), db.collection('adminSessions').doc(uid).delete()]);
  return { reset: true };
});

export const adminLock = onCall({ region: 'us-central1' }, async (request) => {
  const uid = requireAdminCaller(request);
  await getFirestore().collection('adminSessions').doc(uid).delete();
  return { locked: true };
});

/** Reads real product data that already exists (users/{uid}.plan, aiUsage/{uid} from the real
 * metering in functions/metering.js) rather than any new bookkeeping — see PLAN.md discussion:
 * this only adds a read layer on top of the already-built gateway/billing/metering system. */
export const adminGetOverview = onCall({ region: 'us-central1' }, async (request) => {
  await requireAdminSession(request);
  const db = getFirestore();
  const usersRef = db.collection('users');
  const [freeCount, proCount, maxCount, aiUsageSnap, keyConfigured] = await Promise.all([
    usersRef.where('plan', '==', 'free').count().get(),
    usersRef.where('plan', '==', 'pro').count().get(),
    usersRef.where('plan', '==', 'max').count().get(),
    db.collection('aiUsage').get(),
    geminiKeyConfigured()
  ]);
  const now = Date.now();
  let aiRequestsThisPeriod = 0;
  for (const doc of aiUsageSnap.docs) {
    const data = doc.data();
    if (data.periodEnd && now < data.periodEnd) aiRequestsThisPeriod += data.count || 0;
  }
  const free = freeCount.data().count, pro = proCount.data().count, max = maxCount.data().count;
  return {
    users: { free, pro, max, total: free + pro + max },
    aiRequestsThisPeriod,
    geminiKeyConfigured: keyConfigured
  };
});

export const adminGetGeminiKeyStatus = onCall({ region: 'us-central1' }, async (request) => {
  await requireAdminSession(request);
  const [configured, snap] = await Promise.all([
    geminiKeyConfigured(),
    getFirestore().collection('adminConfig').doc('geminiKey').get()
  ]);
  const meta = snap.exists ? snap.data() : null;
  return { configured, updatedAt: meta?.updatedAt || null, updatedBy: meta?.updatedBy || null };
});

/** Writes a new Secret Manager version for GEMINI_API_KEY. aiGateway (functions/ai.js) binds
 * this secret via Firebase's defineSecret(), which pins a specific version at deploy time — so
 * a new version here does NOT take effect until the functions are redeployed. That's inherent
 * to defineSecret, not something this function tries to work around; the client surfaces that
 * as a plain notice rather than promising instant rotation. */
export const adminSetGeminiKey = onCall({ region: 'us-central1' }, async (request) => {
  await requireAdminSession(request);
  const key = String((request.data || {}).key || '').trim();
  if (!key) throw new HttpsError('invalid-argument', 'Enter a Gemini API key.');
  const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
  const parent = `projects/${projectId}`;
  const secretPath = `${parent}/secrets/${GEMINI_SECRET_ID}`;
  try {
    await secretManager.getSecret({ name: secretPath });
  } catch (err) {
    if (err.code !== 5) throw err; // 5 = NOT_FOUND
    await secretManager.createSecret({ parent, secretId: GEMINI_SECRET_ID, secret: { replication: { automatic: {} } } });
  }
  await secretManager.addSecretVersion({ parent: secretPath, payload: { data: Buffer.from(key, 'utf8') } });
  await getFirestore().collection('adminConfig').doc('geminiKey').set({
    configured: true, updatedAt: Date.now(), updatedBy: request.auth.token.email
  }, { merge: true });
  return { ok: true, redeployRequired: true };
});

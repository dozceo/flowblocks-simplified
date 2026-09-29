import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import crypto from 'node:crypto';
import { getAppOctokit, installUrl, appBaseUrl, GITHUB_APP_SECRETS } from './app.js';
import { evaluateInstallClaim } from './installClaim.js';

// Long enough to cover a slow "review permissions" GitHub screen, short enough that a stale
// nonce is never worth guessing.
const STATE_TTL_MS = 10 * 60 * 1000;

/** Mints a one-time CSRF nonce and returns the GitHub install URL to redirect the browser to. */
export const githubCreateInstallState = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const state = crypto.randomBytes(24).toString('hex');
  await getFirestore().collection('githubOAuthState').doc(state).set({
    uid: request.auth.uid,
    createdAt: Date.now(),
    expiresAt: Date.now() + STATE_TTL_MS
  });
  return { installUrl: installUrl(state) };
});

/**
 * GitHub's own redirect back after the user installs (or cancels installing) the App — a plain
 * browser GET with no callable envelope, so this must be onRequest (same reasoning as
 * razorpayWebhook needing raw HTTP). Always ends in a 302 back into the SPA; never renders a
 * blank page or a raw error for the user.
 */
export const githubInstallCallback = onRequest({ region: 'us-central1', cors: false, secrets: GITHUB_APP_SECRETS }, async (req, res) => {
  function redirect(status) {
    res.redirect(302, `${appBaseUrl() || ''}/app?github=${status}`);
  }
  try {
    const installationId = req.query.installation_id;
    const setupAction = req.query.setup_action;
    const state = req.query.state;
    if (!state) { redirect('cancelled'); return; }

    const db = getFirestore();
    const stateRef = db.collection('githubOAuthState').doc(String(state));
    const stateSnap = await stateRef.get();
    await stateRef.delete().catch(() => {}); // one-time use regardless of outcome below

    if (!stateSnap.exists) { redirect('cancelled'); return; }
    const { uid, expiresAt, createdAt } = stateSnap.data();
    if (!uid || Date.now() > expiresAt) { redirect('cancelled'); return; }
    if (!installationId) { redirect('cancelled'); return; }
    if (setupAction === 'request') { redirect('pending'); return; } // org-owner approval pending

    const appOctokit = getAppOctokit();
    const { data: installation } = await appOctokit.rest.apps.getInstallation({ installation_id: Number(installationId) });

    // The installation id is caller-supplied: only link one this user plausibly just installed,
    // and never take over one already linked to another account (see installClaim.js).
    const installRef = db.collection('githubInstallations').doc(String(installationId));
    const existingSnap = await installRef.get();
    const claim = evaluateInstallClaim({ uid, stateCreatedAt: createdAt || 0, installation, existing: existingSnap.exists ? existingSnap.data() : null });
    if (!claim.ok) {
      console.warn('githubInstallCallback refused', { uid, installationId: String(installationId), reason: claim.reason });
      redirect(claim.reason === 'owned-by-another-account' ? 'claimed' : 'unverified');
      return;
    }

    await installRef.set({
      uid,
      ownerType: installation.account?.type || 'User',
      ownerLogin: installation.account?.login || '',
      status: 'active',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    redirect('connected');
  } catch (_) {
    redirect('error');
  }
});

/** Removes FlowBlocks' own record of the installation. Does not uninstall the App on GitHub's
 * side — that stays a deliberate action the user takes from GitHub's own settings, consistent
 * with "this is not a git client." */
export const githubDisconnect = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { installationId } = request.data || {};
  if (!installationId) throw new HttpsError('invalid-argument', 'installationId is required.');
  const ref = getFirestore().collection('githubInstallations').doc(String(installationId));
  const snap = await ref.get();
  if (!snap.exists || snap.data().uid !== request.auth.uid) {
    throw new HttpsError('permission-denied', 'That installation is not connected to your account.');
  }
  await ref.set({ status: 'disconnected', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return { disconnected: true };
});

/** Shared ownership guard reused by repositories.js and import.js — every GitHub-facing callable
 * must confirm the installation both exists and belongs to the caller before touching Octokit. */
export async function getOwnedInstallation(uid, installationId) {
  const snap = await getFirestore().collection('githubInstallations').doc(String(installationId)).get();
  if (!snap.exists || snap.data().uid !== uid || snap.data().status !== 'active') {
    throw new HttpsError('permission-denied', 'That installation is not connected to your account.');
  }
  return snap.data();
}

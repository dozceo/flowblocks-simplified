import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore } from 'firebase-admin/firestore';
import { requireAdminSession } from './admin.js';

const PLANS = ['free', 'pro', 'max'];

/** Lists users for the admin console. `search` does a case-sensitive prefix match on the
 * stored email casing (a known v1 limitation — not worth normalizing emails yet). Without a
 * search term, lists the most recently signed-up users first. */
export const adminListUsers = onCall({ region: 'us-central1' }, async (request) => {
  await requireAdminSession(request);
  const { search, cursor, pageSize } = request.data || {};
  const limit = Math.min(Number(pageSize) || 25, 100);
  const db = getFirestore();
  let query;
  if (search) {
    const term = String(search);
    query = db.collection('users').orderBy('email').startAt(term).endAt(term + '').limit(limit);
  } else {
    query = db.collection('users').orderBy('createdAt', 'desc').limit(limit);
  }
  if (cursor) query = query.startAfter(cursor);
  const snap = await query.get();
  return {
    users: snap.docs.map((doc) => {
      const data = doc.data();
      return {
        uid: doc.id,
        email: data.email || '',
        displayName: data.displayName || '',
        plan: data.plan || 'free',
        createdAt: data.createdAt ? data.createdAt.toMillis?.() ?? data.createdAt : null
      };
    })
  };
});

/** Administrator plan override — separate from the billing-driven plan changes that
 * functions/billing.js and functions/webhooks.js make from real payment events. Writes
 * users/{uid}.plan directly via the Admin SDK, bypassing client rules (correct here: this is
 * exactly the "comp an account" path those rules aren't meant to allow a client to do itself). */
export const adminSetUserPlan = onCall({ region: 'us-central1' }, async (request) => {
  await requireAdminSession(request);
  const { uid, plan } = request.data || {};
  if (!uid || typeof uid !== 'string') throw new HttpsError('invalid-argument', 'A user id is required.');
  if (!PLANS.includes(plan)) throw new HttpsError('invalid-argument', 'Plan must be free, pro, or max.');
  const ref = getFirestore().collection('users').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'No user with that id.');
  await ref.update({ plan, updatedAt: new Date() });
  return { ok: true };
});

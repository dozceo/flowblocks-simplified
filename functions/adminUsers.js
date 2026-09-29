import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { requireAdminSession } from './admin.js';
import { billingPlanOf, effectivePlan } from './plans.js';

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
        compPlan: data.compPlan || null,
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
  const result = await setCompPlan(getFirestore(), uid, plan, request.auth.uid);
  if (!result) throw new HttpsError('not-found', 'No user with that id.');
  return { ok: true, ...result };
});

/**
 * Pro/Max: record a comp grant (compPlan) and apply it. Free: revoke the comp — the user falls back
 * to whatever their subscription pays for, not blindly to Free. Billing events never override a
 * comp (see effectivePlan), and a comp never touches the Razorpay subscription itself.
 * Exported for the emulator test.
 */
export async function setCompPlan(db, uid, plan, adminUid) {
  const userRef = db.collection('users').doc(uid);
  const subRef = db.collection('subscriptions').doc(uid);
  return db.runTransaction(async (tx) => {
    const [userSnap, subSnap] = await Promise.all([tx.get(userRef), tx.get(subRef)]);
    if (!userSnap.exists) return null;
    const billing = billingPlanOf(subSnap.exists ? subSnap.data() : null);
    const comp = plan === 'free' ? null : plan;
    const next = effectivePlan(comp, billing);
    tx.update(userRef, comp
      ? { plan: next, compPlan: comp, compGrantedAt: Date.now(), compGrantedBy: adminUid || null, updatedAt: new Date() }
      : { plan: next, compPlan: FieldValue.delete(), compGrantedAt: FieldValue.delete(), compGrantedBy: FieldValue.delete(), updatedAt: new Date() });
    return { plan: next, compPlan: comp, billingPlan: billing };
  });
}

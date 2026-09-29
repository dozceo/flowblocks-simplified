import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { aiLimitFor } from './plans.js';
import { burstCheck } from './aiRequest.js';

function currentCalendarMonthUTC(now) {
  const d = new Date(now);
  return {
    periodStart: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1),
    periodEnd: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  };
}

/** Atomically reserves one AI request against the caller's current-period allowance. Firestore
 * transactions serialize on the target document, so two concurrent requests can never both read
 * the same "count" and both pass — this is what makes "accepted only once" hold under
 * concurrency. The slot is reserved (counted) BEFORE calling Gemini; if the call then fails,
 * releaseAiRequest() gives the slot back, so a rejected/failed request never consumes it. */
export async function reserveAiRequest(uid) {
  const db = getFirestore();
  const userRef = db.collection('users').doc(uid);
  const usageRef = db.collection('aiUsage').doc(uid);
  const subRef = db.collection('subscriptions').doc(uid);
  return db.runTransaction(async (tx) => {
    const [userSnap, usageSnap, subSnap] = await Promise.all([tx.get(userRef), tx.get(usageRef), tx.get(subRef)]);
    const plan = userSnap.data()?.plan || 'free';
    const limit = aiLimitFor(plan);
    const now = Date.now();
    const sub = subSnap.exists ? subSnap.data() : null;
    const usePlanCycle = plan !== 'free' && sub?.currentStart && sub?.currentEnd && now < sub.currentEnd;
    const { periodStart, periodEnd } = usePlanCycle
      ? { periodStart: sub.currentStart, periodEnd: sub.currentEnd }
      : currentCalendarMonthUTC(now);

    const usage = usageSnap.exists ? usageSnap.data() : null;
    const count = usage && usage.periodStart === periodStart ? usage.count : 0;

    // Burst guard first: it applies to every plan, including Max's unlimited allowance.
    const burst = burstCheck(usage, now);
    if (!burst.accepted) return { accepted: false, reason: 'burst', retryAfterMs: burst.retryAfterMs, limit, periodEnd };
    if (limit != null && count >= limit) {
      return { accepted: false, reason: 'limit', remaining: 0, limit, periodEnd };
    }
    tx.set(usageRef, { periodStart, periodEnd, count: count + 1, updatedAt: now, ...burst.fields });
    return { accepted: true, remaining: limit == null ? null : limit - (count + 1), limit, periodEnd };
  });
}

/** Gives back a reserved slot after Gemini itself rejected or failed the request, so the
 * customer's allowance is not spent on a request that never actually completed. */
export async function releaseAiRequest(uid) {
  const db = getFirestore();
  const ref = db.collection('aiUsage').doc(uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    tx.update(ref, { count: FieldValue.increment(-1), updatedAt: Date.now() });
  });
}

export const getUsage = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const db = getFirestore();
  const uid = request.auth.uid;
  const [userSnap, usageSnap] = await Promise.all([
    db.collection('users').doc(uid).get(),
    db.collection('aiUsage').doc(uid).get()
  ]);
  const plan = userSnap.data()?.plan || 'free';
  const limit = aiLimitFor(plan);
  const now = Date.now();
  const usage = usageSnap.exists ? usageSnap.data() : null;
  const { periodStart } = currentCalendarMonthUTC(now);
  const withinCurrentPeriod = usage && (usage.periodStart === periodStart || (usage.periodEnd && now < usage.periodEnd));
  const count = withinCurrentPeriod ? usage.count : 0;
  return { plan, limit, count, remaining: limit == null ? null : Math.max(0, limit - count) };
});

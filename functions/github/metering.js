import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { githubAnalysisLimitFor } from '../plans.js';

function currentCalendarMonthUTC(now) {
  const d = new Date(now);
  return {
    periodStart: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1),
    periodEnd: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  };
}

/** Same atomic reserve-before-work / release-on-failure transaction shape as
 * functions/metering.js's reserveAiRequest — one analysis = one reserved slot, given back only if
 * the analysis itself never completed. */
export async function reserveGithubAnalysis(uid) {
  const db = getFirestore();
  const userRef = db.collection('users').doc(uid);
  const usageRef = db.collection('githubAnalysisUsage').doc(uid);
  return db.runTransaction(async (tx) => {
    const [userSnap, usageSnap] = await Promise.all([tx.get(userRef), tx.get(usageRef)]);
    const plan = userSnap.data()?.plan || 'free';
    const limit = githubAnalysisLimitFor(plan);
    const now = Date.now();
    const { periodStart, periodEnd } = currentCalendarMonthUTC(now);
    const usage = usageSnap.exists ? usageSnap.data() : null;
    const count = usage && usage.periodStart === periodStart ? usage.count : 0;
    if (limit != null && count >= limit) return { accepted: false, remaining: 0, limit, periodEnd };
    tx.set(usageRef, { periodStart, periodEnd, count: count + 1, updatedAt: now });
    return { accepted: true, remaining: limit == null ? null : limit - (count + 1), limit, periodEnd };
  });
}

export async function releaseGithubAnalysis(uid) {
  const db = getFirestore();
  const ref = db.collection('githubAnalysisUsage').doc(uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    tx.update(ref, { count: FieldValue.increment(-1), updatedAt: Date.now() });
  });
}

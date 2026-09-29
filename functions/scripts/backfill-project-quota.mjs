/**
 * One-time backfill of projectQuota/{uid}.count from each owner's real project count.
 *
 * Accounts that had projects before the project-cap counter existed have no quota doc; the
 * client seeds it on their next create, but a modified client could seed it low. Running this
 * once after deploying the new rules closes that gap. Only ever raises a counter (never lowers
 * one), so it is safe to re-run and cannot unlock anything.
 *
 *   cd functions
 *   node scripts/backfill-project-quota.mjs            # dry run: prints what would change
 *   node scripts/backfill-project-quota.mjs --write    # apply
 *
 * Uses Application Default Credentials (`gcloud auth application-default login`) against the
 * project in GCLOUD_PROJECT / GOOGLE_CLOUD_PROJECT, or FIRESTORE_EMULATOR_HOST when set.
 */
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const write = process.argv.includes('--write');
initializeApp();
const db = getFirestore();

const counts = new Map();
const lastId = new Map();
for (const snap of (await db.collection('projects').select('ownerUid').get()).docs) {
  const uid = snap.get('ownerUid');
  if (typeof uid !== 'string') continue;
  counts.set(uid, (counts.get(uid) || 0) + 1);
  lastId.set(uid, snap.id);
}

let changed = 0;
for (const [uid, count] of counts) {
  const ref = db.collection('projectQuota').doc(uid);
  const current = (await ref.get()).get('count') ?? 0;
  if (current >= count) continue;
  changed++;
  console.log(`${uid}: ${current} -> ${count}`);
  if (write) await ref.set({ count, lastProjectId: lastId.get(uid), updatedAt: FieldValue.serverTimestamp() });
}
console.log(`${counts.size} owners, ${changed} counter${changed === 1 ? '' : 's'} ${write ? 'raised' : 'would be raised (dry run; pass --write)'}.`);

/* Exercises functions/projectIntegrity.js triggers in the Functions + Firestore emulators.
 *
 *   npm run test:triggers   (from the repo root)
 *
 * Not part of `npm test`: the Functions emulator loads every function (and its secrets), which is
 * slower and needs `npm ci --prefix functions`. Writes go through the Admin SDK, so rules don't
 * apply — this checks trigger behavior only. */
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
initializeApp({ projectId: 'demo-flowblocks' });
const db = getFirestore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, label, timeout = 20000) {
  const t0 = Date.now();
  for (;;) { if (await check()) return; if (Date.now() - t0 > timeout) throw new Error(`timed out: ${label}`); await sleep(250); }
}

const state = (nodes, versions = []) => JSON.stringify({ graph: { nodes: Array.from({ length: nodes }, (_, i) => ({ id: `n${i}` })), edges: [] }, versions });
await db.collection('users').doc('u1').set({ plan: 'free' });
const project = db.collection('projects').doc('p1');

// 1. Under-reported counts get flagged; a corrected write clears the flag.
await project.set({ ownerUid: 'u1', serializedState: state(150, [{ id: 'keep', snapshotStored: true }]), nodeCount: 5, nodeEdgeCount: 5, versionCount: 1, revision: 0 });
await until(async () => (await db.collection('integrityFlags').doc('p1').get()).exists, 'integrity flag');
const flag = (await db.collection('integrityFlags').doc('p1').get()).data();
assert.equal(flag.reason, 'counts-mismatch');
assert.equal(flag.actual.nodeCount, 150);
console.log('ok  flagged under-reported counts');
await project.set({ ownerUid: 'u1', serializedState: state(50, [{ id: 'keep', snapshotStored: true }]), nodeCount: 50, nodeEdgeCount: 50, versionCount: 1, revision: 1 });
await until(async () => !(await db.collection('integrityFlags').doc('p1').get()).exists, 'flag cleared');
console.log('ok  flag cleared once consistent');

// 2. Referenced snapshot docs stay; unreferenced ones are garbage-collected.
await project.collection('versions').doc('keep').set({ ownerUid: 'u1', snapshot: '{}' });
await project.collection('versions').doc('junk').set({ ownerUid: 'u1', snapshot: '{}' });
await until(async () => !(await project.collection('versions').doc('junk').get()).exists, 'junk snapshot deleted');
await sleep(1500);
assert.ok((await project.collection('versions').doc('keep').get()).exists, 'referenced snapshot kept');
console.log('ok  unreferenced snapshot deleted, referenced kept');

// 3. Deleting the project removes its snapshot documents.
await project.delete();
await until(async () => (await project.collection('versions').get()).empty, 'snapshots removed with project');
console.log('ok  project delete cleans up snapshots');
console.log('all trigger checks passed');
process.exit(0);

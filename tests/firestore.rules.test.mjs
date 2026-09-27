import test, { before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-flowblocks',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') }
  });
  await env.clearFirestore();
});
after(async () => { if (env) await env.cleanup(); });

test('owner bootstrap and project revision rules', async () => {
  const alice = env.authenticatedContext('alice').firestore();
  const bob = env.authenticatedContext('bob').firestore();
  const workspaceId = 'personal_alice';
  const batch = writeBatch(alice);
  batch.set(doc(alice, 'users', 'alice'), {
    uid: 'alice', email: 'alice@example.test', displayName: '', personalWorkspaceId: workspaceId,
    plan: 'free', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  batch.set(doc(alice, 'workspaces', workspaceId), {
    ownerUid: 'alice', name: 'Personal workspace', kind: 'personal',
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  batch.set(doc(alice, 'workspaces', workspaceId, 'members', 'alice'), {
    uid: 'alice', role: 'owner', createdAt: serverTimestamp()
  });
  await assertSucceeds(batch.commit());

  const projectRef = doc(alice, 'projects', 'test-project');
  const state = JSON.stringify({ graph: { nodes: [], edges: [] } });
  await assertSucceeds(setDoc(projectRef, {
    ownerUid: 'alice', workspaceId, name: 'Test', serializedState: state,
    revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: Date.now()
  }));
  await assertSucceeds(getDoc(projectRef));
  await assertSucceeds(getDocs(query(collection(alice, 'projects'), where('workspaceId', '==', workspaceId))));
  await assertFails(getDoc(doc(bob, 'projects', 'test-project')));
  await assertFails(getDocs(query(collection(bob, 'projects'), where('workspaceId', '==', workspaceId))));
  await assertFails(setDoc(doc(bob, 'projects', 'stolen'), {
    ownerUid: 'bob', workspaceId, name: 'Stolen', serializedState: state,
    revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: Date.now()
  }));
  await assertSucceeds(updateDoc(projectRef, { revision: 1, updatedAt: serverTimestamp(), updatedAtMs: Date.now() }));
  await assertFails(updateDoc(projectRef, { revision: 1, updatedAt: serverTimestamp(), updatedAtMs: Date.now() }));
  await assertFails(updateDoc(doc(bob, 'users', 'alice'), { plan: 'max', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(alice, 'users', 'alice'), { plan: 'max', updatedAt: serverTimestamp() }));
});

test('adminAuth and adminSessions are closed to every client, including the admin', async () => {
  const admin = env.authenticatedContext('admin-uid', { email: 'dozschizo@gmail.com', email_verified: true }).firestore();
  const stranger = env.authenticatedContext('stranger-uid', { email: 'someone@example.test', email_verified: true }).firestore();

  // adminAuth (the TOTP secret) is never readable or writable from any client — only the
  // Admin SDK inside functions/admin.js touches it.
  await assertFails(getDoc(doc(admin, 'adminAuth', 'admin-uid')));
  await assertFails(setDoc(doc(admin, 'adminAuth', 'admin-uid'), { secret: 'x' }));
  await assertFails(getDoc(doc(stranger, 'adminAuth', 'stranger-uid')));

  // adminSessions can be read by its own owner (so the client can check its expiry) but
  // never written by any client — only adminTotpVerify/adminLock write it.
  await assertSucceeds(getDoc(doc(admin, 'adminSessions', 'admin-uid')));
  await assertFails(setDoc(doc(admin, 'adminSessions', 'admin-uid'), { verifiedAt: Date.now(), expiresAt: Date.now() + 1000 }));
  await assertFails(getDoc(doc(stranger, 'adminSessions', 'admin-uid')));
});

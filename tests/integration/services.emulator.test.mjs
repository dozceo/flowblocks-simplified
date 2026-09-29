/* Drives the real src/services/{project,workspace}Service.js (loaded through Vite SSR, so import.meta.env
 * works) against the Auth + Firestore emulators with the real firestore.rules. Proves the
 * client's create/duplicate/delete transactions satisfy the project-cap rules end to end.
 *
 *   npm run test:integration   (starts the emulators itself; needs Java for the Firestore one)
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PROJECT = 'demo-flowblocks';
Object.assign(process.env, {
  VITE_USE_FIREBASE_EMULATORS: 'true', VITE_FIREBASE_PROJECT_ID: PROJECT, VITE_FIREBASE_API_KEY: 'demo-key',
  VITE_FIREBASE_AUTH_DOMAIN: `${PROJECT}.firebaseapp.com`, VITE_FIREBASE_APP_ID: '1:1:web:1', VITE_FIREBASE_MEASUREMENT_ID: ''
});
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';

let server, env, auth, svc, workspace, signInAnonymously, signOut;

before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync(path.join(root, 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  server = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false } });
  ({ auth } = await server.ssrLoadModule('/src/firebase/config.js'));
  svc = await server.ssrLoadModule('/src/services/projectService.js');
  workspace = await server.ssrLoadModule('/src/services/workspaceService.js');
  ({ signInAnonymously, signOut } = await server.ssrLoadModule('firebase/auth'));
});
after(async () => { await auth?.app && signOut?.(auth).catch(() => {}); await server?.close(); await env?.cleanup(); });

async function freshUser(plan = 'free') {
  await signOut(auth).catch(() => {});
  const { user } = await signInAnonymously(auth);
  const profile = await workspace.ensurePersonalWorkspace(user);
  if (plan !== 'free') await env.withSecurityRulesDisabled((a) => a.firestore().collection('users').doc(user.uid).set({ plan }, { merge: true }));
  return { uid: user.uid, ws: profile.personalWorkspaceId };
}
const isLimit = (err) => err?.name === 'ProjectLimitError';

test('Free: create, duplicate and import share one server-enforced cap of 3', async () => {
  const { uid, ws } = await freshUser();
  const a = await svc.createProject(uid, ws, 'A');
  assert.equal(a.pending, false, 'created in the cloud, not left pending');
  await svc.duplicateProject(a, uid, ws);
  const imported = await svc.createProject(uid, ws, 'Imported', { name: 'Imported', graph: { project: {}, nodes: [], edges: [] }, versions: [] });
  await assert.rejects(svc.createProject(uid, ws, 'Fourth'), isLimit);
  await assert.rejects(svc.duplicateProject(a, uid, ws), isLimit);
  // Deleting frees the slot through the paired decrement.
  const del = await svc.deleteProject(imported);
  assert.equal(del.status, 'deleted');
  await svc.createProject(uid, ws, 'Replacement');
  await assert.rejects(svc.createProject(uid, ws, 'Over again'), isLimit);
});

test('pre-counter accounts are seeded from their real project count', async () => {
  const { uid, ws } = await freshUser();
  await env.withSecurityRulesDisabled(async (a) => {
    for (const id of ['old1', 'old2', 'old3']) await a.firestore().collection('projects').doc(`${uid}_${id}`).set({
      ownerUid: uid, workspaceId: ws, name: id, serializedState: '{}', revision: 0, createdAt: new Date(), updatedAt: new Date(), updatedAtMs: Date.now(), nodeCount: 0, nodeEdgeCount: 0, versionCount: 0
    });
  });
  await assert.rejects(svc.createProject(uid, ws, 'Fourth'), isLimit);
});

test('Pro is uncapped', async () => {
  const { uid, ws } = await freshUser('pro');
  for (let i = 0; i < 5; i++) await svc.createProject(uid, ws, `P${i}`);
  const list = await svc.listProjects(uid, ws);
  assert.equal(list.length, 5);
});

test('watchProfile: a server-side plan change reaches an open session without reload', async () => {
  const { uid } = await freshUser();
  const seen = [];
  let resolvePro;
  const gotPro = new Promise((r) => { resolvePro = r; });
  const stop = workspace.watchProfile(uid, (p) => { seen.push(p.plan); if (p.plan === 'pro') resolvePro(); });
  // Webhook-style write through the Admin SDK (rules bypassed), exactly like functions/webhooks.js.
  await env.withSecurityRulesDisabled((a) => a.firestore().collection('users').doc(uid).set({ plan: 'pro', planStatus: 'active' }, { merge: true }));
  await Promise.race([gotPro, new Promise((_, rej) => setTimeout(() => rej(new Error(`no live update; saw ${seen}`)), 8000))]);
  stop();
  assert.equal(seen[0], 'free');
  assert.equal(seen.at(-1), 'pro');
});

test('conflict: a stale device is refused and flagged; "keep this device" rebases onto the cloud revision', async () => {
  const { uid, ws } = await freshUser('pro');
  const created = await svc.createProject(uid, ws, 'Shared');
  const base = JSON.parse(created.serializedState);
  const withName = (name) => ({ ...base, name, graph: { ...base.graph, project: { ...base.graph.project, name } } });
  // Device B saves first (revision 0 -> 1).
  const b = await svc.saveProjectRecord(created, withName('B edit'));
  assert.equal(b.status, 'saved');
  assert.equal(b.project.revision, 1);
  // Device A still thinks it's on revision 0: refused, never overwrites B.
  const a = await svc.saveProjectRecord(created, withName('A edit'));
  assert.equal(a.status, 'conflict');
  const cloud = await svc.getCloudProject(created.id, uid);
  assert.equal(cloud.revision, 1);
  assert.equal(JSON.parse(cloud.serializedState).name, 'B edit');
  // Reopening on device A surfaces the conflict instead of silently picking a side.
  assert.equal((await svc.getProject(created.id, uid)).conflict, true);
  // Keep this device: rebase onto the cloud revision the user reviewed.
  const kept = await svc.saveProjectRecord({ ...a.project, revision: cloud.revision }, withName('A edit'));
  assert.equal(kept.status, 'saved');
  assert.equal(kept.project.revision, 2);
  assert.equal(JSON.parse((await svc.getCloudProject(created.id, uid)).serializedState).name, 'A edit');
  // A project deleted in the cloud reads as null (the sheet offers "save as new").
  await env.withSecurityRulesDisabled((adm) => adm.firestore().collection('projects').doc(created.id).delete());
  assert.equal(await svc.getCloudProject(created.id, uid), null);
});

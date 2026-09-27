import { collection, doc, getDocFromServer, getDocs, query, runTransaction, serverTimestamp, where } from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { cacheAll, cacheDelete, cacheGet, cachePut } from './localProjectCache.js';
import { createProjectRecord, projectCounts, renameProjectRecord } from './projectState.js';

const MAX_SERIALIZED_BYTES = 850_000;

export class ProjectConflictError extends Error {
  constructor() { super('A newer cloud version exists. Your edits are still saved locally. Reload or export your local copy before resolving this conflict.'); this.name = 'ProjectConflictError'; }
}

function serialize(record) {
  const clean = structuredClone(record);
  delete clean._skipVersionBlobs;
  const serializedState = JSON.stringify(clean);
  if (new TextEncoder().encode(serializedState).length > MAX_SERIALIZED_BYTES) {
    throw new Error('This project exceeds the current cloud document size. Your local copy remains available; export JSON before making more changes.');
  }
  return serializedState;
}

function normalize(id, data) {
  return { id, ...data, revision: data.revision || 0, pending: false, pendingCreate: false, pendingDelete: false, updatedAtMs: data.updatedAtMs || data.updatedAt?.toMillis?.() || Date.now() };
}

function isNetworkError(error) {
  return ['unavailable', 'deadline-exceeded', 'failed-precondition'].includes(error?.code);
}

export async function listProjects(uid, workspaceId) {
  const local = (await cacheAll(uid)).filter((p) => p.workspaceId === workspaceId);
  let remote = [];
  let online = true;
  try {
    const snapshots = await getDocs(query(collection(db, 'projects'), where('workspaceId', '==', workspaceId)));
    remote = snapshots.docs.map((snapshot) => normalize(snapshot.id, snapshot.data()));
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    online = false;
    if (!local.length) throw error;
  }
  const byId = new Map(remote.map((p) => [p.id, p]));
  for (const project of local) {
    if (!online || project.pending || project.pendingCreate || project.pendingDelete) byId.set(project.id, project);
  }
  return [...byId.values()].filter((p) => !p.pendingDelete).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export async function getProject(id, uid) {
  const cached = await cacheGet(id);
  if (cached && cached.ownerUid !== uid) throw new Error('Project access denied.');
  let remote = null;
  let online = true;
  try {
    const snapshot = await getDocFromServer(doc(db, 'projects', id));
    if (snapshot.exists()) {
      remote = normalize(snapshot.id, snapshot.data());
      if (remote.ownerUid !== uid) throw new Error('Project access denied.');
    }
  } catch (error) { if (!cached || !isNetworkError(error)) throw error; online = false; }
  if (cached?.pending || cached?.pendingCreate) {
    if (remote && remote.revision !== cached.revision) return { ...cached, conflict: true };
    return cached;
  }
  if (remote) { await cachePut(remote); return remote; }
  if (cached && !online) return cached;
  throw new Error('Project not found.');
}

export async function createProject(uid, workspaceId, name = 'Untitled system', sourceRecord = null) {
  name = String(name).trim().slice(0, 160) || 'Untitled system';
  const ref = doc(collection(db, 'projects'));
  const record = sourceRecord ? structuredClone(sourceRecord) : createProjectRecord(ref.id, name);
  record.id = ref.id; record.name = name; record.graph.project.id = ref.id; record.graph.project.name = name;
  record.graph.project.createdAt = Date.now(); record.graph.project.updatedAt = Date.now();
  record.updatedAt = record.graph.project.updatedAt;
  for (const version of record.versions || []) if (version.snapshot?.project) version.snapshot.project.id = ref.id;
  const serializedState = serialize(record);
  const now = Date.now();
  const local = { id: ref.id, ownerUid: uid, workspaceId, name, serializedState, revision: 0, updatedAtMs: now, pending: true, pendingCreate: true };
  await cachePut(local);
  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists()) throw new ProjectConflictError();
      tx.set(ref, { ownerUid: uid, workspaceId, name, serializedState, revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: now, ...projectCounts(record) });
    });
    const saved = { ...local, pending: false, pendingCreate: false };
    await cachePut(saved);
    return saved;
  } catch (error) {
    if (!isNetworkError(error)) { await cacheDelete(ref.id); throw error; }
    return local;
  }
}

export async function saveProjectRecord(project, record) {
  const serializedState = serialize(record);
  const name = record.graph?.project?.name || record.name || project.name;
  const now = Date.now();
  const pending = { ...project, name, serializedState, updatedAtMs: now, pending: true };
  await cachePut(pending);
  if (pending.pendingCreate) return syncPendingProject(pending);
  const ref = doc(db, 'projects', project.id);
  try {
    const nextRevision = await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists() || snapshot.data().ownerUid !== project.ownerUid) throw new ProjectConflictError();
      if (snapshot.data().revision !== project.revision) {
        if (snapshot.data().serializedState === serializedState) return snapshot.data().revision;
        throw new ProjectConflictError();
      }
      tx.update(ref, { name, serializedState, revision: project.revision + 1, updatedAt: serverTimestamp(), updatedAtMs: now, ...projectCounts(record) });
      return project.revision + 1;
    });
    const saved = { ...pending, revision: nextRevision, pending: false, pendingCreate: false };
    await cachePut(saved);
    return { project: saved, status: 'saved' };
  } catch (error) {
    if (error instanceof ProjectConflictError) return { project: pending, status: 'conflict', error };
    if (!isNetworkError(error)) return { project: pending, status: 'error', error };
    return { project: pending, status: 'local', error };
  }
}

export async function syncPendingProject(project) {
  if (project.pendingDelete) return deleteProject(project);
  if (!project.pending) return { project, status: 'saved' };
  if (!project.pendingCreate) return saveProjectRecord(project, JSON.parse(project.serializedState));
  const ref = doc(db, 'projects', project.id);
  try {
    await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (snapshot.exists()) throw new ProjectConflictError();
      tx.set(ref, { ownerUid: project.ownerUid, workspaceId: project.workspaceId, name: project.name,
        serializedState: project.serializedState, revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: project.updatedAtMs,
        ...projectCounts(JSON.parse(project.serializedState)) });
    });
    const saved = { ...project, pending: false, pendingCreate: false };
    await cachePut(saved);
    return { project: saved, status: 'saved' };
  } catch (error) {
    return { project, status: error instanceof ProjectConflictError ? 'conflict' : isNetworkError(error) ? 'local' : 'error', error };
  }
}

export async function renameProject(project, name) {
  const record = renameProjectRecord(JSON.parse(project.serializedState), String(name).trim().slice(0, 160));
  return saveProjectRecord(project, record);
}

export async function duplicateProject(project, uid, workspaceId) {
  const source = JSON.parse(project.serializedState);
  return createProject(uid, workspaceId, `${project.name} copy`, source);
}

export async function deleteProject(project) {
  const pending = { ...project, pendingDelete: true };
  await cachePut(pending);
  try {
    await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(doc(db, 'projects', project.id));
      if (!snapshot.exists()) return;
      if (snapshot.data().revision !== project.revision) throw new ProjectConflictError();
      tx.delete(doc(db, 'projects', project.id));
    });
    await cacheDelete(project.id);
    return { status: 'deleted' };
  } catch (error) {
    return { status: error instanceof ProjectConflictError ? 'conflict' : isNetworkError(error) ? 'local' : 'error', error };
  }
}

export async function syncPendingProjects(uid) {
  const pending = (await cacheAll(uid)).filter((p) => p.pending || p.pendingCreate || p.pendingDelete);
  return Promise.all(pending.map(syncPendingProject));
}

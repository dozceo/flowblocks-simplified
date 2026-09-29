/* Scriptable stand-in for src/services/projectService.js in the page harness (aliased by
 * tests/e2e/page.e2e.test.mjs only). State lives on window.__svc so tests can drive it:
 *   __svc.projects       Map id → project wrapper (the "cloud")
 *   __svc.saves          every saveProjectRecord call: { revision, name, nodes, versions }
 *   __svc.conflictNext   make the next save report a conflict */
const S = (window.__svc = window.__svc || { projects: new Map(), saves: [], conflictNext: false, created: [] });

export class ProjectConflictError extends Error {}
export class ProjectLimitError extends Error {}

const copy = (x) => (x == null ? x : structuredClone(x));

export async function getProject(id) {
  const p = S.projects.get(id);
  if (!p) throw new Error('Project not found.');
  return copy(p.openAs || p);
}
export async function getCloudProject(id) { return copy(S.projects.get(id) || null); }
export async function saveProjectRecord(project, record) {
  S.saves.push({ revision: project.revision, name: record.graph.project.name, nodes: record.graph.nodes.length, versions: record.versions.length });
  const cloud = S.projects.get(project.id);
  if (S.conflictNext || !cloud || cloud.revision !== project.revision) {
    S.conflictNext = false;
    return { status: 'conflict', project: { ...project, pending: true }, error: new ProjectConflictError('conflict') };
  }
  const saved = { ...cloud, serializedState: JSON.stringify(record), revision: cloud.revision + 1, pending: false };
  delete saved.openAs;
  S.projects.set(project.id, saved);
  return { status: 'saved', project: copy(saved) };
}
export async function createProject(uid, workspaceId, name, record) {
  const id = `new_${S.created.length + 1}`;
  const p = { id, ownerUid: uid, workspaceId, name, revision: 0, serializedState: JSON.stringify({ ...record, id, name }) };
  S.projects.set(id, p); S.created.push(id);
  return copy(p);
}

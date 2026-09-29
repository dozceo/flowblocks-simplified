/* Project record migration — loads every valid legacy record without losing fields.
 * Steps: detect schema → normalize → repair safe omissions → validate → return.
 * Unknown fields (repoSources, metadata.github, future keys) always pass through untouched. */
import { validateGraph } from '../graph/validation.js';

/** Record-level schema. 1 = everything written by the legacy editor (no schemaVersion field). */
export const PROJECT_SCHEMA_VERSION = 2;
const GRAPH_DEFAULT_METADATA = () => ({ classDefs: {}, unsupported: [], schema: 2 });

/**
 * @param {object} input  a project record ({ id, name, graph, versions, … }) or a bare GraphIR
 * @returns {{ record: object, repairs: string[], issues: import('../graph/validation.js').GraphIssue[], fromSchema: number }}
 */
export function migrateProjectRecord(input) {
  if (!input || typeof input !== 'object') throw new Error('Project data is not an object.');
  const repairs = [];
  const record = structuredClone(input);
  const fromSchema = Number.isInteger(record.schemaVersion) ? record.schemaVersion : 1;
  if (fromSchema > PROJECT_SCHEMA_VERSION) throw new Error(`This project was saved by a newer FlowBlocks (schema ${fromSchema}). Update to open it.`);

  // A bare GraphIR (JSON export) is wrapped into a record, as the legacy importer did.
  if (!record.graph && Array.isArray(record.nodes) && Array.isArray(record.edges)) {
    const graph = record;
    const wrapped = { id: graph.project?.id || null, name: graph.project?.name || 'Imported system', updatedAt: graph.project?.updatedAt || 0, graph, versions: [], headVersionId: null, viewports: {} };
    repairs.push('wrapped bare GraphIR in a project record');
    return finish(wrapped, repairs, fromSchema);
  }
  if (!record.graph || typeof record.graph !== 'object') throw new Error('This file is not a FlowBlocks project.');
  return finish(record, repairs, fromSchema);
}

function finish(record, repairs, fromSchema) {
  hardenGraph(record.graph, repairs, 'graph');
  const g = record.graph;
  if (!g.project || typeof g.project !== 'object') { g.project = { id: record.id || null, name: record.name || 'Untitled system', createdAt: record.updatedAt || 0, updatedAt: record.updatedAt || 0 }; repairs.push('graph.project was missing'); }
  if (!record.id && g.project.id) { record.id = g.project.id; repairs.push('record.id taken from graph.project.id'); }
  if (typeof record.name !== 'string') { record.name = g.project.name || 'Untitled system'; repairs.push('record.name was missing'); }

  if (!Array.isArray(record.versions)) {
    // IndexedDB-slimmed records carry versionMeta only; the legacy loader rebuilt versions from it.
    if (Array.isArray(record.versionMeta)) { record.versions = record.versionMeta.map((v) => ({ ...v })); repairs.push('versions rebuilt from versionMeta (snapshots unavailable)'); }
    else { record.versions = []; if ('versions' in record) repairs.push('versions was not an array'); }
  }
  record.versions.forEach((v, i) => { if (v && v.snapshot && typeof v.snapshot === 'object') hardenGraph(v.snapshot, repairs, `versions[${i}].snapshot`); });
  if (record.headVersionId === undefined) record.headVersionId = null;
  if (!record.viewports || typeof record.viewports !== 'object') record.viewports = {};
  if (!Array.isArray(record.memoryVersions)) record.memoryVersions = [];
  delete record._skipVersionBlobs;
  record.schemaVersion = PROJECT_SCHEMA_VERSION;
  return { record, repairs, issues: validateGraph(g), fromSchema };
}

/** Exactly the hardening Home.open / Home.openExternal applied in the legacy editor. */
function hardenGraph(g, repairs, where) {
  for (const k of ['nodes', 'edges', 'groups', 'modules', 'notes']) if (!Array.isArray(g[k])) { g[k] = []; repairs.push(`${where}.${k} was missing`); }
  if (!g.board) { g.board = { direction: 'LR' }; repairs.push(`${where}.board was missing`); }
  const before = g.metadata;
  g.metadata = Object.assign(GRAPH_DEFAULT_METADATA(), g.metadata || {});
  if (!before) repairs.push(`${where}.metadata was missing`);
}

/** Firestore/local cache `serializedState` string → migrated record. */
export function deserializeLegacyProject(serializedState) {
  let parsed;
  try { parsed = JSON.parse(serializedState); }
  catch { throw new Error('The saved project data is invalid.'); }
  return migrateProjectRecord(parsed);
}

/** Record → `serializedState`, matching projectService (transient flags stripped). */
export function serializeProject(record) {
  const clean = structuredClone(record);
  delete clean._skipVersionBlobs;
  return JSON.stringify(clean);
}

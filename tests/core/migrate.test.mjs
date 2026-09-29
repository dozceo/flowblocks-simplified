import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { migrateProjectRecord, deserializeLegacyProject, serializeProject, PROJECT_SCHEMA_VERSION } from '../../src/core/project/migrate.js';
import { validateGraph } from '../../src/core/graph/validation.js';
import { createProjectRecord } from '../../src/services/projectState.js';

const DIR = fileURLToPath(new URL('../fixtures/graphir/', import.meta.url));
const read = (f) => JSON.parse(fs.readFileSync(DIR + f, 'utf8'));

test('every fixture migrates, validates without errors and keeps its graph byte-identical', () => {
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.json') && !x.endsWith('.ops.json'))) {
    const input = read(f);
    const { record, issues } = migrateProjectRecord(input);
    assert.equal(record.schemaVersion, PROJECT_SCHEMA_VERSION, f);
    assert.deepEqual(issues.filter((i) => i.level === 'error'), [], f);
    assert.deepEqual(record.graph, input.graph || input, `${f}: graph content must be unchanged`);
  }
});

test('a record from the React shell (createProjectRecord) round-trips through serializedState', () => {
  const rec = createProjectRecord('p1', 'Shell project');
  rec.graph.nodes.push({ id: 'n1', label: 'Svc', repoSources: [{ path: 'src/a.js', url: 'https://x' }], futureField: { keep: true } });
  rec.graph.metadata.github = { owner: 'acme', repo: 'w' };
  rec._skipVersionBlobs = true;
  const { record, repairs } = deserializeLegacyProject(serializeProject(rec));
  assert.equal(record._skipVersionBlobs, undefined);
  assert.deepEqual(record.graph.nodes[0].repoSources, rec.graph.nodes[0].repoSources, 'repository provenance is preserved');
  assert.deepEqual(record.graph.nodes[0].futureField, { keep: true }, 'unknown node fields are preserved');
  assert.equal(record.graph.metadata.github.owner, 'acme');
  assert.deepEqual(repairs, []);
});

test('old/partial records are repaired the way the legacy loader did, and every repair is reported', () => {
  const { record, repairs } = migrateProjectRecord({ id: 'x', name: 'Old', graph: { project: { id: 'x', name: 'Old' }, nodes: [{ id: 'a', label: 'A', parent: null }], edges: [] }, versionMeta: [{ id: 'v1', name: 'V1.0', timestamp: 1 }] });
  assert.deepEqual(record.graph.groups, []);
  assert.deepEqual(record.graph.board, { direction: 'LR' });
  assert.deepEqual(record.graph.metadata, { classDefs: {}, unsupported: [], schema: 2 });
  assert.equal(record.versions[0].id, 'v1');
  assert.ok(repairs.some((r) => r.includes('versionMeta')));
  assert.ok(repairs.some((r) => r.includes('graph.groups')));
});

test('a bare GraphIR export is wrapped, and garbage is rejected with a human message', () => {
  const { record } = migrateProjectRecord(read('simple.json'));
  assert.equal(record.graph.project.name, record.name);
  assert.throws(() => deserializeLegacyProject('{nope'), /invalid/);
  assert.throws(() => migrateProjectRecord({ hello: 1 }), /not a FlowBlocks project/);
  assert.throws(() => migrateProjectRecord({ schemaVersion: 99, graph: {} }), /newer FlowBlocks/);
});

test('validation flags node.parent pointing at a node (must be a module id) and module cycles', () => {
  const g = { nodes: [{ id: 'a', parent: 'b' }, { id: 'b' }, { id: 'm1n', parent: 'm2' }, { id: 'm2n', parent: 'm1' }], edges: [{ id: 'e', source: 'a', target: 'zz' }], groups: [], modules: [{ id: 'm1', nodeId: 'm1n' }, { id: 'm2', nodeId: 'm2n' }], notes: [] };
  const issues = validateGraph(g);
  assert.ok(issues.some((i) => i.msg.includes('is a node id')));
  assert.ok(issues.some((i) => i.msg.includes('dangling')));
  assert.ok(issues.some((i) => i.level === 'error' && i.msg.includes('cycle')));
});

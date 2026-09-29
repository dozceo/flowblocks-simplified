import test from 'node:test';
import assert from 'node:assert/strict';
import { actualCounts, auditProject, referencedSnapshotIds } from './projectAudit.js';

const state = (nodes, edges, versions = []) => JSON.stringify({
  graph: { nodes: Array.from({ length: nodes }, (_, i) => ({ id: `n${i}` })), edges: Array.from({ length: edges }, (_, i) => ({ id: `e${i}` })) },
  versions
});
const doc = (serializedState, counts) => ({ serializedState, ...counts });

test('actualCounts counts blocks, blocks+connections and named versions only', () => {
  assert.deepEqual(actualCounts(state(3, 2, [{ id: 'a' }, { id: 'b', auto: true }])), { nodeCount: 3, nodeEdgeCount: 5, versionCount: 1 });
  assert.equal(actualCounts('{not json'), null);
});

test('an honest project is clean on every plan', () => {
  const s = state(100, 50, Array.from({ length: 7 }, (_, i) => ({ id: `v${i}` })));
  const counts = { nodeCount: 100, nodeEdgeCount: 150, versionCount: 7 };
  assert.equal(auditProject(doc(s, counts), 'free'), null);
  assert.equal(auditProject(doc(s, counts), 'pro'), null);
});

test('under-reported counts are flagged with both sides', () => {
  const f = auditProject(doc(state(150, 0), { nodeCount: 10, nodeEdgeCount: 10, versionCount: 0 }), 'free');
  assert.equal(f.reason, 'counts-mismatch');
  assert.deepEqual(f.mismatched, ['nodeCount', 'nodeEdgeCount']);
  assert.deepEqual(f.over, ['nodeCount']);
  assert.equal(f.actual.nodeCount, 150);
});

test('honest counts that exceed the current plan (e.g. after a downgrade) are flagged as over-limit', () => {
  const f = auditProject(doc(state(4000, 3000), { nodeCount: 4000, nodeEdgeCount: 7000, versionCount: 0 }), 'pro');
  assert.equal(f.reason, 'over-limit');
  assert.deepEqual(f.over, ['nodeEdgeCount']);
  assert.equal(auditProject(doc(state(4000, 3000), { nodeCount: 4000, nodeEdgeCount: 7000, versionCount: 0 }), 'max'), null);
});

test('unparseable state is flagged; a missing document is not', () => {
  assert.equal(auditProject(doc('{', {}), 'free').reason, 'unparseable');
  assert.equal(auditProject(null), null);
});

test('referencedSnapshotIds only lists stored snapshots, and is null (never delete) on bad JSON', () => {
  assert.deepEqual([...referencedSnapshotIds(state(0, 0, [{ id: 'a', snapshotStored: true }, { id: 'b' }]))], ['a']);
  assert.equal(referencedSnapshotIds('{'), null);
});

test('audits gzip-encoded (gz1:) states the same as plain JSON', async () => {
  const { gzipSync } = await import('node:zlib');
  const plain = state(120, 0, [{ id: 'k', snapshotStored: true }]);
  const encoded = `gz1:${gzipSync(plain).toString('base64')}`;
  assert.deepEqual(actualCounts(encoded), actualCounts(plain));
  assert.equal(auditProject(doc(encoded, { nodeCount: 5, nodeEdgeCount: 5, versionCount: 0 }), 'free').actual.nodeCount, 120);
  assert.deepEqual([...referencedSnapshotIds(encoded)], ['k']);
});

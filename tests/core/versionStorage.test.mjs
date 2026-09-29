/* Version snapshots stored as their own documents: split for the cloud, hydrate on load,
 * migrate legacy inline snapshots, never orphan or lose a stored one. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { hydrateVersionSnapshots, needsHydration, planVersionStorage, storedVersionIds, MAX_VERSION_SNAPSHOT_BYTES } from '../../src/services/versionStorage.js';

const graph = (label) => ({ project: { id: 'p' }, nodes: [{ id: 'a', label }], edges: [] });
const record = () => ({ id: 'p', graph: graph('now'), versions: [
  { id: 'v1', name: 'V1.0', auto: false, snapshot: graph('one') },
  { id: 'v2', name: 'Before AI', auto: true, snapshot: graph('two') }
] });

test('first save uploads every inline snapshot and strips them from the cloud record', () => {
  const plan = planVersionStorage(record());
  assert.deepEqual(plan.uploads.map((u) => u.id), ['v1', 'v2']);
  assert.deepEqual(JSON.parse(plan.uploads[0].snapshot), graph('one'));
  assert.deepEqual(plan.removed, []);
  assert.ok(plan.cloudRecord.versions.every((v) => v.snapshotStored && !('snapshot' in v)));
  assert.equal(plan.cloudRecord.graph.nodes[0].label, 'now', 'live graph untouched');
  assert.deepEqual([...storedVersionIds(JSON.stringify(plan.cloudRecord))], ['v1', 'v2']);
});

test('later saves upload only new snapshots and delete dropped ones', () => {
  const r = record();
  r.versions = [r.versions[1], { id: 'v3', name: 'V1.1', snapshot: graph('three') }]; // v1 pruned, v3 new
  const plan = planVersionStorage(r, new Set(['v1', 'v2']));
  assert.deepEqual(plan.uploads.map((u) => u.id), ['v3']);
  assert.deepEqual(plan.removed, ['v1']);
});

test('metadata-only versions (e.g. a rename from the dashboard list) keep their stored snapshot', () => {
  const stripped = planVersionStorage(record()).cloudRecord; // what listProjects hands back
  const plan = planVersionStorage(stripped, new Set(['v1', 'v2']));
  assert.deepEqual(plan.uploads, []);
  assert.deepEqual(plan.removed, []);
  assert.ok(plan.cloudRecord.versions.every((v) => v.snapshotStored));
});

test('a stale snapshotStored flag without a document is dropped (e.g. duplicating into a new project)', () => {
  const stripped = planVersionStorage(record()).cloudRecord;
  const plan = planVersionStorage(stripped, new Set());
  assert.ok(plan.cloudRecord.versions.every((v) => !v.snapshotStored));
});

test('hydrate restores exactly the original record; missing documents degrade to metadata only', () => {
  const original = record();
  const plan = planVersionStorage(original);
  assert.ok(needsHydration(plan.cloudRecord));
  const docs = new Map(plan.uploads.map((u) => [u.id, u.snapshot]));
  const back = hydrateVersionSnapshots(plan.cloudRecord, docs);
  assert.deepEqual(back.versions.map(({ snapshotStored, ...v }) => v), original.versions);
  assert.ok(!needsHydration(back));
  const partial = hydrateVersionSnapshots(plan.cloudRecord, new Map([['v1', docs.get('v1')]]));
  assert.ok(partial.versions[0].snapshot && !partial.versions[1].snapshot);
  const legacy = record();
  assert.equal(hydrateVersionSnapshots(legacy, new Map()), legacy, 'inline legacy records pass through untouched');
});

test('uploads carry the version name so size errors (checked after encoding) can name it', () => {
  const plan = planVersionStorage(record());
  assert.deepEqual(plan.uploads.map((u) => u.name), ['V1.0', 'Before AI']);
  assert.ok(MAX_VERSION_SNAPSHOT_BYTES > 0);
});

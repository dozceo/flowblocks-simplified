/* Cloud-conflict resolution building blocks: the review summary and recovery snapshots that keep
 * the losing side of a conflict instead of discarding it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorStore } from '../../src/features/editor/state/createEditorStore.js';
import { createGraphActions } from '../../src/features/editor/state/graphActions.js';
import { createProjectRecord } from '../../src/services/projectState.js';
import { describeConflict, recoveryName } from '../../src/services/conflict.js';

function editor() {
  const store = createEditorStore({ limits: { versionLimit: 1 } });
  store.load(createProjectRecord('p1', 'Conflict'));
  return { store, actions: createGraphActions(store, { notify() {}, track() {} }) };
}

test('describeConflict summarizes how this device differs from the cloud', () => {
  const { store, actions } = editor();
  actions.createNode({ x: 0, y: 0, label: 'Shared' });
  const cloud = structuredClone(store.record());
  actions.createNode({ x: 200, y: 0, label: 'Local only' });
  const d = describeConflict(cloud, store.record());
  assert.deepEqual(d.cloud, { blocks: 1, connections: 0 });
  assert.deepEqual(d.local, { blocks: 2, connections: 0 });
  assert.match(d.summary, /Local only/);
  assert.equal(d.identical, false);
  assert.equal(describeConflict(cloud, cloud).identical, true);
  assert.equal(describeConflict(null, cloud).identical, false);
});

test('addRecoverySnapshot keeps the other side as an auto version, leaves graph + undo alone, and bypasses the named-version cap', () => {
  const { store, actions } = editor();
  actions.createNode({ x: 0, y: 0, label: 'A' });
  store.saveVersion('V1.0'); // uses the only named slot (versionLimit: 1)
  const other = structuredClone(store.getState().graph);
  other.nodes[0].label = 'Cloud A';
  const before = store.getState();
  const v = store.addRecoverySnapshot(other, recoveryName('cloud', 0));
  const after = store.getState();
  assert.ok(v.auto);
  assert.equal(after.versions.length, before.versions.length + 1);
  assert.equal(after.versions.at(-1).snapshot.nodes[0].label, 'Cloud A');
  assert.equal(after.graph, before.graph, 'live graph untouched');
  assert.equal(after.canUndo, before.canUndo);
  assert.equal(after.headVersionId, before.headVersionId, 'recovery snapshots never move the head');
  assert.equal(after.dirty, true, 'marked dirty so autosave persists it');
  assert.ok(store.record().versions.some((x) => x.id === v.id), 'included in the persisted record');
});

test('mergeVersions adds the other side\'s versions once, in time order, demoting named overflow to auto', () => {
  const { store, actions } = editor(); // versionLimit: 1
  actions.createNode({ x: 0, y: 0, label: 'A' });
  const mine = store.saveVersion('Mine');
  const g = store.getState().graph;
  const theirs = [
    { id: 'c1', name: 'Theirs named', auto: false, timestamp: mine.timestamp - 10, snapshot: g },
    { id: 'c2', name: 'Theirs auto', auto: true, timestamp: mine.timestamp + 10, snapshot: g },
    { id: mine.id, name: 'Duplicate id', auto: false, timestamp: 0, snapshot: g },
    { id: 'c3', name: 'No snapshot', auto: false, timestamp: 1 }
  ];
  assert.equal(store.mergeVersions(theirs), 2);
  const vs = store.getState().versions;
  assert.deepEqual(vs.map((v) => v.id), ['c1', mine.id, 'c2']);
  assert.equal(vs[0].auto, true, 'named version past the cap arrives as auto (keeps the project saveable)');
  assert.equal(vs[0].name, 'Theirs named');
  assert.equal(store.mergeVersions(theirs), 0, 'idempotent');
});

/* The autosave state machine (src/features/editor/persistence/autosave.js) against the real editor
 * store, with a manual clock and a scripted save() — debounce, coalescing, in-flight edits,
 * conflicts, offline retry and unmount. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorStore } from '../../src/features/editor/state/createEditorStore.js';
import { createGraphActions } from '../../src/features/editor/state/graphActions.js';
import { createProjectRecord } from '../../src/services/projectState.js';
import { createAutosave } from '../../src/features/editor/persistence/autosave.js';

function clock() {
  let now = 0, seq = 0;
  const q = new Map();
  return {
    setTimeout(fn, ms) { const id = ++seq; q.set(id, { fn, at: now + ms }); return id; },
    clearTimeout(id) { q.delete(id); },
    async advance(ms) {
      const end = now + ms;
      await settle(); // let already-resolved work schedule its timers first
      for (;;) {
        const due = [...q.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        q.delete(due[0]); now = due[1].at; due[1].fn();
        await settle();
      }
      now = end; await settle();
    }
  };
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

function setup({ results = [], project: over = {} } = {}) {
  const store = createEditorStore({});
  const record = createProjectRecord('p1', 'Autosave');
  store.load(record);
  const actions = createGraphActions(store, { notify() {}, track() {} });
  const timers = clock();
  const saves = [], cached = [], statuses = [], conflicts = [];
  let gate = null;
  const save = async (project, rec) => {
    saves.push({ revision: project.revision, nodes: rec.graph.nodes.length, versions: rec.versions.length });
    if (gate) await gate.promise;
    const r = results.shift() || { status: 'saved' };
    return { ...r, project: { ...project, revision: r.status === 'saved' ? project.revision + 1 : project.revision, serializedState: JSON.stringify(rec) } };
  };
  const autosave = createAutosave({
    store, save, timers,
    cache: async (p) => { cached.push(p); },
    onStatus: (s) => statuses.push(s),
    onConflict: (k) => conflicts.push(k)
  });
  const project = { id: 'p1', revision: 0, serializedState: JSON.stringify(store.record()), ...over };
  const hold = () => { let release; gate = { promise: new Promise((r) => { release = r; }) }; return () => { gate = null; release(); }; };
  return { store, actions, timers, saves, cached, statuses, conflicts, autosave, project, hold };
}

test('an edit is cached after the settle delay, then saved once to the cloud', async () => {
  const t = setup();
  t.autosave.attach(t.project);
  t.actions.createNode({ x: 0, y: 0, label: 'A' });
  await t.timers.advance(399);
  assert.equal(t.cached.length, 0);
  await t.timers.advance(1);
  assert.equal(t.cached.length, 1, 'write-ahead cache first');
  assert.equal(t.cached[0].pending, true);
  assert.equal(t.saves.length, 0);
  await t.timers.advance(800);
  assert.deepEqual(t.saves, [{ revision: 0, nodes: 1, versions: 0 }]);
  assert.deepEqual(t.statuses, ['editing', 'saving', 'saving', 'saved']);
  assert.equal(t.autosave.project.revision, 1);
  assert.equal(t.autosave.pendingRecord, null);
});

test('rapid edits coalesce into a single save', async () => {
  const t = setup();
  t.autosave.attach(t.project);
  for (let i = 0; i < 5; i++) { t.actions.createNode({ x: i * 200, y: 0, label: `N${i}` }); await t.timers.advance(100); }
  await t.timers.advance(2000);
  assert.equal(t.saves.length, 1);
  assert.equal(t.saves[0].nodes, 5);
});

test('saving a version alone (no rev bump) is persisted', async () => {
  const t = setup();
  t.autosave.attach(t.project);
  t.store.saveVersion('V1.0');
  await t.timers.advance(2000);
  assert.deepEqual(t.saves.map((s) => s.versions), [1]);
});

test('edits made while a save is in flight are saved right after it, on the new revision', async () => {
  const t = setup();
  t.autosave.attach(t.project);
  t.actions.createNode({ x: 0, y: 0, label: 'A' });
  const release = t.hold();
  await t.timers.advance(1200); // first save starts and blocks
  assert.equal(t.saves.length, 1);
  t.actions.createNode({ x: 200, y: 0, label: 'B' });
  await t.timers.advance(1200); // its own flush is skipped while saving
  assert.equal(t.saves.length, 1);
  release();
  await t.timers.advance(2000);
  assert.deepEqual(t.saves.map((s) => [s.revision, s.nodes]), [[0, 1], [1, 2]]);
});

test('a conflict pauses syncing; rebase resumes on the reviewed cloud revision', async () => {
  const t = setup({ results: [{ status: 'conflict' }] });
  t.autosave.attach(t.project);
  t.actions.createNode({ x: 0, y: 0, label: 'A' });
  await t.timers.advance(2000);
  assert.deepEqual(t.conflicts, ['on_save']);
  assert.equal(t.autosave.paused, true);
  t.actions.createNode({ x: 200, y: 0, label: 'B' });
  await t.timers.advance(5000);
  assert.equal(t.saves.length, 1, 'nothing is written while paused');
  const result = await t.autosave.rebase({ revision: 7 });
  assert.equal(result.status, 'saved');
  assert.deepEqual(t.saves.at(-1), { revision: 7, nodes: 2, versions: 0 });
  assert.equal(t.autosave.paused, false);
});

test('opening with a conflict pauses immediately and reports it', async () => {
  const t = setup();
  t.autosave.attach({ ...t.project, pending: true }, { conflict: true });
  assert.deepEqual(t.conflicts, ['on_open']);
  t.actions.createNode({ x: 0, y: 0, label: 'A' });
  await t.timers.advance(5000);
  assert.equal(t.saves.length, 0);
});

test('offline: the edit stays pending and online() retries it at once', async () => {
  const t = setup({ results: [{ status: 'local' }] });
  t.autosave.attach(t.project);
  t.actions.createNode({ x: 0, y: 0, label: 'A' });
  await t.timers.advance(2000);
  assert.equal(t.statuses.at(-1), 'local');
  assert.ok(t.autosave.pendingRecord);
  t.autosave.online();
  await t.timers.advance(0);
  assert.equal(t.saves.length, 2);
  assert.equal(t.statuses.at(-1), 'saved');
  t.autosave.online();
  await t.timers.advance(1000);
  assert.equal(t.saves.length, 2, 'nothing left to retry');
});

test('a project opened with unsynced local edits is pushed after the resume delay', async () => {
  const t = setup();
  const record = t.store.record();
  t.autosave.attach({ ...t.project, pending: true, serializedState: JSON.stringify(record) });
  await t.timers.advance(999);
  assert.equal(t.saves.length, 0);
  await t.timers.advance(1);
  assert.equal(t.saves.length, 1);
});

test('dispose writes unsynced edits once, and never re-writes an already saved project', async () => {
  const t = setup();
  t.autosave.attach(t.project);
  t.actions.createNode({ x: 0, y: 0, label: 'A' });
  await t.timers.advance(400); // cached, cloud save not yet due
  await t.autosave.dispose();
  assert.equal(t.saves.length, 1);

  const u = setup();
  u.autosave.attach(u.project);
  u.actions.createNode({ x: 0, y: 0, label: 'A' });
  await u.timers.advance(2000);
  await u.autosave.dispose();
  assert.equal(u.saves.length, 1, 'no redundant revision bump on exit');
});

test('a commit that leaves the record byte-identical is not written', async () => {
  const t = setup();
  t.autosave.attach(t.project);
  t.store.saveViewState('root', { x: 0, y: 0, k: 1 }); // real change → one save
  await t.timers.advance(2000);
  assert.equal(t.saves.length, 1);
  t.store.saveViewState('root', { x: 0, y: 0, k: 1 }); // rev bump + dirty, same content
  await t.timers.advance(2000);
  assert.equal(t.saves.length, 1);
  assert.equal(t.statuses.at(-1), 'saved');
});

test('a save that throws is treated as offline and kept for retry', async () => {
  const t = setup();
  const statuses = [];
  const failing = createAutosave({
    store: t.store, timers: t.timers, cache: async () => {},
    save: async () => { throw new Error('network down'); },
    onStatus: (s) => statuses.push(s)
  });
  failing.attach(t.project);
  t.actions.createNode({ x: 0, y: 0, label: 'Z' });
  await t.timers.advance(2000);
  assert.equal(statuses.at(-1), 'local');
  assert.ok(failing.pendingRecord);
});

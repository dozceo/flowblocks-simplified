/* Undo of deleteEdges / deleteNodes must restore the original array order (intentional
 * difference #6 vs legacy, which appended restored entities at the end). */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createEditorStore } from '../../src/features/editor/state/createEditorStore.js';
import { createGraphActions } from '../../src/features/editor/state/graphActions.js';

const DIR = fileURLToPath(new URL('../fixtures/graphir/', import.meta.url));
const snap = (g) => { const c = JSON.parse(JSON.stringify(g)); delete c.project.updatedAt; return JSON.stringify(c); };
function setup(file) {
  const raw = JSON.parse(fs.readFileSync(DIR + file, 'utf8'));
  const store = createEditorStore({});
  store.load({ graph: raw.graph || raw, versions: [], headVersionId: null, viewports: {} });
  const actions = createGraphActions(store, { notify() {}, track() {} });
  return { store, actions };
}

test('undo deleteEdges restores the edge at its original index', () => {
  const { store, actions } = setup('custom-edges.json');
  const before = snap(store.getState().graph);
  const firstId = store.getState().graph.edges[0].id;
  actions.deleteEdges([firstId]);
  assert.notEqual(snap(store.getState().graph), before);
  assert.equal(store.getState().graph.edges.some((e) => e.id === firstId), false);
  store.undo();
  assert.equal(snap(store.getState().graph), before);
  assert.equal(store.getState().graph.edges[0].id, firstId);
});

test('undo deleteSelection restores deleted blocks at their original indices', () => {
  const { store, actions } = setup('simple.json');
  const before = snap(store.getState().graph);
  const ids = store.getState().graph.nodes.slice(0, 2).map((n) => n.id);
  store.select(ids);
  actions.deleteSelection();
  assert.notEqual(snap(store.getState().graph), before);
  store.undo();
  assert.equal(snap(store.getState().graph), before);
  assert.deepEqual(store.getState().graph.nodes.slice(0, 2).map((n) => n.id), ids);
});

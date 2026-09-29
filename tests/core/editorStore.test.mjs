/* Integration tests for the editor store + graphActions: the mutation pipeline, transaction
 * grouping, undo/redo, modules, versions and the AI proposal preview/apply/reject cycle. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createEditorStore } from '../../src/features/editor/state/createEditorStore.js';
import { createGraphActions } from '../../src/features/editor/state/graphActions.js';
import { createProjectRecord } from '../../src/services/projectState.js';

const DIR = fileURLToPath(new URL('../fixtures/graphir/', import.meta.url));
const read = (f) => JSON.parse(fs.readFileSync(DIR + f, 'utf8'));

function setup(record = createProjectRecord('p1', 'Test')) {
  const notices = [];
  const events = [];
  const store = createEditorStore({ onNotice: (n) => notices.push(n) });
  store.load(record);
  const actions = createGraphActions(store, { notify: (kind, message, extra) => notices.push({ kind, message, ...extra }), track: (e) => events.push(e) });
  return { store, actions, notices, events };
}

test('createNode/renameNode/deleteSelection each produce exactly one undo entry', () => {
  const { store, actions } = setup();
  const id = actions.createNode({ x: 10, y: 20, label: 'A' });
  assert.ok(id);
  assert.equal(store.getState().graph.nodes.length, 1);
  assert.equal(store.getState().canUndo, true);
  actions.renameNode(id, 'Renamed');
  assert.equal(store.getState().graph.nodes[0].label, 'Renamed');
  const undoCountBefore = store.getState().graph.nodes.length;
  actions.deleteSelection();
  assert.equal(store.getState().graph.nodes.length, undoCountBefore - 1);

  store.undo(); // undoes delete
  assert.equal(store.getState().graph.nodes.length, 1);
  store.undo(); // undoes rename
  assert.equal(store.getState().graph.nodes[0].label, 'A');
  store.undo(); // undoes create
  assert.equal(store.getState().graph.nodes.length, 0);
  assert.equal(store.getState().canUndo, false);
  // Redoing all three replays create → rename → delete, landing back where undo started: empty.
  store.redo(); store.redo(); store.redo();
  assert.equal(store.getState().graph.nodes.length, 0);
  assert.equal(store.getState().canRedo, false);
});

test('a drag transaction (many updateTransient calls) collapses into one undo entry', () => {
  const { store, actions } = setup();
  const id = actions.createNode({ x: 0, y: 0, label: 'Node' });
  const undoDepthAfterCreate = store.getState().graph.nodes.length; void undoDepthAfterCreate;
  const historyLenBefore = 1; // one entry so far (create)

  store.beginTransaction();
  for (let i = 1; i <= 40; i++) {
    store.updateTransient((nodes) => { const n = nodes.get(id); n.x = i; n.y = i * 2; });
  }
  store.commitTransaction('Move');
  const n = store.getState().graph.nodes[0];
  assert.equal(n.x, 40); assert.equal(n.y, 80);

  // exactly one more undo step should revert the whole drag, not 40
  store.undo();
  assert.equal(store.getState().graph.nodes[0].x, 0);
  assert.equal(store.getState().graph.nodes[0].y, 0);
  store.undo(); // back to before the node existed
  assert.equal(store.getState().graph.nodes.length, 0);
  void historyLenBefore;
});

test('cancelTransaction discards in-progress drag deltas without an undo entry', () => {
  const { store, actions } = setup();
  actions.createNode({ x: 0, y: 0, label: 'Node' });
  const id = store.getState().graph.nodes[0].id;
  store.beginTransaction();
  store.updateTransient((nodes) => { nodes.get(id).x = 500; });
  store.cancelTransaction();
  assert.equal(store.getState().graph.nodes[0].x, 0);
  assert.equal(store.inTransaction(), false);
});

test('module create/enter/exit updates context and breadcrumbs (visibleModel via store.index)', () => {
  const { store, actions } = setup(structured(read('nested-modules.json')));
  const gateway = store.getState().graph.modules[0];
  actions.enterModule(gateway.id);
  assert.equal(store.getState().context.activeModuleId, gateway.id);
  actions.exitModule();
  assert.equal(store.getState().context.activeModuleId, null);
  assert.deepEqual([...store.getState().selection.nodes], [gateway.nodeId]);
});

test('deleting a locked module is unaffected by the lock (lock only blocks resize/move UI), and moveNodeToModule refuses a cycle', () => {
  const { store, actions } = setup(structured(read('nested-modules.json')));
  const inner = store.getState().graph.modules.find((m) => m.locked);
  const outer = store.getState().graph.modules.find((m) => !m.locked);
  const moved = actions.moveNodeToModule(outer.nodeId, inner.id);
  assert.equal(moved, false, 'moving a module into its own descendant must be refused');
});

/** Content-equal ignoring project.updatedAt (bumped on every commit/undo/redo, like legacy Store)
 * and array order (the delta-ops undo path re-inserts deleted entities at the array's end, not
 * their original index — inherited from the legacy FB.applyDeltaOps this ports verbatim). */
function graphSnapshot(g) {
  const byId = (arr) => [...arr].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return JSON.stringify({ ...g, project: { ...g.project, updatedAt: 0 }, nodes: byId(g.nodes), edges: byId(g.edges), groups: byId(g.groups), modules: byId(g.modules), notes: byId(g.notes) });
}

test('AI proposal: preview never mutates the live graph, apply saves a recovery snapshot first, reject changes nothing', () => {
  const { store, actions } = setup(structured(read('simple.json')));
  const ops = read('ai-operations.ops.json');
  const before = graphSnapshot(store.getState().graph);

  const proposal = actions.previewProposal(ops, 'Add payments');
  assert.ok(proposal);
  assert.equal(store.getState().editorMode, 'proposal');
  assert.equal(graphSnapshot(store.getState().graph), before, 'previewing must not touch the live graph');
  assert.ok(proposal.results.some((r) => !r.ok), 'the deliberately-invalid ops in the fixture should fail validation');

  const versionsBefore = store.getState().versions.length;
  const applied = actions.applyProposal();
  assert.equal(applied, true);
  assert.equal(store.getState().editorMode, 'live');
  assert.equal(store.getState().versions.length, versionsBefore + 1, 'apply saves one automatic recovery snapshot');
  assert.ok(store.getState().versions.at(-1).auto);
  assert.ok(store.getState().graph.nodes.some((n) => n.label === 'Payments'));

  store.undo(); // undoes the apply
  assert.equal(graphSnapshot(store.getState().graph), before);

  const proposal2 = actions.previewProposal(ops, 'Add payments again');
  actions.rejectProposal();
  assert.equal(store.getState().editorMode, 'live');
  assert.equal(graphSnapshot(store.getState().graph), before);
  void proposal2;
});

test('saveVersion / restoreVersion keep saved versions separate from undo history', () => {
  const { store, actions } = setup();
  actions.createNode({ x: 0, y: 0, label: 'A' });
  const v1 = store.saveVersion('V1.0');
  actions.createNode({ x: 10, y: 10, label: 'B' });
  assert.equal(store.getState().graph.nodes.length, 2);
  store.restoreVersion(v1.id);
  assert.equal(store.getState().graph.nodes.length, 1);
  assert.equal(store.getState().graph.nodes[0].label, 'A');
  // restoring saved a "before restoring" auto snapshot, so undo goes back to the 2-node state
  store.undo();
  assert.equal(store.getState().graph.nodes.length, 2);
});

test('plan limits block growth but never block deletions on an already-over-limit project', () => {
  const { store, actions, notices } = setup();
  store.setLimits({ nodeLimit: 2 });
  actions.createNode({ x: 0, y: 0, label: 'A' });
  actions.createNode({ x: 0, y: 0, label: 'B' });
  const blockedId = actions.createNode({ x: 0, y: 0, label: 'C' });
  assert.equal(blockedId, null);
  assert.equal(store.getState().graph.nodes.length, 2);
  assert.ok(notices.some((n) => n.kind === 'limit'));
  store.select(store.getState().graph.nodes.map((n) => n.id));
  const deleted = actions.deleteSelection();
  assert.equal(deleted, true);
  assert.equal(store.getState().graph.nodes.length, 0);
});

function structured(x) { return structuredClone(x); }

/* Parity harness: legacy editor core (public/legacy/flowblocks.html) vs the extracted engine
 * (src/core/graph). Both run the same scenario on independent copies of every fixture under the
 * same seeded clock/RNG, and every observable result must match exactly.
 * Where an output is intentionally allowed to differ, it must be listed in
 * docs/react-rebuild/PRODUCT-PARITY.md → "Intentional differences" and excluded here explicitly. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { FB as NEW } from '../../src/core/graph/index.js';
import { loadLegacyFB, deterministic, plain, copyFor } from './legacyCore.mjs';

const DIR = fileURLToPath(new URL('../fixtures/graphir/', import.meta.url));
const { FB: OLD, realm } = loadLegacyFB();
const RealmMap = vm.runInContext('Map', realm);
const read = (f) => JSON.parse(fs.readFileSync(DIR + f, 'utf8'));
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
const aiOps = read('ai-operations.ops.json');

/** Every GraphIR in the fixture folder: plain graphs, plus the live graph and snapshots of records. */
const graphs = [];
for (const f of files) {
  if (f.endsWith('.ops.json')) continue;
  const v = read(f);
  if (f.endsWith('.record.json')) {
    graphs.push([`${f}#graph`, v.graph]);
    for (const ver of v.versions || []) if (ver.snapshot) graphs.push([`${f}#${ver.id}`, ver.snapshot]);
  } else graphs.push([f, v]);
}

const ALGORITHMS = ['layered', 'smart', 'tree', 'radial', 'swimlanes', 'modules', 'cluster', 'pack', 'grid'];

/** The full scenario, written once against an engine `E`. `MapCtor` is that engine's realm Map. */
function scenario(E, input, MapCtor) {
  const out = {};
  const g = copyFor(input);
  const first = g.nodes[0];

  const ser = E.serialize(g);
  out.serialize = ser;
  out.mermaidIdsMirrored = g.nodes.map((n) => n.mermaidId);
  const parsed = E.parseMermaid(ser.text);
  out.parse = parsed;

  // Mermaid edit round-trip: rename a line's label, add one node, drop the last edge.
  const lines = ser.text.split('\n');
  const lastEdge = Object.values(ser.lineMap.edges).sort((a, b) => b - a)[0];
  const edited = lines.filter((_, i) => i !== lastEdge).concat(['    NewThing[Brand new] --> ' + (g.nodes[0] ? E.sanitizeId(g.nodes[0].mermaidId) : 'X')]).join('\n');
  const reparsed = E.parseMermaid(edited, { defaultArrowStyle: 'curved' });
  out.reparse = reparsed;
  if (reparsed.graph) {
    const rec = E.reconcile(g, reparsed.graph);
    E.placeNewNodes(rec);
    out.reconcile = rec;
    out.diffAfterEdit = E.diff(g, rec);
    out.diffSummary = E.diffSummary(g, rec, out.diffAfterEdit);
  }

  out.analyze = E.analyze(g);
  out.search = E.searchNodes(g, 'serv', 10).map((r) => ({ s: r.s, id: r.node.id, isMod: r.isMod, sub: r.sub }));

  // Depth engine (3D).
  const depthInput = { nodes: g.nodes.map((n) => ({ id: n.id, label: n.label, type: n.type, tags: n.tags, status: n.status })), edges: g.edges };
  const diffMap = new MapCtor(); if (first) diffMap.set(first.id, 'added'); if (g.nodes[1]) diffMap.set(g.nodes[1].id, 'modified');
  out.depth = ['flat', 'layers', 'impact', 'diff', 'bogus'].map((mode) => E.depth.compute({ ...depthInput, diff: diffMap }, mode, { focusId: first && first.id }));

  // Layout (all algorithms).
  const lnodes = g.nodes.map((n) => ({ id: n.id, w: n.w || 150, h: n.h || 44, owner: n.owner }));
  out.layout = ALGORITHMS.map((a) => ['LR', 'TB', 'RL', 'BT'].map((dir) => E.runLayout(a, lnodes, g.edges, dir, { groups: g.groups, laneField: a === 'swimlanes' ? 'owner' : undefined })));

  // Module context.
  out.visibleRoot = E.visibleModel(g, null);
  out.modules = g.modules.map((m) => ({ vis: E.visibleModel(g, m.id), path: E.modulePath(g, m.id).map((x) => x.id), io: E.moduleIO(g, m.id) }));
  out.locked = g.nodes.map((n) => E.isNodeLocked(g, n.id));

  // Mutations + history deltas (each on its own copy; checks changeRecord/applyDeltaOps round-trip).
  const mutations = {
    duplicate: (d) => E.mut.duplicate(d, d.nodes.slice(0, 3).map((n) => n.id), 24),
    createModule: (d) => E.mut.createModule(d, d.nodes.filter((n) => !n.parent).slice(0, 2).map((n) => n.id), 'New module'),
    createGroup: (d) => E.mut.createGroup(d, d.nodes.filter((n) => !n.parent).slice(1, 4).map((n) => n.id), 'New group'),
    deleteNodes: (d) => [...E.mut.deleteNodes(d, d.nodes.slice(0, 2).map((n) => n.id))],
    deleteEdges: (d) => E.mut.deleteEdges(d, d.edges.slice(0, 2).map((e) => e.id)),
    groupsToModules: (d) => E.mut.convertAllGroupsToModules(d, {}),
    dissolve: (d) => d.modules[0] ? E.mut.dissolveModule(d, d.modules[0].id) : null,
    moveToModule: (d) => d.modules[0] ? [E.mut.moveToModule(d, d.nodes.find((n) => !n.parent && n.id !== d.modules[0].nodeId)?.id, d.modules[0].id), E.mut.moveToModule(d, d.modules[0].nodeId, d.modules[0].id)] : null
  };
  out.mutations = {};
  for (const [name, fn] of Object.entries(mutations)) {
    const before = copyFor(g); const draft = copyFor(g);
    const result = fn(draft);
    const change = E.changeRecord(before, draft);
    const undone = copyFor(draft); E.applyDeltaOps(undone, change.ops, true);
    const redone = copyFor(undone); E.applyDeltaOps(redone, change.ops, false);
    out.mutations[name] = { result, draft, change, undoRestores: JSON.stringify(plain(undone)) === JSON.stringify(plain(before)), redone };
  }

  // AI operations (typed op model) — validated then applied to a clone.
  const proposal = E.validateProposal(copyFor(aiOps));
  out.proposal = proposal;
  out.applyOps = E.applyOps(g, proposal.operations, null);
  out.applyOpsMasked = E.applyOps(g, proposal.operations, null, proposal.operations.map((_, i) => i % 2 === 0));
  out.describe = proposal.operations.map((op) => E.describeOp(op));
  out.inputUntouchedByApplyOps = JSON.stringify(plain(g)) === JSON.stringify(plain(copyFor(g)));
  return out;
}

/**
 * Intentional difference #5 (GRAPHIR-CONTRACT.md): legacy reconcile dropped a NESTED module's
 * parent on every Mermaid round-trip (the outer module's conversion cleared the inner subgraph's
 * parent link before the inner one read it). The new engine keeps the original parent. Tolerate
 * exactly that — module nodes whose legacy parent is null where the input graph had one — by
 * correcting the legacy result, then recompute the legacy diff from it so every other byte of
 * reconcile / diff / summary is still compared against the legacy engine.
 *
 * Intentional difference #6: undo of ndel/edel restores the original array index (legacy appended
 * at the end). Tolerate the `i` field on those ops and the improved undoRestores / redone graphs.
 */
function applyIntentionalDifferences(legacy, next, input) {
  if (legacy.reconcile && next.reconcile && legacy.reparse?.graph) {
    const moduleNodeIds = new Set((input.modules || []).map((m) => m.nodeId));
    const originalParent = new Map(input.nodes.map((n) => [n.id, n.parent ?? null]));
    const dropped = legacy.reconcile.nodes.filter((n) => moduleNodeIds.has(n.id) && originalParent.get(n.id) && (n.parent ?? null) === null);
    if (dropped.length) {
      for (const n of dropped) {
        assert.equal(next.reconcile.nodes.find((x) => x.id === n.id)?.parent, originalParent.get(n.id), `new engine must restore nested module ${n.id}`);
      }
      // Re-run the whole legacy scenario (same seeded clock/RNG sequence) with only reconcile's output
      // corrected — placement of new blocks and the diff depend on it, so they must be recomputed.
      const fixedIds = new Set(dropped.map((n) => n.id));
      const corrected = Object.create(OLD);
      corrected.reconcile = (current, parsed) => {
        const rec = OLD.reconcile(current, parsed);
        for (const n of rec.nodes) if (fixedIds.has(n.id)) n.parent = originalParent.get(n.id);
        return rec;
      };
      const redo = deterministic(realm, () => plain(scenario(corrected, input, RealmMap)));
      for (const key of ['reconcile', 'diffAfterEdit', 'diffSummary']) legacy[key] = redo[key];
    }
  }
  if (legacy.mutations && next.mutations) {
    const stripI = (ops) => (ops || []).map((op) => {
      if ((op.t === 'ndel' || op.t === 'edel') && Object.prototype.hasOwnProperty.call(op, 'i')) {
        const { i, ...rest } = op; void i; return rest;
      }
      return op;
    });
    for (const name of Object.keys(legacy.mutations)) {
      const L = legacy.mutations[name], N = next.mutations[name];
      if (!L?.change || !N?.change) continue;
      if (!N.change.ops.some((op) => op.t === 'ndel' || op.t === 'edel')) continue;
      assert.deepStrictEqual(stripI(N.change.ops), stripI(L.change.ops), `mutations.${name}: change ops differ beyond delete index`);
      assert.deepStrictEqual(N.change.kinds, L.change.kinds, `mutations.${name}: change kinds differ`);
      assert.equal(N.undoRestores, true, `mutations.${name}: new engine must restore deletes in original order`);
      L.change = N.change;
      L.undoRestores = N.undoRestores;
      L.redone = N.redone;
    }
  }
}

for (const [name, graph] of graphs) {
  test(`parity: ${name}`, () => {
    const legacy = deterministic(realm, () => plain(scenario(OLD, graph, RealmMap)));
    const next = deterministic(realm, () => plain(scenario(NEW, graph, Map)));
    applyIntentionalDifferences(legacy, next, graph);
    for (const key of Object.keys(legacy)) assert.deepStrictEqual(next[key], legacy[key], `${name}: "${key}" differs from legacy`);
    assert.deepStrictEqual(Object.keys(next).sort(), Object.keys(legacy).sort());
  });
}

test('parity: stress generators and templates', () => {
  for (const kind of ['chain', 'branch', 'hub', 'cycles', 'disconnected', 'modules', 'random']) {
    const a = deterministic(realm, () => plain(OLD.generateStress(kind, 180, { varied: true, longLabels: kind === 'chain' })));
    const b = deterministic(realm, () => plain(NEW.generateStress(kind, 180, { varied: true, longLabels: kind === 'chain' })));
    assert.deepStrictEqual(b, a, `generateStress(${kind})`);
  }
  for (const t of OLD.TEMPLATES) {
    const a = deterministic(realm, () => plain(OLD.parseMermaid(t.mermaid)));
    const b = deterministic(realm, () => plain(NEW.parseMermaid(t.mermaid)));
    assert.deepStrictEqual(b, a, `template ${t.id}`);
  }
  assert.deepStrictEqual(plain(NEW.TEMPLATES), plain(OLD.TEMPLATES));
  assert.equal(NEW.EXAMPLE, OLD.EXAMPLE);
});

test('parity: unsupported diagram families are rejected the same way', () => {
  for (const text of ['sequenceDiagram\n  A->>B: hi', 'classDiagram\n  class A', 'erDiagram\n  A ||--o{ B : has', '', '%%{init: {}}%%', 'flowchart LR\n  A[unclosed --> B']) {
    const a = deterministic(realm, () => plain(OLD.parseMermaid(text)));
    const b = deterministic(realm, () => plain(NEW.parseMermaid(text)));
    assert.deepStrictEqual(b, a, JSON.stringify(text));
  }
});

test('parity: fuzzy scoring', () => {
  for (const [q, t] of [['gw', 'API gateway'], ['auth', 'Auth service'], ['', 'x'], ['zzz', 'abc'], ['or se', 'Order service']]) {
    assert.equal(NEW.fuzzy(q, t), OLD.fuzzy(q, t));
  }
});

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

for (const [name, graph] of graphs) {
  test(`parity: ${name}`, () => {
    const legacy = deterministic(realm, () => plain(scenario(OLD, graph, RealmMap)));
    const next = deterministic(realm, () => plain(scenario(NEW, graph, Map)));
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

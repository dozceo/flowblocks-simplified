/**
 * Reproduce the persist DataCloneError: Store.commit tracks mutations
 * through a Proxy, deleteNodes assigns `g.nodes = g.nodes.filter(...)`,
 * and the filtered array used to store Proxy objects that structuredClone
 * cannot persist.
 *
 * Run: node test-clone.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, 'flowblocks.html'), 'utf8').replace(/\r\n/g, '\n');
const begin = html.indexOf('const FB = {};');
const end = html.indexOf('/* ============================================================================\n * FlowBlocks App — infrastructure');
if (begin < 0 || end < 0) {
  console.error('Could not find FB core block in flowblocks.html');
  process.exit(1);
}
const FB = {};
new Function('FB', html.slice(begin + 'const FB = {};'.length, end))(FB);

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('ok  ' + name); }
  catch (err) { failed++; console.error('FAIL ' + name + '  ' + err.message); }
}

function sampleGraph() {
  const g = FB.emptyGraph('Clone test');
  const a = FB.makeNode('Keep', { type: 'Service', status: 'live', owner: 'ada', tags: ['core'], x: 10, y: 20, z: 4, notes: 'keep me' });
  const b = FB.makeNode('Drop', { type: 'Queue', status: 'draft', owner: 'bev', tags: ['tmp'], x: 80, y: 20, z: 1 });
  g.nodes.push(a, b);
  g.edges.push(FB.makeEdge(a.id, b.id, { label: 'uses' }));
  g.groups.push({ id: 'g1', name: 'Cluster', mermaidId: '', nodeIds: [a.id, b.id], parentGroupId: null, parent: null });
  g.notes.push({ id: 'nt1', kind: 'note', title: 'Why', body: 'owned', targetType: 'node', targetId: a.id, createdVersion: '', createdAt: 1 });
  return { g, a, b };
}

test('delete through trackMutation stays structured-cloneable', () => {
  const { g, a, b } = sampleGraph();
  const draft = FB.clone(g);
  const keepId = a.id;
  const tracked = FB.trackMutation(draft, () => {});
  tracked.draft.groups = tracked.draft.groups.filter((x) => x.id !== 'missing');
  FB.mut.deleteEdges(tracked.draft, []);
  FB.mut.deleteNodes(tracked.draft, [b.id]);
  tracked.unwrap(draft);

  const cloned = structuredClone(draft);
  assert(cloned.nodes.length === 1, 'expected one remaining node');
  assert(cloned.nodes[0].id === keepId, 'kept node id');
  assert(cloned.nodes[0].type === 'Service', 'type preserved');
  assert(cloned.nodes[0].status === 'live', 'status preserved');
  assert(cloned.nodes[0].owner === 'ada', 'owner preserved');
  assert(cloned.nodes[0].tags[0] === 'core', 'tags preserved');
  assert(cloned.nodes[0].z === 4, 'unknown field z preserved');
  assert(cloned.nodes[0].notes === 'keep me', 'unknown field notes preserved');
  assert(cloned.nodes[0].x === 10 && cloned.nodes[0].y === 20, 'position preserved');
  assert(cloned.edges.length === 0, 'edge to deleted node removed');
  assert(cloned.groups[0].nodeIds.length === 1 && cloned.groups[0].nodeIds[0] === keepId, 'group membership updated');
  assert(cloned.notes[0].body === 'owned', 'notes collection preserved');
  assert(draft.nodes[0] === draft.nodes.find((n) => n.id === keepId), 'remaining node is the raw object');
  try { structuredClone(draft.nodes[0]); }
  catch (err) { throw new Error('remaining node is not cloneable: ' + err.message); }
});

test('FB.clone falls back when given a Proxy and keeps user fields', () => {
  const node = FB.makeNode('Proxy me', { type: 'UI', status: 'ok', owner: 'cam', tags: ['a'], z: 9 });
  const proxy = new Proxy(node, { get: (t, k) => t[k], set: (t, k, v) => { t[k] = v; return true; } });
  let threw = false;
  try { structuredClone(proxy); } catch (err) { threw = err.name === 'DataCloneError'; }
  assert(threw, 'expected a Proxy to fail structuredClone (repro of the production error)');
  const cloned = FB.clone(proxy);
  assert(cloned.label === 'Proxy me', 'label');
  assert(cloned.type === 'UI' && cloned.status === 'ok' && cloned.owner === 'cam', 'rich fields');
  assert(cloned.z === 9 && cloned.tags[0] === 'a', 'unknown + tags');
  structuredClone(cloned);
});

test('FB.serialize after a proxied delete does not throw', () => {
  const { g, b } = sampleGraph();
  const draft = FB.clone(g);
  const tracked = FB.trackMutation(draft, () => {});
  FB.mut.deleteNodes(tracked.draft, [b.id]);
  tracked.unwrap(draft);
  const s = FB.serialize(draft);
  assert(s && typeof s.text === 'string' && s.text.includes('flowchart'), 'serialize returned mermaid');
  assert(s.text.includes('Keep'), 'kept node is in mermaid');
  assert(!s.text.includes('Drop'), 'deleted node is not in mermaid');
});

test('changeRecord and persist-shaped record clone after delete', () => {
  const { g, b } = sampleGraph();
  const before = FB.clone(g);
  const draft = FB.clone(g);
  const tracked = FB.trackMutation(draft, () => {});
  FB.mut.deleteNodes(tracked.draft, [b.id]);
  tracked.unwrap(draft);
  const change = FB.changeRecord(before, draft);
  assert(change.ops.some((op) => op.t === 'ndel'), 'delete recorded');
  const rec = { id: draft.project.id, name: draft.project.name, graph: draft, versions: [], viewports: {} };
  structuredClone(rec);
  const persisted = FB.clone(rec);
  assert(persisted.graph.nodes.length === 1, 'persisted graph kept the remaining node');
  assert(persisted.graph.nodes[0].status === 'live', 'status survived persist clone');
  assert(persisted.graph.nodes[0].z === 4, 'z survived persist clone');
});

test('ephemeral __idx is stripped and does not block clone', () => {
  const { g } = sampleGraph();
  g.__idx = FB.buildIndex(g);
  const cloned = FB.clone(g);
  assert(!cloned.__idx, '__idx must not survive clone');
  assert(cloned.nodes.length === 2, 'nodes kept');
});

if (failed) process.exit(1);
console.log('all clone tests passed');

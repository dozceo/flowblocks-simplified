/* Model output is untrusted input. Whatever the AI returns, the only way into the graph is
 * validateProposal → applyOps (brief §20–21): malformed responses are refused whole, bad operations
 * are refused one by one, oversized proposals are refused, arbitrary keys never reach a node, and
 * the input graph is never mutated. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLE, applyOps, parseMermaid, validateProposal } from '../../src/core/graph/index.js';

const base = () => parseMermaid(EXAMPLE).graph;

test('malformed responses are refused as a whole', () => {
  for (const bad of ['not json', null, 42, [], { summary: 'x' }, { operations: 'x' }, { operations: {} }]) {
    const r = validateProposal(bad);
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.ok(r.error);
  }
  assert.match(validateProposal({ operations: Array.from({ length: 61 }, () => ({ op: 'createNode', args: { label: 'x' } })) }).error, /more than 60/);
});

test('bad operations fail individually; valid ones still apply; the input graph is untouched', () => {
  const g = base();
  const before = JSON.stringify(g);
  const v = validateProposal({ operations: [
    { op: 'nope' }, { op: 'deleteNode', args: { nodeId: 'ghost' } }, { op: 'createEdge', args: { source: 'ghost', target: g.nodes[0].id } },
    { op: 'createNode', args: { label: 42 } }, { op: 'createNode', args: { label: 'Rate limiter' } }
  ] });
  assert.equal(v.ok, true);
  const res = applyOps(g, v.operations, null);
  assert.equal(JSON.stringify(g), before, 'applyOps works on a copy');
  const oks = res.results.map((r) => !!r.ok);
  assert.equal(oks.at(-1), true, 'the valid createNode applied');
  assert.equal(oks.slice(0, -1).filter(Boolean).length, 0, 'every bad op reported as failed');
  assert.equal(res.graph.nodes.length, g.nodes.length + 1);
});

test('arbitrary keys (incl. __proto__) never reach a block; fields are type-checked and bounded', () => {
  const g = base();
  const id = g.nodes[0].id;
  const payload = JSON.parse(`{"__proto__":{"polluted":true},"operations":[{"op":"updateNode","__proto__":{"polluted":true},"args":{"nodeId":"${id}","label":"${'L'.repeat(500)}","description":42,"tags":["ok",7,"${'t'.repeat(3)}",null],"shape":"<script>","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"x":"evil"}}]}`);
  const v = validateProposal(payload);
  const res = applyOps(g, v.operations, null);
  const n = res.graph.nodes.find((x) => x.id === id);
  assert.equal(({}).polluted, undefined, 'no global prototype pollution');
  assert.equal(n.polluted, undefined);
  assert.equal(Object.getPrototypeOf(n), Object.prototype);
  assert.equal(n.label.length, 120, 'label truncated');
  assert.equal(n.description, g.nodes[0].description, 'non-string description ignored');
  assert.deepEqual(n.tags, ['ok', 'ttt'], 'only non-empty string tags kept');
  assert.equal(n.shape, g.nodes[0].shape, 'unknown shape ignored');
  assert.equal(n.x, g.nodes[0].x, 'positions are not model-controlled');
});

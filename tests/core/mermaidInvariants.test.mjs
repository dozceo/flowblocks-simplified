/* GraphIR is authoritative; Mermaid is an interchange format (brief §15). Editing the text must
 * never cost the model anything the text can't express: ids, positions, rich fields, module
 * membership, modules and notes survive a reconcile, for every fixture. Parity tests prove we match
 * the legacy engine; this pins the invariant itself. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseMermaid, reconcile, serialize } from '../../src/core/graph/index.js';

const DIR = fileURLToPath(new URL('../fixtures/graphir/', import.meta.url));
const FIXTURES = ['simple.json', 'nested-modules.json', 'groups.json', 'custom-edges.json', 'notes.json', 'large-modules.json'];
const RICH = ['type', 'status', 'description', 'owner'];

function enriched(file) {
  const raw = JSON.parse(fs.readFileSync(DIR + file, 'utf8'));
  const g = raw.graph || raw;
  g.nodes.forEach((n, i) => Object.assign(n, {
    type: n.type || ['Service', 'Database', 'Queue'][i % 3], status: n.status || ['planned', 'done', 'blocked'][i % 3],
    description: n.description || `Responsibility ${i}`, owner: n.owner || `team-${i % 4}`, tags: n.tags?.length ? n.tags : [`t${i % 5}`],
    x: Number.isFinite(n.x) ? n.x : i * 180, y: Number.isFinite(n.y) ? n.y : (i % 7) * 90
  }));
  return g;
}

/** Renames one plain block's label in the Mermaid text (not its id). */
function renameInText(text, node) {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => new RegExp(`^\\s*${node.mermaidId}\\s*[\\[({>]`).test(l) && l.includes(node.label));
  if (i < 0) return null;
  const idx = lines[i].indexOf(node.label, lines[i].indexOf(node.mermaidId) + node.mermaidId.length);
  lines[i] = lines[i].slice(0, idx) + `${node.label} v2` + lines[i].slice(idx + node.label.length);
  return lines.join('\n');
}

for (const file of FIXTURES) {
  test(`Mermaid edit round-trip keeps the model intact: ${file}`, () => {
    const g = enriched(file);
    const moduleNodeIds = new Set(g.modules.map((m) => m.nodeId));
    const target = g.nodes.find((n) => !moduleNodeIds.has(n.id) && /^[\w -]+$/.test(n.label) && n.label.length > 1);
    assert.ok(target, 'fixture has a plain block to rename');
    let text = serialize(g).text;
    const renamed = renameInText(text, target);
    assert.ok(renamed, `could not find ${target.mermaidId} in the serialized text`);
    text = `${renamed}\n  zzNewService[New service] --> ${target.mermaidId}`;

    const parsed = parseMermaid(text);
    assert.deepEqual(parsed.errors || [], [], 'edited text still parses');
    const next = reconcile(g, parsed.graph);
    const before = new Map(g.nodes.map((n) => [n.id, n]));
    const after = new Map(next.nodes.map((n) => [n.id, n]));

    for (const [id, b] of before) {
      const a = after.get(id);
      assert.ok(a, `block ${b.label} (${id}) kept its id`);
      for (const f of RICH) assert.equal(a[f], b[f], `${b.label}.${f}`);
      assert.deepEqual(a.tags, b.tags, `${b.label}.tags`);
      assert.equal(a.parent ?? null, b.parent ?? null, `${b.label} stays in its module`);
      assert.equal(a.x, b.x, `${b.label}.x`); assert.equal(a.y, b.y, `${b.label}.y`);
      assert.equal(a.label, id === target.id ? `${b.label} v2` : b.label);
    }
    const added = next.nodes.filter((n) => !before.has(n.id));
    assert.deepEqual(added.map((n) => n.label), ['New service']);
    assert.ok(next.edges.some((e) => e.source === added[0].id && e.target === target.id), 'new connection wired to the existing block id');
    assert.deepEqual(next.modules.map((m) => [m.id, m.nodeId, m.name]), g.modules.map((m) => [m.id, m.nodeId, m.name]), 'modules unchanged');
    assert.deepEqual(next.notes, g.notes, 'annotations untouched');
    assert.deepEqual(next.project, g.project, 'project metadata untouched');
  });
}

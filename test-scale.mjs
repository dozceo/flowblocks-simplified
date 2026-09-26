/**
 * Isolated index / undo / generator tests extracted from flowblocks.html.
 * Run: node test-scale.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'flowblocks.html'), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));

const FB = {};
const start = script.indexOf('const FB = {};');
const mutEnd = script.indexOf('/* LAYOUT-ENGINE:BEGIN */');
const core = script.slice(start, mutEnd);
new Function('FB', core.replace(/^const FB = \{\};/, '/* FB */') + '\nreturn FB;');
// The Function above doesn't assign to outer FB. Eval into a sandbox instead.
const sandbox = { FB: {}, console, structuredClone: globalThis.structuredClone };
const fn = new Function('FB', core.replace(/^const FB = \{\};/m, '') + '\nreturn FB;');
const api = fn(sandbox.FB);
Object.assign(FB, sandbox.FB, api || {});

function assert(cond, msg) { if (!cond) throw new Error(msg); }

const idx = FB.buildIndex(FB.emptyGraph('t'));
assert(idx.nodes && idx.incoming && idx.children && idx.groupOf, 'index maps missing');

const g = FB.generateStress('branch', 80, { varied: true });
assert(g.nodes.length >= 80, 'generator node count');
assert(g.edges.length > 0, 'generator edges');
const ix = FB.buildIndex(g);
assert(ix.nodes.size === g.nodes.length, 'index node size');
assert(ix.outgoing.size >= 1, 'outgoing missing');

const before = FB.clone(g);
g.nodes[0].x += 12;
g.nodes[0].label = 'Moved';
const rec = FB.changeRecord(before, g);
assert(rec.kinds.includes('positions'), 'positions kind');
assert(rec.kinds.includes('labels'), 'labels kind');
FB.applyDeltaOps(g, rec.ops, true);
assert(g.nodes[0].x === before.nodes[0].x, 'undo position');
assert(g.nodes[0].label === before.nodes[0].label, 'undo label');

const grid = new FB.GridIndex(64);
grid.insert('a', 10, 10, 20, 20);
grid.insert('b', 400, 400, 20, 20);
const near = grid.query(0, 0, 40, 40);
assert(near.has('a') && !near.has('b'), 'spatial query');

const chain = FB.generateStress('chain', 200);
assert(chain.nodes.length === 200, 'chain count');
const mods = FB.generateStress('modules', 60, { perModule: 12 });
assert(mods.modules.length >= 4, 'module generator');

const grp = FB.emptyGraph('g');
const a = FB.makeNode('A', { x: 0, y: 0 });
const b = FB.makeNode('B', { x: 40, y: 0 });
const c = FB.makeNode('C', { x: 80, y: 0 });
grp.nodes.push(a, b, c);
const group = FB.mut.createGroup(grp, [a.id, b.id, c.id], 'Pod');
grp.edges.push(FB.makeEdge(a.id, b.id));
const mod = FB.mut.convertGroupToModule(grp, group.id);
assert(mod && mod.name === 'Pod', 'convert reuses name');
assert(!grp.groups.find((x) => x.id === group.id), 'group removed');
assert(grp.modules.some((m) => m.id === mod.id), 'module created');

console.log('ok  index / change records / spatial / generator / convert-to-module');
console.log('All scale-core tests passed.');

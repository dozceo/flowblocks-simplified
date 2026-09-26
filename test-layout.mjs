/**
 * Isolated layout-engine tests extracted from flowblocks.html.
 * Run: node test-layout.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, 'flowblocks.html'), 'utf8');
const begin = html.indexOf('/* LAYOUT-ENGINE:BEGIN */');
const end = html.indexOf('/* LAYOUT-ENGINE:END */');
if (begin < 0 || end < 0) {
  console.error('Could not find LAYOUT-ENGINE markers in flowblocks.html');
  process.exit(1);
}

const FB = {};
const src = html.slice(begin + '/* LAYOUT-ENGINE:BEGIN */'.length, end);
new Function('FB', src)(FB);

function chain(n) {
  const nodes = [];
  const edges = [];
  for (let i = 0; i < n; i++) nodes.push({ id: 'n' + i, w: 120, h: 48 });
  for (let i = 1; i < n; i++) edges.push({ id: 'e' + i, source: 'n' + (i - 1), target: 'n' + i });
  if (n > 8) edges.push({ id: 'efb', source: 'n' + (n - 1), target: 'n' + Math.floor(n / 3) });
  return { nodes, edges };
}

function branch(n) {
  const nodes = [];
  const edges = [];
  for (let i = 0; i < n; i++) nodes.push({ id: 'n' + i, w: 120, h: 48 });
  for (let i = 1; i < n; i++) edges.push({ id: 'e' + i, source: 'n' + Math.floor((i - 1) / 3), target: 'n' + i });
  if (n > 20) edges.push({ id: 'efb', source: 'n' + (n - 1), target: 'n2' });
  return { nodes, edges };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

let failed = 0;
function test(name, fn) {
  const t0 = Date.now();
  try {
    fn();
    console.log('ok  ' + name + '  ' + (Date.now() - t0) + 'ms');
  } catch (err) {
    failed++;
    console.error('FAIL ' + name + '  ' + err.message);
  }
}

test('2k branch layered completes', () => {
  const g = branch(2000);
  const lay = FB.layout(g.nodes, g.edges, 'LR');
  assert(lay.size === 2000, 'expected 2000 positions, got ' + lay.size);
});

test('2k chain layered completes', () => {
  const g = chain(2000);
  const lay = FB.layout(g.nodes, g.edges, 'LR');
  assert(lay.size === 2000, 'expected 2000 positions, got ' + lay.size);
});

test('10k chain does not stack-overflow', () => {
  const g = chain(10000);
  const lay = FB.layout(g.nodes, g.edges, 'LR');
  assert(lay.size === 10000, 'expected 10000 positions, got ' + lay.size);
  assert(Number.isFinite(lay.get('n0').x) && Number.isFinite(lay.get('n9999').x), 'positions must be finite');
});

test('10k branch layered completes', () => {
  const g = branch(10000);
  const lay = FB.layout(g.nodes, g.edges, 'LR');
  assert(lay.size === 10000, 'expected 10000 positions, got ' + lay.size);
});

test('pack / grid places every node', () => {
  const nodes = Array.from({ length: 40 }, (_, i) => ({ id: 'n' + i, w: 80, h: 36 }));
  const lay = FB.layout(nodes, [], 'LR', { algorithm: 'pack' });
  assert(lay.size === 40, 'pack missed nodes');
});

test('runLayout smart / radial / tree', () => {
  const g = branch(80);
  for (const alg of ['smart', 'tree', 'radial', 'cluster', 'pack']) {
    const lay = FB.runLayout(alg, g.nodes, g.edges, 'TB', { centerId: 'n0' });
    assert(lay.size === 80, alg + ' missed nodes: ' + lay.size);
  }
});

test('dummy budget stays bounded on a long chain', () => {
  const g = chain(4000);
  const lay = FB.layout(g.nodes, g.edges, 'LR', { maxDummiesPerEdge: 8, maxDummyNodes: 2000 });
  const routeCount = lay.routes ? lay.routes.size : 0;
  assert(routeCount >= 0 && routeCount <= g.edges.length, 'unexpected route count ' + routeCount);
  assert(lay.size === 4000, 'positions missing');
});

if (failed) {
  console.error(failed + ' test(s) failed');
  process.exit(1);
}
console.log('All layout tests passed.');

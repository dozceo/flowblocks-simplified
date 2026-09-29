/* Core performance baseline (brief §28): the pure engine and the editor store at 100 → 2,000
 * blocks. Node-only (no DOM), so numbers are comparable across runs of the same machine; browser
 * render/pan/zoom are out of scope here.
 *
 *   npm run bench:core            prints a markdown table
 *   npm run bench:core -- --json  machine-readable
 *   npm run bench:core -- --sizes=100,500
 *
 * Each cell is the median of RUNS runs after one warm-up. */
import { performance } from 'node:perf_hooks';
import { analyze, depth, generateStress, parseMermaid, reconcile, runLayout, serialize } from '../src/core/graph/index.js';
import { createEditorStore } from '../src/features/editor/state/createEditorStore.js';
import { createGraphActions } from '../src/features/editor/state/graphActions.js';

const sizeArg = process.argv.find((a) => a.startsWith('--sizes='));
const SIZES = sizeArg ? sizeArg.slice(8).split(',').map(Number) : [100, 500, 1000, 2000];
const RUNS = 5;
const json = process.argv.includes('--json');

function median(fn) {
  fn(); // warm-up
  const t = [];
  for (let i = 0; i < RUNS; i++) { const s = performance.now(); fn(); t.push(performance.now() - s); }
  return t.sort((a, b) => a - b)[Math.floor(RUNS / 2)];
}

const rows = [];
for (const n of SIZES) {
  const g = generateStress('modules', n, { varied: true });
  const text = serialize(g).text;
  const edited = text.replace('Block 1', 'Block one');
  const record = { id: 'bench', name: 'Bench', graph: g, versions: [], headVersionId: null, viewports: {} };
  const store = createEditorStore({});
  store.load(structuredClone(record));
  const actions = createGraphActions(store, { notify() {}, track() {} });
  let x = 0;
  rows.push({
    blocks: g.nodes.length,
    connections: g.edges.length,
    'serialize → Mermaid': median(() => serialize(g)),
    'parse Mermaid': median(() => parseMermaid(text)),
    'reconcile 1-label edit': median(() => reconcile(g, parseMermaid(edited).graph)),
    'layout (smart)': median(() => runLayout('smart', g.nodes, g.edges, 'LR', {})),
    'layout (layered)': median(() => runLayout('layered', g.nodes, g.edges, 'LR', {})),
    analyze: median(() => analyze(g)),
    'depth (layers)': median(() => depth.compute(g, 'layers')),
    'save JSON.stringify': median(() => JSON.stringify(record)),
    'store commit (add block)': median(() => actions.createNode({ x: (x += 300), y: -500, label: 'Bench' })),
    'store undo': median(() => { store.undo(); store.redo(); }) / 2
  });
}

if (json) { console.log(JSON.stringify(rows, null, 2)); process.exit(0); }
const cols = Object.keys(rows[0]);
const fmt = (k, v) => (k === 'blocks' || k === 'connections' ? String(v) : `${v < 10 ? v.toFixed(2) : v.toFixed(1)} ms`);
console.log(`| ${cols.join(' | ')} |`);
console.log(`|${cols.map(() => '---').join('|')}|`);
for (const r of rows) console.log(`| ${cols.map((k) => fmt(k, r[k])).join(' | ')} |`);
console.log(`\nNode ${process.version}, median of ${RUNS} after warm-up, stress kind "modules" (varied shapes).`);

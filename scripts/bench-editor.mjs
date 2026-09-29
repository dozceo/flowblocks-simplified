/* Browser performance baseline for the native editor (brief §28), in headless Chrome through the
 * same zero-dependency CDP driver as tests/e2e. Complements scripts/bench-core.mjs (Node-only).
 *
 *   npm run bench:editor                  default sizes 100, 500, 1000, 2000
 *   npm run bench:editor -- --sizes=1000
 *   npm run bench:editor -- --prod        production build of the harness (what users run;
 *                                          dev-mode React is several times slower)
 *
 * Per size, on a generated "branch" stress graph laid out with the smart layout:
 *   ready       navigation → first frame with blocks rendered (includes Vite dev transforms on the
 *               first size, so read the later sizes for steady-state numbers)
 *   pan         wheel-scroll the canvas for ~1 s; median and p95 frame interval
 *   drag        drag one block across the canvas; median and p95 frame interval (only when blocks are
 *               DOM at fit zoom — large graphs draw on the bulk LOD canvas until you zoom in)
 * Frame intervals are sampled with requestAnimationFrame in the page. Headless Chrome uses a
 * software GL/raster path, so absolute numbers are pessimistic; compare runs, not devices. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createServer, preview } from 'vite';
import { findChrome, launch } from '../tests/e2e/cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sizeArg = process.argv.find((a) => a.startsWith('--sizes='));
const SIZES = sizeArg ? sizeArg.slice(8).split(',').map(Number) : [100, 500, 1000, 2000];
if (!findChrome()) { console.error('No Chrome/Edge found (set CHROME_PATH).'); process.exit(1); }

const prod = process.argv.includes('--prod');
let server, base;
if (prod) {
  const outDir = path.join(root, 'node_modules/.cache/bench-harness');
  await build({ root, logLevel: 'error', build: { outDir, emptyOutDir: true, rollupOptions: { input: { harness: path.join(root, 'tests/e2e/harness.html') } } } });
  server = await preview({ root, logLevel: 'error', build: { outDir }, preview: { port: 5598, strictPort: false, host: '127.0.0.1' } });
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
} else {
  server = await createServer({ root, logLevel: 'error', server: { port: 5599, strictPort: false, host: '127.0.0.1' } });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
}
const page = await launch({ width: 1440, height: 900 });

const START_SAMPLING = `(() => { window.__frames = []; let last = performance.now(); window.__sampling = true;
  const tick = (t) => { window.__frames.push(t - last); last = t; if (window.__sampling) requestAnimationFrame(tick); };
  requestAnimationFrame(tick); })()`;
const STOP_SAMPLING = `(() => { window.__sampling = false; const f = window.__frames.slice(2).sort((a, b) => a - b);
  const q = (p) => f.length ? f[Math.min(f.length - 1, Math.floor(p * f.length))] : NaN; return { median: q(0.5), p95: q(0.95), frames: f.length }; })()`;

const rows = [];
try {
  // Warm the dev server's module graph once so the first measured size isn't paying for transforms.
  await page.goto(`${base}/tests/e2e/harness.html?g=stress&n=50`);
  await page.waitFor('window.__fb && window.__fb.ready && document.querySelector(".blk")', 120000);
  for (const n of SIZES) {
    await page.goto('about:blank');
    const t0 = Date.now();
    await page.goto(`${base}/tests/e2e/harness.html?theme=light&g=stress&kind=branch&n=${n}`);
    // Large graphs at fit zoom draw on the bulk LOD canvas (no .blk DOM), so readiness is the
    // harness flag plus one more frame, not the presence of blocks.
    await page.waitFor('window.__fb && window.__fb.ready && document.getElementById("stage")', 120000);
    await page.eval('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
    const ready = Date.now() - t0;
    const blocks = await page.eval('document.querySelectorAll(".blk").length');
    const stage = await page.rect('#stage');
    const cx = stage.x + stage.w / 2, cy = stage.y + stage.h / 2;

    await page.eval(START_SAMPLING);
    for (let i = 0; i < 40; i++) { await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: cx, y: cy, deltaX: i % 2 ? 60 : -40, deltaY: 30 }); await page.sleep(16); }
    await page.sleep(100);
    const pan = await page.eval(STOP_SAMPLING);

    const blk = await page.eval(`(() => { const s = document.getElementById('stage').getBoundingClientRect(); const b = [...document.querySelectorAll('.blk')].find((e) => { const r = e.getBoundingClientRect(); return r.left > s.left + 20 && r.right < s.right - 180 && r.top > s.top + 20 && r.bottom < s.bottom - 140; }); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    let drag = { median: NaN, p95: NaN };
    if (blk) {
      await page.eval(START_SAMPLING);
      await page.drag(blk.x, blk.y, blk.x + 160, blk.y + 120, 40);
      await page.sleep(100);
      drag = await page.eval(STOP_SAMPLING);
    }
    rows.push({ n, blocks, ready, pan, drag });
    console.error(`measured ${n}`);
  }
} finally {
  await page.close(); await (server.close ? server.close() : server.httpServer.close());
}

const ms = (v) => (Number.isFinite(v) ? `${v.toFixed(1)} ms` : '–');
console.log('| Graph blocks | DOM blocks at fit zoom | Ready | Pan frame (median / p95) | Drag frame (median / p95) |');
console.log('|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.n} | ${r.blocks} | ${ms(r.ready)} | ${ms(r.pan.median)} / ${ms(r.pan.p95)} | ${ms(r.drag.median)} / ${ms(r.drag.p95)} |`);
console.log(`\nHeadless Chrome (software rendering), 1440×900, stress kind "branch" + smart layout, ${prod ? 'production build' : 'Vite dev (development React)'}.`);
process.exit(0);

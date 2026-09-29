/* End-to-end tests for the native editor, in a real headless Chrome with trusted mouse/keyboard input.
 * Starts the Vite dev server and drives tests/e2e/harness.html (the real EditorShell, no auth).
 * Needs a local Chrome/Edge (set CHROME_PATH to override); skips cleanly when none is installed.
 * The 3D test also needs network access to cdn.jsdelivr.net (three.js is loaded lazily from there,
 * exactly as in production) and skips when it is unreachable.
 *
 *   npm run test:e2e
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { findChrome, launch } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const browser = findChrome();
const S = (fn) => `(${fn})()`; // run a small function in the page

let server, base, page;

before(async () => {
  if (!browser) return;
  server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: false, host: '127.0.0.1' } });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
  page = await launch({ width: 1440, height: 900 });
  // First load pre-bundles dependencies (and may reload once); give it room, then every test is fast.
  await page.goto(`${base}/tests/e2e/harness.html`);
  await page.waitFor('window.__fb && window.__fb.ready && document.querySelector(".blk")', 90000);
});

after(async () => {
  if (page) await page.close();
  if (server) await server.close();
});

/** Fresh editor per test: unload the page (closes its IndexedDB connections), clear all origin
 * storage (settings, chat, Rich Memory, Firebase caches), then load. */
async function open(query = '') {
  await page.goto('about:blank'); await page.sleep(50);
  await page.send('Storage.clearDataForOrigin', { origin: base, storageTypes: 'all' });
  await page.goto(`${base}/tests/e2e/harness.html?theme=light${query ? '&' + query : ''}`);
  await page.waitFor('window.__fb && window.__fb.ready && document.querySelectorAll(".blk").length > 0', 30000);
  await page.sleep(250);
}
const state = () => page.eval(S(() => { const s = window.__fb.store.getState(); return { nodes: s.graph.nodes.length, edges: s.graph.edges.length, sel: [...s.selection.nodes], mode: s.editorMode, ctx: s.context.activeModuleId, canUndo: s.canUndo, undoLabel: s.undoLabel }; }));
/** Switch sidebar tab. The six tabs overflow the 284px sidebar exactly as in legacy, so the later
 * ones can sit outside the visible strip — activate by element, not by screen coordinates. */
const sideTab = (label) => page.eval((l) => { [...document.querySelectorAll('#side-tabs button')].find((b) => b.textContent === l).click(); }, label);
/** Click an empty spot of the canvas (focuses the stage, clears selection). */
async function clickEmptyCanvas() { const r = await page.rect('#stage'); await page.click(r.x + 40, r.y + r.h - 160); }

describe('native editor (legacy-parity) — end to end', { skip: browser ? false : 'no Chrome/Edge installed (set CHROME_PATH)' }, () => {
  test('renders the legacy layout: toolbar, sidebar, stage, inspector, blocks and edges', async () => {
    await open();
    const L = await page.eval(S(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; };
      return {
        toolbar: r('.toolbar'), sidebar: r('#sidebar'), inspector: r('#inspector'), stage: !!document.getElementById('stage'),
        buttons: ['btn-home', 'btn-sidebar', 'btn-search', 'btn-undo', 'btn-redo', 'btn-version', 'btn-compare', 'btn-layout', 'btn-magnet', 'btn-edit-mode', 'btn-groups-to-modules', 'btn-3d', 'btn-export', 'btn-help', 'btn-settings', 'btn-admin-security', 'btn-inspector'].filter((id) => !document.getElementById(id)),
        tabs: [...document.querySelectorAll('#side-tabs button')].map((b) => b.textContent),
        blocks: document.querySelectorAll('.blk').length, edges: document.querySelectorAll('#edges g.e').length,
        aidock: !!document.getElementById('aidock'), minimap: !!document.getElementById('minimap')
      };
    }));
    assert.equal(L.toolbar.h, 52);
    assert.equal(L.sidebar.w, 284);
    assert.equal(L.inspector.w, 304);
    assert.deepEqual(L.buttons, [], 'missing toolbar buttons');
    assert.deepEqual(L.tabs, ['Structure', 'Mermaid', 'Modules', 'Versions', 'Memory', 'Chat']);
    assert.equal(L.blocks, 5);
    assert.equal(L.edges, 4);
    assert.ok(L.aidock && L.minimap && L.stage);
  });

  test('keyboard: N adds a block, ⌘/Ctrl+Z undoes it, Ctrl+Y redoes it', async () => {
    await open();
    await clickEmptyCanvas();
    await page.key('n');
    await page.waitFor('window.__fb.store.getState().graph.nodes.length === 6');
    // like legacy, a new block opens its inline rename input; Escape leaves it (Ctrl+Z inside the
    // input would be the field's own text undo, not the editor's)
    await page.waitFor('document.activeElement && document.activeElement.classList.contains("rename-input")');
    await page.key('Escape');
    await page.waitFor('!document.querySelector(".rename-input")');
    await page.key('z', { ctrl: true });
    await page.waitFor('window.__fb.store.getState().graph.nodes.length === 5');
    await page.key('y', { ctrl: true });
    await page.waitFor('window.__fb.store.getState().graph.nodes.length === 6');
  });

  test('dragging a block moves it as one undo step', async () => {
    await open();
    const id = await page.eval('document.querySelector(".blk").dataset.id');
    const x0 = await page.eval(`window.__fb.store.getState().graph.nodes.find((n) => n.id === ${JSON.stringify(id)}).x`);
    const zoom = await page.eval('window.__fb.store.getState().viewport.zoom');
    const r = await page.rect(`.blk[data-id="${id}"]`);
    await page.drag(r.x + 12, r.y + 8, r.x + 12 + 150, r.y + 8, 15);
    await page.sleep(250);
    const x1 = await page.eval(`window.__fb.store.getState().graph.nodes.find((n) => n.id === ${JSON.stringify(id)}).x`);
    assert.ok(Math.abs((x1 - x0) - 150 / zoom) < 3, `moved ${x1 - x0}, expected ≈${150 / zoom}`);
    assert.equal((await state()).undoLabel, 'Move block');
    await page.key('z', { ctrl: true });
    await page.waitFor(`window.__fb.store.getState().graph.nodes.find((n) => n.id === ${JSON.stringify(id)}).x === ${x0}`);
  });

  test('Delete removes the selected block and its connections; undo restores both', async () => {
    await open();
    const r = await page.rect('.blk:nth-child(2)');
    await page.click(r.cx, r.cy);
    await page.waitFor('window.__fb.store.getState().selection.nodes.size === 1');
    await page.key('Delete');
    await page.waitFor('window.__fb.store.getState().graph.nodes.length === 4');
    assert.ok((await state()).edges < 4);
    await page.key('z', { ctrl: true });
    await page.waitFor('window.__fb.store.getState().graph.nodes.length === 5 && window.__fb.store.getState().graph.edges.length === 4');
  });

  test('command palette opens with Ctrl+K, filters commands, closes with Escape', async () => {
    await open();
    await clickEmptyCanvas();
    await page.key('k', { ctrl: true });
    await page.waitFor('document.querySelector("#palette[open]")');
    await page.type('auto layout');
    await page.waitFor('document.querySelector("#pal-list .pal-item") && /Auto layout/.test(document.querySelector("#pal-list .pal-item").textContent)');
    await page.key('Escape');
    await page.waitFor('!document.querySelector("#palette[open]")');
  });

  test('toolbar menus open anchored under their button', async () => {
    await open();
    await page.clickSelector('#btn-layout');
    await page.waitFor('document.querySelector(".menu")');
    await page.sleep(50);
    const b = await page.rect('#btn-layout'); const m = await page.rect('.menu');
    assert.ok(m.y >= b.y + b.h, `menu top ${m.y} should be below button bottom ${b.y + b.h}`);
    assert.ok(Math.abs(m.x - Math.max(8, b.x)) < 2, `menu left ${m.x} should align with button left ${b.x}`);
    await page.key('Escape');
  });

  test('Settings sheet focuses its first control, like legacy Sheets.open', async () => {
    await open();
    await page.clickSelector('#btn-settings');
    await page.waitFor('document.querySelector("#sheet[open]")');
    await page.waitFor('document.activeElement && document.activeElement.textContent === "Automatic"', 2000);
    await page.key('Escape');
  });

  test('Mermaid pane: typing a new connection reconciles into the graph', async () => {
    await open();
    await sideTab('Mermaid');
    await page.waitFor('document.getElementById("mm-text")');
    await page.clickSelector('#mm-text');
    await page.key('End', { ctrl: true });
    await page.key('Enter');
    await page.type('    Dashboard --> Reports');
    await page.waitFor('window.__fb.store.getState().graph.nodes.some((n) => n.label === "Reports")', 4000);
    const s = await state();
    assert.equal(s.nodes, 6);
    assert.equal(s.edges, 5);
  });

  test('Rich Memory: attach a text note to a block from the inspector; it lists in the Memory tab', async () => {
    await open();
    const r = await page.rect('.blk:nth-child(2)');
    await page.click(r.cx, r.cy);
    await page.waitFor('[...document.querySelectorAll("#inspector .btn.plain")].some((b) => b.textContent === "Text")');
    await page.eval(S(() => [...document.querySelectorAll('#inspector .btn.plain')].find((b) => b.textContent === 'Text').click()));
    // The form focuses its Title field on the next frame (and the inspector scrolls to it) — wait
    // for that instead of clicking a rect that can move under the pointer.
    await page.waitFor('document.activeElement === document.querySelector("#inspector input[placeholder=Title]")');
    await page.type('Capacity notes');
    await page.eval(S(() => [...document.querySelectorAll('#inspector .btn.primary')].find((b) => b.textContent === 'Save').click()));
    await page.waitFor('[...document.querySelectorAll("#inspector .conn-row")].some((r) => r.textContent.includes("Capacity notes"))', 5000);
    await sideTab('Memory');
    await page.waitFor('[...document.querySelectorAll("#sidebar .tree .row")].some((r) => r.textContent.includes("Capacity notes"))', 5000);
  });

  test('Rich Memory in AI: CAG summary + RAG blocks, safe citation chips that reveal their source', async () => {
    await open();
    const r = await page.eval(S(async () => {
      const { Memory } = await import('/src/features/editor/memory/memory.js');
      const { renderMarkdown } = await import('/src/features/editor/ai/stores.js');
      const g = window.__fb.store.getState().graph;
      await Memory.refreshSummary(g, 'project'); // AI unavailable in the harness → local heuristic summary
      const cag = await Memory.cagBlock(g, 'project');
      const rag = await Memory.ragBlock('what does the dashboard do', g.nodes.map((n) => n.id));
      const html = renderMarkdown('See [[mem_abc-1]] and <script>alert(1)</script>');
      const modelLoaded = performance.getEntriesByType('resource').some((e) => /transformers/.test(e.name));
      return { cag, rag, html, modelLoaded };
    }));
    assert.match(r.cag, /System summary \(may be slightly stale\):\n.+5 blocks, 4 connections/);
    assert.equal(r.rag, '', 'nothing indexed in scope → no RAG block');
    assert.equal(r.modelLoaded, false, 'the embedding model is not downloaded when nothing is indexed');
    assert.match(r.html, /<button type="button" class="cite-chip" data-mem="mem_abc-1"/);
    assert.ok(!r.html.includes('<script>') && r.html.includes('&lt;script&gt;'), 'markdown stays escaped');

    // a citation in a chat answer opens the memory item's block
    const target = await page.eval(S(async () => {
      const { Memory } = await import('/src/features/editor/memory/memory.js');
      const { ChatStore } = await import('/src/features/editor/ai/stores.js');
      const s = window.__fb.store.getState(); const node = s.graph.nodes[3];
      const it = await Memory.addText('node', node.id, 'Retention policy', 'Keep 90 days');
      ChatStore.add(s.graph.project.id, { role: 'model', text: `Retention is covered in [[${it.id}]].`, mode: 'ask' });
      return node.id;
    }));
    await sideTab('Chat');
    await page.waitFor('document.querySelector("#sidebar .cite-chip")');
    await page.clickSelector('#sidebar .cite-chip');
    await page.waitFor(`window.__fb.store.getState().selection.nodes.has(${JSON.stringify(target)})`, 4000);
  });

  test('modules: double-click enters a collapsed module (crumbs); Escape climbs one level at a time', async () => {
    await open('g=fixture');
    // fixture: "AI Gateway" is expanded in place at the root; "Provider pool" is collapsed inside it
    const m = await page.eval(S(() => { const g = window.__fb.store.getState().graph; const inner = g.modules.find((x) => x.collapsed); return { id: inner.id, nodeId: inner.nodeId, parent: g.nodes.find((n) => n.id === inner.nodeId).parent }; }));
    const r = await page.rect(`.blk[data-id="${m.nodeId}"]`);
    assert.ok(r, 'collapsed module block visible inside its expanded parent frame');
    await page.dblclick(r.cx, r.cy);
    await page.waitFor(`window.__fb.store.getState().context.activeModuleId === ${JSON.stringify(m.id)} && !document.getElementById("crumbs").classList.contains("hidden")`, 4000);
    await clickEmptyCanvas();
    await page.key('Escape');
    await page.waitFor(`window.__fb.store.getState().context.activeModuleId === ${JSON.stringify(m.parent)}`, 4000);
    await page.key('Escape');
    await page.waitFor('window.__fb.store.getState().context.activeModuleId === null', 4000);
  });

  test('AI proposal previews on the canvas without changing the graph, and Escape rejects it', async () => {
    await open();
    await page.eval(S(() => {
      const g = window.__fb.store.getState().graph;
      window.__fb.actions.previewProposal({ summary: 'Add a cache', operations: [{ op: 'createNode', args: { tempId: 'c1', label: 'Cache', type: 'Database' } }, { op: 'createEdge', args: { source: g.nodes[0].id, target: 'c1', label: 'reads' } }] }, 'add a cache');
    }));
    await page.waitFor('window.__fb.store.getState().editorMode === "proposal" && document.querySelector("#banner .mode-banner") && document.getElementById("ai-sheet")');
    assert.equal((await state()).nodes, 5, 'live graph untouched while previewing');
    assert.ok(await page.eval('[...document.querySelectorAll(".blk .diff-tag")].length >= 1'), 'proposed block is tagged on canvas');
    await clickEmptyCanvas();
    await page.key('Escape');
    await page.waitFor('window.__fb.store.getState().editorMode === "live"');
    assert.equal((await state()).nodes, 5);
  });

  test('3D view: D enters WebGL 3D (depth layers, HUD), 1–4 switch depth modes, D returns to 2D', async (t) => {
    const cdn = await fetch('https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js', { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (!cdn) { t.skip('cdn.jsdelivr.net unreachable — 3D loads three.js from there'); return; }
    await open();
    await clickEmptyCanvas();
    await page.key('d');
    await page.waitFor('document.querySelector("#stage.v3d.v3d-live") && document.querySelector("#btn-3d.on")', 30000);
    const v = await page.eval(S(() => {
      const c = document.querySelector('#v3d-host canvas');
      return { gl: !!(c.getContext('webgl2') || c.getContext('webgl')), size: c.width > 0 && c.height > 0, sr: document.querySelectorAll('#v3d-host .sr-only li').length, title: document.querySelector('.v3d-info h3 span').textContent, info: document.querySelector('.v3d-info p').textContent };
    }));
    assert.ok(v.gl && v.size, 'WebGL canvas is live');
    assert.equal(v.sr, 5, 'every block is in the 3D scene');
    assert.equal(v.title, 'Layers');
    assert.match(v.info, /floors/);
    await page.key('3');
    await page.waitFor('document.querySelector(".v3d-info h3 span").textContent === "Impact"');
    await page.key('1');
    await page.waitFor('document.querySelector(".v3d-info h3 span").textContent === "Flat"');
    await page.key('d');
    await page.waitFor('!document.querySelector("#stage.v3d") && !document.querySelector("#btn-3d.on")', 5000);
    assert.equal(await page.eval('window.__fb.store.getState().viewports.__view3d.mode'), 'flat', '3D mode persists with the project');
  });

  test('plan gating: GLB export on the Free plan asks to upgrade instead of exporting', async (t) => {
    const cdn = await fetch('https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js', { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (!cdn) { t.skip('cdn.jsdelivr.net unreachable'); return; }
    await open('plan=free');
    await page.clickSelector('#btn-3d');
    await page.waitFor('document.querySelector("#stage.v3d-live")', 30000);
    await page.clickSelector('.v3d-actions button[aria-label="Export GLB 3D model"]');
    await page.waitFor('window.__fb.upgrades.length === 1');
    assert.match(await page.eval('window.__fb.upgrades[0].action'), /3D review/);
  });

  test('compact (<= 900px): navigator and inspector are drawers — closed on load, one at a time, tap outside closes', async () => {
    const shown = () => page.eval(S(() => ['#sidebar', '#inspector', '.fb-drawer-scrim'].map((s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; })));
    try {
      await page.resize(375, 800);
      await open();
      assert.deepEqual(await shown(), [false, false, false], 'the canvas is visible on load');
      const overlap = await page.eval(S(() => {
        const title = document.querySelector('.toolbar .title-wrap').getBoundingClientRect();
        const next = [...document.querySelectorAll('.toolbar button')].find((b) => b.getBoundingClientRect().left >= title.left + 1 && !b.closest('.title-wrap'));
        return { titleRight: title.right, titleWidth: title.width, nextLeft: next.getBoundingClientRect().left };
      }));
      assert.ok(overlap.titleWidth >= 60 && overlap.titleRight <= overlap.nextLeft + 0.5, `toolbar title doesn't paint over the next buttons: ${JSON.stringify(overlap)}`);
      await page.clickSelector('#btn-sidebar');
      await page.waitFor('getComputedStyle(document.querySelector("#sidebar")).display !== "none"');
      // The toolbar scrolls at this width; the inspector toggle may sit outside the visible strip.
      await page.eval(S(() => document.getElementById('btn-inspector').click()));
      await page.waitFor('getComputedStyle(document.querySelector("#inspector")).display !== "none"');
      assert.deepEqual(await shown(), [false, true, true], 'opening one drawer closes the other');
      await page.click(30, 500); // beside the inspector drawer: the scrim
      await page.waitFor('!document.querySelector(".fb-drawer-scrim")');
      assert.deepEqual(await shown(), [false, false, false]);
    } finally {
      await page.resize(1440, 900);
    }
    await page.waitFor('getComputedStyle(document.querySelector("#sidebar")).display !== "none" && getComputedStyle(document.querySelector("#inspector")).display !== "none"');
  });

  test('no uncaught page errors during the run', () => {
    assert.deepEqual(page.errors, []);
  });
});

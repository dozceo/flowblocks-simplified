/* Browser tests for the real EditorPage: autosave to the (fake) cloud, conflict on save, and both
 * conflict resolutions end to end. Only Firebase-backed modules are swapped (Vite aliases below);
 * the store, autosave controller, editor shell and sheets are the production code. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { findChrome, launch } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fake = (f) => path.join(root, 'tests/e2e/fakes', f);
const browser = findChrome();
let server, base, page;

before(async () => {
  if (!browser) return;
  server = await createServer({
    root, logLevel: 'error', server: { port: 5499, strictPort: false, host: '127.0.0.1' },
    optimizeDeps: { entries: ['tests/e2e/page.html'] }, // don't scan app pages the fakes don't cover
    resolve: {
      alias: [
        { find: /^\.\.\/services\/projectService\.js$/, replacement: fake('projectService.js') },
        { find: /^\.\.\/services\/billingService\.js$/, replacement: fake('billingService.js') },
        { find: /^\.\.\/features\/auth\/AuthContext\.jsx$/, replacement: fake('auth.jsx') }
      ]
    }
  });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
  page = await launch({ width: 1440, height: 900 });
});
after(async () => { if (page) await page.close(); if (server) await server.close(); });

async function open(query = '') {
  await page.goto('about:blank'); await page.sleep(50);
  await page.send('Storage.clearDataForOrigin', { origin: base, storageTypes: 'all' });
  await page.goto(`${base}/tests/e2e/page.html${query ? `?${query}` : ''}`);
  await page.waitFor('document.querySelectorAll(".blk").length > 0 && !document.querySelector(".launch")', 90000);
}
const svc = () => page.eval('JSON.parse(JSON.stringify({ saves: window.__svc.saves, rev: window.__svc.projects.get("p1").revision, nodes: JSON.parse(window.__svc.projects.get("p1").serializedState).graph.nodes.length, versions: JSON.parse(window.__svc.projects.get("p1").serializedState).versions.map((v) => ({ name: v.name, auto: v.auto, nodes: v.snapshot && v.snapshot.nodes.length })) }))');
const saveLabel = () => page.eval('(document.querySelector(".save-status, #save-status, [data-save-status]") || {}).textContent || document.body.innerText.match(/Saved locally[^\\n]*|Saving…|Saved|Conflict[^\\n]*|Editing…/)?.[0] || ""');
const clickButton = (label) => page.eval((l) => [...document.querySelectorAll('button')].find((b) => b.textContent === l).click(), label);

describe('EditorPage (real page, fake cloud)', { skip: browser ? false : 'no Chrome/Edge installed (set CHROME_PATH)' }, () => {
  test('an edit autosaves once to the cloud on the next revision', async () => {
    await open();
    assert.deepEqual((await svc()).saves, [], 'opening a project writes nothing');
    const r = await page.rect('#stage');
    await page.click(r.x + r.w / 2, r.y + r.h - 120); await page.key('n');
    await page.waitFor('window.__svc.saves.length === 1', 8000);
    await page.sleep(1500);
    const s = await svc();
    assert.equal(s.saves.length, 1, 'coalesced into one write');
    assert.equal(s.saves[0].revision, 3);
    assert.equal(s.rev, 4);
    assert.equal(s.nodes, 3);
    assert.match(await saveLabel(), /Saved/);
  });

  test('a conflict on save opens the sheet; "keep this device" rebases and keeps the cloud copy as a snapshot', async () => {
    await open();
    await page.eval('window.__svc.conflictNext = true');
    const r = await page.rect('#stage');
    await page.click(r.x + r.w / 2, r.y + r.h - 120); await page.key('n');
    await page.waitFor('document.querySelector(".conflict-sheet .conflict-sheet__review")', 8000);
    assert.match(await page.eval('document.querySelector(".conflict-sheet").innerText'), /this device added/);
    await clickButton('Keep this device’s version');
    await page.waitFor('!document.querySelector(".conflict-sheet") && window.__svc.projects.get("p1").revision === 4', 8000);
    const s = await svc();
    assert.equal(s.saves.at(-1).revision, 3, 'saved on top of the reviewed cloud revision');
    assert.equal(s.nodes, 3);
    assert.equal(s.versions.length, 1);
    assert.equal(s.versions[0].auto, true);
    assert.equal(s.versions[0].nodes, 2, 'the replaced cloud graph is kept as a recovery snapshot');
  });

  test('opening with a conflict pauses sync; "load the cloud version" swaps the graph and keeps this device\'s copy', async () => {
    await open('open=conflict');
    await page.waitFor('document.querySelector(".conflict-sheet .conflict-sheet__review")', 8000);
    assert.equal(await page.eval('document.querySelectorAll(".blk").length'), 3, 'the local copy is on screen');
    assert.deepEqual((await svc()).saves, [], 'nothing written while the conflict is open');
    await clickButton('Load the cloud version');
    await page.waitFor('document.querySelectorAll(".blk").length === 2 && window.__svc.saves.length === 1', 10000);
    const s = await svc();
    assert.equal(s.saves[0].revision, 3);
    assert.equal(s.nodes, 2, 'cloud graph kept');
    assert.equal(s.versions.length, 1);
    assert.equal(s.versions[0].nodes, 3, 'this device\'s graph kept as a recovery snapshot');
  });

  test('"decide later" leaves a banner that reopens the sheet', async () => {
    await open('open=conflict');
    await page.waitFor('document.querySelector(".conflict-sheet")', 8000);
    await clickButton('Decide later');
    await page.waitFor('document.querySelector(".sync-alert__action")');
    await page.eval('document.querySelector(".sync-alert__action").click()');
    await page.waitFor('document.querySelector(".conflict-sheet")');
  });

  test('while a page-level modal is open, the keyboard never edits the graph behind it and focus stays in the modal', async () => {
    await open();
    await page.eval('window.__svc.conflictNext = true');
    const blk = await page.rect('.blk');
    await page.click(blk.cx, blk.cy); // select a block: Tab would add a connected one, Backspace delete it
    const r = await page.rect('#stage');
    await page.click(r.x + r.w / 2, r.y + r.h - 120); await page.key('n'); // edit → save → conflict
    await page.waitFor('document.querySelector(".conflict-sheet .conflict-sheet__review")', 8000);
    await page.eval('document.querySelector(".blk").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))'); // no-op focus poke
    const before = await page.eval('document.querySelectorAll(".blk").length');
    for (let i = 0; i < 6; i++) {
      await page.key('Tab');
      assert.ok(await page.eval('document.querySelector(".conflict-sheet").contains(document.activeElement)'), `focus escaped the modal after ${i + 1} Tab(s)`);
    }
    await page.key('Tab', { shift: true });
    assert.ok(await page.eval('document.querySelector(".conflict-sheet").contains(document.activeElement)'), 'Shift+Tab stays inside too');
    await page.key('n'); await page.key('Backspace'); await page.key('Delete');
    await page.sleep(300);
    assert.equal(await page.eval('document.querySelectorAll(".blk").length'), before, 'graph unchanged behind the modal');
  });

  test('no uncaught page errors', () => { assert.deepEqual(page.errors, []); });
});

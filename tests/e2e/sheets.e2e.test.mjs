/* Browser tests for page-level sheets (tests/e2e/sheets.html). Same zero-dependency CDP driver as
 * editor.e2e.test.mjs; skips cleanly without a local Chrome/Edge. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { findChrome, launch } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const browser = findChrome();
let server, base, page;

before(async () => {
  if (!browser) return;
  server = await createServer({ root, logLevel: 'error', server: { port: 5299, strictPort: false, host: '127.0.0.1' } });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
  page = await launch({ width: 1440, height: 900 });
});
after(async () => { if (page) await page.close(); if (server) await server.close(); });

const open = async (kase, width = 1440) => {
  await page.resize(width, 900);
  await page.goto(`${base}/tests/e2e/sheets.html?case=${kase}`);
  await page.waitFor('document.querySelector(".conflict-sheet")', 60000);
};
const text = () => page.eval('document.querySelector(".conflict-sheet").innerText');
const clickButton = (label) => page.eval((l) => [...document.querySelectorAll('.conflict-sheet button')].find((b) => b.textContent === l).click(), label);

describe('ConflictSheet', { skip: browser ? false : 'no Chrome/Edge installed (set CHROME_PATH)' }, () => {
  test('reviews both sides and hands the reviewed cloud revision to "keep this device"', async () => {
    await open('conflict');
    await page.waitFor('document.querySelector(".conflict-sheet__review")');
    const t = await text();
    assert.match(t, /Cloud\s+2 blocks · 1 connection/);
    assert.match(t, /This device\s+3 blocks · 1 connection/);
    assert.match(t, /added “Fraud check”/);
    assert.equal(await page.eval('document.activeElement.textContent'), 'Keep this device’s version', 'focus lands on the primary choice');
    await clickButton('Keep this device’s version');
    await clickButton('Load the cloud version');
    await clickButton('Export this device’s copy');
    await page.key('Escape');
    const calls = await page.eval('JSON.stringify(window.__calls)');
    assert.deepEqual(JSON.parse(calls).map((c) => c.name), ['keepLocal', 'loadCloud', 'export', 'later']);
    assert.equal(JSON.parse(calls)[0].revision, 4);
  });

  test('deleted in the cloud: only "save as new" and export are offered', async () => {
    await open('deleted');
    await page.waitFor('document.querySelector(".conflict-sheet h2").textContent.includes("deleted")');
    const labels = await page.eval('[...document.querySelectorAll(".conflict-sheet button")].map((b) => b.textContent)');
    assert.deepEqual(labels, ['Save as a new project', 'Decide later', 'Export this device’s copy']);
  });

  test('cloud unreachable: explains it and still offers export', async () => {
    await open('error');
    await page.waitFor('document.querySelector(".conflict-sheet .notice.error")');
    assert.match(await text(), /Offline\. You can still export/);
  });

  test('fits a 375px phone without horizontal overflow', async () => {
    await open('conflict', 375);
    await page.waitFor('document.querySelector(".conflict-sheet__review")');
    const m = await page.eval('(() => { const r = document.querySelector(".conflict-sheet").getBoundingClientRect(); return { left: r.left, right: r.right, sw: document.documentElement.scrollWidth, vw: innerWidth }; })()');
    assert.ok(m.left >= 0 && m.right <= m.vw, JSON.stringify(m));
    assert.ok(m.sw <= m.vw, 'no horizontal page scroll');
    await page.screenshot(path.join(process.env.FB_SHOTS || path.join(root, 'node_modules', '.cache'), 'conflict-375.png')).catch(() => {});
  });
});

/* Whole-app smoke test: the PRODUCTION build against the Auth + Firestore emulators and the real
 * firestore.rules, driven in headless Chrome. Covers the critical path end to end:
 *   landing (no Firebase before first paint) → sign up → workspace bootstrap → dashboard →
 *   shell pages at 375 px without horizontal overflow → new project (quota transaction) → editor →
 *   edit → autosave to Firestore → reload → still there → paste-Mermaid import → Free project cap
 *   → upgrade sheet.
 *
 *   npm run test:app        (starts the emulators itself; needs Java and a local Chrome/Edge)
 *
 * Runs as a plain script (exit code) under `firebase emulators:exec`.
 *
 * Known flakiness (not an app bug): the Firestore JS SDK talks to the local emulator over a
 * long-polling WebChannel shim, not native gRPC. Under heavy back-to-back test/emulator churn on
 * one machine (many emulator processes started/stopped in quick succession, lingering TIME_WAIT
 * sockets), the SDK can spend several seconds cycling through multiple WebChannel sessions before
 * a write settles — occasionally past a step's timeout, with the step otherwise silently making no
 * progress (no error, no navigation). Confirmed via CDP network tracing: up to 7 distinct
 * Listen/channel sessions opened/closed within 4s around a single createProject() call, all
 * returning 200. Give the machine a moment between consecutive `npm run test:app` / other emulator
 * suite invocations, or run this one in isolation, if it times out without a clear error. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { findChrome, launch } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
if (!findChrome()) { console.log('skip: no Chrome/Edge installed (set CHROME_PATH)'); process.exit(0); }

Object.assign(process.env, {
  VITE_USE_FIREBASE_EMULATORS: 'true', VITE_FIREBASE_PROJECT_ID: 'demo-flowblocks', VITE_FIREBASE_API_KEY: 'demo-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'demo-flowblocks.firebaseapp.com', VITE_FIREBASE_APP_ID: '1:1:web:1', VITE_FIREBASE_MEASUREMENT_ID: ''
});
const outDir = path.join(root, 'node_modules/.cache/app-emulator-dist');
await build({ root, logLevel: 'error', build: { outDir, emptyOutDir: true } });
const server = await preview({ root, logLevel: 'error', build: { outDir }, preview: { port: 5697, strictPort: false, host: '127.0.0.1' } });
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const page = await launch({ width: 1280, height: 860 });
const step = (m) => console.log(`ok  ${m}`);
const until = (expr, ms = 20000) => page.waitFor(expr, ms);
const clickText = (text, sel = 'button') => page.eval((t, s) => { const b = [...document.querySelectorAll(s)].find((x) => x.textContent.trim() === t && !x.disabled); if (!b) throw new Error(`no ${s} "${t}"`); b.click(); }, text, sel);
const setInput = (sel, value) => page.eval((s, v) => {
  const el = document.querySelector(s); const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true }));
}, sel, value);

try {
  // Landing + login must not depend on the Firebase SDK to render. Deterministic version of "Firebase
  // is off the first-paint path": block the vendor-firebase chunk outright and require both pages
  // to paint anyway. (Timing FCP against the chunk's request start was racy — React may run the
  // AuthProvider effect that starts the dynamic import before the browser records first paint.)
  const html = await (await fetch(`${base}/`)).text();
  assert.doesNotMatch(html, /modulepreload[^>]*vendor-firebase/, 'the entry does not preload Firebase');
  await page.send('Network.enable');
  await page.send('Network.setBlockedURLs', { urls: ['*vendor-firebase*'] });
  await page.goto(`${base}/`);
  await until('document.querySelector("iframe[title=\'FlowBlocks landing page\']") && performance.getEntriesByName("first-contentful-paint").length', 20000);
  await page.goto(`${base}/login`);
  await until('document.querySelector("input[type=email]") && [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Create account")', 20000);
  await page.send('Network.setBlockedURLs', { urls: [] });
  page.errors.length = 0; // the blocked chunk's load failure is expected here
  step('landing and login render with the Firebase SDK blocked');

  // The frozen legacy editor stays in the repo (test oracle) but is not part of the deployed site.
  const legacy = await (await fetch(`${base}/legacy/flowblocks.html`)).text();
  assert.ok(!legacy.includes('const FB = {};'), 'legacy editor must not be served from the app origin');
  assert.ok((await (await fetch(`${base}/legacy/landingpage.html`)).text()).length > 10_000, 'the landing page still is');
  step('legacy editor not deployed; landing page is');

  // Sign up.
  await page.goto(`${base}/login`);
  await until('[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Create account")');
  await clickText('Create account');
  await until('document.querySelector("h1")?.textContent === "Create account"');
  await setInput('input[type=email]', `e2e+${Date.now()}@example.test`);
  await setInput('input[type=password]', 'correct-horse-battery');
  await page.eval('document.querySelector("form").requestSubmit()');
  await until('location.pathname === "/app" && [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "New project")', 30000);
  step('sign up → workspace bootstrap → dashboard');

  // Shell pages on a phone: no horizontal page scroll.
  await page.resize(375, 780);
  for (const route of ['/app', '/billing', '/plans', '/settings']) {
    await page.goto(`${base}${route}`);
    await until('document.querySelector("main, .home, .panel") && !document.querySelector(".launch")', 30000);
    await page.sleep(400);
    const m = await page.eval('({ sw: document.documentElement.scrollWidth, vw: innerWidth })');
    assert.ok(m.sw <= m.vw, `${route} overflows horizontally at 375px (${m.sw} > ${m.vw})`);
  }
  await page.resize(1280, 860);
  step('dashboard, billing, plans and settings fit a 375px phone');
  await page.goto(`${base}/app`);
  await until('[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "New project" && !b.disabled)', 30000);

  // Create a project (quota transaction under the real rules) → editor.
  await clickText('New project');
  await until('/^\\/app\\/[^/]+$/.test(location.pathname) && document.getElementById("stage") && !document.querySelector(".launch")', 30000);
  const projectPath = await page.eval('location.pathname');
  step(`new project → editor (${projectPath})`);

  // Edit → autosave → reload → still there.
  const r = await page.rect('#stage');
  await page.click(r.x + r.w / 2, r.y + r.h / 2);
  await page.key('n');
  await until('document.querySelectorAll(".blk").length === 1');
  await until('/Saved/.test(document.body.innerText) && !/Saving|Editing/.test(document.body.innerText)', 15000);
  await page.goto(`${base}${projectPath}`);
  await until('document.querySelectorAll(".blk").length === 1 && !document.querySelector(".launch")', 30000);
  step('edit autosaved to Firestore and survives a reload');

  // Paste Mermaid (the "already have a codebase?" path) → a new project with the parsed system.
  await page.goto(`${base}/app`);
  await until('[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Paste Mermaid" && !b.disabled)', 30000);
  await clickText('Paste Mermaid');
  await until('document.querySelector(".gh-paste-textarea")');
  await setInput('.gh-paste-textarea', ['```mermaid', 'flowchart LR', '  api[Payments API] --> ledger[(Ledger)]', '  api --> fraud{Fraud check}', '```'].join('\n'));
  await page.eval(() => [...document.querySelectorAll('.gh-modal button')].find((b) => b.textContent.trim() === 'Paste Mermaid').click());
  await until('/^\\/app\\/[^/]+$/.test(location.pathname) && document.querySelectorAll(".blk").length === 3 && !document.querySelector(".launch")', 30000);
  await until('/Saved/.test(document.body.innerText) && !/Saving|Editing/.test(document.body.innerText)', 15000);
  step('paste Mermaid → new project with the parsed blocks, saved');

  // Free cap: one more project fits, the fourth opens the upgrade sheet.
  for (let i = 0; i < 1; i++) {
    await page.goto(`${base}/app`);
    await until('[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "New project" && !b.disabled)', 30000);
    await clickText('New project');
    await until('/^\\/app\\/[^/]+$/.test(location.pathname)', 30000);
  }
  await page.goto(`${base}/app`);
  await until('[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "New project" && !b.disabled)', 30000);
  await clickText('New project');
  await until('document.querySelector(".upgrade-sheet")', 10000);
  assert.equal(await page.eval('location.pathname'), '/app');
  step('Free cap: the 4th project opens the upgrade sheet');

  const errors = page.errors.filter((e) => !/analytics|measurement/i.test(e));
  assert.deepEqual(errors, [], 'no uncaught page errors');
  step('no uncaught page errors');
  console.log('all app checks passed');
} catch (err) {
  console.error('FAILED:', err.message);
  try { await page.screenshot(path.join(root, 'node_modules/.cache/app-emulator-failure.png')); console.error('screenshot: node_modules/.cache/app-emulator-failure.png'); } catch { /* ignore */ }
  process.exitCode = 1;
} finally {
  await page.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(process.exitCode || 0);

/* Minimal, dependency-free Chrome DevTools Protocol driver for the editor E2E suite.
 * Launches the locally installed Chrome/Edge headless (set CHROME_PATH to override), talks CDP over
 * Node's built-in WebSocket, and exposes just what the tests need: navigate, evaluate, real (trusted)
 * mouse + keyboard input, viewport sizing and screenshots. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean);

export function findChrome() { return CANDIDATES.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null; }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Launch a fresh headless browser (own temp profile) and return a connected page session. */
export async function launch({ width = 1440, height = 900 } = {}) {
  const exe = findChrome();
  if (!exe) throw Object.assign(new Error('No Chrome/Edge found (set CHROME_PATH).'), { code: 'NO_BROWSER' });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-'));
  const proc = spawn(exe, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', '--mute-audio',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', 'about:blank'
  ], { stdio: 'ignore' });
  // Chrome writes the chosen port to DevToolsActivePort in the profile directory.
  const portFile = path.join(profile, 'DevToolsActivePort');
  let port = null;
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]); } catch { /* not yet */ } }
  if (!port) { proc.kill(); throw new Error('Chrome did not start (no DevToolsActivePort).'); }
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  const session = await connect(page.webSocketDebuggerUrl);
  await session.send('Page.enable'); await session.send('Runtime.enable');
  await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  session.close = async () => {
    try { session.ws.close(); } catch { /* closed */ }
    proc.kill();
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* profile still locked on Windows; temp dir is fine */ }
  };
  return session;
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let seq = 0; const pending = new Map(); const events = [];
  const errors = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(typeof m.data === 'string' ? m.data : m.data.toString());
    if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result); return; }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    events.push(msg);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });

  const s = {
    ws, send, errors,
    async goto(url, { waitFor } = {}) {
      await send('Page.navigate', { url });
      if (waitFor) await s.waitFor(waitFor, 20000);
    },
    /** Evaluate an expression (or a function source + args) in the page; awaits promises. */
    async eval(fnOrExpr, ...args) {
      const expression = typeof fnOrExpr === 'function' ? `(${fnOrExpr.toString()})(...${JSON.stringify(args)})` : fnOrExpr;
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`page error: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
      return r.result.value;
    },
    /** Poll a page expression until truthy (coerced to boolean — DOM nodes can't cross CDP by value). */
    async waitFor(expr, timeout = 8000) {
      const t0 = Date.now();
      for (;;) {
        let v = false;
        try { v = await s.eval(`(() => { try { return !!(${expr}); } catch { return false; } })()`); } catch { /* page navigating / reloading */ }
        if (v) return v;
        if (Date.now() - t0 > timeout) throw new Error(`timed out waiting for: ${expr}`);
        await sleep(60);
      }
    },
    sleep,
    async rect(selector) { return s.eval((sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, selector); },
    /* ---- trusted input ---- */
    async mouse(type, x, y, { button = 'left', buttons, clickCount = 1, modifiers = 0 } = {}) {
      await send('Input.dispatchMouseEvent', { type, x, y, button, buttons: buttons ?? (type === 'mouseReleased' ? 0 : button === 'left' ? 1 : 0), clickCount, modifiers });
    },
    async click(x, y, opts = {}) { await s.mouse('mouseMoved', x, y, { buttons: 0 }); await s.mouse('mousePressed', x, y, opts); await s.mouse('mouseReleased', x, y, opts); },
    async dblclick(x, y) { await s.click(x, y); await s.mouse('mousePressed', x, y, { clickCount: 2 }); await s.mouse('mouseReleased', x, y, { clickCount: 2 }); },
    async drag(x1, y1, x2, y2, steps = 12) {
      await s.mouse('mouseMoved', x1, y1, { buttons: 0 }); await s.mouse('mousePressed', x1, y1);
      for (let i = 1; i <= steps; i++) { await s.mouse('mouseMoved', x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps); await sleep(16); }
      await s.mouse('mouseReleased', x2, y2);
    },
    async clickSelector(selector) { const r = await s.rect(selector); if (!r) throw new Error(`no element: ${selector}`); await s.click(r.cx, r.cy); },
    /** key: 'n', 'Delete', 'Escape', 'ArrowLeft', 'Enter', '1'… mods: { ctrl, shift, alt, meta } */
    async key(key, mods = {}) {
      const modifiers = (mods.alt ? 1 : 0) | (mods.ctrl ? 2 : 0) | (mods.meta ? 4 : 0) | (mods.shift ? 8 : 0);
      const info = keyInfo(key, mods.shift);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers, key: info.key, code: info.code, windowsVirtualKeyCode: info.vk, text: modifiers & 7 ? undefined : info.text });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, key: info.key, code: info.code, windowsVirtualKeyCode: info.vk });
    },
    async type(text) { for (const ch of text) await send('Input.insertText', { text: ch }); },
    async screenshot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); if (file) fs.writeFileSync(file, Buffer.from(r.data, 'base64')); return r.data; },
    async resize(width, height) { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); }
  };
  await send('Runtime.enable');
  return s;
}

const NAMED = {
  Enter: [13, 'Enter', '\r'], Escape: [27, 'Escape'], Tab: [9, 'Tab'], Backspace: [8, 'Backspace'], Delete: [46, 'Delete'], ' ': [32, 'Space', ' '],
  End: [35, 'End'], Home: [36, 'Home'], ArrowLeft: [37, 'ArrowLeft'], ArrowUp: [38, 'ArrowUp'], ArrowRight: [39, 'ArrowRight'], ArrowDown: [40, 'ArrowDown'],
  '=': [187, 'Equal', '='], '-': [189, 'Minus', '-'], '[': [219, 'BracketLeft', '['], ']': [221, 'BracketRight', ']'], '/': [191, 'Slash', '/'], '!': [49, 'Digit1', '!']
};
function keyInfo(key, shift) {
  if (NAMED[key]) { const [vk, code, text] = NAMED[key]; return { key, code, vk, text }; }
  if (/^[a-z]$/i.test(key)) { const up = key.toUpperCase(); return { key: shift ? up : key.toLowerCase(), code: `Key${up}`, vk: up.charCodeAt(0), text: shift ? up : key.toLowerCase() }; }
  if (/^[0-9]$/.test(key)) return { key, code: `Digit${key}`, vk: key.charCodeAt(0), text: key };
  return { key, code: '', vk: 0, text: key };
}

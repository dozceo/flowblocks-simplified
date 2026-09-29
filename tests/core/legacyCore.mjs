/* Loads the pure FB core straight out of the served legacy editor into an isolated vm realm,
 * so the new engine can be compared against the behavioral source of truth on shared fixtures. */
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const LEGACY = fileURLToPath(new URL('../../public/legacy/flowblocks.html', import.meta.url));
const CORE_BEGIN = 'const FB = {};';
const CORE_END = '/* ---------- DOM helpers ---------- */';

let cached = null;

/** Returns { FB, realm } for the legacy core. Settings is stubbed with the legacy defaults. */
export function loadLegacyFB() {
  if (cached) return cached;
  const html = fs.readFileSync(LEGACY, 'utf8');
  const start = html.indexOf(CORE_BEGIN);
  const end = html.indexOf(CORE_END);
  if (start < 0 || end < 0) throw new Error('Legacy core markers not found in public/legacy/flowblocks.html');
  const source = `'use strict';\n${html.slice(start, end)}\nglobalThis.__FB = FB;`;
  const realm = vm.createContext({
    console: { info() {}, warn() {}, error() {}, debug() {}, log() {} },
    structuredClone,
    Settings: { get: (k) => ({ arrowStyle: 'curved' })[k] }
  });
  vm.runInContext(source, realm, { filename: 'legacy-core.js' });
  cached = { FB: realm.__FB, realm };
  return cached;
}

/** Deterministic clock and RNG, installed in both realms so generated ids and timestamps match. */
export function deterministic(realm, fn) {
  const install = (target) => {
    let t = 1_700_000_000_000;
    let s = 0x2f6b1a3d;
    const saved = { now: target.Date.now, random: target.Math.random };
    target.Date.now = () => (t += 7);
    target.Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
    return () => { target.Date.now = saved.now; target.Math.random = saved.random; };
  };
  const restoreHost = install(globalThis);
  const restoreRealm = install(vm.runInContext('({ Date, Math })', realm));
  try { return fn(); } finally { restoreHost(); restoreRealm(); }
}

/** Converts values from either realm into plain host data (Maps → sorted entry arrays,
 * Sets → arrays, NaN kept) so deepStrictEqual compares content, not prototypes. */
export function plain(v, seen = new Map()) {
  if (v === null || typeof v !== 'object') return v;
  if (seen.has(v)) return seen.get(v);
  const tag = Object.prototype.toString.call(v);
  if (tag === '[object Map]') {
    const out = { __map: [...v.entries()].map(([k, x]) => [plain(k, seen), plain(x, seen)]) };
    if (v.routes) out.routes = plain(v.routes, seen);
    return out;
  }
  if (tag === '[object Set]') return { __set: [...v].map((x) => plain(x, seen)) };
  if (Array.isArray(v)) { const a = []; seen.set(v, a); for (const x of v) a.push(plain(x, seen)); return a; }
  const o = {};
  seen.set(v, o);
  for (const k of Object.keys(v)) o[k] = plain(v[k], seen);
  return o;
}

/** Deep copy into a given realm's object graph via JSON (NaN-safe), so each engine mutates its own input. */
export function copyFor(value) {
  return JSON.parse(JSON.stringify(value, (_, x) => (typeof x === 'number' && Number.isNaN(x) ? '__NaN__' : x)),
    (_, x) => (x === '__NaN__' ? NaN : x));
}

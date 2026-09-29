/* FlowBlocks core — Ids, logging and small utilities.
 * Ported verbatim from public/legacy/flowblocks.html (lines 1304–1308, 1471–1477); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

/* ---------- ids & utils ---------- */
FB.uid = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
/** Ephemeral runtime keys that must never be cloned or persisted on GraphIR. */
FB.EPHEMERAL_KEYS = { __idx: true };


FB.now = () => Date.now();
FB.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
FB.log = (level, msg, data) => {
  const entry = { ts: new Date().toISOString(), level, msg, ...(data || {}) };
  const fn = level === 'ERROR' ? 'error' : level === 'WARN' ? 'warn' : level === 'DEBUG' ? 'debug' : 'info';
  try { console[fn](JSON.stringify(entry)); } catch (_) { /* logging must never throw */ }
};

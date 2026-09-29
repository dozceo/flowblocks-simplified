/* Telemetry must describe behavior, never content: only numbers, booleans and short enum tokens
 * under known keys ever leave the browser. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { errorCode, sanitizeParams, track } from '../src/services/telemetry.js';

test('only numbers, booleans and enum tokens under known keys survive', () => {
  const out = sanitizeParams({
    nodes: 12.6, ms: 340, ok: true,
    reason: 'permission-denied', choice: 'keep_local', feature: 'inspector',
    label: 'Payments API', name: 'secret', prompt: 'design my system',   // unknown keys: dropped
    code: 'Has Spaces', kind: 'x'.repeat(41), mode: 'UPPER'              // not a token: dropped
  });
  assert.deepEqual(out, { nodes: 13, ms: 340, ok: true, reason: 'permission-denied', choice: 'keep_local', feature: 'inspector' });
  assert.deepEqual(sanitizeParams(null), {});
  assert.deepEqual(sanitizeParams({ n: NaN, m: Infinity }), {});
});

test('track sends sanitized params through gtag, rejects odd event names, and never throws', () => {
  const calls = [];
  globalThis.window = { gtag: (...a) => calls.push(a) };
  try {
    track('save_failed', { reason: 'unavailable', label: 'Checkout' });
    track('Bad Event', {});
    track('save_conflict');
    assert.deepEqual(calls, [['event', 'save_failed', { reason: 'unavailable' }], ['event', 'save_conflict', {}]]);
    globalThis.window = { gtag: () => { throw new Error('blocked'); } };
    assert.doesNotThrow(() => track('x_y'));
    globalThis.window = {};
    assert.doesNotThrow(() => track('no_gtag'));
  } finally { delete globalThis.window; }
});

test('errorCode reduces Firebase and custom errors to a short token', () => {
  assert.equal(errorCode({ code: 'functions/resource-exhausted' }), 'resource-exhausted');
  assert.equal(errorCode({ name: 'ProjectLimitError' }), 'projectlimiterror');
  assert.equal(errorCode(new Error('Something with spaces')), 'error');
  assert.equal(errorCode(null), 'unknown');
});

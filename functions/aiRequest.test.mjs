import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_BURST_LIMIT, AI_BURST_WINDOW_MS, AI_MAX_INPUT_CHARS, burstCheck, validateAiRequest } from './aiRequest.js';

test('validateAiRequest normalizes history roles, clamps temperature, keeps the last 6 turns', () => {
  const history = Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'system', text: `t${i}` }));
  const r = validateAiRequest({ prompt: 'hi', system: 'sys', json: 1, temperature: 7, history: [...history, null] });
  assert.equal(r.history.length, 6);
  assert.deepEqual(new Set(r.history.map((m) => m.role)), new Set(['user', 'model']));
  assert.equal(r.history.at(-1).text, 't8');
  assert.equal(r.temperature, 2);
  assert.equal(r.json, true);
  assert.equal(validateAiRequest({ prompt: 'x', temperature: 'hot' }).temperature, 0.3);
  assert.equal(validateAiRequest({ prompt: 'x', temperature: -1 }).temperature, 0);
});

test('validateAiRequest refuses a missing prompt and oversized payloads (counting system + history)', () => {
  assert.throws(() => validateAiRequest({}), (e) => e.code === 'invalid-argument');
  assert.throws(() => validateAiRequest({ prompt: 42 }), (e) => e.code === 'invalid-argument');
  const half = 'x'.repeat(AI_MAX_INPUT_CHARS / 2);
  assert.doesNotThrow(() => validateAiRequest({ prompt: half, system: half }));
  assert.throws(() => validateAiRequest({ prompt: half, system: half, history: [{ role: 'user', text: 'y' }] }),
    (e) => e.code === 'invalid-argument' && e.details.code === 'AI_REQUEST_TOO_LARGE');
});

test('burstCheck allows AI_BURST_LIMIT requests per window, then reports when to retry', () => {
  let usage = {};
  const t0 = 1_000_000;
  for (let i = 0; i < AI_BURST_LIMIT; i++) {
    const r = burstCheck(usage, t0 + i);
    assert.equal(r.accepted, true);
    usage = { ...usage, ...r.fields };
  }
  const blocked = burstCheck(usage, t0 + 1000);
  assert.equal(blocked.accepted, false);
  assert.equal(blocked.retryAfterMs, AI_BURST_WINDOW_MS - 1000);
  const next = burstCheck(usage, t0 + AI_BURST_WINDOW_MS);
  assert.equal(next.accepted, true, 'a new window starts fresh');
  assert.equal(next.fields.burstCount, 1);
  assert.equal(burstCheck(null, t0).accepted, true, 'no usage doc yet');
});

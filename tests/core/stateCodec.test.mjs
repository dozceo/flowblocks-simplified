/* Cloud serializedState encoding: small states stay plain JSON, large ones become gz1:<base64>,
 * and the browser encoder and the Cloud Functions decoder agree byte for byte. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPRESS_OVER, decodeState, encodeState, isEncoded } from '../../src/services/stateCodec.js';
import { decodeStateSync } from '../../functions/stateCodec.js';
import { generateStress } from '../../src/core/graph/index.js';

const big = JSON.stringify({ graph: generateStress('branch', 3000, { varied: true }), versions: [] });

test('small states are stored as plain JSON', async () => {
  const small = JSON.stringify({ graph: { nodes: [{ id: 'a', label: 'Ünïcødé ✓' }] } });
  assert.equal(await encodeState(small), small);
  assert.equal(await decodeState(small), small);
});

test('large states compress ~10x and round-trip exactly (incl. non-ASCII)', async () => {
  const withUnicode = big.replace('Block 1"', 'Blöck — ✓ 1"');
  assert.ok(withUnicode.length > COMPRESS_OVER);
  const stored = await encodeState(withUnicode);
  assert.ok(isEncoded(stored));
  assert.ok(stored.length < withUnicode.length / 5, `encoded ${stored.length} vs ${withUnicode.length}`);
  assert.ok(stored.length < 850_000, 'a Pro-limit project fits the cloud document');
  assert.equal(await decodeState(stored), withUnicode);
});

test('Cloud Functions decode what the browser encodes', async () => {
  const stored = await encodeState(big);
  assert.equal(decodeStateSync(stored), big);
  assert.equal(decodeStateSync('{"plain":true}'), '{"plain":true}');
});

/* Complexity guards, not benchmarks: budgets are ~50x the measured time so slow CI machines pass,
 * but an accidental O(N²)/O(M·E·N) path (like the per-call index rebuild that made analyze take
 * 16 s at 1,000 blocks) fails loudly. Numbers: npm run bench:core. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { analyze, cloneData, generateStress, moduleIO } from '../../src/core/graph/index.js';

const time = (fn) => { const s = performance.now(); fn(); return performance.now() - s; };
const g = generateStress('modules', 1000, { varied: true });

test('analyze on an unindexed 1,000-block graph with modules stays fast', () => {
  const copy = cloneData(g); // no cached index, like AI context / bundles / previews
  const ms = time(() => analyze(copy));
  assert.ok(ms < 500, `analyze took ${ms.toFixed(0)} ms`);
});

test('moduleIO for every module of an unindexed graph builds the index once per call, not per edge', () => {
  const copy = cloneData(g);
  const ms = time(() => { for (const m of copy.modules) moduleIO(copy, m.id); });
  assert.ok(ms < 1000, `moduleIO x${copy.modules.length} took ${ms.toFixed(0)} ms`);
});

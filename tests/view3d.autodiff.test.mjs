import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { autoDiffTransition } from '../src/features/editor/view3d/autoDiff.js';

describe('view3d autoDiffTransition', () => {
  test('entering Compare/proposal flips Layers → Diff and records prior mode', () => {
    const r = autoDiffTransition('layers', null, true, false);
    assert.deepEqual(r, { mode: 'diff', autoDiff: 'layers', changed: true });
  });

  test('already on Diff does not re-enter or overwrite autoDiff', () => {
    const r = autoDiffTransition('diff', null, true, false);
    assert.deepEqual(r, { mode: 'diff', autoDiff: null, changed: false });
  });

  test('leaving Compare restores prior mode so callers know to re-fly the camera', () => {
    const r = autoDiffTransition('diff', 'impact', false, true);
    assert.deepEqual(r, { mode: 'impact', autoDiff: null, changed: true });
  });

  test('steady states report changed:false (no spurious camera flies)', () => {
    assert.equal(autoDiffTransition('layers', null, false, false).changed, false);
    assert.equal(autoDiffTransition('diff', 'layers', true, true).changed, false);
    assert.equal(autoDiffTransition('diff', null, false, true).changed, false);
  });
});

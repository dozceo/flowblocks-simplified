import assert from 'node:assert/strict';
import test from 'node:test';
import { aiRunEvent, nextAISheet } from '../../src/features/editor/ai/proposalSheet.js';

test('Build is not recorded as a Plan run', () => {
  assert.equal(aiRunEvent('ask'), 'ai_ask');
  assert.equal(aiRunEvent('plan'), 'ai_plan');
  assert.equal(aiRunEvent('build'), 'ai_build');
});

test('opening proposal mode keeps a review note already on the sheet', () => {
  const noted = { kind: 'proposal', note: 'This change is large or removes things, so it needs your review.' };
  assert.equal(nextAISheet('proposal', noted), noted);
});

test('opening proposal mode from another sheet shows the proposal', () => {
  const next = nextAISheet('proposal', { kind: 'thinking', title: 'Building', text: 'Designing operations' });
  assert.deepEqual(next, { kind: 'proposal' });
});

test('leaving proposal mode closes the proposal sheet and leaves chat alone', () => {
  assert.equal(nextAISheet('live', { kind: 'proposal', note: 'review' }), null);
  const chat = { kind: 'chat' };
  assert.equal(nextAISheet('live', chat), chat);
});

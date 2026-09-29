import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOCK_SKEW_MS, evaluateInstallClaim } from './installClaim.js';

const t0 = Date.parse('2026-09-29T10:00:00Z');
const at = (ms) => new Date(t0 + ms).toISOString();

test('an installation created or updated during this flow can be linked', () => {
  assert.deepEqual(evaluateInstallClaim({ uid: 'me', stateCreatedAt: t0, installation: { created_at: at(30_000), updated_at: at(30_000) }, existing: null }), { ok: true });
  // Re-installing / changing repo selection on an old installation bumps updated_at.
  assert.deepEqual(evaluateInstallClaim({ uid: 'me', stateCreatedAt: t0, installation: { created_at: at(-86_400_000), updated_at: at(5_000) }, existing: null }), { ok: true });
  // Small clock skew between GitHub and us is tolerated.
  assert.equal(evaluateInstallClaim({ uid: 'me', stateCreatedAt: t0, installation: { updated_at: at(-CLOCK_SKEW_MS + 1000) }, existing: null }).ok, true);
});

test("someone else's installation can't be claimed with your own state", () => {
  // An old installation the caller didn't just create (id guessed/enumerated).
  assert.deepEqual(evaluateInstallClaim({ uid: 'attacker', stateCreatedAt: t0, installation: { created_at: at(-86_400_000), updated_at: at(-3_600_000) }, existing: null }),
    { ok: false, reason: 'not-installed-in-this-flow' });
  // Already linked to another FlowBlocks account — never reassigned, even if recently touched.
  assert.deepEqual(evaluateInstallClaim({ uid: 'attacker', stateCreatedAt: t0, installation: { updated_at: at(10_000) }, existing: { uid: 'victim', status: 'active' } }),
    { ok: false, reason: 'owned-by-another-account' });
  assert.equal(evaluateInstallClaim({ uid: 'me', stateCreatedAt: t0, installation: {}, existing: null }).ok, false, 'no timestamps → refuse');
});

test('re-linking your own installation always works', () => {
  assert.deepEqual(evaluateInstallClaim({ uid: 'me', stateCreatedAt: t0, installation: { updated_at: at(-86_400_000) }, existing: { uid: 'me', status: 'active' } }), { ok: true });
});

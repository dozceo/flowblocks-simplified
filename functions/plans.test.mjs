import test from 'node:test';
import assert from 'node:assert/strict';
import { billingPlanOf, effectivePlan } from './plans.js';

test('effectivePlan: a comp never loses to billing, a higher paid tier still wins', () => {
  assert.equal(effectivePlan(null, 'pro'), 'pro');
  assert.equal(effectivePlan(undefined, undefined), 'free');
  assert.equal(effectivePlan('max', 'free'), 'max', 'cancellation/halt keeps a comped Max');
  assert.equal(effectivePlan('max', 'pro'), 'max', 'renewal of a lower tier keeps the comp');
  assert.equal(effectivePlan('pro', 'max'), 'max', 'paying for more than the comp gets more');
  assert.equal(effectivePlan('bogus', 'pro'), 'pro');
  assert.equal(effectivePlan('pro', 'bogus'), 'pro');
});

test('billingPlanOf: only an authenticated/active paid subscription counts', () => {
  assert.equal(billingPlanOf(null), 'free');
  assert.equal(billingPlanOf({ tier: 'pro', status: 'active' }), 'pro');
  assert.equal(billingPlanOf({ tier: 'max', status: 'authenticated' }), 'max');
  assert.equal(billingPlanOf({ tier: 'max', status: 'cancelled' }), 'free');
  assert.equal(billingPlanOf({ tier: 'max', status: 'halted' }), 'free');
  assert.equal(billingPlanOf({ tier: 'free', status: 'active' }), 'free');
});

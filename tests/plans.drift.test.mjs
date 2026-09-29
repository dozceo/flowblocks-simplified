/* Plan limits live in three places that can't share code: the client mirror
 * (src/features/entitlements.js), the server authority (functions/plans.js) and literal numbers
 * in firestore.rules. This fails the moment any one of them drifts from the others. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLAN_CONFIG, PLAN_PRICE_INR, TRIAL_DAYS as CLIENT_TRIAL_DAYS } from '../src/features/entitlements.js';
import { FREE_LIMITS, PLAN_DEFS, TRIAL_DAYS as SERVER_TRIAL_DAYS, aiLimitFor, githubAnalysisLimitFor } from '../functions/plans.js';

const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const ruleNumber = (re) => { const m = rules.match(re); assert.ok(m, `firestore.rules no longer matches ${re}`); return Number(m[1]); };

test('client entitlements match functions/plans.js', () => {
  assert.equal(CLIENT_TRIAL_DAYS, SERVER_TRIAL_DAYS);
  assert.equal(PLAN_CONFIG.free.nodeLimit, FREE_LIMITS.nodeLimit);
  assert.equal(PLAN_CONFIG.free.versionLimit, FREE_LIMITS.versionLimit);
  assert.equal(PLAN_CONFIG.free.projectLimit, FREE_LIMITS.projectLimit);
  assert.equal(PLAN_CONFIG.pro.nodeEdgeLimit, PLAN_DEFS.pro.nodeEdgeLimit);
  assert.equal(PLAN_CONFIG.max.nodeEdgeLimit, PLAN_DEFS.max.nodeEdgeLimit);
  for (const plan of ['free', 'pro', 'max']) assert.equal(PLAN_CONFIG[plan].aiMonthlyLimit, aiLimitFor(plan), `${plan} AI limit`);
  assert.equal(PLAN_PRICE_INR.pro * 100, PLAN_DEFS.pro.amountPaise);
  assert.equal(PLAN_PRICE_INR.max * 100, PLAN_DEFS.max.amountPaise);
  assert.equal(githubAnalysisLimitFor('max'), null);
});

test('firestore.rules literals match functions/plans.js', () => {
  assert.equal(ruleNumber(/data\.nodeCount <= (\d+)/), FREE_LIMITS.nodeLimit, 'Free block cap');
  assert.equal(ruleNumber(/data\.nodeEdgeCount <= (\d+)/), PLAN_DEFS.pro.nodeEdgeLimit, 'Pro block+connection cap');
  assert.equal(ruleNumber(/data\.versionCount <= (\d+)/), FREE_LIMITS.versionLimit, 'Free named-version cap');
  assert.equal(ruleNumber(/quotaAfter\(uid\) <= (\d+)/), FREE_LIMITS.projectLimit, 'Free project cap');
});

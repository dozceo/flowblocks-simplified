/**
 * Single source of truth for plan pricing and limits on the server. The client mirror lives in
 * src/features/entitlements.js — keep both in sync when these change.
 */
export const TRIAL_DAYS = 7;
export const TRIAL_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;

export const PLAN_DEFS = Object.freeze({
  pro: { amountPaise: 9900, label: 'Pro', nodeEdgeLimit: 6000, aiMonthlyLimit: 100, githubAnalysisMonthlyLimit: 30 },
  max: { amountPaise: 99900, label: 'Max', nodeEdgeLimit: null, aiMonthlyLimit: null, githubAnalysisMonthlyLimit: null }
});

export const FREE_LIMITS = Object.freeze({ nodeLimit: 100, versionLimit: 7, aiMonthlyLimit: 10, projectLimit: 3, githubAnalysisMonthlyLimit: 5 });

export function isPaidTier(tier) {
  return tier === 'pro' || tier === 'max';
}

export function aiLimitFor(plan) {
  if (plan === 'max') return null;
  if (plan === 'pro') return PLAN_DEFS.pro.aiMonthlyLimit;
  return FREE_LIMITS.aiMonthlyLimit;
}

// GitHub repository analysis is read-only/structural, so it's available on every plan — this
// limit meters the expensive call (GitHub API + Cloud Function compute) rather than paywalling
// the feature itself.
export function githubAnalysisLimitFor(plan) {
  if (plan === 'max') return null;
  if (plan === 'pro') return PLAN_DEFS.pro.githubAnalysisMonthlyLimit;
  return FREE_LIMITS.githubAnalysisMonthlyLimit;
}

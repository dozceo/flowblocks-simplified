/** Client mirror of functions/plans.js. Server-side checks (Firestore rules, aiGateway,
 * metering.js) are the actual authority — this module only drives UI gating and copy so the
 * customer sees the right prompt before hitting a server-enforced wall. */
export const TRIAL_DAYS = 7;
export const TRIAL_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;

export const PLAN_CONFIG = Object.freeze({
  free: { ai: true, aiMonthlyLimit: 10, projectLimit: 3, nodeLimit: 100, nodeEdgeLimit: null, versionLimit: 7, threeDFull: false, glbExport: false, snapshotExport: false, moduleExport: false },
  pro: { ai: true, aiMonthlyLimit: 100, projectLimit: null, nodeLimit: null, nodeEdgeLimit: 6000, versionLimit: null, threeDFull: true, glbExport: false, snapshotExport: true, moduleExport: true },
  max: { ai: true, aiMonthlyLimit: null, projectLimit: null, nodeLimit: null, nodeEdgeLimit: null, versionLimit: null, threeDFull: true, glbExport: true, snapshotExport: true, moduleExport: true }
});

export const PLAN_PRICE_INR = Object.freeze({ free: 0, pro: 99, max: 999 });

export function resolvePlan(arg) {
  if (!arg) return 'free';
  if (typeof arg === 'string') return arg.toLowerCase();
  if (typeof arg === 'object' && typeof arg.plan === 'string') return arg.plan.toLowerCase();
  return 'free';
}

export function entitlementsFor(planOrUser = 'free') {
  const plan = resolvePlan(planOrUser);
  return PLAN_CONFIG[plan] || PLAN_CONFIG.free;
}

export function getEntitlement(a, b) {
  const knownKeys = ['ai', 'aiMonthlyLimit', 'projectLimit', 'nodeLimit', 'nodeEdgeLimit', 'versionLimit', 'threeDFull', 'glbExport', 'snapshotExport', 'moduleExport'];
  if (typeof a === 'string' && knownKeys.includes(a)) return entitlementsFor(b)[a];
  if (typeof b === 'string' && knownKeys.includes(b)) return entitlementsFor(a)[b];
  return entitlementsFor(a)[b];
}

export function canUseAI(planOrUser) {
  return getEntitlement(planOrUser, 'ai') === true;
}

export function canCreateProject(planOrUser, projectCount = 0) {
  const limit = getEntitlement(planOrUser, 'projectLimit');
  return limit == null || projectCount < limit;
}

export function canAddBlocksOrConnections(planOrUser, nodeCount, edgeCount) {
  const plan = resolvePlan(planOrUser);
  if (plan === 'max') return true;
  if (plan === 'pro') return nodeCount + edgeCount <= PLAN_CONFIG.pro.nodeEdgeLimit;
  return nodeCount <= PLAN_CONFIG.free.nodeLimit;
}

export function canSaveNamedVersion(planOrUser, namedVersionCount) {
  const limit = getEntitlement(planOrUser, 'versionLimit');
  return limit == null || namedVersionCount < limit;
}

export function canUseFeature(a, b) {
  const isFeatureFirst = typeof a === 'string' && ['ai', '3d', 'threeD', 'threeDFull', 'glbExport', 'snapshotExport', 'moduleExport'].includes(a);
  const feature = isFeatureFirst ? a : b;
  const planOrUser = isFeatureFirst ? b : a;
  if (feature === 'ai') return canUseAI(planOrUser);
  if (feature === '3d' || feature === 'threeD' || feature === 'threeDFull') return getEntitlement(planOrUser, 'threeDFull') === true;
  if (feature === 'glbExport') return getEntitlement(planOrUser, 'glbExport') === true;
  if (feature === 'snapshotExport') return getEntitlement(planOrUser, 'snapshotExport') === true;
  if (feature === 'moduleExport') return getEntitlement(planOrUser, 'moduleExport') === true;
  return true;
}

/** Trial state derived from the users/{uid} profile fields the webhook handler writes on
 * subscription.authenticated. Never used to grant access itself — only to drive Billing/Trial
 * confirmation copy; the actual plan gate is always `profile.plan`/`profile.planStatus`. */
export function trialInfo(profile) {
  const trialing = profile?.planStatus === 'trialing';
  const endsAt = profile?.trialEndsAt || null;
  const daysLeft = endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / (24 * 60 * 60 * 1000))) : null;
  return { trialing, endsAt, daysLeft, trialUsed: !!profile?.trialUsed, trialPlan: profile?.trialPlan || null };
}

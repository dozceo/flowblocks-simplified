export const PLAN_CONFIG = Object.freeze({
  free: {
    ai: false,
    projectLimit: null,
    nodeLimit: null,
    moduleLimit: null,
    threeD: true,
    aiUsageTier: 'none'
  },
  pro: {
    ai: true,
    projectLimit: null,
    nodeLimit: null,
    moduleLimit: null,
    threeD: true,
    aiUsageTier: 'higher'
  },
  max: {
    ai: true,
    projectLimit: null,
    nodeLimit: null,
    moduleLimit: null,
    threeD: true,
    aiUsageTier: 'highest'
  }
});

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
  const knownKeys = ['ai', 'projectLimit', 'nodeLimit', 'moduleLimit', 'threeD', 'aiUsageTier'];
  if (typeof a === 'string' && knownKeys.includes(a)) {
    return entitlementsFor(b)[a];
  }
  if (typeof b === 'string' && knownKeys.includes(b)) {
    return entitlementsFor(a)[b];
  }
  return entitlementsFor(a)[b];
}

export function canUseAI(planOrUser) {
  return getEntitlement(planOrUser, 'ai') === true;
}

export function canCreateProject(planOrUser, projectCount = 0) {
  const limit = getEntitlement(planOrUser, 'projectLimit');
  return limit == null || projectCount < limit;
}

export function canUseFeature(a, b) {
  const isFeatureFirst = typeof a === 'string' && ['ai', '3d', 'threeD'].includes(a);
  const feature = isFeatureFirst ? a : b;
  const planOrUser = isFeatureFirst ? b : a;

  if (feature === 'ai') return canUseAI(planOrUser);
  if (feature === '3d' || feature === 'threeD') return getEntitlement(planOrUser, 'threeD') === true;
  return true;
}

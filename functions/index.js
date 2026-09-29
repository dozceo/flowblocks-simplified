import { initializeApp } from 'firebase-admin/app';
import { onCall, HttpsError } from 'firebase-functions/v2/https';

initializeApp();

export const serviceHealth = onCall({ region: 'us-central1' }, (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  return { ok: true, service: 'flowblocks-beta', timestamp: Date.now() };
});

// Modular future architecture exports
export { aiGateway } from './ai.js';
export { getUsage } from './metering.js';
export { startSubscription, cancelSubscription } from './billing.js';
export { razorpayWebhook } from './webhooks.js';
export { validateCoupon } from './coupons.js';
export { adminTotpStatus, adminTotpEnroll, adminTotpVerify, adminTotpReset, adminLock, adminGetOverview, adminGetGeminiKeyStatus, adminSetGeminiKey } from './admin.js';
export { adminListUsers, adminSetUserPlan } from './adminUsers.js';
export { githubCreateInstallState, githubInstallCallback, githubDisconnect } from './github/installations.js';
export { githubListRepositories, githubListBranches } from './github/repositories.js';
export { githubAnalyzeRepository } from './github/import.js';
export { projectAuditTrigger, versionSnapshotGc } from './projectIntegrity.js';

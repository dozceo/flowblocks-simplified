/* Stand-in for src/services/billingService.js in the page harness. */
export function watchAiUsage(uid, cb) { cb(null); return () => {}; }
export function watchSubscription(uid, cb) { cb(null); return () => {}; }
export function watchInvoices(uid, cb) { cb([]); return () => {}; }

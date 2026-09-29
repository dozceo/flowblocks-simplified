/* Product telemetry — describes behavior, never content.
 *
 * Events go to Google Analytics via window.gtag (defined once Firebase Analytics has loaded; until
 * then, and when blocked, calls are dropped). Parameters are filtered here, not at call sites:
 *   - numbers are sent rounded (counts, durations);
 *   - strings only under ENUM_KEYS, and only as short lowercase tokens (error codes, choices,
 *     feature names) — so a block label, Mermaid text, a note, a project name or an AI prompt can't
 *     slip through even if a caller passes one by mistake.
 * Logging never throws. */

const ENUM_KEYS = new Set(['reason', 'choice', 'feature', 'code', 'mode', 'kind', 'plan']);
const TOKEN = /^[a-z0-9][a-z0-9_:-]{0,39}$/;
const EVENT = /^[a-z][a-z0-9_]{0,39}$/;

/** The parameters that would actually be sent (exported for tests). */
export function sanitizeParams(params) {
  const out = {};
  if (!params || typeof params !== 'object') return out;
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v);
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string' && ENUM_KEYS.has(k) && TOKEN.test(v)) out[k] = v;
  }
  return out;
}

export function track(event, params) {
  try {
    if (!EVENT.test(event) || typeof window === 'undefined' || typeof window.gtag !== 'function') return;
    window.gtag('event', event, sanitizeParams(params));
  } catch { /* telemetry is optional */ }
}

/** Short token for an error code: Firebase codes ('functions/resource-exhausted') → 'resource-exhausted'. */
export const errorCode = (err) => {
  const raw = String(err?.code || err?.name || 'unknown').split('/').pop().toLowerCase();
  return TOKEN.test(raw) ? raw : 'unknown';
};

let errorsThisSession = 0;
/** Uncaught errors and rejections, counted by kind only (no message or stack — those can contain
 * user content). Capped per session so a render loop can't flood analytics. */
export function installGlobalErrorTelemetry() {
  if (typeof window === 'undefined' || window.__fbErrorTelemetry) return;
  window.__fbErrorTelemetry = true;
  const report = (kind) => { if (errorsThisSession++ < 5) track('frontend_error', { kind }); };
  window.addEventListener('error', () => report('error'));
  window.addEventListener('unhandledrejection', () => report('rejection'));
}

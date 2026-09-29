/* External links stored in the graph or in Rich Memory can come from files other people made
 * (module bundles, complete backups, GraphIR imports). Opening a `javascript:` or `data:` URL from
 * the app would run in the app's origin, next to the Firebase session — so only http(s) and mailto
 * ever get opened or stored. */
const ALLOWED = new Set(['http:', 'https:', 'mailto:']);

/** Returns a normalized, safe URL string, or null. Bare hosts ("example.com/x") become https. */
export function safeExternalUrl(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw.replace(/^\/+/, '')}`;
  try {
    const u = new URL(withScheme);
    return ALLOWED.has(u.protocol) ? u.href : null;
  } catch { return null; }
}

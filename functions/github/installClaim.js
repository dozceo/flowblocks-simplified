/**
 * Who may link a GitHub App installation to a FlowBlocks account — pure, unit-tested
 * (installClaim.test.mjs), used by githubInstallCallback.
 *
 * The callback's `installation_id` is just a query parameter, and the App's own credentials can
 * read ANY installation of the App. Checking only the CSRF `state` (which proves which FlowBlocks
 * user started the flow) therefore let a user link someone else's installation — enumerable ids —
 * and read that account's private repositories. Without GitHub user verification (OAuth during
 * install, see functions/github/README.md) the callback now only accepts an installation that:
 *   1. isn't already linked to a different FlowBlocks account, and
 *   2. GitHub reports as created or updated during this install flow (after the state was minted),
 *      i.e. the redirect is the tail of an install/permission change the user just made.
 */
export const CLOCK_SKEW_MS = 2 * 60 * 1000;

/**
 * @param {{ uid: string, stateCreatedAt: number, installation: { created_at?: string, updated_at?: string },
 *           existing: { uid?: string, status?: string } | null }} input
 * @returns {{ ok: true } | { ok: false, reason: 'owned-by-another-account' | 'not-installed-in-this-flow' }}
 */
export function evaluateInstallClaim({ uid, stateCreatedAt, installation, existing }) {
  if (existing && existing.uid && existing.uid !== uid) return { ok: false, reason: 'owned-by-another-account' };
  if (existing && existing.uid === uid) return { ok: true }; // re-linking your own installation (e.g. after an update)
  const touched = Math.max(Date.parse(installation?.created_at || '') || 0, Date.parse(installation?.updated_at || '') || 0);
  if (!touched || touched < stateCreatedAt - CLOCK_SKEW_MS) return { ok: false, reason: 'not-installed-in-this-flow' };
  return { ok: true };
}

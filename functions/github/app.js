import { Octokit } from '@octokit/rest';
import { createAppAuth } from '@octokit/auth-app';
import { defineSecret, defineString } from 'firebase-functions/params';

/**
 * GitHub App auth core. The App's private key never leaves this module: Octokit's
 * `createAppAuth` strategy mints a JWT (app-level) or a short-lived installation access token
 * (installation-level) per request, held only in function memory — nothing is ever persisted to
 * Firestore or handed back to the browser. Mirrors "Secret Custody" in functions/README.md.
 */
const GITHUB_APP_ID = defineSecret('GITHUB_APP_ID');
const GITHUB_APP_PRIVATE_KEY = defineSecret('GITHUB_APP_PRIVATE_KEY');
// Defaulted to '' (rather than left required) so a deploy never blocks on an interactive prompt
// before the GitHub App exists yet — every call site already handles the empty case with a clear
// "not configured" error instead of crashing.
const GITHUB_APP_SLUG = defineString('GITHUB_APP_SLUG', { default: '' });
const APP_BASE_URL = defineString('APP_BASE_URL', { default: '' });

export const GITHUB_APP_SECRETS = [GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY];

function getSecret(secret, envKey) {
  try { const val = secret.value(); if (val) return val; } catch (_) { /* not bound in this env */ }
  return process.env[envKey] || '';
}
function getParam(param, envKey) {
  try { const val = param.value(); if (val) return val; } catch (_) { /* not bound in this env */ }
  return process.env[envKey] || '';
}

function credentials() {
  const appId = getSecret(GITHUB_APP_ID, 'GITHUB_APP_ID');
  const privateKey = getSecret(GITHUB_APP_PRIVATE_KEY, 'GITHUB_APP_PRIVATE_KEY').replace(/\\n/g, '\n');
  if (!appId || !privateKey) throw new Error('GitHub App is not configured on the server yet.');
  return { appId, privateKey };
}

/** App-level client (JWT auth) — used only for install-level lookups like apps.getInstallation. */
export function getAppOctokit() {
  return new Octokit({ authStrategy: createAppAuth, auth: credentials() });
}

/** Installation-scoped client — Octokit mints and refreshes a short-lived installation token
 * internally per request; the token is never stored or returned to the caller. */
export function getInstallationOctokit(installationId) {
  return new Octokit({ authStrategy: createAppAuth, auth: { ...credentials(), installationId: Number(installationId) } });
}

export function installUrl(state) {
  const slug = getParam(GITHUB_APP_SLUG, 'GITHUB_APP_SLUG');
  if (!slug) throw new Error('GITHUB_APP_SLUG is not configured on the server yet.');
  return `https://github.com/apps/${slug}/installations/new?state=${encodeURIComponent(state)}`;
}

export function appBaseUrl() {
  return getParam(APP_BASE_URL, 'APP_BASE_URL');
}

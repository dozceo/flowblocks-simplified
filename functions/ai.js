import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { reserveAiRequest, releaseAiRequest } from './metering.js';
import { AiRequestError, validateAiRequest } from './aiRequest.js';

/**
 * Managed AI gateway: the only place FlowBlocks talks to Gemini. The model key lives solely in
 * this Cloud Function's secret — the browser (and the legacy editor iframe it proxies for) never
 * sees it, matching "remove the personal API-key flow." Mirrors the request/response shape the
 * legacy GeminiAdapter._body()/generate() already use client-side, so the editor's 8 call sites
 * (Ask, Plan, Build, summarization, etc.) don't need their own contract redesigned — only the
 * transport underneath them changes.
 */
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const MODEL = 'gemini-2.5-flash';

function getSecret(secret, envKey) {
  try { const val = secret.value(); if (val) return val; } catch (_) { /* not bound in this env */ }
  return process.env[envKey] || '';
}

/** `req` is already normalized by validateAiRequest (roles, sizes, temperature). */
function buildBody({ system, prompt, json, temperature, history }) {
  const contents = history.map((msg) => ({ role: msg.role, parts: [{ text: msg.text }] }));
  contents.push({ role: 'user', parts: [{ text: prompt }] });
  const body = { contents, generationConfig: { temperature } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (json) body.generationConfig.responseMimeType = 'application/json';
  return body;
}

function textOf(j) {
  try { return (j.candidates[0].content.parts || []).map((p) => p.text || '').join(''); } catch (_) { return ''; }
}

export const aiGateway = onCall({
  region: 'us-central1',
  secrets: [GEMINI_API_KEY],
  timeoutSeconds: 90
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required to use AI.');
  const uid = request.auth.uid;
  let req;
  try { req = validateAiRequest(request.data); }
  catch (err) { if (err instanceof AiRequestError) throw new HttpsError(err.code, err.message, err.details); throw err; }

  const reservation = await reserveAiRequest(uid);
  if (!reservation.accepted && reservation.reason === 'burst') {
    throw new HttpsError('resource-exhausted', 'Too many AI requests in a short time. Try again in a minute.', {
      code: 'AI_RATE_LIMITED', retryAfterMs: reservation.retryAfterMs
    });
  }
  if (!reservation.accepted) {
    throw new HttpsError('resource-exhausted', 'AI request allowance for this billing period is used up.', {
      code: 'AI_LIMIT_REACHED', limit: reservation.limit, periodEnd: reservation.periodEnd
    });
  }

  const key = getSecret(GEMINI_API_KEY, 'GEMINI_API_KEY');
  if (!key) {
    await releaseAiRequest(uid);
    throw new HttpsError('unavailable', 'AI is not configured on the server yet.');
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(buildBody(req)) }
    );
    if (!res.ok) {
      let detail = ''; try { const j = await res.json(); detail = j.error?.message || ''; } catch (_) { /* no body */ }
      await releaseAiRequest(uid);
      if (res.status === 429) throw new HttpsError('resource-exhausted', 'The AI model is rate-limited right now. Try again shortly.');
      throw new HttpsError('internal', `AI request failed${detail ? `: ${detail}` : '.'}`);
    }
    const json = await res.json();
    const text = textOf(json);
    if (!text) { await releaseAiRequest(uid); throw new HttpsError('internal', 'AI returned an empty response.'); }
    return { text, remaining: reservation.remaining, limit: reservation.limit };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    await releaseAiRequest(uid);
    throw new HttpsError('internal', 'Could not reach the AI service.');
  }
});

/**
 * Pure request validation and burst accounting for aiGateway (no Firebase, unit-tested in
 * aiRequest.test.mjs).
 *
 * The monthly allowance counts requests, not tokens. Without a size cap, one "request" could carry
 * megabytes of context — and Max has no monthly cap at all — so these bounds are what keep the
 * Gemini bill proportional to real use. The limits sit comfortably above what the editor sends: the
 * largest real context is ~300 blocks of JSON plus memory, about 150k characters.
 */
export const AI_MAX_INPUT_CHARS = 400_000;
export const AI_MAX_HISTORY = 6;
export const AI_BURST_WINDOW_MS = 60_000;
export const AI_BURST_LIMIT = 20;

export class AiRequestError extends Error {
  constructor(code, message, details) { super(message); this.name = 'AiRequestError'; this.code = code; this.details = details; }
}

const str = (v) => (v == null ? '' : String(v));

/** Normalizes the callable payload; throws AiRequestError('invalid-argument', …) when unusable. */
export function validateAiRequest(data) {
  const d = data && typeof data === 'object' ? data : {};
  if (!d.prompt || typeof d.prompt !== 'string') throw new AiRequestError('invalid-argument', 'A prompt is required.');
  const history = Array.isArray(d.history)
    ? d.history.filter((m) => m && typeof m === 'object')
      .slice(-AI_MAX_HISTORY)
      .map((m) => ({ role: m.role === 'model' || m.role === 'assistant' ? 'model' : 'user', text: str(m.text) }))
    : [];
  const system = str(d.system);
  const temperature = Number.isFinite(d.temperature) ? Math.min(2, Math.max(0, d.temperature)) : 0.3;
  const size = system.length + d.prompt.length + history.reduce((n, m) => n + m.text.length, 0);
  if (size > AI_MAX_INPUT_CHARS) {
    throw new AiRequestError('invalid-argument', 'This request is too large for the AI. Select fewer blocks or narrow the question.', { code: 'AI_REQUEST_TOO_LARGE', size, max: AI_MAX_INPUT_CHARS });
  }
  return { system, prompt: d.prompt, json: !!d.json, temperature, history };
}

/**
 * Fixed-window burst limiter over the fields stored on aiUsage/{uid}. Returns the fields to write
 * back and whether this request may proceed. Failed requests still count toward the burst window
 * (it protects the model endpoint, not the allowance).
 */
export function burstCheck(usage, now) {
  const inWindow = usage && Number.isFinite(usage.burstStart) && now - usage.burstStart < AI_BURST_WINDOW_MS;
  const burstStart = inWindow ? usage.burstStart : now;
  const burstCount = inWindow ? (usage.burstCount || 0) : 0;
  if (burstCount >= AI_BURST_LIMIT) {
    return { accepted: false, retryAfterMs: burstStart + AI_BURST_WINDOW_MS - now, fields: { burstStart, burstCount } };
  }
  return { accepted: true, fields: { burstStart, burstCount: burstCount + 1 } };
}

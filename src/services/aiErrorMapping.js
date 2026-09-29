/**
 * Maps a raw httpsCallable rejection to the Error aiService.generate() throws, with a stable
 * `.code` the UI switches on (AIDock: 'LIMIT' opens the upgrade sheet, others just show the
 * message). Pure — no Firebase, no `import.meta.env` — so it's unit-tested directly without
 * needing Vite (aiErrorMapping.test.mjs); aiService.js just re-exports it.
 */
export function mapAiError(err) {
  // Only the plan allowance is an upgrade moment; burst limits and model-side 429s just mean "wait".
  if (err?.code === 'functions/resource-exhausted') {
    const e = new Error(err.message || 'AI request allowance is used up.');
    e.code = err.details?.code === 'AI_LIMIT_REACHED' ? 'LIMIT' : 'RATE'; e.details = err.details; return e;
  }
  if (err?.code === 'functions/invalid-argument' && err.details?.code === 'AI_REQUEST_TOO_LARGE') {
    const e = new Error(err.message); e.code = 'TOO_LARGE'; return e;
  }
  if (err?.code === 'functions/unauthenticated') { const e = new Error('Sign in required to use AI.'); e.code = 'AUTH'; return e; }
  // A browser extension's own fetch/postMessage interception (ad blockers, page-translation and
  // "AI assistant" extensions commonly do this) can throw here before the request even reaches our
  // server — the DOMException naming "postMessage"/"AbortSignal" is the signature. It is not
  // something this app did wrong, so say so instead of showing the raw browser error.
  if (/postMessage|AbortSignal.*cloned/i.test(err?.message || '')) {
    const e = new Error('A browser extension is blocking this request (it intercepts network calls and can’t forward this one). Try disabling extensions for this site, or use a private/incognito window, then try again.');
    e.code = 'EXTENSION_BLOCKED'; return e;
  }
  return new Error(err?.message || 'Could not reach the AI service.');
}

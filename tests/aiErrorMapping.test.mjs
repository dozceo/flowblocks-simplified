/* aiErrorMapping.mapAiError is what turns a raw httpsCallable rejection into the error AIDock
 * shows. Pin the .code switches (LIMIT opens the upgrade sheet; others don't) and the friendly
 * message for browser-extension interference, which was previously a raw DOMException string
 * ("Failed to execute 'postMessage' on 'Window': AbortSignal object could not be cloned."). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapAiError } from '../src/services/aiErrorMapping.js';

test('resource-exhausted: plan allowance opens the upgrade prompt, burst limit does not', () => {
  const limit = mapAiError({ code: 'functions/resource-exhausted', message: 'used up', details: { code: 'AI_LIMIT_REACHED' } });
  assert.equal(limit.code, 'LIMIT');
  assert.equal(limit.message, 'used up');
  const burst = mapAiError({ code: 'functions/resource-exhausted', message: 'try again in a minute', details: { code: 'AI_RATE_LIMITED' } });
  assert.equal(burst.code, 'RATE');
});

test('invalid-argument request-too-large and unauthenticated map to stable codes', () => {
  const big = mapAiError({ code: 'functions/invalid-argument', message: 'too big', details: { code: 'AI_REQUEST_TOO_LARGE' } });
  assert.equal(big.code, 'TOO_LARGE');
  const auth = mapAiError({ code: 'functions/unauthenticated' });
  assert.equal(auth.code, 'AUTH');
  assert.match(auth.message, /Sign in required/);
});

test('a browser extension breaking fetch/postMessage gets a friendly, actionable message', () => {
  const raw = new Error("Failed to execute 'postMessage' on 'Window': AbortSignal object could not be cloned.");
  const mapped = mapAiError(raw);
  assert.equal(mapped.code, 'EXTENSION_BLOCKED');
  assert.match(mapped.message, /browser extension/i);
  assert.doesNotMatch(mapped.message, /postMessage/); // the raw DOMException text never reaches the user
});

test('anything else falls back to the server message, or a generic one', () => {
  assert.equal(mapAiError({ message: 'some network blip' }).message, 'some network blip');
  assert.equal(mapAiError(null).message, 'Could not reach the AI service.');
  assert.equal(mapAiError(undefined).message, 'Could not reach the AI service.');
});

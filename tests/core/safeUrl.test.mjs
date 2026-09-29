/* External links from imported bundles/backups must never open non-web schemes in the app origin. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { safeExternalUrl } from '../../src/features/editor/memory/url.js';

test('web and mailto links pass (normalized); bare hosts become https', () => {
  assert.equal(safeExternalUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(safeExternalUrl('http://example.com'), 'http://example.com/');
  assert.equal(safeExternalUrl('  example.com/docs  '), 'https://example.com/docs');
  assert.equal(safeExternalUrl('mailto:team@example.com'), 'mailto:team@example.com');
});

test('script-capable and local schemes are refused', () => {
  for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)', 'file:///etc/passwd', 'blob:https://x/1', 'chrome://settings', '', null, undefined, 'http://']) {
    assert.equal(safeExternalUrl(bad), null, String(bad));
  }
});

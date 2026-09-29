/* renderMarkdown feeds dangerouslySetInnerHTML (AI dock + Chat tab) with model output, which can
 * echo anything a user pasted into a block label or memory note. Pin the "escape first, then a
 * fixed set of tags" contract with hostile inputs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../../src/features/editor/ai/stores.js';

const HOSTILE = [
  '<img src=x onerror=alert(1)>',
  '<script>alert(1)</script>',
  '**<svg onload=alert(1)>**',
  '`<iframe src="javascript:alert(1)">`',
  '[[x" onmouseover="alert(1)]]',
  '[[a]] <a href="javascript:alert(1)">x</a>',
  '# <style>*{}</style>',
  '- "><b onclick=alert(1)>',
  "1. ' onfocus='alert(1)' autofocus='"
];

test('no raw tags, handlers or javascript: URLs survive', () => {
  for (const input of HOSTILE) {
    const html = renderMarkdown(input);
    const tags = [...html.matchAll(/<\s*([a-z0-9]+)([^>]*)>/gi)];
    for (const [, tag, attrs] of tags) {
      assert.ok(['p', 'h3', 'ul', 'ol', 'li', 'b', 'i', 'code', 'button', 'svg', 'path'].includes(tag.toLowerCase()), `unexpected <${tag}> from ${input}`);
      assert.doesNotMatch(attrs, /\son[a-z]+\s*=/i, `event handler attribute from ${input}`);
      assert.doesNotMatch(attrs, /javascript:/i, `javascript: URL from ${input}`);
    }
  }
});

test('citations only accept [\\w-] ids and everything else stays escaped text', () => {
  assert.match(renderMarkdown('see [[mem_1-a]]'), /data-mem="mem_1-a"/);
  assert.doesNotMatch(renderMarkdown('[[x" onmouseover="alert(1)]]'), /data-mem=/);
  assert.match(renderMarkdown('<b>hi</b>'), /&lt;b&gt;hi&lt;\/b&gt;/);
  assert.equal(renderMarkdown('**bold** and `code`'), '<p><b>bold</b> and <code>code</code></p>');
});

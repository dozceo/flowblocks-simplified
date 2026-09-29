/* Cheap whole-repo checks that editors/scripts on Windows have broken before: a stray cp1252 byte
 * (e.g. an em dash written as 0x97) in a UTF-8 source file, and leftover merge-conflict markers. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|glb|pdf|zip)$/i;
const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter((f) => f && !BINARY.test(f));
const decoder = new TextDecoder('utf-8', { fatal: true });

test('every tracked text file is valid UTF-8', () => {
  const bad = [];
  for (const f of files) {
    let buf;
    try { buf = readFileSync(f); } catch { continue; } // deleted in the working tree
    try { decoder.decode(buf); } catch { bad.push(f); }
  }
  assert.deepEqual(bad, []);
});

test('no merge-conflict markers in source, tests, functions or rules', () => {
  const marker = /^(<{7}|>{7}) |^={7}$/m;
  const bad = files.filter((f) => /^(src|tests|functions)\/|^firestore\.rules$/.test(f) && !f.includes('node_modules'))
    .filter((f) => { try { return marker.test(readFileSync(f, 'utf8')); } catch { return false; } });
  assert.deepEqual(bad, []);
});

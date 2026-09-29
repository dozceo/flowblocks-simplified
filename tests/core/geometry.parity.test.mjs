/* Parity for the geometry port: the legacy Canvas.nodeSize / Canvas.ensurePositions method bodies
 * are lifted out of the served HTML and evaluated in the legacy realm with the same stubbed text
 * measurer and settings as the new module. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { nodeSize, ensurePositions, approxMeasure } from '../../src/core/graph/geometry.js';
import { loadLegacyFB, deterministic, plain, copyFor } from './legacyCore.mjs';

const html = fs.readFileSync(fileURLToPath(new URL('../../public/legacy/flowblocks.html', import.meta.url)), 'utf8');
const method = (start, end) => { const a = html.indexOf(start), b = html.indexOf(end, a); assert.ok(a > 0 && b > a, `method ${start} not found`); return html.slice(a, b).trim().replace(/,$/, ''); };
const { realm } = loadLegacyFB();
const SETTINGS = { canvasFontSize: 14, canvasFontAlign: 'auto', canvasBoxFit: 'normal' };
vm.runInContext(`
  const __measure = ${approxMeasure.toString()};
  globalThis.__legacyCanvas = {
    sizeCache: new Map(),
    ${method('  nodeSize(n, isModule, kidCount) {', '  offsetOf(')},
    ${method('  ensurePositions(g) {', '  /* ---------- render')}
  };
  globalThis.getTitleFont = (fs) => '600 ' + fs + 'px system-ui, sans-serif';
  globalThis.textW = (s, font) => __measure(s, font);
`, realm);
realm.Settings = { get: (k) => (k in SETTINGS ? SETTINGS[k] : { arrowStyle: 'curved' }[k]) };
const Legacy = realm.__legacyCanvas;
const opts = { measure: approxMeasure, fontSize: SETTINGS.canvasFontSize, align: SETTINGS.canvasFontAlign, boxFit: SETTINGS.canvasBoxFit, fontFamily: 'system-ui, sans-serif' };
const DIR = fileURLToPath(new URL('../fixtures/graphir/', import.meta.url));

test('nodeSize matches legacy across shapes, scales, custom sizes, metadata and long labels', () => {
  const nodes = [];
  for (const shape of ['rect', 'stadium', 'circle', 'diamond', 'cylinder']) {
    for (const scale of [undefined, 0.4, 1, 1.7, 3.5]) {
      nodes.push({ id: `${shape}${scale}`, label: 'Order service', shape, scale });
      nodes.push({ id: `${shape}${scale}m`, label: 'A much longer block label that has to wrap across lines\nand a second paragraph', shape, scale, type: 'Service', tags: ['x'] });
      nodes.push({ id: `${shape}${scale}c`, label: 'Sized', shape, scale, w: 220, h: 72 });
      nodes.push({ id: `${shape}${scale}u`, label: 'Supercalifragilisticexpialidocious_identifier_name', shape, scale });
    }
  }
  for (const n of nodes) for (const [isModule, kids] of [[false, 0], [true, 3]]) {
    assert.deepStrictEqual(plain(nodeSize(n, isModule, kids, opts)), plain(Legacy.nodeSize(n, isModule, kids)), n.id);
  }
});

test('ensurePositions places unpositioned blocks exactly like the legacy canvas', () => {
  const sizer = (n, m, k) => nodeSize(n, m, k, opts);
  for (const f of ['simple.json', 'nested-modules.json', 'groups.json', 'notes.json', 'custom-edges.json']) {
    const src = JSON.parse(fs.readFileSync(DIR + f, 'utf8'));
    const variants = {
      allNew: (g) => { for (const n of g.nodes) { n.x = NaN; n.y = NaN; } },
      someNew: (g) => { g.nodes.forEach((n, i) => { if (i % 4 === 1) { n.x = NaN; n.y = NaN; } }); },
      tb: (g) => { g.board.direction = 'BT'; g.nodes.forEach((n, i) => { if (i % 3 === 0) { n.x = NaN; n.y = NaN; } }); }
    };
    for (const [name, prep] of Object.entries(variants)) {
      const a = copyFor(src); prep(a);
      const b = copyFor(src); prep(b);
      const legacyChanged = deterministic(realm, () => Legacy.ensurePositions(a));
      const nextChanged = deterministic(realm, () => ensurePositions(b, sizer));
      assert.equal(nextChanged, legacyChanged, `${f}/${name} changed flag`);
      assert.deepStrictEqual(plain(b.nodes.map((n) => [n.id, n.x, n.y])), plain(a.nodes.map((n) => [n.id, n.x, n.y])), `${f}/${name}`);
    }
  }
});

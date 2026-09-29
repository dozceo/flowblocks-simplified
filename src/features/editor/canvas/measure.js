/* Canvas 2D text measurement shared by block sizing, multi-line detection and SVG export
 * (legacy textW + _textWCache). Falls back to an approximation where Canvas 2D is unavailable. */
import { approxMeasure } from '../../../core/graph/geometry.js';

const ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
const cache = new Map();

export function measure(text, font) {
  if (!ctx) return approxMeasure(text, font);
  const key = font + '\u0000' + text;
  const hit = cache.get(key); if (hit !== undefined) return hit;
  if (ctx.font !== font) ctx.font = font;
  const w = ctx.measureText(String(text || '')).width;
  if (cache.size > 6000) cache.clear();
  cache.set(key, w);
  return w;
}

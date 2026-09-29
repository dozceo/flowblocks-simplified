/* Import / export — ported from the legacy IO object. buildSVG is the legacy vector export
 * verbatim (its fixed light palette is part of the exported artwork, not UI styling). */
import { index as gIndex, sanitizeId, serialize } from '../../core/graph/index.js';
import { titleFont } from '../../core/graph/geometry.js';
import { ICONS, SHAPE_GLYPH } from './icons.js';
import { measure } from './canvas/measure.js';
import { Settings } from './settings.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fileBase(graph) { return sanitizeId(graph.project.name).toLowerCase() || 'flowblocks'; }

export function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export function mermaidText(graph) { return serialize(graph).text; }

/** GraphIR JSON export — same `flowblocks.graphir` format the classic editor writes/reads. */
export function graphJSON(state) {
  return JSON.stringify({ format: 'flowblocks.graphir', formatVersion: 1, exportedAt: new Date().toISOString(), graph: state.graph, versions: state.versions, headVersionId: state.headVersionId, viewports: state.viewports || {} }, null, 2);
}

/** Legacy IO.exportCompleteJSON (`flowblocks.complete_backup`) for the open project: record, its chat
 * and AI memory, plus editor settings. Hosted mode has no personal API key, so none is included. */
export function completeBackupJSON(record, { settings, chats, memories }) {
  return JSON.stringify({ format: 'flowblocks.complete_backup', formatVersion: 1, exportedAt: new Date().toISOString(), settings, currentProjectId: record.graph.project.id || null, projects: [record], chats, memories }, null, 2);
}

/** Legacy IO.buildSVG over the stage model. */
export function buildSVG(model, fontFamily) {
  const { pos, frames, vm, edgeGeom, g } = model; if (!pos.size) return null;
  const idx = gIndex(g);
  const rs = [...pos.values()]; const fr = frames.map((f) => f.rect);
  const x1 = Math.min(...rs.map((r) => r.x - r.w / 2), ...fr.map((r) => r.x)) - 40, y1 = Math.min(...rs.map((r) => r.y - r.h / 2), ...fr.map((r) => r.y)) - 40;
  const x2 = Math.max(...rs.map((r) => r.x + r.w / 2), ...fr.map((r) => r.x + r.w)) + 40, y2 = Math.max(...rs.map((r) => r.y + r.h / 2), ...fr.map((r) => r.y + r.h)) + 40;
  const W = Math.ceil(x2 - x1), H = Math.ceil(y2 - y1);
  const font = '-apple-system, BlinkMacSystemFont, Helvetica Neue, Segoe UI, sans-serif';
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${x1} ${y1} ${W} ${H}" font-family="${font}">`;
  s += '<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1 1.5 9 5 1 8.5Z" fill="#8E8E93"/></marker><filter id="sh" x="-10%" y="-10%" width="120%" height="140%"><feDropShadow dx="0" dy="1.5" stdDeviation="2.5" flood-opacity="0.08"/></filter></defs>';
  s += `<rect x="${x1}" y="${y1}" width="${W}" height="${H}" fill="#FAFAFC"/>`;
  for (const f of frames) s += `<rect x="${f.rect.x}" y="${f.rect.y}" width="${f.rect.w}" height="${f.rect.h}" rx="18" fill="${f.kind === 'module' ? '#F2F7FE' : '#F3F3F6'}" stroke="${f.kind === 'module' ? '#B9D4F5' : '#E0E0E6'}"/><text x="${f.rect.x + 16}" y="${f.rect.y + 22}" font-size="12" font-weight="600" fill="${f.kind === 'module' ? '#0071E3' : '#6E6E73'}">${esc(f.name)}</text>`;
  for (const de of vm.edges) {
    const a = pos.get(de.source), b = pos.get(de.target); if (!a || !b) continue;
    const e = idx.edges.get(de.edgeId); if (!e) continue;
    const geo = edgeGeom(a, b, de.lane || 0, e, de);
    const dash = e.stroke === 'dotted' ? ' stroke-dasharray="4 4"' : '';
    s += `<path d="${geo.d}" fill="none" stroke="#AEAEB2" stroke-width="${e.stroke === 'thick' ? 3 : 1.5}"${dash}${e.head !== 'none' ? ' marker-end="url(#a)"' : ''}${e.bidir ? ' marker-start="url(#a)"' : ''}/>`;
    if (e.label && !de.aggregated) { const tw = measure(e.label, `500 11.5px ${font}`) + 14; s += `<rect x="${geo.mx - tw / 2}" y="${geo.my - 10}" width="${tw}" height="20" rx="6" fill="#FAFAFC" stroke="#E5E5EA" stroke-width="0.5"/><text x="${geo.mx}" y="${geo.my + 4}" text-anchor="middle" font-size="11.5" font-weight="500" fill="#6E6E73">${esc(e.label)}</text>`; }
  }
  const fs = Number(Settings.get('canvasFontSize')) || 13;
  const tFont = titleFont(fs, fontFamily);
  for (const [id, r] of pos) {
    const n = idx.nodes.get(id); const mod = idx.moduleByNode.get(id);
    const pill = ['stadium', 'circle', 'dcircle'].includes(n.shape);
    const rx = pill ? r.h / 2 : n.shape === 'round' ? 18 : 12;
    if (mod) s += `<rect x="${r.x - r.w / 2 + 8}" y="${r.y - r.h / 2 + 8}" width="${r.w - 16}" height="${r.h}" rx="12" fill="#FFFFFF" stroke="#E5E5EA" opacity="0.7"/>`;
    s += `<rect x="${r.x - r.w / 2}" y="${r.y - r.h / 2}" width="${r.w}" height="${r.h}" rx="${rx}" fill="#FFFFFF" stroke="${mod ? '#9CC3F2' : '#E5E5EA'}" filter="url(#sh)"/>`;
    const fontAlign = n.align || Settings.get('canvasFontAlign') || 'auto';
    const titleLh = Math.round(fs * 1.385), metaSize = Math.round(Math.max(10, fs * 0.85));
    const maxW = r.w - Math.round(50 * (fs / 13));
    const words = String(n.label).replace(/\n/g, ' ').split(/\s+/); const lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (measure(t, tFont) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur);
    const shown = lines.slice(0, 5);
    const meta = r.hasMeta ? [mod ? `${g.nodes.filter((k) => k.parent === mod.id).length} blocks` : '', n.status, !mod ? n.type : ''].filter(Boolean).join('  ') : '';
    const totalH = shown.length * titleLh + (meta ? metaSize + 4 : 0);
    const effValign = n.valign || 'middle';
    let ty = effValign === 'top' ? r.y - r.h / 2 + Math.round(fs * 1.5) : effValign === 'bottom' ? r.y + r.h / 2 - totalH + Math.round(fs * 0.8) : r.y - totalH / 2 + Math.round(fs * 0.95);
    const isSymmetric = pill || ['diamond', 'circle', 'dcircle'].includes(n.shape);
    const isCenter = fontAlign === 'center' || (fontAlign === 'auto' && (shown.length === 1 || isSymmetric));
    const isRight = fontAlign === 'right';
    const textX = isCenter ? r.x : isRight ? r.x + r.w / 2 - Math.round(18 * (fs / 13)) : r.x - r.w / 2 + Math.round(36 * (fs / 13));
    const anchorAttr = isCenter ? ' text-anchor="middle"' : isRight ? ' text-anchor="end"' : '';
    for (const l of shown) { s += `<text x="${textX}" y="${ty}" font-size="${fs}" font-weight="600" fill="#1D1D1F"${anchorAttr}>${esc(l)}</text>`; ty += titleLh; }
    if (meta) s += `<text x="${textX}" y="${ty - 1}" font-size="${metaSize}" fill="#6E6E73"${anchorAttr}>${esc(meta)}</text>`;
    s += `<g transform="translate(${r.x - r.w / 2 + 14} ${r.y - totalH / 2 - 1}) scale(0.75)" fill="none" stroke="${mod ? '#0071E3' : '#8E8E93'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[mod ? 'cube' : SHAPE_GLYPH[n.shape] || 'g_rect']}"/></g>`;
  }
  return { svg: s + '</svg>', W, H };
}

export function svgToPng(r, onBlob) {
  const img = new Image(); const scale = Math.min(2, 8000 / Math.max(r.W, r.H));
  img.onload = () => { const c = document.createElement('canvas'); c.width = r.W * scale; c.height = r.H * scale; const x = c.getContext('2d'); x.scale(scale, scale); x.drawImage(img, 0, 0); c.toBlob((b) => onBlob(b), 'image/png'); };
  img.onerror = () => onBlob(null);
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(r.svg);
}

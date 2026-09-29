/* Editor settings — the legacy `Settings` object: same localStorage key (`fb.settings`), same keys
 * and defaults, so preferences set in the classic editor carry over and the shell's theme sync
 * (features/theme.js) keeps working. Subscribable so React re-renders on change. */
import { useSyncExternalStore } from 'react';

const KEY = 'fb.settings';
const DEFAULTS = { theme: 'system', sidebarW: 284, sidebarTab: 'structure', canvasFontSize: 13, canvasFontAlign: 'auto', canvasBoxFit: 'normal', uiFontSize: 13, arrowStyle: 'curved', magneticRepulsion: true, inspectorOpen: true, sidebarOpen: true };
const listeners = new Set();
let cache = null;
let version = 0;

function load() {
  if (!cache) { try { cache = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { cache = {}; } }
  return cache;
}

export const Settings = {
  get(k) { const v = load(); return k in v ? v[k] : DEFAULTS[k]; },
  set(k, val) {
    const v = load(); v[k] = val; version++;
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage blocked */ }
    if (k === 'theme') applyTheme();
    for (const fn of listeners) fn();
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
};

export function applyTheme() {
  const t = Settings.get('theme');
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  else document.documentElement.removeAttribute('data-theme');
}

/** Re-render whenever any setting changes. */
export function useSettings() {
  useSyncExternalStore(Settings.subscribe, () => version, () => version);
  return Settings;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Legacy Settings.applyCanvasTypography + applyUiFontSize, as a style object for the editor root. */
export function typographyVars() {
  const fs = Number(Settings.get('canvasFontSize')) || 13;
  const align = Settings.get('canvasFontAlign') || 'auto';
  const boxFit = Settings.get('canvasBoxFit') || 'normal';
  const fontScale = fs / 13;
  const padScale = boxFit === 'spacious' ? 1.3 : boxFit === 'compact' ? 0.75 : 1.0;
  const badgeH = Math.round(clamp(fs * 1.08, 14, 28));
  return {
    '--ui-font-size': `${Number(Settings.get('uiFontSize')) || 13}px`,
    '--sidebar-w': `${clamp(Number(Settings.get('sidebarW')) || 284, 220, 560)}px`,
    '--canvas-font-size': `${fs}px`,
    '--canvas-title-size': `${fs}px`,
    '--canvas-title-lh': `${Math.round(fs * 1.385)}px`,
    '--canvas-title-align': align === 'justify' ? 'justify' : align === 'center' ? 'center' : align === 'right' ? 'right' : 'left',
    '--canvas-glyph-size': `${Math.round(Math.max(14, fs * 1.15))}px`,
    '--canvas-meta-size': `${Math.round(Math.max(10, fs * 0.85))}px`,
    '--canvas-meta-lh': `${Math.round(Math.max(13, fs * 1.15))}px`,
    '--canvas-edge-label-size': `${Math.round(Math.max(10, fs * 0.88))}px`,
    '--canvas-badge-size': `${Math.round(Math.max(9, fs * 0.73))}px`,
    '--canvas-frame-size': `${Math.round(Math.max(11, fs * 0.92))}px`,
    '--canvas-port-size': `${Math.round(Math.max(10, fs * 0.88))}px`,
    '--canvas-blk-pad-y': `${Math.round((10 * 0.3 + 10 * fontScale * 0.7) * padScale)}px`,
    '--canvas-blk-pad-x': `${Math.round((14 * 0.3 + 14 * fontScale * 0.7) * padScale)}px`,
    '--canvas-blk-radius': `${Math.round(clamp(fs * 1.08, 12, 24))}px`,
    '--canvas-blk-gap': `${Math.round(clamp(fs * 0.25, 3, 10))}px`,
    '--canvas-glyph-mt': `${Math.round(Math.max(1, fs * 0.12))}px`,
    '--canvas-badge-h': `${badgeH}px`,
    '--canvas-badge-top': `-${Math.round(badgeH / 2)}px`,
    '--canvas-badge-radius': `${Math.round(badgeH / 2)}px`,
    '--canvas-mod-off1': `${Math.round(Math.max(4, fs * 0.31))}px`,
    '--canvas-mod-off2': `${Math.round(Math.max(8, fs * 0.62))}px`,
    '--canvas-mod-inset1': `${Math.round(Math.max(4, fs * 0.31))}px`,
    '--canvas-mod-inset2': `${Math.round(Math.max(9, fs * 0.69))}px`
  };
}

export const typographyKey = () => `${Settings.get('canvasFontSize')}|${Settings.get('canvasFontAlign')}|${Settings.get('canvasBoxFit')}`;

/* One context for the editor subtree: the store, the mutation API, the UI controller (panels,
 * dialogs, menus, modes that aren't GraphIR) and the stage's imperative API. Replaces the legacy
 * editor's global singletons (Store, App, Canvas, Sheets, Menu, AI) with explicit dependencies. */
import { createContext, useContext } from 'react';

export const EditorContext = createContext(null);

export function useEditor() {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used inside EditorShell');
  return ctx;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = isMac ? '⌘' : 'Ctrl+';

/** Legacy timeAgo, verbatim. */
export function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'Just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(ts).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

export const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** onKeyDown handler for role="button" elements (div/li rows) — Enter or Space activates them,
 * matching native <button> behavior for keyboard and screen-reader users. */
export const keyActivate = (fn) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };

/** Legacy tween (ease-out cubic), verbatim. Returns a cancel function. */
export function tween(ms, onFrame, done) {
  if (reduceMotion() || ms <= 0) { onFrame(1); if (done) done(); return () => {}; }
  const start = performance.now(); let raf, stopped = false;
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const step = (now) => { if (stopped) return; const t = Math.min(1, (now - start) / ms); onFrame(ease(t)); if (t < 1) raf = requestAnimationFrame(step); else if (done) done(); };
  raf = requestAnimationFrame(step);
  return () => { stopped = true; cancelAnimationFrame(raf); };
}

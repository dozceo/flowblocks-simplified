/* The editor's 3D handle — the only 3D code in the main bundle. The engine (./engine.js, plus the GLB
 * writer) is its own chunk, imported on first entry into 3D; three.js and Anime.js then load from the
 * CDN exactly as in the legacy editor. The 2D path therefore pays nothing for 3D, and never depends on
 * WebGL. React subscribes to the shared hub, so subscriptions made before the engine exists keep
 * working once it arrives. */
import { depth as Depth } from '../../../core/graph/index.js';

export const DEPTH_MODES = Depth.MODES;
export const DEPTH_NAMES = { flat: 'Flat', layers: 'Layers', impact: 'Impact', diff: 'Diff' };

/** State the UI reads before the engine has loaded (3D never entered). */
const IDLE = { on: false, busy: false, ready: false, requested: false, shown: false, stageOn: false, live: false, btn: 'off', mode: 'layers', srItems: [] };
/** Methods callers may invoke before the engine exists — harmless no-ops until then. */
const IDLE_METHODS = {
  onRender: () => {}, onKey: () => false, flyTo: () => {}, fit: () => {}, exit: () => {}, dispose: () => {},
  setMode: () => {}, toggleMotion: () => {}, setAtmosphere: () => {}, toggleOrbit: () => {}, snapshot: () => {}, exportGLB: () => {}
};

/** @param {object} env  see engine.js createEngine */
export function createView3D(env) {
  const hub = {
    listeners: new Set(), version: 0, frame: null,
    emit() { hub.version++; for (const fn of hub.listeners) fn(); }
  };
  const idle = { ...IDLE };
  let impl = null, importing = null;
  const load = () => importing || (importing = import('./engine.js')
    .then((m) => { impl = m.createEngine(env, hub); return impl; })
    .catch((err) => { importing = null; throw err; }));
  const enter = async () => {
    if (!impl) {
      if (idle.btn === 'loading') return;
      idle.btn = 'loading'; hub.emit();
      try { await load(); } catch {
        idle.btn = 'off'; hub.emit();
        env.toast('3D could not load. Check your connection and try again.', 'error');
        return;
      }
      idle.btn = 'off';
    }
    return impl.enter();
  };
  const own = {
    subscribe: (fn) => { hub.listeners.add(fn); return () => hub.listeners.delete(fn); },
    version: () => hub.version,
    enter,
    toggle: () => (impl && impl.on ? impl.exit() : enter())
  };
  return new Proxy(own, {
    get(t, k) {
      if (k in t) return t[k];
      if (impl) { const v = impl[k]; return typeof v === 'function' ? v.bind(impl) : v; }
      if (k in IDLE_METHODS) return IDLE_METHODS[k];
      return idle[k];
    },
    set(t, k, v) {
      if (k === '_frame') { hub.frame = v; return true; } // the Stage's latest snapshot (View3DLayer)
      if (impl) impl[k] = v; else idle[k] = v;
      return true;
    }
  });
}

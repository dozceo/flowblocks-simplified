/* ============================================================================
 * VIEW 3D — WebGL adapter over the same store, selection and 2D layout.
 * Ported from the legacy View3D object. Rendering, camera, depth, edge, particle
 * and tour code are the legacy code; every global it used (Canvas, UI, Store,
 * Toast, Entitlements, IO) is reached through the `env` adapter instead.
 * Libraries (three.js r149, Anime.js v4.5.0) load lazily on first use: the 2D
 * path gains 0 KB. Z comes from `depth` and is never written to GraphIR.
 * ==========================================================================*/
import { clamp, depth as Depth, index as gIndex, log } from '../../../core/graph/index.js';
import { Settings } from '../settings.js';
import { autoDiffTransition } from './autoDiff.js';
import { buildGLB } from './glb.js';

const EMPTY_SET = new Set();
const depthWrap = (a) => { const t = Math.PI * 2; return ((((a + Math.PI) % t) + t) % t) - Math.PI; };

/* CDN scripts are process-wide: load once, share across editor instances. */
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js';
const ANIME_URL = 'https://cdn.jsdelivr.net/npm/animejs@4.5.0/dist/bundles/anime.umd.min.js';
let loading = null;
function loadLibraries() {
  if (window.THREE && window.anime) return Promise.resolve();
  if (loading) return loading;
  const add = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => resolve(); s.onerror = () => reject(new Error(`load_failed ${src}`));
    document.head.append(s);
  });
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('load_timeout')), 15000));
  loading = Promise.race([Promise.all([window.THREE ? null : add(THREE_URL), window.anime ? null : add(ANIME_URL)]), timeout])
    .then(() => { if (!window.THREE || !window.anime) throw new Error('globals_missing'); })
    .catch((err) => { loading = null; throw err; });
  return loading;
}

/**
 * Loaded on demand by ./index.js (createView3D), which owns `hub`: the shared change emitter React
 * subscribes to, and `hub.frame`, the Stage's latest snapshot { model, display, selection, vp, size,
 * ctx, mode } (legacy Canvas.* / UI.*).
 * @param {object} env  adapter to the editor:
 *   graph() · viewState() · saveViewState(v) · patchMetadata(fn)
 *   select(ids, additive) · clearSel() · setSelection(nodes, edges) · enterModule(nodeId) · centerOn(id) · focusStage()
 *   toast(msg, kind) · upgrade(action, benefit) · entitlements() · download(name, blob) · fileBase()
 * @param {{ emit: Function, frame: object|null }} hub
 */
export function createEngine(env, hub) {
  const emit = () => hub.emit();
  const allowed = (key) => { const e = env.entitlements() || {}; return e[key] !== false; };

  const V = {
    on: false, busy: false, ready: false, mode: 'layers', motion: true, reduce: false, orbit: false,
    U: 0.01, GAP: 1.6, FOV: 34, LARGE: 400, HUGE: 800,
    prefs: { gap: 1.6, particleSpeed: 0.9, plateOpacity: 1, lighting: 'soft', atmosphere: 'calm' },
    objs: new Map(), edgeObjs: new Map(), frameObjs: new Map(), layerObjs: new Map(),
    rig: { theta: 0.55, phi: 1.05, radius: 20, tx: 0, ty: 0, tz: 0 },
    lift: { v: 0 },
    result: null, lastCtx: undefined, autoDiff: null, hoverId: null,
    _raf: 0, _dirty: true, _edgesDirty: true, _flight: null, _liftAnim: null,
    _fps: { frames: 0, t0: 0, v: 0 }, _t: 0, _last: 0, _tmpC: null, _tmpV: null, _shaderOk: true, _heroes: null,
    // React-facing state (legacy toggled these straight on the DOM)
    btn: 'off', requested: false, shown: false, stageOn: false, live: false, srItems: [], fpsEl: null,
    host: null, canvas: null, _hostReady: null, _cleanups: [], _gen: 0,

    /* ---------------- React bridge ---------------- */
    /** Latest Stage snapshot — set by View3DLayer on every render. */
    F() { return hub.frame; },
    /** Called by View3DLayer once its host + canvas are in the DOM. */
    attach(host, canvas) { this.host = host; this.canvas = canvas; if (this._hostReady) { this._hostReady.resolve(); } },
    setFpsEl(el) { this.fpsEl = el; },

    /* ---------------- lifecycle ---------------- */
    toggle() { if (this.on) this.exit(); else this.enter(); },
    load() { return loadLibraries(); },
    setBtn(state) { this.btn = state; emit(); },

    async enter() {
      if (this.on || this.busy || !env.graph()) return;
      const gen = this._gen;
      this.busy = true; this.setBtn('loading');
      if (!this.host) { let resolve; const p = new Promise((r) => { resolve = r; }); this._hostReady = { p, resolve }; this.requested = true; emit(); }
      try { await Promise.all([this.load(), this._hostReady ? this._hostReady.p : null]); }
      catch (err) {
        log('WARN', 'v3d_load_failed', { err: String((err && err.message) || err) });
        env.toast('3D needs to download three.js once. Check your connection and try again.', 'error');
        this.busy = false; this.setBtn('off');
        // Drop the pre-init host so a retry remounts a fresh canvas (detached WebGL targets fail silently).
        this.requested = false; this.host = null; this.canvas = null; this._hostReady = null; emit();
        return;
      }
      if (gen !== this._gen) return; // disposed while loading
      if (!this.ready && !this.init()) {
        this.busy = false; this.setBtn('off');
        this.requested = false; this.host = null; this.canvas = null; this._hostReady = null; emit();
        return;
      }
      const saved = env.viewState();
      if (saved && Depth.MODES.includes(saved.mode)) this.mode = saved.mode;
      this.on = true; this.lastCtx = this.F().ctx; this.autoDiff = null; this._hadDiff = false; this.checkAutoDiff();
      this.stageOn = true; emit();
      this.resize();
      this.orbit = Settings.get('v3dOrbit') === true;
      this.lift.v = 0;
      this.sync(true);
      if (!this.reduce) {
        for (const o of this.objs.values()) {
          o.cur.fade = 0;
          o.cur.level = Math.max(0, o.tgt.level - 0.42);
          o.riseDelay = (o.tgt.level || 0) * 0.055;
        }
      }
      Object.assign(this.rig, this.cam2D());
      this.renderHud(); this.start();
      requestAnimationFrame(() => { this.shown = true; emit(); });
      const target = this.fitRig(this.modeAngles());
      this.scope.methods.fly(target, 1100, () => { this.live = true; this.busy = false; emit(); });
      this.scope.methods.lift(1);
      if (this.reduce) { this.live = true; this.busy = false; }
      this.setBtn('on');
      this.canvas.focus({ preventScroll: true });
      log('INFO', 'v3d_enter', { mode: this.mode, blocks: this.objs.size });
    },

    exit(opts) {
      if (!this.on) return;
      const o = opts || {};
      if (this.busy && !o.instant) return;
      if (this.tour.playing || this.tour.order.length) this.tourStop();
      this.busy = true;
      this.saveState();
      this.live = false; emit();
      const finish = () => {
        this.on = false; this.busy = false;
        this.shown = false; this.stageOn = false;
        this.stop(); this.setBtn('off');
        if (o.focusId) { env.select([o.focusId], false); requestAnimationFrame(() => env.centerOn(o.focusId)); }
        if (!o.instant) env.focusStage();
        log('INFO', 'v3d_exit', {});
      };
      if (o.instant || this.reduce) { finish(); return; }
      this.scope.methods.lift(0);
      this.scope.methods.fly(this.cam2D(), 650, () => { this.shown = false; emit(); setTimeout(finish, 200); });
    },

    saveState() { env.saveViewState({ mode: this.mode, cam: { ...this.rig } }); },

    /* ---------------- setup ---------------- */
    init() {
      const T = window.THREE; const A = window.anime;
      this.T = T; this._tmpC = new T.Color();
      const host = this.host, canvas = this.canvas;
      let renderer;
      try { renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); }
      catch (err) {
        log('WARN', 'v3d_webgl_unavailable', { err: String(err) });
        env.toast('This device can’t run 3D (WebGL unavailable). Staying in 2D.', 'warn');
        return false;
      }
      this.renderer = renderer;
      if (T.ColorManagement) T.ColorManagement.legacyMode = false;
      renderer.outputEncoding = T.sRGBEncoding;
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = false;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(this.FOV, 1, 0.05, 2000);
      this.hemi = new T.HemisphereLight(0xffffff, 0x444455, 0.9); this.scene.add(this.hemi);
      this.key = new T.DirectionalLight(0xffffff, 0.85); this.key.position.set(0.45, 1.15, 0.55);
      this.key.castShadow = false;
      this.key.shadow.mapSize.set(1024, 1024);
      this.key.shadow.camera.near = 0.5; this.key.shadow.camera.far = 80;
      this.key.shadow.bias = -0.0006; this.key.shadow.radius = 3;
      this.scene.add(this.key); this.scene.add(this.key.target);
      this.fill = new T.DirectionalLight(0xffffff, 0.28); this.fill.position.set(-0.65, 0.4, -0.2); this.scene.add(this.fill);
      this.rim = new T.DirectionalLight(0xffffff, 0.32); this.rim.position.set(-0.15, 0.55, -0.9); this.scene.add(this.rim);
      this.accentPt = new T.PointLight(0xffffff, 0, 28, 2); this.scene.add(this.accentPt);
      this.root = new T.Group(); this.root.rotation.x = -Math.PI / 2; this.scene.add(this.root); // 2D plane becomes the floor, depth becomes height
      this.nodesG = new T.Group(); this.edgesG = new T.Group(); this.framesG = new T.Group(); this.layersG = new T.Group();
      this.root.add(this.layersG, this.framesG, this.edgesG, this.nodesG);

      // arrowheads: one instanced draw call
      this.coneGeo = new T.ConeGeometry(0.055, 0.16, 12); this.coneGeo.translate(0, -0.08, 0);
      this.coneMat = new T.MeshStandardMaterial({ roughness: 0.42, metalness: 0.18, transparent: true, envMapIntensity: 0.25 });
      this.cones = null; this.coneCap = 0;
      // flow particles: one draw call
      const dot = document.createElement('canvas'); dot.width = dot.height = 64;
      const dg = dot.getContext('2d'); const grd = dg.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.45, 'rgba(255,255,255,0.85)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      dg.fillStyle = grd; dg.fillRect(0, 0, 64, 64);
      this.dotTex = new T.CanvasTexture(dot);
      this.pMat = new T.PointsMaterial({ size: 0.13, map: this.dotTex, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true, blending: T.AdditiveBlending });
      this.points = null; this.particles = [];
      this.dust = null; this.dustVel = []; this.ground = null; this._tmpV = new T.Vector3();

      this.ray = new T.Raycaster(); this.ndc = new T.Vector2();

      this.initMotion(A);
      this.bindInput();
      this.readTheme();
      const ro = new ResizeObserver(() => { if (this.on) { this.resize(); this.requestRender(); } }); ro.observe(host);
      const mo = new MutationObserver(() => this.themeChanged()); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      const mq = window.matchMedia('(prefers-color-scheme: dark)'); const onScheme = () => this.themeChanged(); mq.addEventListener('change', onScheme);
      const onVis = () => { if (!document.hidden) this.requestRender(); }; document.addEventListener('visibilitychange', onVis);
      this._cleanups.push(() => ro.disconnect(), () => mo.disconnect(), () => mq.removeEventListener('change', onScheme), () => document.removeEventListener('visibilitychange', onVis));
      this.ready = true;
      return true;
    },

    initMotion(A) {
      this.scope = A.createScope({ mediaQueries: { reduce: '(prefers-reduced-motion: reduce)' } }).add((self) => {
        this.reduce = !!(self && self.matches && self.matches.reduce);
        self.add('fly', (target, ms, done) => {
          if (this._flight) { this._flight.pause(); this._flight = null; }
          const t = { ...target };
          if (typeof t.theta === 'number') t.theta = this.rig.theta + depthWrap(t.theta - this.rig.theta);
          if (this.reduce || !ms) { Object.assign(this.rig, t); this.requestRender(); if (done) done(); return; }
          this._flight = A.animate(this.rig, Object.assign(t, {
            duration: ms, ease: 'inOut(3)',
            onUpdate: () => this.requestRender(),
            onComplete: () => { this._flight = null; if (done) done(); }
          }));
          this.requestRender();
        });
        self.add('lift', (to) => {
          if (this._liftAnim) { this._liftAnim.pause(); this._liftAnim = null; }
          if (this.reduce) { this.lift.v = to; this._edgesDirty = true; this.requestRender(); return; }
          this._liftAnim = A.animate(this.lift, {
            v: to, duration: to > 0.5 ? 950 : 600,
            ease: to > 0.5 ? A.spring({ bounce: 0.22, duration: 650 }) : 'inOut(3)',
            onUpdate: () => { this._edgesDirty = true; this.requestRender(); },
            onComplete: () => { this._liftAnim = null; }
          });
        });
      });
    },

    /**
     * Frees every GPU resource and listener and returns to the pristine, pre-first-entry state (the
     * legacy page never unloaded; the React editor does — and StrictMode remounts once in dev, so
     * this must be reversible: the next enter() re-initialises from scratch).
     */
    dispose() {
      this._gen++;
      if (this.tour.timer) clearTimeout(this.tour.timer);
      clearTimeout(this._srT);
      this.stop();
      if (this._flight) this._flight.pause();
      if (this._liftAnim) this._liftAnim.pause();
      if (this.scope && this.scope.revert) try { this.scope.revert(); } catch { /* already reverted */ }
      for (const fn of this._cleanups.splice(0)) try { fn(); } catch { /* listener already gone */ }
      if (this.ready) {
        for (const o of this.objs.values()) this.disposeNode(o);
        for (const f of this.frameObjs.values()) this.disposeGroup(f.grp);
        for (const l of this.layerObjs.values()) this.disposeGroup(l.grp);
        for (const o of this.edgeObjs.values()) if (o.mesh) { o.mesh.geometry.dispose(); o.mesh.material.dispose(); }
        for (const m of [this.lineMesh, this.points, this.dust, this.ground]) if (m) { m.geometry.dispose(); if (m.material !== this.pMat) m.material.dispose(); }
        if (this.cones) this.cones.dispose();
        for (const r of [this.coneGeo, this.coneMat, this.pMat, this.dotTex, this.envMap]) if (r) r.dispose();
        this.renderer.dispose();
        if (this.renderer.forceContextLoss) this.renderer.forceContextLoss();
      }
      this.objs.clear(); this.edgeObjs.clear(); this.frameObjs.clear(); this.layerObjs.clear();
      Object.assign(this, {
        on: false, busy: false, ready: false, requested: false, shown: false, stageOn: false, live: false, btn: 'off',
        host: null, canvas: null, _hostReady: null, renderer: null, scene: null, camera: null, root: null, scope: null,
        cones: null, coneCap: 0, lineMesh: null, points: null, particles: [], dust: null, dustVel: [], ground: null, envMap: null,
        curves: null, edgeList: null, result: null, srItems: [], hoverId: null, _flight: null, _liftAnim: null, _drag: false
      });
      this.tour = { playing: false, idx: 0, order: [], speed: 1, saved: null, timer: null };
      emit();
    },

    /* ---------------- theme ---------------- */
    css(name) { return getComputedStyle(this.host || document.documentElement).getPropertyValue(name).trim(); },
    // user-chosen colors (fillColor/colorOverride/layerColors) may be a design-token reference
    // like "var(--red)" (theme-adaptive) or a literal hex from the custom picker — normalize both.
    resolveColor(v) {
      if (!v) return null;
      const m = /^var\((--[\w-]+)\)$/.exec(String(v).trim());
      return this.parseColor(m ? (this.css(m[1]) || '#000000') : v).hex;
    },
    parseColor(str) {
      const c = this._cc || (this._cc = document.createElement('canvas').getContext('2d'));
      c.fillStyle = '#000'; c.fillStyle = str || '#000';
      const v = c.fillStyle;
      if (v[0] === '#') return { hex: v, a: 1 };
      const m = v.match(/rgba?\(([^)]+)\)/); if (!m) return { hex: '#000000', a: 1 };
      const p = m[1].split(',').map((s) => parseFloat(s));
      const hex = '#' + p.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
      return { hex, a: p.length > 3 ? p[3] : 1 };
    },
    readTheme() {
      const get = (n, fb) => this.parseColor(this.css(n) || fb).hex;
      const th = {
        canvas: get('--canvas', '#FAFAFC'), surface: get('--surface', '#FFFFFF'), surface2: get('--surface-2', '#F2F2F5'),
        label: get('--label', '#1D1D1F'), label2: get('--label-2', '#6E6E73'), label3: get('--label-3', '#8E8E93'),
        edge: get('--edge-strong', '#8E8E93'), edgeSoft: get('--edge', '#AEAEB2'), sep: get('--label-4', '#AEAEB2'),
        accent: get('--accent', '#0071E3'), green: get('--green', '#34C759'), red: get('--red', '#FF3B30'),
        orange: get('--orange', '#FF9500'), indigo: get('--indigo', '#5856D6'), yellow: get('--yellow', '#FFCC00'), teal: get('--teal', '#30B0C7')
      };
      const c = new this.T.Color(th.canvas);
      th.dark = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) < 0.18;
      this.th = th;
      const font = this.css('--font-display') || this.css('--font');
      this.font = font || '-apple-system, BlinkMacSystemFont, "Helvetica Neue", "Segoe UI", system-ui, sans-serif';
      this.renderer.setClearColor(new this.T.Color(th.canvas), 1);
      this.scene.fog = new this.T.FogExp2(new this.T.Color(th.canvas), 0.012);
      this.hemi.color.set(th.surface);
      this.hemi.groundColor.set(th.dark ? '#0c0c10' : '#b4b4c0');
      this.buildEnvMap();
      this.applyLighting();
      this.layerPalette = [th.accent, th.indigo, th.orange, th.green, th.teal, th.red, th.yellow, th.label3];
    },
    /** Soft studio environment from theme tokens — Standard/Physical materials pick this up. */
    buildEnvMap() {
      if (!this.T || !this.th) return;
      const T = this.T; const th = this.th;
      const c = document.createElement('canvas'); c.width = 64; c.height = 32;
      const g = c.getContext('2d');
      const grd = g.createLinearGradient(0, 0, 0, 32);
      grd.addColorStop(0, th.surface2 || th.surface);
      grd.addColorStop(0.48, th.canvas);
      grd.addColorStop(1, th.dark ? '#07070a' : '#c8c8d0');
      g.fillStyle = grd; g.fillRect(0, 0, 64, 32);
      g.globalAlpha = 0.2; g.fillStyle = th.accent; g.fillRect(0, 0, 64, 9); g.globalAlpha = 1;
      if (this.envMap) this.envMap.dispose();
      const tex = new T.CanvasTexture(c);
      tex.mapping = T.EquirectangularReflectionMapping;
      tex.encoding = T.sRGBEncoding;
      this.envMap = tex;
      this.scene.environment = tex;
    },
    /** Off / Calm / Rich — scales lights, particles, shaders. Reduced-motion keeps lights, drops motion. */
    fxQuality() {
      const F = this.F(); const vm = F && F.model && F.model.vm;
      const n = (vm && vm.visible && vm.visible.size) || (this.objs ? this.objs.size : 0);
      const atm = (this.prefs && this.prefs.atmosphere) || 'calm';
      if (atm === 'off') return { lights: false, shadows: false, rimLight: false, particles: false, dust: 0, fresnel: false, breathe: false, edgeFlow: false, physical: false };
      const rich = atm === 'rich' && n < this.HUGE;
      const motionOk = this.motion && !this.reduce;
      return {
        lights: true,
        shadows: rich && n < 200 && !this.reduce,
        rimLight: rich || n < this.LARGE,
        particles: motionOk,
        dust: motionOk ? (n > this.HUGE ? 48 : n > this.LARGE ? 90 : (rich ? 220 : 140)) : 0,
        fresnel: this._shaderOk !== false && n < this.LARGE,
        breathe: motionOk && n < this.LARGE,
        edgeFlow: motionOk && n < this.HUGE,
        physical: rich && n < this.LARGE
      };
    },
    /** Pull metadata.view3dPrefs into live state. Cheap — safe to call every sync(). */
    refreshPrefs() {
      const g = env.graph();
      const p = (g && g.metadata && g.metadata.view3dPrefs) || {};
      const savedAtm = p.atmosphere || Settings.get('v3dAtmosphere') || 'calm';
      const prefs = {
        gap: typeof p.gap === 'number' ? clamp(p.gap, 0.6, 4) : 1.6,
        particleSpeed: typeof p.particleSpeed === 'number' ? clamp(p.particleSpeed, 0.1, 3) : 0.9,
        plateOpacity: typeof p.plateOpacity === 'number' ? clamp(p.plateOpacity, 0.2, 2.5) : 1,
        lighting: p.lighting === 'dramatic' ? 'dramatic' : 'soft',
        atmosphere: savedAtm === 'off' || savedAtm === 'rich' ? savedAtm : 'calm'
      };
      const changed = !this.prefs || prefs.lighting !== this.prefs.lighting || prefs.atmosphere !== this.prefs.atmosphere;
      this.prefs = prefs; this.GAP = prefs.gap;
      if (changed && this.th) this.applyLighting();
    },
    /** Persist one display preference (metadata.view3dPrefs); applied live first so sliders stay smooth. */
    setPref(key, value) {
      this.prefs = { ...this.prefs, [key]: value }; if (key === 'gap') this.GAP = value;
      if (key === 'lighting') this.applyLighting();
      this._edgesDirty = true; this.requestRender(); emit();
      env.patchMetadata((m) => { m.view3dPrefs = Object.assign({ gap: 1.6, particleSpeed: 0.9, plateOpacity: 1, lighting: 'soft', atmosphere: 'calm' }, m.view3dPrefs, { [key]: value }); });
    },
    /** Key + fill + rim + optional shadows. Intensities follow lighting preset and atmosphere. */
    applyLighting() {
      if (!this.hemi || !this.th) return;
      const dark = this.th.dark;
      const q = this.fxQuality();
      const dramatic = this.prefs.lighting === 'dramatic';
      const modeTint = ({ flat: this.th.accent, layers: this.th.indigo, impact: this.th.orange, diff: this.th.teal }[this.mode]) || this.th.accent;
      const off = !q.lights;
      this.hemi.intensity = off ? (dark ? 0.7 : 0.78) : dramatic ? (dark ? 0.42 : 0.55) : (dark ? 0.78 : 0.9);
      this.hemi.color.set(this.th.surface);
      this.hemi.groundColor.set(dark ? '#0c0c10' : '#b4b4c0');
      if (this.key) {
        this.key.intensity = off ? 0.45 : dramatic ? 1.7 : 1.15;
        this.key.color.set(this.th.surface);
      }
      if (this.fill) {
        this.fill.intensity = off ? 0.12 : dramatic ? 0.2 : 0.38;
        this.fill.color.set(this.th.canvas);
      }
      if (this.rim) {
        this.rim.intensity = off || !q.rimLight ? 0 : (dramatic ? 0.62 : 0.48);
        this.rim.color.set(modeTint);
      }
      if (this.renderer) {
        this.renderer.toneMappingExposure = dark ? (dramatic ? 1.02 : 1.12) : (dramatic ? 1.08 : 1.14);
        this.renderer.shadowMap.enabled = !!q.shadows;
        if (this.key) this.key.castShadow = !!q.shadows;
      }
      if (this.scene && this.scene.fog) this.scene.fog.color.set(this.th.canvas);
      if (this.pMat) this.pMat.opacity = dark ? 0.95 : 0.8;
    },
    attachFresnel(mat) {
      if (!this.fxQuality().fresnel || this._shaderOk === false) return mat;
      try {
        const T = this.T;
        const uRim = { value: 0.32 };
        const uRimColor = { value: new T.Color(this.th.accent) };
        const uPulse = { value: 0 };
        mat.userData.uRim = uRim; mat.userData.uRimColor = uRimColor; mat.userData.uPulse = uPulse;
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uRim = uRim; shader.uniforms.uRimColor = uRimColor; shader.uniforms.uPulse = uPulse;
          shader.fragmentShader = 'uniform float uRim;\nuniform vec3 uRimColor;\nuniform float uPulse;\n' + shader.fragmentShader
            .replace('#include <output_fragment>',
              'float _fr = pow(1.0 - saturate(dot(normalize(vViewPosition), normalize(normal))), 2.6);\n' +
              'outgoingLight += uRimColor * (_fr * uRim + uPulse * 0.14);\n' +
              '#include <output_fragment>');
        };
        mat.customProgramCacheKey = () => 'fb_node_fresnel_1';
      } catch (err) {
        this._shaderOk = false;
        log('WARN', 'v3d_shader_fallback', { err: String((err && err.message) || err) });
      }
      return mat;
    },
    makeEdgeMaterial(color) {
      const T = this.T;
      const mat = new T.MeshStandardMaterial({
        color: new T.Color(color), roughness: 0.3, metalness: 0.2, transparent: true,
        emissive: new T.Color(color), emissiveIntensity: 0.42, envMapIntensity: 0.28
      });
      if (!this.fxQuality().edgeFlow || this._shaderOk === false) return mat;
      try {
        const uFlow = { value: 0 };
        mat.userData.uFlow = uFlow;
        mat.defines = Object.assign({}, mat.defines, { USE_UV: '' });
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uFlow = uFlow;
          shader.vertexShader = 'varying vec2 vUvFB;\n' + shader.vertexShader.replace('#include <begin_vertex>', 'vUvFB = uv;\n#include <begin_vertex>');
          shader.fragmentShader = 'varying vec2 vUvFB;\nuniform float uFlow;\n' + shader.fragmentShader.replace(
            '#include <output_fragment>',
            'float _dash = 0.62 + 0.38 * smoothstep(0.18, 0.0, abs(fract(vUvFB.x * 5.5 - uFlow) - 0.5));\n' +
            'outgoingLight *= 0.7 + 0.3 * _dash;\n' +
            '#include <output_fragment>');
        };
        mat.customProgramCacheKey = () => 'fb_edge_flow_1';
      } catch (err) {
        this._shaderOk = false;
        log('WARN', 'v3d_edge_shader_fallback', { err: String((err && err.message) || err) });
      }
      return mat;
    },
    setAtmosphere(v) {
      if (v !== 'off' && v !== 'calm' && v !== 'rich') return;
      if (this.prefs.atmosphere === v) return;
      Settings.set('v3dAtmosphere', v);
      env.patchMetadata((m) => { m.view3dPrefs = Object.assign({ gap: 1.6, particleSpeed: 0.9, plateOpacity: 1, lighting: 'soft', atmosphere: 'calm' }, m.view3dPrefs, { atmosphere: v }); });
      this.prefs.atmosphere = v;
      this.applyLighting();
      for (const o of this.objs.values()) o.sig = '';
      for (const [k, o] of this.edgeObjs) { if (o.mesh) { o.mesh.geometry.dispose(); o.mesh.material.dispose(); this.edgesG.remove(o.mesh); } this.edgeObjs.delete(k); }
      if (this.on) { this.sync(); this.renderHud(); }
      env.toast(v === 'off' ? '3D atmosphere off' : v === 'rich' ? '3D atmosphere: Rich' : '3D atmosphere: Calm');
    },
    toggleOrbit() {
      if (!allowed('threeDFull')) { env.upgrade('Explore the system from every angle', 'Slow idle orbit is part of full 3D controls. Upgrade to Pro for full 3D controls and a guided tour.'); return; }
      this.orbit = !this.orbit;
      Settings.set('v3dOrbit', this.orbit);
      this.renderHud(); this.requestRender();
      env.toast(this.orbit ? 'Slow orbit on' : 'Orbit off');
    },
    nudgeToward(id) {
      if (this.reduce || !this.motion || this.prefs.atmosphere !== 'rich') return;
      const o = this.objs.get(id); if (!o) return;
      this.scope.methods.fly({
        theta: this.rig.theta, phi: this.rig.phi,
        radius: clamp(this.rig.radius * 0.94, Math.max(4, o.w * 3.2), this.rig.radius),
        tx: this.rig.tx + (o.tgt.x - this.rig.tx) * 0.16,
        ty: this.rig.ty + (o.tgt.level * this.GAP - this.rig.ty) * 0.16,
        tz: this.rig.tz + (-o.tgt.y - this.rig.tz) * 0.16
      }, 480);
    },
    themeChanged() {
      if (!this.ready) return;
      this.readTheme();
      for (const o of this.objs.values()) o.sig = '';
      for (const l of this.layerObjs.values()) l.sig = '';
      for (const f of this.frameObjs.values()) f.sig = '';
      if (this.on) { this.sync(); this.renderHud(); }
    },

    /* ---------------- camera ---------------- */
    cam2D() {
      const F = this.F(); const sw = F.size.w, sh = F.size.h; const k = F.vp.zoom || 1;
      const cx = (sw / 2 - F.vp.x) / k, cy = (sh / 2 - F.vp.y) / k;
      const radius = (sh * this.U) / (k * 2 * Math.tan((this.FOV * Math.PI) / 360));
      return { theta: 0, phi: 0.002, radius, tx: cx * this.U, ty: 0, tz: cy * this.U };
    },
    modeAngles() {
      return { flat: { theta: 0, phi: 0.002 }, layers: { theta: 0.38, phi: 0.98 }, impact: { theta: 0.32, phi: 0.9 }, diff: { theta: 0.3, phi: 0.95 } }[this.mode];
    },
    bounds(ids) {
      let x1 = Infinity, y1 = Infinity, z1 = Infinity, x2 = -Infinity, y2 = -Infinity, z2 = -Infinity, n = 0;
      for (const o of this.objs.values()) {
        if (ids && !ids.has(o.id)) continue;
        const z = o.tgt.level * this.GAP;
        x1 = Math.min(x1, o.tgt.x - o.w / 2); x2 = Math.max(x2, o.tgt.x + o.w / 2);
        y1 = Math.min(y1, o.tgt.y - o.h / 2); y2 = Math.max(y2, o.tgt.y + o.h / 2);
        z1 = Math.min(z1, z); z2 = Math.max(z2, z); n++;
      }
      if (!n) return null;
      return { x1, x2, y1, y2, z1, z2 };
    },
    fitRig(angles, ids) {
      const bb = this.bounds(ids);
      const base = { theta: angles.theta, phi: angles.phi };
      if (!bb) return { ...base, radius: 12, tx: 0, ty: 0, tz: 0 };
      const T = this.T;
      const rig = { ...base, tx: (bb.x1 + bb.x2) / 2, ty: (bb.z1 + bb.z2) / 2, tz: -(bb.y1 + bb.y2) / 2, radius: Math.max(6, (bb.x2 - bb.x1) * 1.4) };
      this.root.updateMatrixWorld(true); const toWorld = this.root.matrixWorld;
      const pts = [];
      for (const o of this.objs.values()) {
        if (ids && !ids.has(o.id)) continue;
        const z = o.tgt.level * this.GAP + o.depth; const hw = o.w / 2 + 0.15, hh = o.h / 2 + 0.15;
        for (const [dx, dy] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) pts.push(new T.Vector3(o.tgt.x + dx, o.tgt.y + dy, z).applyMatrix4(toWorld));
      }
      const cam = this.camera.clone(); const saved = this.rig; const v = new T.Vector3();
      // project real block corners, recentre on their screen box, rescale; 4 passes converge
      for (let pass = 0; pass < 4; pass++) {
        this.rig = rig; this.applyCameraTo(cam); this.rig = saved;
        let x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity, behind = false;
        for (const c of pts) { v.copy(c).project(cam); if (v.z > 1 || v.z < -1) { behind = true; break; } x1 = Math.min(x1, v.x); x2 = Math.max(x2, v.x); y1 = Math.min(y1, v.y); y2 = Math.max(y2, v.y); }
        if (behind) { rig.radius *= 2; continue; }
        const tz = v.set(rig.tx, rig.ty, rig.tz).project(cam).z;
        const ctr = new T.Vector3((x1 + x2) / 2, (y1 + y2) / 2, tz).unproject(cam);
        rig.tx = ctr.x; rig.ty = ctr.y; rig.tz = ctr.z;
        const ext = Math.max((x2 - x1) / 2, (y2 - y1) / 2);
        rig.radius = clamp(rig.radius * (ext / 0.86), 1.5, 900);
      }
      return rig;
    },
    fit(ids) { if (this.on) this.scope.methods.fly(this.fitRig(this.modeAngles(), ids), 800); },
    flyTo(id, ms) {
      const o = this.objs.get(id); if (!o) return;
      const a = this.modeAngles();
      this.scope.methods.fly({ theta: a.theta, phi: a.phi, radius: Math.max(4, o.w * 4.5), tx: o.tgt.x, ty: o.tgt.level * this.GAP, tz: -o.tgt.y }, ms || 800);
    },
    applyCamera() {
      this.applyCameraTo(this.camera);
      const r = this.rig;
      if (this.scene.fog) {
        if (this.scene.fog.isFogExp2) this.scene.fog.density = clamp(0.16 / Math.max(16, r.radius), 0.0028, 0.012);
        else { this.scene.fog.near = r.radius * 1.35; this.scene.fog.far = r.radius * 4.4; }
      }
      this.updateKeyLight();
    },
    updateKeyLight() {
      if (!this.key) return;
      const r = this.rig; const e = Math.max(10, r.radius * 0.55);
      this.key.position.set(r.tx + e * 0.45, r.ty + e * 0.95, r.tz + e * 0.4);
      this.key.target.position.set(r.tx, r.ty, r.tz);
      this.key.target.updateMatrixWorld();
      if (this.key.castShadow) {
        const cam = this.key.shadow.camera;
        cam.left = -e; cam.right = e; cam.top = e; cam.bottom = -e;
        cam.near = 0.5; cam.far = e * 4; cam.updateProjectionMatrix();
      }
      if (this.accentPt) {
        const sel = this.F().selection.nodes;
        const id = sel.size ? [...sel][0] : null;
        const o = id ? this.objs.get(id) : null;
        if (o && this.prefs.atmosphere !== 'off') {
          const v = this._tmpV || (this._tmpV = new this.T.Vector3());
          v.set(o.cur.x, o.cur.y, o.cur.level * this.GAP * this.lift.v + o.depth);
          this.root.localToWorld(v);
          this.accentPt.position.copy(v); this.accentPt.position.y += 1.15;
          this.accentPt.color.set(this.th.accent);
          this.accentPt.intensity = this.th.dark ? 0.5 : 0.26;
        } else this.accentPt.intensity = 0;
      }
    },
    applyCameraTo(camera) {
      const r = this.rig, T = this.T;
      r.phi = clamp(r.phi, 0.002, 1.5);
      const sp = Math.sin(r.phi);
      camera.position.set(r.tx + r.radius * sp * Math.sin(r.theta), r.ty + r.radius * Math.cos(r.phi), r.tz + r.radius * sp * Math.cos(r.theta));
      camera.up.set(0, 1, 0);
      camera.lookAt(new T.Vector3(r.tx, r.ty, r.tz));
      camera.far = Math.max(200, r.radius * 6); camera.near = Math.max(0.02, r.radius / 2000);
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    },
    resize() {
      const w = this.host.clientWidth || 1, hh = this.host.clientHeight || 1;
      this.renderer.setSize(w, hh, false);
      this.camera.aspect = w / hh; this.camera.updateProjectionMatrix();
    },

    /* ---------------- depth + sync ---------------- */
    setMode(mode) {
      if (!Depth.MODES.includes(mode) || !this.on) return;
      if (this.autoDiff && mode !== 'diff') this.autoDiff = null;
      this.mode = mode; this.applyLighting(); this.sync();
      this.scope.methods.fly(this.fitRig(this.modeAngles()), 1000);
      this.renderHud(); this.saveState();
    },
    depthInput() {
      const F = this.F(); const D = F.display, vm = F.model.vm; const g = D.g; const idx = gIndex(g);
      const groupOf = new Map();
      for (const gr of g.groups) if (!gr.parentGroupId) for (const id of gr.nodeIds) groupOf.set(id, gr.name);
      for (const gr of g.groups) if (gr.parentGroupId) for (const id of gr.nodeIds) if (!groupOf.has(id)) groupOf.set(id, gr.name);
      const nodes = [...vm.visible].map((id) => {
        const n = idx.nodes.get(id); const mod = idx.moduleByNode.get(id);
        return { id, label: n.label, type: n.type || (mod ? 'Module' : ''), tags: n.tags || [], group: groupOf.get(id) || '', status: n.status || '' };
      });
      const edges = vm.edges.filter((e) => { const ed = idx.edges.get(e.edgeId); return !ed || ed.stroke !== 'invisible'; }).map((e) => ({ source: e.source, target: e.target }));
      return { idx, nodes, edges, diff: D.status };
    },
    /** Called after every Stage render while 3D is on (legacy Canvas.render → View3D.onRender). */
    onRender() {
      if (!this.on || !this.ready) return;
      const modeChanged = this.checkAutoDiff();
      const ctx = this.F().ctx;
      const ctxChanged = this.lastCtx !== ctx; this.lastCtx = ctx;
      if (modeChanged) this.applyLighting();
      this.sync();
      // Auto Diff must re-fly like setMode — otherwise depth stacks change under a stale camera.
      if (ctxChanged || modeChanged) this.scope.methods.fly(this.fitRig(this.modeAngles()), 900);
      this.renderHud();
    },
    /** Compare / AI proposal turns Diff on automatically; leaving it restores the previous mode. */
    checkAutoDiff() {
      const D = this.F().display;
      const has = !!(D && D.status && D.status.size > 0);
      const had = this._hadDiff; this._hadDiff = has;
      const next = autoDiffTransition(this.mode, this.autoDiff, has, had);
      this.mode = next.mode; this.autoDiff = next.autoDiff;
      return next.changed;
    },
    sync(snap) {
      const F = this.F(); const D = F.display, vm = F.model && F.model.vm; if (!D || !vm) return;
      const pos = F.model.pos; const sel = F.selection; const highlight = EMPTY_SET;
      this.refreshPrefs();
      const input = this.depthInput(); const idx = input.idx;
      const focus = sel.nodes.size ? [...sel.nodes][0] : null;
      const res = Depth.compute(input, this.mode, { focusId: focus });
      this.result = res;
      const seen = new Set();
      const fs = Settings.get('canvasFontSize');
      for (const id of vm.visible) {
        const p = pos.get(id); const n = idx.nodes.get(id); if (!p || !n) continue;
        seen.add(id);
        let o = this.objs.get(id);
        if (!o) { o = this.makeNode(id); this.objs.set(id, o); }
        const mod = idx.moduleByNode.get(id);
        const st = D.status.get(id) || '';
        const kids = mod ? D.g.nodes.filter((k) => k.parent === mod.id).length : 0;
        const lvl = res.level.has(id) ? res.level.get(id) : 0; const fd = res.fade.has(id) ? res.fade.get(id) : 1;
        o.tgt.x = p.x * this.U; o.tgt.y = -p.y * this.U; o.tgt.level = lvl; o.tgt.fade = fd;
        if (snap || !o.init) { o.cur.x = o.tgt.x; o.cur.y = o.tgt.y; o.cur.level = snap ? lvl : 0; o.cur.fade = snap ? fd : 0; o.init = true; }
        o.status = n.status || ''; o.diff = st; o.isModule = !!mod; o.fillColor = this.resolveColor(n.fillColor) || '';
        o.sel = sel.nodes.has(id); o.dim = highlight.size > 0 && !highlight.has(id);
        const w = p.w * this.U, hh = p.h * this.U;
        const extN = ((F.model.externalByNode && F.model.externalByNode.get(id)) || []).length;
        const sig = JSON.stringify([n.label, n.shape, n.type, n.status, (n.tags || []).slice(0, 2), p.w, p.h, st, kids, !!mod, n.scale || 1, this.th.dark, fs, extN]);
        if (o.sig !== sig) { o.sig = sig; o.w = w; o.h = hh; this.buildNodeVisual(o, n, p, { st, mod, kids }); }
        o.label = n.label;
      }
      for (const [id, o] of this.objs) if (!seen.has(id)) { this.disposeNode(o); this.objs.delete(id); }
      this.syncFrames(); this.syncLayers(); this.syncEdges(idx);
      this.syncGround(); this.syncDust(); this.pickHeroes();
      this.updateSr();
      this._edgesDirty = true; this.requestRender();
    },
    pickHeroes() {
      const list = [...this.objs.values()];
      list.sort((a, b) => (b.sel ? 1 : 0) - (a.sel ? 1 : 0) || (b.isModule ? 1 : 0) - (a.isModule ? 1 : 0) || (b.tgt.level - a.tgt.level));
      this._heroes = new Set(list.slice(0, 8).map((o) => o.id));
      for (const o of list) if (o.sel) this._heroes.add(o.id);
    },
    syncGround() {
      const T = this.T; const q = this.fxQuality();
      if (!q.lights || this.prefs.atmosphere === 'off') { if (this.ground) this.ground.visible = false; return; }
      if (!this.ground) {
        const mat = new T.MeshStandardMaterial({ color: new T.Color(this.th.canvas), roughness: 0.95, metalness: 0, transparent: true, opacity: 0.14, depthWrite: false, envMapIntensity: 0.06 });
        this.ground = new T.Mesh(new T.CircleGeometry(1, 48), mat);
        this.ground.userData.skipGlb = true; this.ground.receiveShadow = true; this.ground.renderOrder = -1;
        this.root.add(this.ground);
      }
      this.ground.visible = true;
      this.ground.material.color.set(this.th.canvas);
      this.ground.material.opacity = this.th.dark ? 0.2 : 0.12;
      const bb = this.bounds();
      if (bb) {
        const r = Math.max(bb.x2 - bb.x1, bb.y2 - bb.y1) * 0.72 + 2.4;
        this.ground.position.set((bb.x1 + bb.x2) / 2, (bb.y1 + bb.y2) / 2, -0.06);
        this.ground.scale.set(r, r, 1);
      }
    },
    syncDust() {
      const T = this.T; const n = this.fxQuality().dust;
      if (this.dust && this.dust.userData.count === n) {
        if (this.dust.material) { this.dust.material.color.set(this.th.label3); this.dust.material.opacity = this.th.dark ? 0.38 : 0.2; }
        return;
      }
      if (this.dust) { this.root.remove(this.dust); this.dust.geometry.dispose(); this.dust.material.dispose(); this.dust = null; this.dustVel = []; }
      if (!n) return;
      const bb = this.bounds() || { x1: -8, x2: 8, y1: -8, y2: 8, z1: 0, z2: 5 };
      const pos = new Float32Array(n * 3); const vel = [];
      const zx = (bb.x2 - bb.x1) + 3, zy = (bb.y2 - bb.y1) + 3, zz = Math.max(1.2, (bb.z2 - bb.z1) + 1.8);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = bb.x1 - 1.5 + Math.random() * zx;
        pos[i * 3 + 1] = bb.y1 - 1.5 + Math.random() * zy;
        pos[i * 3 + 2] = bb.z1 + Math.random() * zz;
        vel.push({ vx: (Math.random() - 0.5) * 0.07, vy: (Math.random() - 0.5) * 0.05, vz: (Math.random() - 0.5) * 0.03 });
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
      const mat = new T.PointsMaterial({
        size: 0.075, map: this.dotTex, transparent: true, depthWrite: false, sizeAttenuation: true,
        color: new T.Color(this.th.label2), opacity: this.th.dark ? 0.52 : 0.28, blending: T.AdditiveBlending
      });
      this.dust = new T.Points(geo, mat);
      this.dust.frustumCulled = false; this.dust.renderOrder = 1; this.dust.userData.skipGlb = true; this.dust.userData.count = n;
      this.dustVel = vel; this.dustBox = { x1: bb.x1 - 1.5, x2: bb.x1 - 1.5 + zx, y1: bb.y1 - 1.5, y2: bb.y1 - 1.5 + zy, z1: bb.z1, z2: bb.z1 + zz };
      this.root.add(this.dust);
    },

    /* ---------------- nodes ---------------- */
    makeNode(id) {
      const T = this.T; const grp = new T.Group();
      this.nodesG.add(grp);
      return {
        id, grp, body: null, face: null, outline: null, bodyMat: null, faceMat: null, lineMat: null, depth: 0.26,
        cur: { x: 0, y: 0, level: 0, fade: 0 }, tgt: { x: 0, y: 0, level: 0, fade: 1 }, w: 1, h: 0.5, sig: '', status: '', diff: '', riseDelay: 0
      };
    },
    disposeNode(o) {
      for (const m of [o.body, o.face, o.outline]) if (m) { m.geometry.dispose(); m.material.dispose(); if (m.material.map) m.material.map.dispose(); }
      if (o.lineMat && !o.outline) o.lineMat.dispose();
      this.nodesG.remove(o.grp);
    },
    shapeGeometry(shape, w, hh, depth) {
      const T = this.T;
      const s = new T.Shape();
      const poly = (pts) => { s.moveTo(pts[0][0], pts[0][1]); for (const q of pts.slice(1)) s.lineTo(q[0], q[1]); s.closePath(); };
      const W = w / 2, H = hh / 2;
      const rr = (r) => { r = Math.min(r, W, H); s.moveTo(-W + r, -H); s.lineTo(W - r, -H); s.quadraticCurveTo(W, -H, W, -H + r); s.lineTo(W, H - r); s.quadraticCurveTo(W, H, W - r, H); s.lineTo(-W + r, H); s.quadraticCurveTo(-W, H, -W, H - r); s.lineTo(-W, -H + r); s.quadraticCurveTo(-W, -H, -W + r, -H); };
      const k = Math.min(hh * 0.35, w * 0.15);
      switch (shape) {
        case 'diamond': poly([[0, H], [W, 0], [0, -H], [-W, 0]]); break;
        case 'hexagon': { const i = Math.min(H, w * 0.18); poly([[-W + i, H], [W - i, H], [W, 0], [W - i, -H], [-W + i, -H], [-W, 0]]); break; }
        case 'parallelogram': poly([[-W + k, H], [W, H], [W - k, -H], [-W, -H]]); break;
        case 'parallelogram_alt': poly([[-W, H], [W - k, H], [W, -H], [-W + k, -H]]); break;
        case 'trapezoid': poly([[-W + k, H], [W - k, H], [W, -H], [-W, -H]]); break;
        case 'trapezoid_alt': poly([[-W, H], [W, H], [W - k, -H], [-W + k, -H]]); break;
        case 'asymmetric': poly([[-W, H], [W, H], [W, -H], [-W, -H], [-W + k, 0]]); break;
        case 'circle': case 'dcircle': case 'cylinder': s.absellipse(0, 0, W, H, 0, Math.PI * 2, false, 0); break;
        case 'stadium': rr(H); break;
        case 'round': rr(H * 0.6); break;
        default: rr(Math.min(0.12, H * 0.45));
      }
      const bevel = Math.min(0.025, H * 0.2);
      const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 12 });
      g.translate(0, 0, -depth / 2);
      return g;
    },
    buildNodeVisual(o, n, p, x) {
      const T = this.T; const th = this.th;
      for (const m of [o.body, o.face, o.outline]) if (m) { o.grp.remove(m); m.geometry.dispose(); m.material.dispose(); if (m.material.map) m.material.map.dispose(); }
      if (o.lineMat && !o.outline) o.lineMat.dispose();
      o.depth = x.mod ? 0.5 : n.shape === 'cylinder' ? 0.46 : 0.24; // databases stand taller, modules thicker
      const geo = this.shapeGeometry(n.shape, o.w, o.h, o.depth);
      const q = this.fxQuality();
      const col = new T.Color(this.resolveColor(n.fillColor) || th.surface);
      if (!n.fillColor && th.dark) col.lerp(new T.Color(th.surface2), 0.4);
      const bodyOpts = { color: col, roughness: 0.48, metalness: th.dark ? 0.14 : 0.04, transparent: true, emissive: new T.Color(th.dark ? th.surface2 : '#000000'), emissiveIntensity: th.dark ? 0.04 : 0, envMapIntensity: th.dark ? 0.55 : 0.24 };
      o.bodyMat = q.physical && T.MeshPhysicalMaterial
        ? new T.MeshPhysicalMaterial(Object.assign({}, bodyOpts, { clearcoat: 0.18, clearcoatRoughness: 0.55, roughness: 0.5 }))
        : new T.MeshStandardMaterial(bodyOpts);
      this.attachFresnel(o.bodyMat);
      o.body = new T.Mesh(geo, o.bodyMat); o.body.userData.id = o.id;
      o.body.castShadow = !!(q.shadows && (o.sel || o.isModule || this.objs.size < 80));
      o.body.receiveShadow = !!q.shadows;
      o.lineMat = new T.LineBasicMaterial({ color: new T.Color(th.sep), transparent: true });
      // outlines cost one draw call per block: dropped above 400 blocks, selection still shows as a body tint
      const vm = this.F().model.vm;
      o.outline = vm && vm.visible.size > 400 ? null : new T.LineSegments(new T.EdgesGeometry(geo, 35), o.lineMat);
      const tex = this.faceTexture(n, p, x);
      o.faceMat = new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
      const front = o.depth / 2 + 0.03;
      o.face = new T.Mesh(new T.PlaneGeometry(o.w, o.h), o.faceMat); o.face.position.z = front + 0.004; o.face.renderOrder = 2;
      o.grp.add(o.body, o.face); if (o.outline) o.grp.add(o.outline);
    },
    faceTexture(n, p, x) {
      const T = this.T; const th = this.th;
      const scale = Math.min(this.objs.size > 300 ? 1.25 : 2, 768 / Math.max(p.w, p.h, 1));
      const c = document.createElement('canvas'); c.width = Math.max(8, Math.round(p.w * scale)); c.height = Math.max(8, Math.round(p.h * scale));
      const g = c.getContext('2d'); g.scale(scale, scale);
      const ns = (typeof n.scale === 'number' && n.scale > 0) ? clamp(n.scale, 0.4, 3) : 1;
      const fs = (Number(Settings.get('canvasFontSize')) || 13) * ns;
      const pad = 12 * ns; const maxW = p.w - pad * 2;
      const meta = [];
      if (x.mod) meta.push(`${x.kids} block${x.kids === 1 ? '' : 's'}`);
      if (n.status) meta.push(n.status);
      if (n.type && !x.mod) meta.push(n.type);
      (n.tags || []).slice(0, 2).forEach((t) => meta.push('#' + t));
      const ebn = this.F().model.externalByNode; const ext = ebn && ebn.get(n.id);
      if (ext && ext.length) meta.push(`↗ ${ext.length} external`);
      g.font = `600 ${fs}px ${this.font}`;
      const lines = [];
      for (const para of String(n.label || '').split('\n')) {
        let line = '';
        for (const wd of para.split(/\s+/)) { const tryL = line ? line + ' ' + wd : wd; if (g.measureText(tryL).width > maxW && line) { lines.push(line); line = wd; } else line = tryL; }
        lines.push(line);
      }
      const maxLines = Math.max(1, Math.floor((p.h - pad - (meta.length ? fs : 0)) / (fs * 1.25)));
      const shown = lines.slice(0, maxLines);
      if (lines.length > maxLines) { let l = shown[shown.length - 1]; while (l && g.measureText(l + '…').width > maxW) l = l.slice(0, -1); shown[shown.length - 1] = l + '…'; }
      const lh = fs * 1.25; const metaH = meta.length ? fs * 1.15 : 0;
      const total = shown.length * lh + metaH;
      let y = (p.h - total) / 2 + lh / 2;
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = th.label;
      for (const l of shown) { g.fillText(l, p.w / 2, y); y += lh; }
      if (meta.length) {
        g.font = `500 ${fs * 0.8}px ${this.font}`; g.fillStyle = th.label2;
        let m = meta.join(' · '); while (m.length > 3 && g.measureText(m).width > maxW) m = m.slice(0, -2) + '…';
        g.fillText(m, p.w / 2, y - lh / 2 + metaH / 2 + 2);
      }
      const stc = { planned: th.indigo, 'in progress': th.orange, done: th.green, blocked: th.red }[n.status];
      if (stc) { g.fillStyle = stc; g.beginPath(); g.arc(10 * ns, 10 * ns, 3.5 * ns, 0, Math.PI * 2); g.fill(); }
      if (x.st) {
        const txt = x.st === 'added' ? 'New' : x.st === 'removed' ? 'Removed' : 'Changed';
        const col = x.st === 'added' ? th.green : x.st === 'removed' ? th.red : th.orange;
        g.font = `700 ${fs * 0.7}px ${this.font}`; const tw = g.measureText(txt).width + 10;
        g.fillStyle = col; g.beginPath(); if (g.roundRect) g.roundRect(p.w - tw - 6, 5, tw, fs * 1.05, 4); else g.rect(p.w - tw - 6, 5, tw, fs * 1.05); g.fill();
        g.fillStyle = '#FFFFFF'; g.textAlign = 'center'; g.fillText(txt, p.w - tw / 2 - 6, 5 + fs * 0.54);
      }
      const tex = new T.CanvasTexture(c); tex.encoding = T.sRGBEncoding; tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      tex.userData = { canvas: c };
      return tex;
    },

    /* ---------------- frames (expanded modules, groups) ---------------- */
    textPlane(text, color, heightUnits, weight) {
      const T = this.T; const px = 64;
      const c = document.createElement('canvas'); const g = c.getContext('2d');
      g.font = `${weight || 700} ${px}px ${this.font}`;
      c.width = Math.ceil(g.measureText(text).width + px * 0.6); c.height = Math.ceil(px * 1.4);
      g.font = `${weight || 700} ${px}px ${this.font}`; g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, px * 0.3, c.height / 2);
      const tex = new T.CanvasTexture(c); tex.encoding = T.sRGBEncoding; tex.userData = { canvas: c };
      const hU = heightUnits; const wU = hU * (c.width / c.height);
      const m = new T.Mesh(new T.PlaneGeometry(wU, hU), new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
      m.geometry.translate(wU / 2, 0, 0); m.renderOrder = 3;
      return m;
    },
    slab(w, hh, color, opacity) {
      const T = this.T; const s = new T.Shape(); const r = Math.min(0.2, w / 4, hh / 4); const W = w / 2, H = hh / 2;
      s.moveTo(-W + r, -H); s.lineTo(W - r, -H); s.quadraticCurveTo(W, -H, W, -H + r); s.lineTo(W, H - r); s.quadraticCurveTo(W, H, W - r, H); s.lineTo(-W + r, H); s.quadraticCurveTo(-W, H, -W, H - r); s.lineTo(-W, -H + r); s.quadraticCurveTo(-W, -H, -W + r, -H);
      const geo = new T.ShapeGeometry(s, 8);
      const fill = new T.Mesh(geo, new T.MeshBasicMaterial({ color: new T.Color(color), transparent: true, opacity, side: T.DoubleSide, depthWrite: false }));
      const pts = s.getPoints(8); const line = new T.LineLoop(new T.BufferGeometry().setFromPoints(pts), new T.LineBasicMaterial({ color: new T.Color(color), transparent: true, opacity: Math.min(1, opacity * 5) }));
      const grp = new T.Group(); grp.add(fill, line); grp.userData = { fill, line, base: opacity };
      return grp;
    },
    disposeGroup(grp) { grp.traverse((m) => { if (m.geometry) m.geometry.dispose(); if (m.material) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } }); if (grp.parent) grp.parent.remove(grp); },
    syncFrames() {
      const seen = new Set(); const th = this.th; const F = this.F();
      for (const f of F.model.frames || []) {
        seen.add(f.key);
        const members = f.kind === 'module' ? (F.model.vm.frames.find((x) => x.moduleId === f.id) || { members: [] }).members : ((F.display.g.groups.find((x) => x.id === f.id) || { nodeIds: [] }).nodeIds);
        const sig = JSON.stringify([f.name, f.kind, Math.round(f.rect.w), Math.round(f.rect.h), th.dark, this.prefs.plateOpacity]);
        let o = this.frameObjs.get(f.key);
        if (!o || o.sig !== sig) {
          if (o) this.disposeGroup(o.grp);
          const col = f.kind === 'module' ? th.accent : th.label3;
          const grp = this.slab(f.rect.w * this.U, f.rect.h * this.U, col, (th.dark ? 0.07 : 0.05) * this.prefs.plateOpacity);
          const lbl = this.textPlane(f.name, col, 0.2, 600); lbl.position.set(-f.rect.w * this.U / 2 + 0.14, f.rect.h * this.U / 2 - 0.18, 0.01);
          grp.add(lbl); this.framesG.add(grp);
          o = { grp, sig, members: [] }; this.frameObjs.set(f.key, o);
        }
        o.members = members; o.cx = (f.rect.x + f.rect.w / 2) * this.U; o.cy = -(f.rect.y + f.rect.h / 2) * this.U;
      }
      for (const [k, o] of this.frameObjs) if (!seen.has(k)) { this.disposeGroup(o.grp); this.frameObjs.delete(k); }
    },
    layerColors() { const g = env.graph(); return (g && g.metadata && g.metadata.layerColors) || {}; },
    syncLayers() {
      const res = this.result; const want = res && res.mode === 'layers' ? res.layers : [];
      const seen = new Set();
      const layerColors = this.layerColors();
      want.forEach((l, i) => {
        const key = `${i}:${l.name}`; seen.add(key);
        const override = this.resolveColor(layerColors[`${res.key}:${l.name}`]);
        const color = override || this.layerPalette[i % this.layerPalette.length];
        let o = this.layerObjs.get(key);
        const sig = JSON.stringify([color, this.th.dark]);
        if (!o || o.sig !== sig) {
          if (o) this.disposeGroup(o.grp);
          const grp = new this.T.Group(); this.layersG.add(grp);
          o = { grp, sig, slab: null, label: this.textPlane(l.name.toUpperCase(), color, 0.46, 800), color, fade: 0, slabKey: '' };
          grp.add(o.label); this.layerObjs.set(key, o);
        }
        o.ids = l.ids; o.level = l.level; o.target = 1;
      });
      for (const [k, o] of this.layerObjs) if (!seen.has(k)) o.target = 0;
    },

    /* ---------------- edges ---------------- */
    syncEdges(idx) {
      const F = this.F(); const vm = F.model.vm; const D = F.display; const th = this.th; const S = F.selection;
      const list = [];
      for (const de of vm.edges) {
        const e = idx.edges.get(de.edgeId); if (!e || e.stroke === 'invisible') continue;
        if (!this.objs.has(de.source) || !this.objs.has(de.target)) continue;
        const st = D.status.get(de.edgeId) || '';
        const sel = S.edges.has(de.edgeId) || (S.nodes.has(de.source) || S.nodes.has(de.target));
        const overrideColor = !st && !sel ? this.resolveColor(e.colorOverride) : null;
        const override = !!overrideColor;
        const color = st === 'added' ? th.green : st === 'removed' ? th.red : st === 'modified' ? th.orange : sel ? th.accent : (overrideColor || th.edge);
        list.push({ key: de.id, edgeId: de.edgeId, source: de.source, target: de.target, head: e.head, bidir: e.bidir, stroke: e.stroke, color, st, sel, override });
      }
      this.edgeList = list;
      this.edgeMode = list.length > 320 ? 'lines' : 'tubes';
      const seen = new Set(list.map((x) => x.key));
      for (const [k, o] of this.edgeObjs) if (!seen.has(k) || this.edgeMode === 'lines') { if (o.mesh) { o.mesh.geometry.dispose(); o.mesh.material.dispose(); this.edgesG.remove(o.mesh); } this.edgeObjs.delete(k); }
      if (this.edgeMode === 'tubes') {
        if (this.lineMesh) { this.edgesG.remove(this.lineMesh); this.lineMesh.geometry.dispose(); this.lineMesh.material.dispose(); this.lineMesh = null; }
        for (const x of list) {
          let o = this.edgeObjs.get(x.key);
          if (!o) { o = { mesh: new this.T.Mesh(new this.T.BufferGeometry(), this.makeEdgeMaterial(x.color)) }; this.edgesG.add(o.mesh); this.edgeObjs.set(x.key, o); }
          o.mesh.material.color.set(x.color);
          if (o.mesh.material.emissive) o.mesh.material.emissive.set(x.color);
          o.data = x;
        }
      }
      const heads = list.filter((x) => x.head !== 'none').length + list.filter((x) => x.bidir && x.head === 'arrow').length;
      if (!this.cones || this.coneCap < heads) {
        if (this.cones) { this.edgesG.remove(this.cones); this.cones.dispose(); }
        this.coneCap = Math.max(16, Math.ceil(heads * 1.5));
        this.cones = new this.T.InstancedMesh(this.coneGeo, this.coneMat, this.coneCap);
        this.cones.instanceMatrix.setUsage(this.T.DynamicDrawUsage); this.cones.frustumCulled = false;
        this.edgesG.add(this.cones);
      }
      this.syncParticles();
    },
    syncParticles() {
      const T = this.T; const list = this.edgeList || [];
      const q = this.fxQuality();
      if (!q.edgeFlow) {
        this.particles = [];
        if (this.points) { this.edgesG.remove(this.points); this.points.geometry.dispose(); this.points = null; }
        return;
      }
      const per = list.length > 400 ? 1 : (this.prefs.atmosphere === 'rich' ? 3 : 2);
      const parts = [];
      for (const x of list) {
        if (x.st === 'removed') continue;
        const src = this.objs.get(x.source);
        if (src && src.status === 'blocked') continue; // flow stops at blocked blocks
        for (let i = 0; i < per; i++) parts.push({ key: x.key, t: (i / per + Math.random() * 0.15) % 1, color: new T.Color(x.st ? x.color : (x.sel ? this.th.accent : (x.override ? x.color : this.th.teal))) });
      }
      const cap = this.objs.size > this.HUGE ? 220 : this.objs.size > this.LARGE ? 640 : (this.prefs.atmosphere === 'rich' ? 1600 : 900);
      const n = Math.min(parts.length, cap);
      this.particles = parts.slice(0, n);
      if (this.points) { this.edgesG.remove(this.points); this.points.geometry.dispose(); this.points = null; }
      if (!n) return;
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3).setUsage(T.DynamicDrawUsage));
      const col = new Float32Array(n * 3); this.particles.forEach((p, i) => { col[i * 3] = p.color.r; col[i * 3 + 1] = p.color.g; col[i * 3 + 2] = p.color.b; });
      geo.setAttribute('color', new T.BufferAttribute(col, 3));
      this.points = new T.Points(geo, this.pMat); this.points.frustumCulled = false; this.points.renderOrder = 4;
      this.edgesG.add(this.points);
    },
    endPoints(a, b) {
      const T = this.T;
      const az = a.cur.level * this.GAP * this.lift.v + a.depth / 2, bz = b.cur.level * this.GAP * this.lift.v + b.depth / 2;
      const dx = b.cur.x - a.cur.x, dy = b.cur.y - a.cur.y;
      const horiz = Math.abs(dx) / (a.w + b.w + 1e-6) >= Math.abs(dy) / (a.h + b.h + 1e-6);
      let p0, p3, t0, t3;
      if (horiz) { const s = Math.sign(dx) || 1; p0 = new T.Vector3(a.cur.x + s * a.w / 2, a.cur.y, az); p3 = new T.Vector3(b.cur.x - s * b.w / 2, b.cur.y, bz); t0 = new T.Vector3(s, 0, 0); t3 = new T.Vector3(-s, 0, 0); }
      else { const s = Math.sign(dy) || 1; p0 = new T.Vector3(a.cur.x, a.cur.y + s * a.h / 2, az); p3 = new T.Vector3(b.cur.x, b.cur.y - s * b.h / 2, bz); t0 = new T.Vector3(0, s, 0); t3 = new T.Vector3(0, -s, 0); }
      const dist = p0.distanceTo(p3); const k = Math.max(0.25, dist * 0.42);
      const c1 = p0.clone().addScaledVector(t0, k); const c2 = p3.clone().addScaledVector(t3, k);
      c1.z = az + (bz - az) * 0.15; c2.z = bz - (bz - az) * 0.15;
      return new T.CubicBezierCurve3(p0, c1, c2, p3);
    },
    rebuildEdges() {
      const T = this.T; const list = this.edgeList || [];
      this.curves = new Map();
      const m4 = new T.Matrix4(); const q = new T.Quaternion(); const up = new T.Vector3(0, 1, 0); const tan = new T.Vector3(); const one = new T.Vector3(1, 1, 1);
      let ci = 0; const bg = new T.Color(this.th.canvas);
      const linePos = []; const lineCol = [];
      for (const x of list) {
        const a = this.objs.get(x.source), b = this.objs.get(x.target); if (!a || !b) continue;
        const curve = this.endPoints(a, b); this.curves.set(x.key, curve);
        const op = Math.min(a.cur.fade, b.cur.fade) * (a.dim || b.dim ? 0.3 : 1);
        if (this.edgeMode === 'tubes') {
          const o = this.edgeObjs.get(x.key); if (!o) continue;
          o.mesh.geometry.dispose();
          const r = x.stroke === 'thick' ? 0.03 : x.sel ? 0.022 : 0.014;
          o.mesh.geometry = new T.TubeGeometry(curve, 28, r, 6, false);
          o.mesh.material.opacity = (x.stroke === 'dotted' ? 0.45 : 0.9) * op;
          o.mesh.visible = op > 0.02;
        } else {
          const pts = curve.getPoints(12); const c = new T.Color(x.color).lerp(bg, 1 - op);
          for (let i = 0; i < pts.length - 1; i++) { linePos.push(pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z); for (let j = 0; j < 2; j++) lineCol.push(c.r, c.g, c.b); }
        }
        const place = (t, dir) => {
          if (ci >= this.coneCap) return;
          curve.getTangent(t, tan).normalize(); if (dir < 0) tan.negate();
          q.setFromUnitVectors(up, tan); m4.compose(curve.getPoint(t), q, one);
          this.cones.setMatrixAt(ci, m4); this.cones.setColorAt(ci, new T.Color(x.color).lerp(bg, 1 - op)); ci++;
        };
        if (x.head !== 'none') place(1, 1);
        if (x.bidir && x.head === 'arrow') place(0, -1);
      }
      if (this.cones) { this.cones.count = ci; this.cones.instanceMatrix.needsUpdate = true; if (this.cones.instanceColor) this.cones.instanceColor.needsUpdate = true; }
      if (this.edgeMode === 'lines') {
        if (!this.lineMesh) { this.lineMesh = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ vertexColors: true })); this.edgesG.add(this.lineMesh); }
        this.lineMesh.geometry.dispose(); const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(linePos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(lineCol, 3));
        this.lineMesh.geometry = g;
      }
    },

    /* ---------------- frame loop ---------------- */
    requestRender() { this._dirty = true; this.start(); },
    start() { if (this.on && !this._raf) { this._last = performance.now(); this._raf = requestAnimationFrame((t) => this.frame(t)); } },
    stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = 0; },
    frame(now) {
      this._raf = 0;
      if (!this.on || document.hidden) return;
      const dt = Math.min(0.05, (now - this._last) / 1000); this._last = now;
      const th = this.th;
      let moving = false;
      const k = this.reduce ? 1 : 1 - Math.exp(-dt * 9);
      const pulseOn = this.motion && !this.reduce;
      const q = this.fxQuality();
      if (pulseOn) this._t += dt;
      if (this.orbit && pulseOn && !this._drag && !this._flight) { this.rig.theta += dt * 0.032; moving = true; }
      for (const o of this.objs.values()) {
        const c = o.cur, t = o.tgt;
        if (o.riseDelay > 0) { o.riseDelay -= dt; moving = true; }
        else {
          const d = Math.abs(t.x - c.x) + Math.abs(t.y - c.y) + Math.abs(t.level - c.level) + Math.abs(t.fade - c.fade);
          if (d > 1e-4) { c.x += (t.x - c.x) * k; c.y += (t.y - c.y) * k; c.level += (t.level - c.level) * k; c.fade += (t.fade - c.fade) * k; moving = true; }
          else { c.x = t.x; c.y = t.y; c.level = t.level; c.fade = t.fade; }
        }
        const breath = pulseOn && q.breathe && this._heroes && this._heroes.has(o.id) ? Math.sin(this._t * 0.65 + (o.tgt.level || 0)) * 0.02 : 0;
        o.grp.position.set(c.x, c.y, c.level * this.GAP * this.lift.v + o.depth / 2 + breath); // blocks stand on their floor
        const fade = c.fade * (o.dim ? 0.3 : 1);
        o.grp.visible = fade > 0.02;
        if (!o.bodyMat) continue;
        o.bodyMat.opacity = fade; o.bodyMat.transparent = fade < 0.995; o.faceMat.opacity = fade; o.lineMat.opacity = Math.min(1, fade * (o.sel || o.id === this.hoverId ? 1 : 0.8));
        o.lineMat.color.set(o.sel ? th.accent : o.id === this.hoverId ? th.label2 : th.sep);
        let em = null, ei = 0;
        if (o.diff === 'added') { em = th.green; ei = 0.28; } else if (o.diff === 'removed') { em = th.red; ei = 0.22; } else if (o.diff === 'modified') { em = th.orange; ei = 0.22; }
        else if (o.status === 'blocked') { em = th.red; ei = 0.16 + (pulseOn ? 0.18 * (0.5 + 0.5 * Math.sin(this._t * 3.2)) : 0.12); }
        else if (o.status === 'in progress') { em = th.orange; ei = 0.12; } else if (o.status === 'done') { em = th.green; ei = 0.08; } else if (o.status === 'planned') { em = th.indigo; ei = 0.08; }
        if (o.sel) { em = th.accent; ei = Math.max(ei, 0.22 + (pulseOn ? 0.1 * (0.5 + 0.5 * Math.sin(this._t * 1.55)) : 0.08)); }
        else if (o.id === this.hoverId) { em = em || th.accent; ei = Math.max(ei, 0.1); }
        if (o.isModule && !em) { em = th.accent; ei = 0.05; }
        if (em) o.bodyMat.emissive.set(em); else o.bodyMat.emissive.setRGB(0, 0, 0);
        o.bodyMat.emissiveIntensity = th.dark ? ei : ei * 0.35;
        // tint the body itself: emissive alone vanishes on light surfaces
        const tint = o.diff ? 0.42 : o.status === 'blocked' ? 0.34 : o.sel ? 0.16 : em && !o.isModule ? 0.18 : 0;
        o.bodyMat.color.set(o.fillColor || th.surface);
        if (!o.fillColor && th.dark) o.bodyMat.color.lerp(this._tmpC.set(th.surface2), 0.4);
        if (em && tint) o.bodyMat.color.lerp(this._tmpC.set(em), tint);
        if (o.bodyMat.userData.uRim) {
          o.bodyMat.userData.uRim.value = o.sel ? 0.7 : o.id === this.hoverId ? 0.46 : 0.28;
          o.bodyMat.userData.uPulse.value = o.sel && pulseOn ? 0.5 + 0.5 * Math.sin(this._t * 1.55) : 0;
          o.bodyMat.userData.uRimColor.value.set(o.sel || o.id === this.hoverId ? th.accent : th.label3);
        }
      }
      // frames sit just under their lowest member
      for (const f of this.frameObjs.values()) {
        let z = Infinity; for (const id of f.members) { const o = this.objs.get(id); if (o) z = Math.min(z, o.cur.level); }
        if (!Number.isFinite(z)) z = 0;
        f.grp.position.set(f.cx, f.cy, z * this.GAP * this.lift.v - 0.03);
      }
      // layer floors
      for (const [key, l] of this.layerObjs) {
        l.fade += ((l.target || 0) - l.fade) * k; if (Math.abs((l.target || 0) - l.fade) > 1e-3) moving = true;
        if (l.fade < 0.01 && !l.target) { this.disposeGroup(l.grp); this.layerObjs.delete(key); continue; }
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const id of l.ids || []) { const o = this.objs.get(id); if (!o) continue; x1 = Math.min(x1, o.cur.x - o.w / 2); x2 = Math.max(x2, o.cur.x + o.w / 2); y1 = Math.min(y1, o.cur.y - o.h / 2); y2 = Math.max(y2, o.cur.y + o.h / 2); }
        if (!Number.isFinite(x1)) { l.grp.visible = false; continue; }
        const pad = 0.45; const w = x2 - x1 + pad * 2, hh = y2 - y1 + pad * 2 + 0.35;
        const sk = `${w.toFixed(2)}|${hh.toFixed(2)}|${this.prefs.plateOpacity}`;
        if (l.slabKey !== sk) { if (l.slab) { l.grp.remove(l.slab); this.disposeGroup(l.slab); } l.slab = this.slab(w, hh, l.color, (th.dark ? 0.08 : 0.06) * this.prefs.plateOpacity); l.grp.add(l.slab); l.slabKey = sk; }
        l.slab.position.set((x1 + x2) / 2, (y1 + y2) / 2 + 0.17, 0);
        l.label.position.set(x1 - pad + 0.12, y2 + pad + 0.1, 0.01);
        l.grp.position.z = (l.level || 0) * this.GAP * this.lift.v - 0.015;
        l.grp.visible = true;
        l.slab.userData.fill.material.opacity = l.slab.userData.base * l.fade * this.lift.v;
        l.slab.userData.line.material.opacity = Math.min(1, l.slab.userData.base * 4 * l.fade * this.lift.v);
        l.label.material.opacity = l.fade * this.lift.v;
      }
      if (moving || this._edgesDirty) { this.rebuildEdges(); this._edgesDirty = false; }
      if (pulseOn) {
        for (const eo of this.edgeObjs.values()) {
          if (eo.mesh && eo.mesh.material && eo.mesh.material.userData.uFlow) eo.mesh.material.userData.uFlow.value = this._t * 0.32;
        }
      }
      // particles
      const flowing = this.points && this.curves && pulseOn;
      if (this.points && this.curves) {
        const pos = this.points.geometry.attributes.position; const arr = pos.array;
        this.particles.forEach((p, i) => {
          const cv = this.curves.get(p.key); if (!cv) { arr[i * 3 + 2] = -9999; return; }
          if (flowing) p.t = (p.t + dt * this.prefs.particleSpeed / Math.max(0.6, cv.getLength())) % 1;
          const v = cv.getPoint(p.t); arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z;
        });
        pos.needsUpdate = true;
        this.points.visible = !this.reduce && this.prefs.atmosphere !== 'off';
      }
      if (this.dust && pulseOn && q.dust) {
        const pos = this.dust.geometry.attributes.position; const arr = pos.array; const box = this.dustBox;
        const vel = this.dustVel || [];
        for (let i = 0; i < vel.length; i++) {
          arr[i * 3] += vel[i].vx * dt; arr[i * 3 + 1] += vel[i].vy * dt; arr[i * 3 + 2] += vel[i].vz * dt;
          if (box) {
            if (arr[i * 3] < box.x1) arr[i * 3] = box.x2; else if (arr[i * 3] > box.x2) arr[i * 3] = box.x1;
            if (arr[i * 3 + 1] < box.y1) arr[i * 3 + 1] = box.y2; else if (arr[i * 3 + 1] > box.y2) arr[i * 3 + 1] = box.y1;
            if (arr[i * 3 + 2] < box.z1) arr[i * 3 + 2] = box.z2; else if (arr[i * 3 + 2] > box.z2) arr[i * 3 + 2] = box.z1;
          }
        }
        pos.needsUpdate = true;
        this.dust.visible = true;
      } else if (this.dust) this.dust.visible = !!q.dust && !this.reduce;
      this.applyCamera();
      this.renderer.render(this.scene, this.camera);
      // fps — written straight to the HUD element (legacy cadence, no React re-render at frame rate)
      const Fp = this._fps; Fp.frames++; if (now - Fp.t0 > 600) { Fp.v = Math.round((Fp.frames * 1000) / (now - Fp.t0)); Fp.frames = 0; Fp.t0 = now; if (this.fpsEl) this.fpsEl.textContent = `${Fp.v} fps · ${this.objs.size} blocks`; }
      let pulsing = false; if (pulseOn) for (const o of this.objs.values()) if (o.status === 'blocked' || o.sel) { pulsing = true; break; }
      const alive = pulseOn && this.prefs.atmosphere !== 'off' && (q.dust || q.breathe || this.orbit);
      const keep = moving || this._flight || this._liftAnim || flowing || pulsing || this._drag || alive;
      this._dirty = false;
      if (keep) this._raf = requestAnimationFrame((t) => this.frame(t));
    },

    /* ---------------- input ---------------- */
    bindInput() {
      const cv = this.canvas; const host = this.host;
      const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); this._cleanups.push(() => el.removeEventListener(ev, fn, opt)); };
      // the 2D stage listens on #stage — events inside the 3D host must never reach it
      ['pointerdown', 'wheel', 'dblclick', 'contextmenu'].forEach((ev) => on(host, ev, (e) => e.stopPropagation()));
      const pointers = new Map(); let start = null; let pinch = null;
      const cancelFlight = () => { if (this._flight) { this._flight.pause(); this._flight = null; } };
      on(cv, 'contextmenu', (e) => e.preventDefault());
      on(cv, 'pointerdown', (e) => {
        cv.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        cancelFlight();
        if (pointers.size === 2) { const [p1, p2] = [...pointers.values()]; pinch = { d: Math.hypot(p1.x - p2.x, p1.y - p2.y), r: this.rig.radius }; start = null; return; }
        start = { x: e.clientX, y: e.clientY, moved: false, pan: e.button === 1 || e.button === 2 || e.shiftKey, rig: { ...this.rig }, shift: e.shiftKey || e.metaKey || e.ctrlKey };
        this._drag = true; cv.classList.add('grabbing');
      });
      on(cv, 'pointermove', (e) => {
        if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch && pointers.size === 2) { const [p1, p2] = [...pointers.values()]; const d = Math.hypot(p1.x - p2.x, p1.y - p2.y); this.rig.radius = clamp(pinch.r * pinch.d / Math.max(1, d), 1.5, 900); this.requestRender(); return; }
        if (!start) { this.hover(e); return; }
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!start.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
        start.moved = true;
        if (start.pan) {
          const s = start.rig.radius * 0.0016; const th = start.rig.theta; const k = 1 / Math.max(0.35, Math.cos(start.rig.phi));
          this.rig.tx = start.rig.tx - (dx * Math.cos(th) + dy * Math.sin(th) * k) * s;
          this.rig.tz = start.rig.tz + (dx * Math.sin(th) - dy * Math.cos(th) * k) * s;
        } else { this.rig.theta = start.rig.theta - dx * 0.006; this.rig.phi = start.rig.phi + dy * 0.005; }
        this.requestRender();
      });
      const up = (e) => {
        pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null;
        cv.classList.remove('grabbing'); this._drag = false;
        if (start && !start.moved && e.type === 'pointerup') this.click(e, start.shift);
        start = null; this.requestRender();
      };
      on(cv, 'pointerup', up); on(cv, 'pointercancel', up);
      on(cv, 'pointerleave', () => { if (this.hoverId) { this.hoverId = null; cv.classList.remove('hover'); this.requestRender(); } });
      on(cv, 'wheel', (e) => {
        e.preventDefault(); cancelFlight();
        const f = Math.exp(e.deltaY * (e.deltaMode ? 0.05 : (e.ctrlKey ? 0.01 : 0.0015)));
        this.rig.radius = clamp(this.rig.radius * f, 1.5, 900); this.requestRender();
      }, { passive: false });
      on(cv, 'dblclick', (e) => {
        const id = this.pick(e); if (!id) { this.fit(); return; }
        const o = this.objs.get(id);
        if (o && o.isModule && this.F().mode === 'live') env.enterModule(id);
        else this.exit({ focusId: id });
      });
      on(cv, 'keydown', (e) => { if (!e.metaKey && !e.ctrlKey && !e.altKey && this.navKey(e)) e.stopPropagation(); });
    },
    /** Orbit / pan / zoom from the keyboard. Returns true when handled. */
    navKey(e) {
      const r = this.rig; const s = 0.1;
      if (e.key.startsWith('Arrow')) {
        e.preventDefault(); if (this._flight) { this._flight.pause(); this._flight = null; }
        if (e.shiftKey) { const p = r.radius * 0.05; const c = Math.cos(r.theta), sn = Math.sin(r.theta); const mv = { ArrowLeft: [-c, sn], ArrowRight: [c, -sn], ArrowUp: [-sn, -c], ArrowDown: [sn, c] }[e.key]; r.tx += mv[0] * p; r.tz += mv[1] * p; }
        else { if (e.key === 'ArrowLeft') r.theta -= s; if (e.key === 'ArrowRight') r.theta += s; if (e.key === 'ArrowUp') r.phi += s * 0.7; if (e.key === 'ArrowDown') r.phi -= s * 0.7; }
        this.requestRender(); return true;
      }
      if (e.key === '+' || e.key === '=') { e.preventDefault(); r.radius = Math.max(1.5, r.radius / 1.15); this.requestRender(); return true; }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); r.radius = Math.min(900, r.radius * 1.15); this.requestRender(); return true; }
      return false;
    },
    pick(e) {
      const r = this.canvas.getBoundingClientRect();
      this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.ray.setFromCamera(this.ndc, this.camera);
      const bodies = []; for (const o of this.objs.values()) if (o.body && o.grp.visible) bodies.push(o.body);
      const hit = this.ray.intersectObjects(bodies, false)[0];
      return hit ? hit.object.userData.id : null;
    },
    hover(e) {
      const id = this.pick(e);
      if (id !== this.hoverId) { this.hoverId = id; this.canvas.classList.toggle('hover', !!id); this.requestRender(); }
    },
    click(e, additive) {
      const id = this.pick(e);
      if (id) { env.select([id], additive); if (!additive) this.nudgeToward(id); }
      else env.clearSel();
    },
    /**
     * Global shortcuts while 3D is on (legacy View3D.onKey). Returns true when handled.
     * `canExitOnEscape` is the shell's answer to "is there nothing else Escape should close?".
     */
    onKey(e, k, mod, { canExitOnEscape = false } = {}) {
      if (!this.on) return false;
      if (mod) {
        if (k === '=' || k === '+' || k === '-') { e.preventDefault(); this.rig.radius = clamp(this.rig.radius * (k === '-' ? 1.2 : 1 / 1.2), 1.5, 900); this.requestRender(); return true; }
        if (k === '0') { e.preventDefault(); this.fit(); return true; }
        return false;
      }
      if (this.navKey(e)) return true;
      const modeKey = { 1: 'flat', 2: 'layers', 3: 'impact', 4: 'diff' }[e.key];
      if (modeKey && !e.shiftKey) { e.preventDefault(); this.setMode(modeKey); return true; }
      const sel = this.F().selection;
      if (e.key === '!' || (e.shiftKey && e.code === 'Digit1')) { e.preventDefault(); this.fit(sel.nodes.size ? new Set(sel.nodes) : null); return true; }
      if (k === 'e' && !e.shiftKey) { e.preventDefault(); env.toast('Resize works in 2D. Press D to switch.'); return true; }
      if (k === 'p' && !e.shiftKey) { e.preventDefault(); this.toggleMotion(); return true; }
      if (e.key === 'Escape' && this.tour.playing) { e.preventDefault(); this.tourStop(); return true; }
      if (e.key === 'Escape' && canExitOnEscape) { e.preventDefault(); this.exit(); return true; }
      if (e.key === 'Enter' && sel.nodes.size === 1 && e.target === this.canvas) { e.preventDefault(); this.exit({ focusId: [...sel.nodes][0] }); return true; }
      return false;
    },
    toggleMotion() { this.motion = !this.motion; this.renderHud(); this.requestRender(); env.toast(this.motion ? '3D motion on' : '3D motion paused'); },

    /* ---------------- playback (guided tour) ---------------- */
    tour: { playing: false, idx: 0, order: [], speed: 1, saved: null, timer: null },
    /** Default tour order: depth's own flowRank (topological, cycle-safe), or metadata.tourOrder when set. */
    buildTourOrder() {
      const input = this.depthInput();
      const ids = input.nodes.map((n) => n.id);
      const g = env.graph(); const custom = g && g.metadata && g.metadata.tourOrder;
      if (Array.isArray(custom) && custom.length) {
        const idSet = new Set(ids);
        const ordered = custom.filter((id) => idSet.has(id));
        for (const id of ids) if (!ordered.includes(id)) ordered.push(id);
        return ordered;
      }
      const rank = Depth.flowRank(ids, input.edges);
      return ids.slice().sort((a, b) => (rank.get(a) || 0) - (rank.get(b) || 0));
    },
    tourPlay() {
      if (!allowed('threeDFull')) { env.upgrade('Explore the system from every angle', 'The guided tour is part of full 3D controls. Upgrade to Pro for full 3D controls and a guided tour.'); return; }
      if (!this.tour.playing) {
        this.tour.order = this.buildTourOrder();
        if (!this.tour.order.length) { env.toast('Nothing to tour — no blocks in view.'); return; }
        const sel = this.F().selection;
        this.tour.saved = { nodes: new Set(sel.nodes), edges: new Set(sel.edges) };
        if (this.tour.idx >= this.tour.order.length) this.tour.idx = 0;
      }
      this.tour.playing = true;
      this.renderHud();
      this._tourGoto(this.tour.idx, true);
    },
    tourPause() {
      this.tour.playing = false;
      if (this.tour.timer) { clearTimeout(this.tour.timer); this.tour.timer = null; }
      this.renderHud();
    },
    tourStop() {
      this.tourPause();
      this.tour.idx = 0; this.tour.order = [];
      if (this.tour.saved) { env.setSelection([...this.tour.saved.nodes], [...this.tour.saved.edges]); this.tour.saved = null; }
      this.renderHud();
    },
    tourStep(dir) {
      if (!this.tour.order.length) this.tour.order = this.buildTourOrder();
      if (!this.tour.order.length) return;
      this.tour.playing = false; if (this.tour.timer) { clearTimeout(this.tour.timer); this.tour.timer = null; }
      this._tourGoto(clamp(this.tour.idx + dir, 0, this.tour.order.length - 1), true);
    },
    tourSeek(idx) {
      if (!this.tour.order.length) return;
      this._tourGoto(clamp(idx, 0, this.tour.order.length - 1), true);
    },
    tourSetSpeed(v) { this.tour.speed = v; this.renderHud(); },
    _tourGoto(idx, fly) {
      this.tour.idx = idx;
      const id = this.tour.order[idx]; if (!id) return;
      env.select([id], false); // reuses the selection highlight + Inspector/AI/Mermaid sync
      if (fly) this.flyTo(id, Math.max(150, 800 / this.tour.speed));
      this.renderHud();
      if (this.tour.playing) this._tourSchedule();
    },
    _tourSchedule() {
      if (this.tour.timer) clearTimeout(this.tour.timer);
      const dwell = Math.max(400, 1500 / this.tour.speed);
      this.tour.timer = setTimeout(() => {
        if (!this.tour.playing) return;
        if (this.tour.idx + 1 >= this.tour.order.length) { this.tourStop(); env.toast('Tour complete'); return; }
        this._tourGoto(this.tour.idx + 1, true);
      }, dwell);
    },

    /* ---------------- HUD (rendered by View3DLayer from this state) ---------------- */
    renderHud() { emit(); },
    /** Legend entries for the info card (legacy renderHud legend). */
    legend() {
      const th = this.th; const res = this.result; const items = [];
      if (!th) return items;
      if (res && res.mode === 'layers') res.layers.forEach((l, i) => {
        const lk = `${res.key}:${l.name}`;
        const override = this.resolveColor(this.layerColors()[lk]);
        items.push({
          key: lk, color: override || this.layerPalette[i % this.layerPalette.length], text: `${l.name} (${l.ids.length})`,
          onPick: (v) => env.patchMetadata((m) => { m.layerColors = Object.assign({}, m.layerColors, { [lk]: v }); }),
          onReset: override ? () => env.patchMetadata((m) => { if (m.layerColors) delete m.layerColors[lk]; }) : null
        });
      });
      else if (res && res.mode === 'diff') items.push({ key: 'a', color: th.green, text: 'Added' }, { key: 'c', color: th.orange, text: 'Changed' }, { key: 'r', color: th.red, text: 'Removed' });
      else if (res && res.mode === 'impact') items.push({ key: 'f', color: th.accent, text: 'Focus + downstream rise' }, { key: 'u', color: th.label3, text: 'Upstream / unrelated fade' });
      items.push({ key: 'flow', color: th.teal, text: 'Flow' }, { key: 'blk', color: th.red, text: 'Blocked stops flow' });
      return items;
    },
    /** Screen-reader list of blocks (debounced like legacy updateSr). */
    updateSr() {
      clearTimeout(this._srT);
      this._srT = setTimeout(() => {
        const res = this.result; if (!res) return;
        const layerOf = new Map(); for (const l of res.layers) for (const id of l.ids) layerOf.set(id, l.name);
        const items = [...this.objs.values()].sort((a, b) => b.tgt.level - a.tgt.level).slice(0, 400);
        this.srItems = items.map((o) => ({ id: o.id, text: `${o.label}${layerOf.has(o.id) ? `, ${layerOf.get(o.id)}` : ''}${res.mode !== 'layers' ? `, depth ${Math.round(o.tgt.level * 10) / 10}` : ''}${o.status ? `, ${o.status}` : ''}${o.diff ? `, ${o.diff}` : ''}` }));
        emit();
      }, 250);
    },

    /* ---------------- export ---------------- */
    fileBase() { return env.fileBase() + '-3d'; },
    snapshot() {
      if (!this.on) return;
      if (!allowed('snapshotExport')) { env.upgrade('Share the full picture of your work', '3D PNG snapshots are a Pro feature. Upgrade to Pro to export one.'); return; }
      const r = this.renderer; const pr = r.getPixelRatio();
      r.setPixelRatio(Math.min(3, pr * 2)); this.resize();
      this.applyCamera(); r.render(this.scene, this.camera);
      this.canvas.toBlob((blob) => {
        r.setPixelRatio(pr); this.resize(); this.requestRender();
        if (!blob) { env.toast('Snapshot failed.', 'error'); return; }
        env.download(`${this.fileBase()}.png`, blob); env.toast('Saved 3D snapshot', 'ok');
      }, 'image/png');
    },
    async exportGLB() {
      if (!this.on) return;
      if (!allowed('glbExport')) { env.upgrade('Bring your architecture into a 3D review', 'GLB 3D model export is a Max feature. Upgrade to Max to export one.'); return; }
      try {
        const blob = await buildGLB(this.T, this.root, (tex) => new Promise((res) => { const c = tex && tex.userData && tex.userData.canvas; if (!c) { res(null); return; } c.toBlob((b) => (b ? b.arrayBuffer().then((ab) => res(new Uint8Array(ab))) : res(null)), 'image/png'); }));
        env.download(`${this.fileBase()}.glb`, blob);
        env.toast('Exported GLB 3D model', 'ok');
      } catch (err) {
        log('ERROR', 'glb_export_failed', { err: String((err && err.stack) || err) });
        env.toast('GLB export failed. Try a PNG snapshot.', 'error');
      }
    }
  };
  return V;
}

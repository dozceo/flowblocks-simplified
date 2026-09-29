import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import Icon from '../Icon.jsx';
import { DEPTH_MODES, DEPTH_NAMES } from './index.js';

/** Subscribe a component to the 3D engine's state. */
export function useView3D(engine) {
  useSyncExternalStore(engine.subscribe, engine.version, engine.version);
  return engine;
}

/**
 * The legacy #v3d-host inside #stage: WebGL canvas + HUD (depth modes, actions, tour transport),
 * display preferences, info card with legend, and a screen-reader list of blocks. Rendered only
 * once 3D has been requested, so the 2D DOM is identical to legacy until then. `frame` is the
 * Stage's latest snapshot — the engine reads it exactly where legacy read Canvas.* / UI.*.
 */
export default function View3DLayer({ engine, frame }) {
  useView3D(engine);
  const hostRef = useRef(null), canvasRef = useRef(null);
  engine._frame = frame;

  useLayoutEffect(() => {
    if (engine.requested && hostRef.current && engine.host !== hostRef.current) engine.attach(hostRef.current, canvasRef.current);
  });
  // legacy Canvas.render → View3D.onRender: re-sync whenever what the 2D stage draws changes
  useEffect(() => { engine.onRender(); }, [engine, frame.model, frame.display.g, frame.display.status, frame.selection, frame.ctx, frame.mode]);

  if (!engine.requested) return null;
  return (
    <div className={`v3d-host${engine.shown ? ' shown' : ''}`} id="v3d-host" ref={hostRef}>
      <canvas ref={canvasRef} tabIndex={0} role="application" aria-roledescription="3D system view"
        aria-label="3D view of the system. Arrow keys orbit, Shift plus arrows pan, plus and minus zoom, 1 to 4 change depth mode, D returns to 2D." />
      {engine.ready ? <Hud engine={engine} /> : null}
    </div>
  );
}

const HudBtn = ({ icon, label, onClick, pressed, on }) => (
  <button className={`icon-btn${on ? ' on' : ''}`} type="button" aria-label={label} title={label} onClick={onClick} aria-pressed={pressed === undefined ? undefined : String(!!pressed)}>
    <Icon name={icon} className="sm" />
  </button>
);

function Seg({ label, options, value, onPick }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value ? 'true' : 'false'} onClick={() => onPick(v)}>{l}</button>)}
    </div>
  );
}

function PrefRow({ label, min, max, step, value, onInput }) {
  return (
    <label>
      <span className="v3d-pref-lbl">{label}<span className="v3d-pref-val">{String(value)}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onInput(parseFloat(e.target.value))} />
    </label>
  );
}

/** A hidden native colour input opened at the click point (legacy legend swatch picker). */
function pickColor(ev, initial, onPick) {
  const picker = document.createElement('input');
  picker.type = 'color'; picker.value = /^#/.test(initial) ? initial : '#0071e3';
  Object.assign(picker.style, { position: 'fixed', left: `${ev.clientX}px`, top: `${ev.clientY}px`, width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' });
  document.body.append(picker);
  picker.addEventListener('input', () => onPick(picker.value));
  picker.addEventListener('change', () => picker.remove());
  picker.addEventListener('blur', () => setTimeout(() => picker.remove(), 0));
  picker.click();
}

function Hud({ engine: V }) {
  const [prefsOpen, setPrefsOpen] = useState(false);
  const fpsRef = useRef(null);
  useEffect(() => { V.setFpsEl(fpsRef.current); return () => V.setFpsEl(null); }, [V]);
  const t = V.tour; const n = t.order.length; const res = V.result;
  return <>
    <div className="v3d-hud">
      <div className="seg" role="group" aria-label="Depth mode">
        {DEPTH_MODES.map((m, i) => (
          <button key={m} type="button" data-mode={m} aria-pressed={String(V.mode === m)} title={`${DEPTH_NAMES[m]} (${i + 1})`} onClick={() => V.setMode(m)}>
            {DEPTH_NAMES[m]}<kbd>{String(i + 1)}</kbd>
          </button>
        ))}
      </div>
      <div className="v3d-actions" role="toolbar" aria-label="3D actions">
        <HudBtn icon="fit" label={'Fit (⇧1)'} onClick={() => V.fit()} />
        <HudBtn icon="sparkle" label="Pause flow motion (P)" onClick={() => V.toggleMotion()} pressed={V.motion} on={V.motion} />
        <HudBtn icon="orbit" label="Slow idle orbit" onClick={() => V.toggleOrbit()} pressed={V.orbit} on={V.orbit} />
        <HudBtn icon="gear" label="Display preferences" onClick={() => setPrefsOpen((o) => !o)} pressed={prefsOpen} on={prefsOpen} />
        <HudBtn icon="share" label="Snapshot PNG" onClick={() => V.snapshot()} />
        <HudBtn icon="cube" label="Export GLB 3D model" onClick={() => V.exportGLB()} />
        <HudBtn icon="collapse" label="Back to 2D (D)" onClick={() => V.exit()} />
      </div>
      <div className="v3d-tour" role="group" aria-label="Playback tour">
        <HudBtn icon="chevL" label="Previous stop" onClick={() => V.tourStep(-1)} />
        <HudBtn icon={t.playing ? 'pause' : 'play'} label={t.playing ? 'Pause tour' : 'Play tour'} on={t.playing} onClick={() => { if (t.playing) V.tourPause(); else V.tourPlay(); }} />
        <HudBtn icon="chevR" label="Next stop" onClick={() => V.tourStep(1)} />
        <span className="v3d-tour-lbl">{n ? `Stop ${t.idx + 1} of ${n}` : 'Tour'}</span>
        <input type="range" min="0" max={String(Math.max(0, n - 1))} step="1" value={String(t.idx)} aria-label="Tour position" disabled={n < 2} onChange={(e) => V.tourSeek(parseInt(e.target.value, 10))} />
        <Seg options={[['0.5', '0.5×'], ['1', '1×'], ['2', '2×']]} value={String(t.speed)} onPick={(v) => V.tourSetSpeed(parseFloat(v))} />
      </div>
    </div>
    <div className={`v3d-prefs${prefsOpen ? '' : ' hidden'}`}>
      <PrefRow label="Layer gap" min="0.6" max="4" step="0.1" value={V.prefs.gap} onInput={(v) => V.setPref('gap', v)} />
      <PrefRow label="Flow particle speed" min="0.1" max="3" step="0.1" value={V.prefs.particleSpeed} onInput={(v) => V.setPref('particleSpeed', v)} />
      <PrefRow label="Plate opacity" min="0.2" max="2.5" step="0.1" value={V.prefs.plateOpacity} onInput={(v) => V.setPref('plateOpacity', v)} />
      <label><span className="v3d-pref-lbl">Lighting</span><Seg options={[['soft', 'Soft'], ['dramatic', 'Dramatic']]} value={V.prefs.lighting} onPick={(v) => V.setPref('lighting', v)} /></label>
      <label><span className="v3d-pref-lbl">Atmosphere</span><Seg label="Atmosphere" options={[['off', 'Off'], ['calm', 'Calm'], ['rich', 'Rich']]} value={V.prefs.atmosphere} onPick={(v) => V.setAtmosphere(v)} /></label>
    </div>
    <div className="v3d-info">
      <h3><span>{DEPTH_NAMES[V.mode] + (V.autoDiff ? ' · auto' : '')}</span>{import.meta.env.DEV ? <span aria-hidden="true" ref={fpsRef} /> : null}</h3>
      <p aria-live="polite">{res ? res.info : ''}</p>
      <div className="v3d-legend">
        {V.legend().map((it) => (
          <span key={it.key}>
            <i style={{ background: it.color, cursor: it.onPick ? 'pointer' : '' }} title={it.onPick ? `${it.text} — click to set a custom color` : ''}
              onClick={it.onPick ? (ev) => pickColor(ev, it.color, it.onPick) : undefined} />
            {it.text}
            {it.onReset ? <button className="icon-btn" style={{ width: 16, height: 16, marginLeft: 2 }} aria-label={`Reset ${it.text} color`} title="Reset to default color" onClick={(ev) => { ev.stopPropagation(); it.onReset(); }}><Icon name="x" className="sm" /></button> : null}
          </span>
        ))}
      </div>
      <div className="v3d-hint">{'Drag orbit · Shift/right-drag pan · Scroll zoom · P pauses motion · Double-click edits in 2D'}</div>
    </div>
    <ul className="sr-only" aria-label="Blocks in 3D view">{V.srItems.map((it) => <li key={it.id}>{it.text}</li>)}</ul>
  </>;
}

import React, { useEffect, useLayoutEffect, useState } from 'react';
import Logo from './Logo.jsx';

/** Keep in sync with --mark-period in styles/tokens.css. */
const MARK_PERIOD = 2400;
/** Fast loads finish before this and never flash a loader at all. */
const SHOW_DELAY = 180;
/** A loader mounting this soon after another one unmounts is the same wait, continued. */
const CONTINUE_WINDOW = 150;

// index.html paints a static copy of this screen (#boot-splash) before the bundle runs; the first
// LaunchScreen to mount takes it over without a second fade.
let inheritBootSplash = typeof document !== 'undefined' && !!document.getElementById('boot-splash');
let mountedCount = 0;
let lastUnmountAt = -Infinity;

function entryStyle() {
  const now = performance.now();
  if (inheritBootSplash) {
    const remaining = SHOW_DELAY - now;
    return remaining > 0 ? { animationDelay: `${remaining}ms` } : { animation: 'none' };
  }
  if (mountedCount > 0 || now - lastUnmountAt < CONTINUE_WINDOW) return { animation: 'none' };
  return { animationDelay: `${SHOW_DELAY}ms` };
}

/**
 * Full-screen "in between" state: auth resolving, project loading, editor booting.
 * Every instance shares one animation clock, so a chain of loaders (auth → project → editor)
 * reads as a single continuous launch instead of three restarts.
 *
 * label   — what is happening right now, in plain words
 * hint    — optional secondary line (e.g. a slow-network explanation)
 * leaving — plays the exit fade; the parent unmounts it afterwards
 */
export default function LaunchScreen({ label = 'Loading…', hint, leaving = false, slowAfter = 10000 }) {
  const [style] = useState(entryStyle);
  const [phase] = useState(() => `-${Math.round(performance.now() % MARK_PERIOD)}ms`);
  const [slow, setSlow] = useState(false);

  useLayoutEffect(() => {
    mountedCount++;
    inheritBootSplash = false;
    return () => { mountedCount--; lastUnmountAt = performance.now(); };
  }, []);

  useEffect(() => {
    setSlow(false);
    if (!slowAfter) return undefined;
    const timer = setTimeout(() => setSlow(true), slowAfter);
    return () => clearTimeout(timer);
  }, [slowAfter, label]);

  const secondary = hint || (slow && !leaving ? 'This is taking longer than usual. Check your connection if it continues.' : null);

  return (
    <div className={['launch', leaving && 'is-leaving'].filter(Boolean).join(' ')} style={leaving ? undefined : style} role="status" aria-live="polite" aria-busy={!leaving}>
      <div className="launch-stack">
        <div className="launch-tile">
          <Logo withWordmark={false} size={40} animated style={{ '--mark-phase': phase }} />
        </div>
        <p className="launch-label"><span key={label}>{label}</span></p>
        <div className="launch-hint-slot">{secondary && <p className="launch-hint">{secondary}</p>}</div>
      </div>
    </div>
  );
}

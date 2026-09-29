import React, { useEffect, useRef, useState } from 'react';
import LaunchScreen from './ui/LaunchScreen.jsx';

/** How long the launch screen's exit fade runs before it unmounts (matches --t-med + a frame). */
const LEAVE_MS = 240;

/**
 * Hosts the static landing page (public/legacy/landingpage.html) full-bleed behind the launch
 * screen. The editor no longer runs in an iframe — it is native React (EditorPage) — so there is
 * no postMessage bridge here any more; the landing page is plain static content.
 */
export default function LegacyFrame() {
  const frame = useRef(null);
  const [loaded, setLoaded] = useState(false);
  // 'booting' → the launch screen covers the iframe; 'leaving' → it fades out; 'shown' → it is gone.
  const [reveal, setReveal] = useState('booting');

  useEffect(() => { if (loaded) setReveal((r) => (r === 'booting' ? 'leaving' : r)); }, [loaded]);
  useEffect(() => {
    if (reveal !== 'leaving') return undefined;
    const timer = setTimeout(() => setReveal('shown'), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [reveal]);

  return <div className="frame-wrap">
    <iframe ref={frame} title="FlowBlocks landing page" src="/legacy/landingpage.html" onLoad={() => setLoaded(true)}
      aria-hidden={reveal === 'booting' || undefined} />
    {reveal !== 'shown' && <LaunchScreen label="Loading FlowBlocks…" leaving={reveal === 'leaving'} />}
  </div>;
}

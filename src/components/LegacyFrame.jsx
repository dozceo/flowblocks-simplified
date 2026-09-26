import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function LegacyFrame({ kind = 'editor', projectId = null }) {
  const frame = useRef(null);
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (kind !== 'editor') return;
    function receive(event) {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow || event.data?.source !== 'flowblocks-legacy') return;
      if (event.data.type === 'home') navigate('/app', { replace: true });
      if (event.data.type === 'project' && event.data.id) navigate(`/app/${encodeURIComponent(event.data.id)}`, { replace: true });
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [kind, navigate]);
  const [source] = useState(() => kind === 'landing' ? '/legacy/landingpage.html' : `/legacy/flowblocks.html?${new URLSearchParams(projectId ? { project: projectId } : { view: 'dashboard' })}`);
  return <div className="frame-wrap">
    {!loaded && <div className="frame-loading" role="status">Loading FlowBlocks…</div>}
    <iframe ref={frame} title={kind === 'landing' ? 'FlowBlocks landing page' : 'FlowBlocks workspace'} src={source} onLoad={() => setLoaded(true)} />
  </div>;
}

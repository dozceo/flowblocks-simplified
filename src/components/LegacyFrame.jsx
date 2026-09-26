import React, { useEffect, useRef, useState } from 'react';

export default function LegacyFrame({ kind = 'editor', record, aiEnabled = false, saveStatus = '', onSnapshot, onDirty, onHome }) {
  const frame = useRef(null);
  const [loaded, setLoaded] = useState(false);
  const [source] = useState(() => kind === 'landing' ? '/legacy/landingpage.html' : '/legacy/flowblocks.html?external=1');

  useEffect(() => {
    if (kind !== 'editor') return;
    function receive(event) {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow || event.data?.source !== 'flowblocks-legacy') return;
      const message = event.data;
      if (message.type === 'ready') {
        frame.current.contentWindow.postMessage({ source: 'flowblocks-react', type: 'config', aiEnabled }, location.origin);
        frame.current.contentWindow.postMessage({ source: 'flowblocks-react', type: 'load', record }, location.origin);
      }
      if (message.type === 'home') onHome?.();
      if (message.type === 'dirty') onDirty?.();
      if (message.type === 'snapshot' && message.record?.id === record?.id) onSnapshot?.(message.record);
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [kind, record, aiEnabled, onSnapshot, onDirty, onHome]);

  useEffect(() => {
    if (kind === 'editor' && frame.current?.contentWindow) {
      frame.current.contentWindow.postMessage({ source: 'flowblocks-react', type: 'save-status', label: saveStatus }, location.origin);
    }
  }, [kind, saveStatus]);

  return <div className="frame-wrap">
    {!loaded && <div className="frame-loading" role="status">Loading FlowBlocks…</div>}
    <iframe ref={frame} title={kind === 'landing' ? 'FlowBlocks landing page' : 'FlowBlocks workspace'} src={source} onLoad={() => setLoaded(true)} />
  </div>;
}

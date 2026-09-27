import React, { useEffect, useRef, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase/config.js';

export default function LegacyFrame({ kind = 'editor', record, importMermaid, entitlements, aiUsage, saveStatus = '', onSnapshot, onDirty, onHome, onUpgradePrompt }) {
  const frame = useRef(null);
  const [loaded, setLoaded] = useState(false);
  const [source] = useState(() => kind === 'landing' ? '/legacy/landingpage.html' : '/legacy/flowblocks.html?external=1');

  useEffect(() => {
    if (kind !== 'editor') return;
    function post(msg) { frame.current?.contentWindow?.postMessage({ source: 'flowblocks-react', ...msg }, location.origin); }

    async function receive(event) {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow || event.data?.source !== 'flowblocks-legacy') return;
      const message = event.data;
      if (message.type === 'ready') {
        post({ type: 'config', entitlements, aiUsage });
        post(importMermaid ? { type: 'load', record, importMermaid } : { type: 'load', record });
      }
      if (message.type === 'home') onHome?.();
      if (message.type === 'dirty') onDirty?.();
      if (message.type === 'snapshot' && message.record?.id === record?.id) onSnapshot?.(message.record);
      if (message.type === 'upgrade-prompt') onUpgradePrompt?.(message.action, message.benefit);
      // AI calls are proxied through the parent, which already holds the authenticated Firebase
      // Functions client — the legacy editor never gets a model key of its own (managed AI gateway).
      if (message.type === 'ai-request') {
        if (!functions) { post({ type: 'ai-response', requestId: message.requestId, error: { message: 'AI is unavailable right now.' } }); return; }
        try {
          const { data } = await httpsCallable(functions, 'aiGateway')(message.payload);
          post({ type: 'ai-response', requestId: message.requestId, data });
        } catch (err) {
          post({ type: 'ai-response', requestId: message.requestId, error: { message: err.message, code: err.code, details: err.details } });
        }
      }
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [kind, record, importMermaid, entitlements, aiUsage, onSnapshot, onDirty, onHome, onUpgradePrompt]);

  useEffect(() => {
    if (kind === 'editor' && loaded) {
      frame.current?.contentWindow?.postMessage({ source: 'flowblocks-react', type: 'config', entitlements, aiUsage }, location.origin);
    }
  }, [kind, loaded, entitlements, aiUsage]);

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

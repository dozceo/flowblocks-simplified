import React, { useEffect, useRef, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase/config.js';
import LaunchScreen from './ui/LaunchScreen.jsx';

/** How long the launch screen's exit fade runs before it unmounts (matches --t-med + a frame). */
const LEAVE_MS = 240;
/** Older legacy builds never send 'opened' — reveal this long after 'ready' instead. */
const OPENED_FALLBACK_MS = 1200;
/** If the editor never reports 'ready' (boot failure), reveal it anyway so its own error toast is visible. */
const READY_FALLBACK_MS = 8000;

export default function LegacyFrame({ kind = 'editor', record, importMermaid, entitlements, aiUsage, saveStatus = '', onSnapshot, onDirty, onHome, onUpgradePrompt }) {
  const frame = useRef(null);
  const openedFallback = useRef(null);
  const [loaded, setLoaded] = useState(false);
  // 'booting' → the launch screen covers the iframe; 'leaving' → it fades out; 'shown' → it is gone.
  const [reveal, setReveal] = useState('booting');
  const [source] = useState(() => kind === 'landing' ? '/legacy/landingpage.html' : '/legacy/flowblocks.html?external=1');
  const projectName = record?.graph?.project?.name;

  function startReveal() { setReveal((r) => (r === 'booting' ? 'leaving' : r)); }

  useEffect(() => () => clearTimeout(openedFallback.current), []);

  useEffect(() => {
    if (reveal !== 'leaving') return undefined;
    const timer = setTimeout(() => setReveal('shown'), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [reveal]);

  // The landing page is ready as soon as it loads; the editor waits for its project to be on screen.
  useEffect(() => {
    if (!loaded) return undefined;
    if (kind !== 'editor') { startReveal(); return undefined; }
    const timer = setTimeout(startReveal, READY_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [kind, loaded]);

  useEffect(() => {
    if (kind !== 'editor') return;
    function post(msg) { frame.current?.contentWindow?.postMessage({ source: 'flowblocks-react', ...msg }, location.origin); }

    async function receive(event) {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow || event.data?.source !== 'flowblocks-legacy') return;
      const message = event.data;
      if (message.type === 'ready') {
        post({ type: 'config', entitlements, aiUsage });
        post(importMermaid ? { type: 'load', record, importMermaid } : { type: 'load', record });
        clearTimeout(openedFallback.current); openedFallback.current = setTimeout(startReveal, OPENED_FALLBACK_MS);
      }
      if (message.type === 'opened') { clearTimeout(openedFallback.current); startReveal(); }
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

  const label = kind === 'landing' ? 'Loading FlowBlocks…' : projectName ? `Opening “${projectName}”…` : 'Opening project…';
  return <div className="frame-wrap">
    <iframe ref={frame} title={kind === 'landing' ? 'FlowBlocks landing page' : 'FlowBlocks workspace'} src={source} onLoad={() => setLoaded(true)}
      aria-hidden={reveal === 'booting' || undefined} />
    {reveal !== 'shown' && <LaunchScreen label={label} leaving={reveal === 'leaving'} />}
  </div>;
}

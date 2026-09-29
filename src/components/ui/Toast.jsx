import React, { useEffect, useState } from 'react';
import Icon from '../../features/editor/Icon.jsx';

/* Non-intrusive toast feedback — the legacy editor's Toast.show(msg, 'ok'|'warn'|'error'), same
 * markup (.toasts > .toast.{kind} > .ti + text + optional action + dismiss), timings (3.8s, 7s for
 * errors) and cap (3 on screen). A tiny module-level pub/sub so any code (graphActions' notify
 * callback, page-level error handlers) can call toast(...) without prop-drilling a dispatcher.
 * Mount <ToastHost/> once, near the app root. */
let seq = 0;
const listeners = new Set();
const MAX = 3;
const OUT_MS = 220;

/** @param {string} message @param {'ok'|'warn'|'error'|'info'} [kind] @param {{action?:{label:string,onClick:Function}, duration?:number}} [opts] */
export function toast(message, kind = 'info', opts = {}) {
  const item = { id: ++seq, message, kind, action: opts.action, duration: opts.duration ?? (kind === 'error' ? 7000 : 3800) };
  for (const fn of listeners) fn(item);
  return item.id;
}

export default function ToastHost() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const onItem = (item) => {
      setItems((cur) => [...cur, item].slice(-MAX));
      if (item.duration > 0) setTimeout(() => dismiss(item.id), item.duration);
    };
    listeners.add(onItem);
    return () => listeners.delete(onItem);
  }, []);
  const dismiss = (id) => {
    setItems((cur) => cur.map((x) => (x.id === id ? { ...x, out: true } : x)));
    setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== id)), OUT_MS);
  };
  return (
    <div className="fb-ui">
      <div className="toasts" id="toasts">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind === 'info' ? '' : t.kind}${t.out ? ' out' : ''}`} role={t.kind === 'error' ? 'alert' : 'status'}>
            <span className="ti" />
            <span>{t.message}</span>
            {t.action && <button className="btn plain" onClick={() => { t.action.onClick(); dismiss(t.id); }}>{t.action.label}</button>}
            <button className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.id)}><Icon name="x" className="sm" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

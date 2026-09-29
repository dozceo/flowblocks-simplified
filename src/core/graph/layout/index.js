/* Layout jobs — same contract as the legacy FB.LayoutJob (run → Promise, stale results when a
 * newer revision was requested, cancelAll), backed by a Vite module worker. Falls back to running
 * on the calling thread where Worker is unavailable (tests, SSR). */
import { runLayout } from '../index.js';

export function createLayoutJob(makeWorker = defaultWorker) {
  let worker = null;
  let seq = 0;
  const pending = new Map();

  function ensure() {
    if (worker) return worker;
    worker = makeWorker();
    if (!worker) return null;
    worker.onmessage = (ev) => {
      const msg = ev.data || {};
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      p.resolve(msg.rev !== p.rev ? { stale: true } : msg);
    };
    worker.onerror = (err) => {
      for (const p of pending.values()) p.resolve({ ok: false, error: String((err && err.message) || err) });
      pending.clear();
    };
    return worker;
  }

  return {
    run(payload) {
      const id = ++seq;
      if (!ensure()) return Promise.resolve(runInline(id, payload));
      return new Promise((resolve) => {
        pending.set(id, { rev: payload.rev, resolve });
        worker.postMessage({ id, ...payload });
      });
    },
    cancelAll() {
      for (const p of pending.values()) p.resolve({ stale: true, cancelled: true });
      pending.clear();
    },
    dispose() { this.cancelAll(); if (worker) worker.terminate(); worker = null; }
  };
}

function runInline(id, payload) {
  try {
    const res = runLayout(payload.algorithm || 'layered', payload.nodes, payload.edges, payload.dir, payload.opts || {});
    return { id, rev: payload.rev, ok: true, positions: [...res.entries()], routes: res.routes ? [...res.routes.entries()] : [] };
  } catch (err) {
    return { id, rev: payload.rev, ok: false, error: String((err && err.message) || err) };
  }
}

function defaultWorker() {
  if (typeof Worker === 'undefined') return null;
  try { return new Worker(new URL('../../../workers/layout.worker.js', import.meta.url), { type: 'module' }); }
  catch { return null; }
}

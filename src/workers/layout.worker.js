/* Layout worker — runs FB.runLayout off the UI thread.
 * Replaces the legacy Blob-string worker in FB.LayoutJob with a real module worker.
 * Message in:  { id, rev, algorithm, nodes, edges, dir, opts }
 * Message out: { id, rev, ok, positions:[[id,{x,y}]], routes:[[key,[{x,y}]]] } | { id, rev, ok:false, error } */
import { runLayout } from '../core/graph/index.js';

self.onmessage = (ev) => {
  const msg = ev.data || {};
  try {
    const res = runLayout(msg.algorithm || 'layered', msg.nodes, msg.edges, msg.dir, msg.opts || {});
    const positions = [];
    res.forEach((p, id) => positions.push([id, p]));
    const routes = res.routes ? Array.from(res.routes.entries()) : [];
    self.postMessage({ id: msg.id, rev: msg.rev, ok: true, positions, routes });
  } catch (err) {
    self.postMessage({ id: msg.id, rev: msg.rev, ok: false, error: String((err && err.message) || err) });
  }
};

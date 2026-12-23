/* Local AI state — ported from the legacy ChatStore and MemoryStore (same localStorage keys:
 * fb.chat.<projectId>, fb.memory.global, fb.memory.<projectId>) so history and remembered facts
 * carry over from the classic editor. This is the lightweight *fact* memory; Rich Memory (notes,
 * links, files, RAG) is a separate system — see ../memory/memory.js. */
import { uid, validateProposal } from '../../../core/graph/index.js';
import { ICONS } from '../icons.js';

/**
 * Classify a Plan/Build model payload before previewProposal. Matches legacy AI.run: empty or
 * all-shape-invalid operations are "no changes", not a zero-op proposal stuck in editorMode.
 * Never mutates the graph — callers must still route ops through previewProposal/applyProposal.
 */
export function classifyPlanResponse(response) {
  const v = validateProposal(response);
  if (!v.ok) return { kind: 'invalid', error: v.error };
  if (!v.operations.length) return { kind: 'empty', summary: v.summary || '' };
  return { kind: 'ops', summary: v.summary || '', operations: v.operations };
}

const listeners = new Set();
const emit = () => { for (const fn of listeners) fn(); };
let version = 0;
export const subscribeAI = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const aiVersion = () => version;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } version++; emit(); };

export const ChatStore = {
  _key: (pid) => `fb.chat.${pid || 'default'}`,
  messages(pid) { return read(this._key(pid)).messages || []; },
  add(pid, msg) {
    const data = read(this._key(pid));
    if (!data.messages) data.messages = [];
    msg.id = msg.id || uid('msg'); msg.ts = msg.ts || Date.now();
    data.messages.push(msg);
    if (data.messages.length > 50) data.messages = data.messages.slice(-50);
    write(this._key(pid), data);
    return msg;
  },
  clear(pid) { try { localStorage.removeItem(this._key(pid)); } catch { /* */ } version++; emit(); },
  /** Backup restore: replace a project's whole conversation. */
  _write(pid, data) { write(this._key(pid), data); },
  recentTurns(pid, maxTurns) { return this.messages(pid).filter((m) => m.role === 'user' || m.role === 'model').slice(-(maxTurns || 6)); }
};

export const MemoryStore = {
  globalFacts() { return read('fb.memory.global').facts || []; },
  projectFacts(pid) { return read(`fb.memory.${pid}`).facts || []; },
  allFacts(pid) { return [...this.globalFacts(), ...this.projectFacts(pid)]; },
  addFact(text, scope, pid, source = 'user') {
    const fact = { id: uid('mem'), text: String(text).trim(), ts: Date.now(), source };
    const key = scope === 'project' && pid ? `fb.memory.${pid}` : 'fb.memory.global';
    const d = read(key); if (!d.facts) d.facts = [];
    if (source === 'auto') { const autos = d.facts.filter((f) => f.source === 'auto').length; if (autos >= 15) { const i = d.facts.findIndex((f) => f.source === 'auto'); if (i >= 0) d.facts.splice(i, 1); } }
    d.facts.push(fact);
    if (source !== 'auto' && d.facts.length > 30) d.facts = d.facts.slice(-30);
    write(key, d);
    return fact;
  },
  removeFact(id, pid) {
    if (pid) { const d = read(`fb.memory.${pid}`); if (d.facts) { d.facts = d.facts.filter((f) => f.id !== id); write(`fb.memory.${pid}`, d); } }
    const d = read('fb.memory.global'); if (d.facts) { d.facts = d.facts.filter((f) => f.id !== id); write('fb.memory.global', d); }
  },
  /** Backup restore: replace the global or a project's fact list. */
  _writeGlobal(data) { write('fb.memory.global', data); },
  _writeProject(pid, data) { write(`fb.memory.${pid}`, data); },
  clearProject(pid) { try { localStorage.removeItem(`fb.memory.${pid}`); } catch { /* */ } version++; emit(); },
  clearGlobal() { try { localStorage.removeItem('fb.memory.global'); } catch { /* */ } version++; emit(); },
  contextString(pid) {
    const facts = this.allFacts(pid);
    return facts.length ? '\n\nMemory (facts the user has asked you to remember):\n' + facts.map((f) => `- ${f.text}`).join('\n') : '';
  }
};

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CITE_ICON = `<svg class="i sm" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="${ICONS.note}"/></svg>`;

/** Legacy renderMarkdown: escapes everything, then converts headings, lists, bold/italic/code and
 * [[memoryId]] citations (RAG answers) into .cite-chip buttons. Safe for dangerouslySetInnerHTML —
 * no raw HTML survives the escape, and citation ids are restricted to [\w-]. */
export function renderMarkdown(md) {
  const lines = esc(md).split('\n'); let html = '', list = null;
  const inline = (s) => s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>')
    .replace(/\[\[([\w-]+)\]\]/g, `<button type="button" class="cite-chip" data-mem="$1" title="Open source memory item" aria-label="Open source memory item">${CITE_ICON}</button>`);
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of lines) {
    const l = raw.trimEnd(); let m;
    if ((m = /^#{1,4}\s+(.*)/.exec(l))) { close(); html += `<h3>${inline(m[1])}</h3>`; }
    else if ((m = /^\s*[-*]\s+(.*)/.exec(l))) { if (list !== 'ul') { close(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; }
    else if ((m = /^\s*\d+[.)]\s+(.*)/.exec(l))) { if (list !== 'ol') { close(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; }
    else if (!l.trim()) close();
    else { close(); html += `<p>${inline(l)}</p>`; }
  }
  close(); return html;
}

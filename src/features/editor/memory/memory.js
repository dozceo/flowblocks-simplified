/* Rich memory — notes, links, images and PDFs attached to blocks, modules, groups or the project.
 * Ported from the legacy IndexedDBMemoryAdapter / Embeddings / Memory objects and kept on the SAME
 * IndexedDB database (`flowblocks-memory`, same collections and record shapes), so items saved by
 * the classic editor show up here and vice versa. Falls back to an in-memory map when IndexedDB
 * is unavailable, exactly like the legacy adapter. */
import { fuzzy, index as gIndex, isDescendantOf, log, uid } from '../../../core/graph/index.js';
import { generate } from '../../../services/aiService.js';
import { safeExternalUrl } from './url.js';

const COLLECTIONS = ['manifest', 'blobs', 'chunks', 'summaries'];
const DB_NAME = 'flowblocks-memory';

/* ---------- change notification (re-render subscribers after any write) ---------- */
let version = 0;
const listeners = new Set();
const emit = () => { version++; for (const fn of listeners) fn(); };
export const subscribeMemory = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const memoryVersion = () => version;

/* ---------- storage adapter (legacy IndexedDBMemoryAdapter) ---------- */
const adapter = {
  _db: null, _mem: new Map(), _ok: true, _opening: null,
  async open() {
    if (this._db || !this._ok) return this._db;
    if (!this._opening) {
      this._opening = new Promise((resolve) => {
        try {
          const req = indexedDB.open(DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            for (const name of COLLECTIONS) {
              if (db.objectStoreNames.contains(name)) continue;
              const store = db.createObjectStore(name, { keyPath: 'id' });
              if (name === 'manifest') { store.createIndex('targetId', 'targetId'); store.createIndex('targetType', 'targetType'); }
              if (name === 'chunks') store.createIndex('memoryId', 'memoryId');
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => { log('WARN', 'memdb_open_failed', { err: String(req.error) }); resolve(null); };
        } catch (err) { log('WARN', 'memdb_unavailable', { err: String(err) }); resolve(null); }
      });
    }
    this._db = await this._opening;
    if (!this._db) this._ok = false;
    return this._db;
  },
  async tx(collection, mode, fn) {
    const db = await this.open();
    if (!db) return fn(null);
    return new Promise((resolve, reject) => {
      const t = db.transaction(collection, mode); const store = t.objectStore(collection);
      let result; Promise.resolve(fn(store)).then((r) => { result = r; });
      t.oncomplete = () => resolve(result); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
    });
  },
  req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  _memColl(collection) { if (!this._mem.has(collection)) this._mem.set(collection, new Map()); return this._mem.get(collection); },
  async get(collection, id) { return this.tx(collection, 'readonly', (s) => (s ? this.req(s.get(id)) : this._memColl(collection).get(id))); },
  async put(collection, record) { return this.tx(collection, 'readwrite', (s) => { if (s) s.put(record); else this._memColl(collection).set(record.id, record); }); },
  async delete(collection, id) { return this.tx(collection, 'readwrite', (s) => { if (s) s.delete(id); else this._memColl(collection).delete(id); }); },
  async list(collection, opts) {
    const o = opts || {};
    let items;
    await this.open();
    if (this._db) {
      if (collection === 'manifest' && o.targetId) items = await this.tx(collection, 'readonly', (s) => this.req(s.index('targetId').getAll(o.targetId)));
      else if (collection === 'chunks' && o.memoryId) items = await this.tx(collection, 'readonly', (s) => this.req(s.index('memoryId').getAll(o.memoryId)));
      else items = await this.tx(collection, 'readonly', (s) => this.req(s.getAll()));
    } else {
      items = [...this._memColl(collection).values()];
      if (o.targetId) items = items.filter((x) => x.targetId === o.targetId);
      if (o.memoryId) items = items.filter((x) => x.memoryId === o.memoryId);
    }
    if (o.targetType) items = items.filter((x) => x.targetType === o.targetType);
    if (o.kind) items = items.filter((x) => x.kind === o.kind);
    if (o.tag) items = items.filter((x) => (x.tags || []).includes(o.tag));
    return items;
  }
};

/* ---------- local embeddings for semantic search (legacy Embeddings; loaded on first use) ---------- */
const Embeddings = {
  CDN: 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2',
  MODEL: 'Xenova/all-MiniLM-L6-v2',
  _pipe: null, _loading: null,
  async load() {
    if (this._pipe) return this._pipe;
    if (!this._loading) {
      this._loading = (async () => {
        const mod = await import(/* @vite-ignore */ this.CDN);
        mod.env.allowLocalModels = false;
        this._pipe = await mod.pipeline('feature-extraction', this.MODEL, { quantized: true });
        return this._pipe;
      })().catch((err) => { this._loading = null; throw err; });
    }
    return this._loading;
  },
  async embed(text) {
    const pipe = await this.load();
    const out = await pipe(String(text || '').slice(0, 2000), { pooling: 'mean', normalize: true });
    return Array.from(out.data);
  },
  /** Vectors are L2-normalized, so a plain dot product equals cosine similarity. */
  cosine(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
};

/* ---------- high-level memory API (legacy Memory) ---------- */
export const Memory = {
  ICONS: { text: 'note', link: 'share', image: 'doc', pdf: 'doc' },
  async list(targetType, targetId) { return adapter.list('manifest', { targetType, targetId }); },
  async listAll() { return adapter.list('manifest', {}); },
  async get(memoryId) { return adapter.get('manifest', memoryId); },
  async addText(targetType, targetId, title, body, tags) {
    const now = Date.now();
    const rec = { id: uid('mem'), targetType, targetId, kind: 'text', title: (title || 'Untitled note').slice(0, 140), body: String(body || '').slice(0, 20000), tags: tags || [], createdAt: now, updatedAt: now };
    await adapter.put('manifest', rec);
    this.indexForRag(rec.id).catch((err) => log('WARN', 'rag_index_failed', { err: String(err) }));
    emit();
    return rec;
  },
  async addLink(targetType, targetId, title, url, tags) {
    const safe = safeExternalUrl(url);
    if (!safe) throw new Error('Only web (http/https) and mailto links can be saved.');
    const now = Date.now();
    const rec = { id: uid('mem'), targetType, targetId, kind: 'link', title: String(title || safe).slice(0, 140), url: safe, tags: tags || [], createdAt: now, updatedAt: now };
    await adapter.put('manifest', rec);
    this.indexForRag(rec.id).catch((err) => log('WARN', 'rag_index_failed', { err: String(err) }));
    emit();
    return rec;
  },
  /** blob: an image/PDF File/Blob, stored raw in `blobs`, referenced by memory id. */
  async addBlob(targetType, targetId, kind, title, blob, tags) {
    const now = Date.now();
    const rec = { id: uid('mem'), targetType, targetId, kind, title: (title || blob.name || kind).slice(0, 140), mime: blob.type || '', size: blob.size || 0, tags: tags || [], createdAt: now, updatedAt: now };
    await adapter.put('manifest', rec);
    await adapter.put('blobs', { id: rec.id, blob });
    emit();
    return rec;
  },
  async getBlob(memoryId) { const r = await adapter.get('blobs', memoryId); return r ? r.blob : null; },
  async remove(memoryId) {
    await adapter.delete('manifest', memoryId);
    await adapter.delete('blobs', memoryId).catch(() => {});
    const chunks = await adapter.list('chunks', { memoryId });
    for (const c of chunks) await adapter.delete('chunks', c.id);
    emit();
  },
  /** Keyword search across titles/bodies/tags (Memory sidebar tab). */
  async search(query) {
    const q = String(query || '').trim();
    const items = await this.listAll();
    if (!q) return [];
    return items.map((it) => ({ item: it, s: Math.max(fuzzy(q, it.title), fuzzy(q, it.body || '') * 0.5, fuzzy(q, (it.tags || []).join(' ')) * 0.7) }))
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.item);
  },

  /* RAG: chunk on add, embed locally, retrieve by cosine similarity */
  chunkText(text) {
    const paras = String(text || '').split(/\n{2,}|\n(?=#{1,6}\s)/).map((p) => p.trim()).filter(Boolean);
    const chunks = [];
    for (const p of paras) { if (p.length <= 800) chunks.push(p); else for (let i = 0; i < p.length; i += 700) chunks.push(p.slice(i, i + 800)); }
    return chunks.length ? chunks : (text || '').trim() ? [text.trim().slice(0, 800)] : [];
  },
  async indexForRag(memoryId) {
    const rec = await adapter.get('manifest', memoryId); if (!rec) return;
    const text = rec.kind === 'text' ? `${rec.title}\n\n${rec.body || ''}` : rec.kind === 'link' ? rec.title : '';
    const old = await adapter.list('chunks', { memoryId }); for (const c of old) await adapter.delete('chunks', c.id);
    const chunks = this.chunkText(text);
    for (let i = 0; i < chunks.length; i++) {
      const vector = await Embeddings.embed(chunks[i]);
      await adapter.put('chunks', { id: `${memoryId}_${i}`, memoryId, targetType: rec.targetType, targetId: rec.targetId, text: chunks[i], vector });
    }
  },
  async searchSimilar(query, opts) {
    const o = opts || {};
    const q = String(query || '').trim(); if (!q) return [];
    let chunks = await adapter.list('chunks', {});
    if (o.targetIds) { const set = new Set(o.targetIds); chunks = chunks.filter((c) => set.has(c.targetId)); }
    // Nothing indexed in scope → no hits; don't download the embedding model just to learn that.
    if (!chunks.length) return [];
    let vector; try { vector = await Embeddings.embed(q); } catch (err) { log('WARN', 'rag_query_failed', { err: String(err) }); return []; }
    return chunks.map((c) => ({ memoryId: c.memoryId, targetId: c.targetId, text: c.text, s: Embeddings.cosine(vector, c.vector) }))
      .sort((a, b) => b.s - a.s).slice(0, o.k || 5);
  },

  /** Backlinks: any text note whose body writes [[Node Label]] or [[nodeId]] mentions that node. */
  async findMentions(graph, nodeId) {
    const node = graph && graph.nodes.find((n) => n.id === nodeId);
    if (!node) return [];
    const items = await this.listAll();
    const label = node.label.toLowerCase();
    const out = [];
    for (const it of items) {
      if (it.kind !== 'text' || !it.body || it.targetId === nodeId) continue;
      const re = /\[\[([^\]]+)\]\]/g; let m;
      while ((m = re.exec(it.body))) { const ref = m[1].trim(); if (ref === nodeId || ref.toLowerCase() === label) { out.push(it); break; } }
    }
    return out;
  },

  /** Save a link, then try to fetch the page and save a text excerpt beside it. Cross-origin sites
   * usually block this via CORS — the plain link is always kept either way. */
  async ingestUrl(targetType, targetId, url) {
    const safe = safeExternalUrl(url);
    await this.addLink(targetType, targetId, safe || url, url); // throws for disallowed schemes
    try {
      const res = await fetch(safe);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const title = (doc.querySelector('title') && doc.querySelector('title').textContent) || url;
      const text = (doc.body ? doc.body.innerText || doc.body.textContent || '' : '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      if (!text) throw new Error('No readable text on that page.');
      await this.addText(targetType, targetId, title.slice(0, 140), text.slice(0, 1200), ['from-url']);
      return { ok: true };
    } catch (err) {
      log('WARN', 'url_ingest_failed', { err: String(err) });
      return { ok: false, error: String((err && err.message) || err) };
    }
  },

  /** Import dropped files (or a folder) as memory items, typed by MIME. */
  async bulkImportFiles(targetType, targetId, files) {
    let count = 0;
    for (const f of files) {
      try {
        if (f.type.startsWith('image/')) { await this.addBlob(targetType, targetId, 'image', f.name, f); count++; }
        else if (f.type === 'application/pdf') { await this.addBlob(targetType, targetId, 'pdf', f.name, f); count++; }
        else if (f.type.startsWith('text/') || /\.(md|txt|json|csv)$/i.test(f.name)) { const text = await f.text(); await this.addText(targetType, targetId, f.name, text.slice(0, 20000)); count++; }
      } catch (err) { log('WARN', 'bulk_import_failed', { file: f.name, err: String(err) }); }
    }
    return count;
  },

  /* CAG: whole-scope summaries the classic editor's AI loads as background context */
  async getSummary(scopeKey) { return adapter.get('summaries', scopeKey); },
  heuristicSummary(graph, scopeKey) {
    const g = graph; if (!g) return '';
    const moduleId = scopeKey.startsWith('module-') ? scopeKey.slice(7) : null;
    const idx = gIndex(g);
    const ids = moduleId ? g.nodes.filter((n) => isDescendantOf(g, n.id, moduleId, idx)).map((n) => n.id) : g.nodes.map((n) => n.id);
    const set = new Set(ids);
    const nodes = ids.map((id) => idx.nodes.get(id)).filter(Boolean);
    const types = [...new Set(nodes.map((n) => n.type).filter(Boolean))];
    const statuses = nodes.reduce((m, n) => { if (n.status) m[n.status] = (m[n.status] || 0) + 1; return m; }, {});
    const edgeCount = g.edges.filter((e) => set.has(e.source) && set.has(e.target)).length;
    const name = moduleId ? (g.modules.find((m) => m.id === moduleId) || {}).name || 'Module' : g.project.name;
    const parts = [`${name}: ${nodes.length} block${nodes.length === 1 ? '' : 's'}, ${edgeCount} connection${edgeCount === 1 ? '' : 's'}.`];
    if (types.length) parts.push(`Types: ${types.slice(0, 6).join(', ')}.`);
    const statusBits = Object.entries(statuses).map(([k, v]) => `${v} ${k}`); if (statusBits.length) parts.push(`Status: ${statusBits.join(', ')}.`);
    return parts.join(' ');
  },
  /** A summary is stale once the graph changed after it was written (project.updatedAt moves on every commit). */
  async isSummaryStale(graph, scopeKey) {
    const s = await this.getSummary(scopeKey);
    return !s || !graph || graph.project.updatedAt > s.updatedAt;
  },
  /** AI-written summary through the managed gateway (legacy used Gemini when available), with the
   * local heuristic as the always-available fallback — CAG never blocks on AI being unavailable. */
  async refreshSummary(graph, scopeKey) {
    let text = this.heuristicSummary(graph, scopeKey);
    try {
      const moduleId = scopeKey.startsWith('module-') ? scopeKey.slice(7) : null;
      const idx = gIndex(graph);
      const ids = moduleId ? graph.nodes.filter((n) => isDescendantOf(graph, n.id, moduleId, idx)).map((n) => n.id) : graph.nodes.map((n) => n.id).slice(0, 300);
      const set = new Set(ids);
      const brief = { blocks: ids.map((id) => { const n = idx.nodes.get(id); return { label: n.label, type: n.type || undefined, status: n.status || undefined }; }), connections: graph.edges.filter((e) => set.has(e.source) && set.has(e.target)).length };
      const out = await generate({ system: 'Summarize this system or module in 2-3 tight sentences for another AI to use as background context. No preamble.', prompt: JSON.stringify(brief), temperature: 0.3 });
      if (out && out.trim()) text = out.trim();
    } catch (err) { log('WARN', 'cag_ai_failed', { err: String(err) }); }
    await adapter.put('summaries', { id: scopeKey, text, updatedAt: Date.now() });
    emit();
  },
  /** Fire-and-forget: refresh in the background if stale, without making the caller wait. */
  refreshSummaryIfStale(graph, scopeKey) {
    if (!scopeKey) return;
    this.isSummaryStale(graph, scopeKey).then((stale) => { if (stale) this.refreshSummary(graph, scopeKey).catch(() => {}); });
  },

  /* ---------- prompt augmentation for Ask / Plan / Build (legacy AI.ragBlock / AI.cagBlock) ---------- */
  /** Top-k memory chunks, scoped like the AI context itself, with [[id]] citations. Never throws. */
  async ragBlock(prompt, nodeIds) {
    try {
      const hits = await this.searchSimilar(prompt, { targetIds: nodeIds, k: 5 });
      if (!hits.length) return '';
      return '\n\nRelevant memory (cite with [[id]] when you use one):\n' + hits.map((h) => `[[${h.memoryId}]] ${h.text}`).join('\n\n');
    } catch (err) { log('WARN', 'rag_block_failed', { err: String(err) }); return ''; }
  },
  /** Whole-scope summary, loaded wholesale (no retrieval); kicks off a background refresh when stale
   * so the next request benefits without making this one wait. Never throws. */
  async cagBlock(graph, scopeKey) {
    if (!scopeKey) return '';
    try {
      this.refreshSummaryIfStale(graph, scopeKey);
      const s = await this.getSummary(scopeKey);
      return s && s.text ? `\n\nSystem summary (may be slightly stale):\n${s.text}` : '';
    } catch (err) { log('WARN', 'cag_block_failed', { err: String(err) }); return ''; }
  }
};

/** Recursively expands dropped folders via the webkit entry API; falls back to the flat file list. */
export async function collectDroppedFiles(dataTransfer) {
  const flat = [...(dataTransfer.files || [])];
  const items = dataTransfer.items;
  if (!items || !items.length || !items[0].webkitGetAsEntry) return flat;
  const files = [];
  const walk = (entry) => new Promise((resolve) => {
    if (!entry) { resolve(); return; }
    if (entry.isFile) entry.file((f) => { files.push(f); resolve(); }, () => resolve());
    else if (entry.isDirectory) { const reader = entry.createReader(); reader.readEntries((entries) => Promise.all(entries.map(walk)).then(resolve), () => resolve()); }
    else resolve();
  });
  await Promise.all([...items].map((it) => walk(it.webkitGetAsEntry && it.webkitGetAsEntry())));
  return files.length ? files : flat;
}

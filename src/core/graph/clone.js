/* FlowBlocks core — GraphIR cloning and mutation tracking.
 * Ported verbatim from public/legacy/flowblocks.html (lines 1309–1470); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

/** Walk a value and report paths that structuredClone cannot copy (Proxy, DOM,
 * functions, Window). Used only after a clone failure, for diagnostics. */
FB.unclonableKeys = (o, prefix, seen, out) => {
  prefix = prefix || '';
  seen = seen || new WeakSet();
  out = out || [];
  if (out.length >= 24) return out;
  if (o == null || typeof o !== 'object') {
    if (typeof o === 'function') out.push(prefix || '(function)');
    return out;
  }
  if (seen.has(o)) return out;
  seen.add(o);
  try { if (typeof structuredClone === 'function') structuredClone(o); return out; } catch (_) { /* inspect children */ }
  let childFailed = false;
  const keys = Array.isArray(o) ? o.map((_, i) => i) : Object.keys(o);
  for (const k of keys) {
    if (out.length >= 24) break;
    const path = Array.isArray(o) ? `${prefix}[${k}]` : (prefix ? prefix + '.' + k : String(k));
    const v = o[k];
    if (typeof v === 'function') { out.push(path); childFailed = true; continue; }
    if (v && typeof v === 'object') {
      const before = out.length;
      FB.unclonableKeys(v, path, seen, out);
      if (out.length > before) childFailed = true;
    }
  }
  if (!childFailed) out.push(prefix || '(root)');
  return out;
};

/** Last-resort GraphIR copy: keep every JSON-safe field (including unknown
 * user data such as z/align/notes) and drop only non-cloneable values. */
FB.cloneSanitized = (o) => {
  const seen = new WeakMap();
  const dropped = [];
  const walk = (v, path) => {
    if (v == null) return v;
    const t = typeof v;
    if (t === 'string' || t === 'number' || t === 'boolean') return v;
    if (t !== 'object') { dropped.push(path || t); return undefined; }
    if (seen.has(v)) return seen.get(v);
    if (typeof Node !== 'undefined' && v instanceof Node) { dropped.push(path || 'Node'); return undefined; }
    if (v instanceof Map || v instanceof Set || v instanceof WeakMap || v instanceof WeakSet) { dropped.push(path || v.constructor.name); return undefined; }
    if (Array.isArray(v)) {
      const arr = [];
      seen.set(v, arr);
      for (let i = 0; i < v.length; i++) arr.push(walk(v[i], path + '[' + i + ']'));
      return arr;
    }
    const out = {};
    seen.set(v, out);
    for (const k of Object.keys(v)) {
      if (FB.EPHEMERAL_KEYS[k] || (k.charAt(0) === '_' && k.charAt(1) === '_')) { dropped.push(path ? path + '.' + k : k); continue; }
      try {
        const c = walk(v[k], path ? path + '.' + k : k);
        if (c !== undefined || v[k] == null) out[k] = v[k] == null ? v[k] : c;
      } catch (_) { dropped.push(path ? path + '.' + k : k); }
    }
    return out;
  };
  const result = walk(o, '');
  if (dropped.length) FB.log('WARN', 'clone_sanitized', { keys: dropped.slice(0, 24) });
  return result;
};

/** JSON round-trip that preserves GraphIR fields and strips ephemeral indexes.
 * Proxies stringify through their targets, so this also de-proxies a draft. */
FB.cloneData = (o) => {
  const dropped = [];
  const replacer = (key, value) => {
    if (FB.EPHEMERAL_KEYS[key] || (key && key.charAt(0) === '_' && key.charAt(1) === '_')) { dropped.push(key); return undefined; }
    if (typeof value === 'function') { dropped.push(key || '(function)'); return undefined; }
    if (value instanceof Map || value instanceof Set || value instanceof WeakMap || value instanceof WeakSet) {
      dropped.push(key || (value.constructor && value.constructor.name) || 'collection');
      return undefined;
    }
    return value;
  };
  try {
    const json = JSON.stringify(o, replacer);
    if (dropped.length) FB.log('WARN', 'clone_sanitized', { keys: dropped.slice(0, 24) });
    return JSON.parse(json);
  } catch (err) {
    FB.log('WARN', 'clone_json_failed', { err: String(err), keys: dropped.slice(0, 24) });
    return FB.cloneSanitized(o);
  }
};

/** Fast, data-only clone for GraphIR. Structured cloning avoids allocating a
 * second JSON string for every normal canvas edit on large systems. If the
 * value holds a Proxy / DOM / function, fall back to a sanitizing copy so
 * serialize and persist never hard-fail. */
FB.clone = (o) => {
  if (o && typeof o === 'object') {
    if (o.__idx) delete o.__idx;
    if (o.graph && o.graph.__idx) delete o.graph.__idx;
  }
  if (typeof structuredClone === 'function') {
    try { return structuredClone(o); }
    catch (err) {
      const keys = FB.unclonableKeys(o);
      FB.log('WARN', 'clone_structured_failed', { err: String(err && err.message || err), keys });
      return FB.cloneData(o);
    }
  }
  return FB.cloneData(o);
};

/** Run a draft through a lazy proxy and report whether a mutation actually
 * happened. Store.commit uses this to skip expensive whole-graph string
 * comparisons after edits. The returned draft remains a normal GraphIR value.
 * Sets deep-unwrap Proxies: `g.nodes = g.nodes.filter(...)` would otherwise
 * store Proxy objects that structuredClone cannot persist. */
FB.trackMutation = (root, onChange) => {
  const cached = new WeakMap();
  const rawByProxy = new WeakMap();
  const objectLike = (v) => v && typeof v === 'object';
  const unwrap = (v) => rawByProxy.get(v) || v;
  const unwrapDeep = (v, seen) => {
    v = unwrap(v);
    if (!objectLike(v)) return v;
    seen = seen || new WeakSet();
    if (seen.has(v)) return v;
    seen.add(v);
    if (Array.isArray(v)) {
      let changed = false;
      const out = new Array(v.length);
      for (let i = 0; i < v.length; i++) {
        const u = unwrapDeep(v[i], seen);
        out[i] = u;
        if (u !== v[i]) changed = true;
      }
      return changed ? out : v;
    }
    for (const k of Object.keys(v)) {
      const cur = v[k];
      const u = unwrapDeep(cur, seen);
      if (u !== cur) v[k] = u;
    }
    return v;
  };
  const wrap = (target) => {
    if (!objectLike(target)) return target;
    const hit = cached.get(target); if (hit) return hit;
    const proxy = new Proxy(target, {
      get(obj, key, receiver) { return wrap(Reflect.get(obj, key, receiver)); },
      set(obj, key, value, receiver) {
        const next = unwrapDeep(value);
        if (obj[key] !== next) onChange();
        return Reflect.set(obj, key, next, receiver);
      },
      deleteProperty(obj, key) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) onChange();
        return Reflect.deleteProperty(obj, key);
      }
    });
    cached.set(target, proxy); rawByProxy.set(proxy, target);
    return proxy;
  };
  return { draft: wrap(root), unwrap: unwrapDeep };
};

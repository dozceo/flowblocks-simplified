const DB_NAME = 'flowblocks-saas';
const STORE = 'projects';
const memory = new Map();
let opening;

function open() {
  if (!('indexedDB' in window)) return Promise.resolve(null);
  if (!opening) opening = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch (_) { resolve(null); }
  });
  return opening;
}

async function transaction(mode, action) {
  const database = await open();
  if (!database) return null;
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function cachePut(project) {
  memory.set(project.id, project);
  try { await transaction('readwrite', (store) => store.put(project)); } catch (_) { /* memory fallback */ }
  return project;
}
export async function cacheGet(id) {
  try { return (await transaction('readonly', (store) => store.get(id))) || memory.get(id) || null; }
  catch (_) { return memory.get(id) || null; }
}
export async function cacheAll(ownerUid) {
  let all;
  try { all = (await transaction('readonly', (store) => store.getAll())) || [...memory.values()]; }
  catch (_) { all = [...memory.values()]; }
  return all.filter((p) => p.ownerUid === ownerUid);
}
export async function cacheDelete(id) {
  memory.delete(id);
  try { await transaction('readwrite', (store) => store.delete(id)); } catch (_) { /* memory fallback */ }
}

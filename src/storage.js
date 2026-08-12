const DB_NAME = "cooked-db";
const STORE = "kv";
const DB_VERSION = 1;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(mode) {
  return openDB().then((db) => db.transaction(STORE, mode).objectStore(STORE));
}

function idbGet(key) {
  return tx("readonly").then(
    (store) =>
      new Promise((resolve) => {
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      })
  );
}

function idbSet(key, value) {
  return tx("readwrite").then(
    (store) =>
      new Promise((resolve) => {
        const req = store.put(value, key);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      })
  );
}

function idbDelete(key) {
  return tx("readwrite").then(
    (store) =>
      new Promise((resolve) => {
        const req = store.delete(key);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
      })
  );
}

export const storage = {
  async get(key) {
    try {
      return await idbGet(key);
    } catch {
      return null;
    }
  },
  async set(key, value) {
    try {
      await idbSet(key, value);
    } catch {}
  },
  async delete(key) {
    try {
      await idbDelete(key);
    } catch {}
  },
};

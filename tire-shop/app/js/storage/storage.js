// The only file that touches IndexedDB. A cloud version would replace this module.
import { DB_VERSION, upgrade } from './schema.js';
import { nowIso } from '../logic/clock.js';

let db = null;

const wrap = (req) => new Promise((res, rej) => {
  req.onsuccess = () => res(req.result);
  req.onerror = () => rej(req.error);
});

export async function open(name) {
  if (db) db.close();
  const req = indexedDB.open(name, DB_VERSION);
  req.onupgradeneeded = (e) => upgrade(req.result, e.oldVersion);
  db = await wrap(req);
  db.onversionchange = () => db.close();
}

export const uuid = () => crypto.randomUUID();

// Runs fn inside ONE transaction. If fn throws, everything it wrote is undone.
// Inside fn, only await calls on `t`: awaiting anything else ends the transaction.
export function tx(stores, fn, mode = 'readwrite') {
  return new Promise((resolve, reject) => {
    const tr = db.transaction(stores, mode, { durability: 'strict' });
    let out; let failure;
    tr.oncomplete = () => resolve(out);
    tr.onabort = () => reject(failure || tr.error || new Error('Transaction aborted'));
    const os = (s) => tr.objectStore(s);
    const t = {
      get: (s, id) => wrap(os(s).get(id)),
      all: (s) => wrap(os(s).getAll()),
      by: (s, index, value) => wrap(os(s).index(index).getAll(value)),
      range: (s, index, from, to) => wrap(os(s).index(index).getAll(IDBKeyRange.bound(from, to))),
      latest: (s, index, limit) => new Promise((res, rej) => {
        const rows = [];
        const c = os(s).index(index).openCursor(null, 'prev');
        c.onerror = () => rej(c.error);
        c.onsuccess = () => {
          if (!c.result || rows.length >= limit) return res(rows);
          rows.push(c.result.value);
          c.result.continue();
        };
      }),
      add: async (s, rec) => {
        const at = nowIso();
        const full = { id: uuid(), createdAt: at, updatedAt: at, ...rec };
        await wrap(os(s).add(full));
        return full;
      },
      put: async (s, rec) => {
        const at = nowIso();
        const full = { createdAt: at, ...rec, updatedAt: at };
        await wrap(os(s).put(full));
        return full;
      },
      putRaw: (s, rec) => { os(s).put(rec); },
      clear: (s) => wrap(os(s).clear()),
    };
    Promise.resolve(fn(t)).then((v) => { out = v; }, (e) => {
      failure = e;
      try { tr.abort(); } catch { reject(e); }
    });
  });
}

export const read = (stores, fn) => tx(stores, fn, 'readonly');

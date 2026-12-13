// Tiny offline key-value store on IndexedDB. Settings, programs and sales
// will all go through this so the shell runs with no internet.

export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  /** False when IndexedDB is missing or refused (private mode, full disk). */
  readonly durable: boolean;
}

const DB_NAME = 'coreos-shell';
const STORE = 'kv';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

class IdbStore implements Store {
  readonly durable = true;
  constructor(private db: IDBDatabase) {}
  async get<T>(key: string): Promise<T | undefined> {
    const tx = this.db.transaction(STORE, 'readonly');
    return (await req(tx.objectStore(STORE).get(key))) as T | undefined;
  }
  async set<T>(key: string, value: T): Promise<void> {
    const tx = this.db.transaction(STORE, 'readwrite');
    await req(tx.objectStore(STORE).put(value, key));
  }
}

/** In-memory fallback so the shell still boots; the boot screen reports it. */
export class MemoryStore implements Store {
  readonly durable = false;
  private m = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> {
    return this.m.get(key) as T | undefined;
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.m.set(key, value);
  }
}

export async function openStore(): Promise<Store> {
  try {
    // Reading indexedDB itself throws in sandboxed frames, so it stays inside try.
    const idb = globalThis.indexedDB;
    if (!idb) return new MemoryStore();
    const open = idb.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    const db = await req(open);
    return new IdbStore(db);
  } catch {
    return new MemoryStore();
  }
}

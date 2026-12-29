// Every store is keyed by `id` (a UUID, or a fixed name for settings/device records).
// To change the schema: raise DB_VERSION and add a step in upgrade(). Never edit an old step.
export const DB_VERSION = 1;

export const STORES = {
  settings: [], users: [], services: [],
  products: [],
  batches: ['productId'],
  batchCosts: [],                       // owner only
  movements: ['batchId', 'productId', 'refId'],
  sales: ['createdAt', 'customerId', 'no'], // never changed after they are written
  saleCosts: ['createdAt'],             // owner only
  cancellations: ['createdAt'],
  customers: [],
  debtEntries: ['customerId'],
  warranties: ['saleId', 'customerId', 'serialKey'],
  claims: ['warrantyId', 'createdAt'],
  scrap: [],
  activityLog: ['createdAt'],
  device: [],                           // this device only, never in a backup
};

export const BACKUP_STORES = Object.keys(STORES).filter((s) => s !== 'device');

export function upgrade(db, oldVersion) {
  if (oldVersion < 1) {
    for (const [name, indexes] of Object.entries(STORES)) {
      const store = db.createObjectStore(name, { keyPath: 'id' });
      for (const i of indexes) store.createIndex(i, i);
    }
  }
}

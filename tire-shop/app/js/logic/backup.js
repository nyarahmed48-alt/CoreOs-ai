import { read, tx } from '../storage/storage.js';
import { BACKUP_STORES } from '../storage/schema.js';
import { backupKey, encrypt, decrypt } from './crypto.js';
import { AppError } from './text.js';
import { now, nowIso, dayKey, fmtTime } from './clock.js';
import { needLogin, needOwner, log } from './session.js';
import { DEFAULTS } from './settings.js';

const FORMAT = 1;
const headerText = (f) => `tbshop|${f.format}|${f.salt}|${f.iterations}`;
const DAY = 86400e3;

export async function setPassword(password, repeat) {
  needOwner();
  if (String(password).length < 8) throw new AppError('err.passShort');
  if (password !== repeat) throw new AppError('err.passMatch');
  const k = await backupKey(password);
  await tx(['device', 'activityLog'], async (t) => {
    await t.put('device', { id: 'backupKey', ...k });
    await log(t, 'backupPassword');
  });
}

async function snapshot() {
  return read([...BACKUP_STORES, 'device'], async (t) => {
    const data = {};
    for (const s of BACKUP_STORES) data[s] = await t.all(s);
    return { data, key: await t.get('device', 'backupKey'), device: (await t.get('device', 'info'))?.name || '' };
  });
}

const fileName = (shop, tag = 'backup') => {
  const safe = String(shop || 'shop').trim().replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 40);
  return `${safe}-${tag}-${dayKey()}-${fmtTime(now()).replace(':', '')}.tbshop`;
};

// Any user may save a backup: the file is encrypted. Only the owner can restore.
export async function makeBackup({ auto = false, safety = false, deliver } = {}) {
  needLogin();
  const { data, key, device } = await snapshot();
  if (!key) throw new AppError('err.noPassword');
  const shop = { ...DEFAULTS, ...data.settings.find((s) => s.id === 'shop') };
  const file = { app: 'tbshop', format: FORMAT, salt: key.salt, iterations: key.iterations };
  Object.assign(file, await encrypt(key.key, JSON.stringify({ savedAt: nowIso(), device, shopName: shop.shopName, data }), headerText(file)));
  const out = { name: fileName(shop.shopName, safety ? 'safety' : 'backup'), text: JSON.stringify(file) };
  await deliver?.(out);      // a file that was not saved does not count as a backup
  if (!safety) {
    await tx(['device', 'activityLog'], async (t) => {
      await t.put('device', { id: 'lastBackup', at: nowIso(), confirmed: false });
      await log(t, 'backup', { auto });
    });
  }
  return out;
}

export const confirmBackup = () => tx(['device'], async (t) => {
  const b = await t.get('device', 'lastBackup');
  if (b) await t.put('device', { ...b, confirmed: true });
});

export async function backupStatus() {
  needLogin();
  return read(['device', 'settings'], async (t) => {
    const s = { ...DEFAULTS, ...await t.get('settings', 'shop') };
    const last = await t.get('device', 'lastBackup');
    const since = Date.parse(last?.at || (await t.get('device', 'info'))?.createdAt || nowIso());
    const age = now() - since;
    const level = age >= (s.backupDays + 1) * DAY ? 'red' : (age >= s.backupDays * DAY || !last) ? 'amber' : 'green';
    return { last: last?.at || null, confirmed: !!last?.confirmed, due: age >= s.backupDays * DAY, level, days: s.backupDays };
  });
}

// Opens and fully checks a file. Changes nothing.
export async function openBackup(text, password) {
  needOwner();
  let f;
  try { f = JSON.parse(text); } catch { throw new AppError('err.fileBad'); }
  if (f?.app !== 'tbshop' || ![f.salt, f.iv, f.data].every((x) => typeof x === 'string')) throw new AppError('err.fileOther');
  if (!(f.format <= FORMAT)) throw new AppError('err.fileNewer');
  if (!Number.isInteger(f.iterations) || f.iterations < 1e5 || f.iterations > 1e7) throw new AppError('err.fileBad');
  let body; let key;
  try {
    key = await backupKey(password, f.salt, f.iterations);
    body = JSON.parse(await decrypt(key.key, f, headerText(f)));
  } catch { throw new AppError('err.fileOpen'); }
  const { data } = body;
  const good = data && BACKUP_STORES.every((s) => Array.isArray(data[s]) && data[s].every((r) => r && typeof r.id === 'string'));
  if (!good || !data.users.some((u) => u.role === 'owner' && u.active && u.pin?.hash)) throw new AppError('err.fileBad');
  const newest = await read(['activityLog'], (t) => t.latest('activityLog', 'createdAt', 50));
  const changed = newest.find((r) => !['login', 'pinFail', 'backup'].includes(r.action));
  return {
    key, data,
    preview: { shopName: body.shopName, savedAt: body.savedAt, device: body.device, products: data.products.length, sales: data.sales.length,
      customers: data.customers.length, deviceNewer: !!changed && changed.createdAt > body.savedAt },
  };
}

// Replaces everything in one transaction: all or nothing. Never merges.
export async function restore({ data, key, preview }) {
  needOwner();
  await tx([...BACKUP_STORES, 'device'], async (t) => {
    for (const s of BACKUP_STORES) {
      await t.clear(s);
      for (const r of data[s]) t.putRaw(s, r);
    }
    await t.put('device', { id: 'backupKey', ...key });
    await t.put('device', { id: 'lastBackup', at: preview.savedAt, confirmed: true });
    await log(t, 'restore', { savedAt: preview.savedAt }, data.users.find((u) => u.role === 'owner'));
  });
}

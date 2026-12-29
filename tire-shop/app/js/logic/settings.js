import { read, tx } from '../storage/storage.js';
import { needOwner, needLogin, log } from './session.js';
import { AppError, wholeNumber } from './text.js';

export const FEATURES = ['debts', 'services', 'oldStock', 'tradeIn', 'discounts', 'receipts'];
export const TRADE_SIZES = ['small', 'medium', 'large'];

export const DEFAULTS = {
  id: 'shop', shopName: '', shopPhone: '', shopAddress: '', receiptNote: '', demo: true,
  features: { debts: true, services: true, oldStock: true, tradeIn: true, discounts: true, receipts: true },
  discountLimit: 10, tireMonths: 24, batteryMonths: 6, tradeIn: { small: 5000, medium: 10000, large: 20000 },
  replacementWarranty: 'remaining', backupDays: 2, lockMinutes: 5, receiptPaper: '80',
};

export const getSettings = () => read(['settings'], async (t) => ({ ...DEFAULTS, ...await t.get('settings', 'shop') }));

export async function saveSettings(patch) {
  needOwner();
  const clean = { ...patch };
  for (const k of ['discountLimit', 'tireMonths', 'batteryMonths', 'lockMinutes']) {
    if (k in clean) clean[k] = wholeNumber(clean[k]);
  }
  if (clean.discountLimit > 100 || clean.lockMinutes === 0) throw new AppError('err.number');
  if ('backupDays' in clean && ![1, 2, 3].includes(clean.backupDays)) throw new AppError('err.number');
  if (clean.tradeIn) for (const s of TRADE_SIZES) clean.tradeIn[s] = wholeNumber(clean.tradeIn[s]);
  return tx(['settings', 'activityLog'], async (t) => {
    const cur = { ...DEFAULTS, ...await t.get('settings', 'shop') };
    const next = await t.put('settings', { ...cur, ...clean, features: { ...cur.features, ...clean.features } });
    await log(t, 'settings', { fields: Object.keys(clean.features || clean).join(', ') });
    return next;
  });
}

export const listServices = () => read(['services'], async (t) => (await t.all('services')).filter((s) => s.active).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));

export async function saveService({ id, name, price }) {
  needOwner();
  const rec = { name: String(name).trim(), price: wholeNumber(price), active: true };
  if (!rec.name) throw new AppError('err.name');
  return tx(['services', 'activityLog'], async (t) => {
    const old = id && await t.get('services', id);
    const out = old ? await t.put('services', { ...old, ...rec }) : await t.add('services', rec);
    await log(t, 'settings', { fields: 'service' });
    return out;
  });
}

// Settings that belong to this device: language, theme, the unfinished sale.
export const getDevice = (id) => read(['device'], (t) => t.get('device', id));
export const setDevice = (id, value) => tx(['device'], (t) => t.put('device', { id, ...value }));
export async function saveDraft(userId, draft) { needLogin(); return setDevice(`draft:${userId}`, { draft }); }

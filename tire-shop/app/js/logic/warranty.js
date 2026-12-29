import { read, tx, uuid } from '../storage/storage.js';
import { needLogin, isOwner, log, user } from './session.js';
import { AppError, phoneKey, productName, serialKey } from './text.js';
import { addMonths, now, nowIso } from './clock.js';
import { DEFAULTS } from './settings.js';
import { take } from './stock.js';

export const statusOf = (w) => (w.cancelled ? 'cancelled' : w.replacedBy ? 'replaced' : Date.parse(w.endAt) > now() ? 'valid' : 'expired');

// By serial or phone. With no query, the newest warranties.
export async function findWarranties(query = '') {
  needLogin();
  return read(['warranties', 'claims', 'customers', 'sales'], async (t) => {
    const customers = new Map((await t.all('customers')).map((c) => [c.id, c]));
    const sk = serialKey(query); const pk = phoneKey(query);
    const rows = (await t.all('warranties')).filter((w) => !sk
      || (w.serialKey && w.serialKey.includes(sk))
      || (pk.length >= 4 && phoneKey(customers.get(w.customerId)?.phone).includes(pk)));
    rows.sort((a, b) => b.startAt.localeCompare(a.startAt));
    const out = [];
    for (const w of rows.slice(0, 50)) {
      out.push({ ...w, status: statusOf(w), customer: customers.get(w.customerId) || null, saleNo: (await t.get('sales', w.saleId))?.no,
        claims: (await t.by('claims', 'warrantyId', w.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) });
    }
    return out;
  });
}

export async function addClaim({ warrantyId, result, note = '', productId, serial = '' }) {
  needLogin();
  if (!['replaced', 'repaired', 'refused'].includes(result)) throw new AppError('err.fill');
  return tx(['settings', 'products', 'warranties', 'claims', 'batches', 'batchCosts', 'movements', 'saleCosts', 'activityLog'], async (t) => {
    const w = await t.get('warranties', warrantyId);
    const status = w && statusOf(w);
    if (!w || status === 'cancelled' || status === 'replaced') throw new AppError('err.warrantyClosed');
    const claimId = uuid();
    const claim = { id: claimId, warrantyId, result, note: String(note).trim(), userId: user().id };
    if (result === 'replaced') {
      if (status === 'expired' && !isOwner()) throw new AppError('err.warrantyExpired');
      const p = await t.get('products', productId || w.productId);
      if (p?.type !== 'battery') throw new AppError('err.notFound');
      if (p.removedAt) throw new AppError('err.removed');
      const s = { ...DEFAULTS, ...await t.get('settings', 'shop') };
      const taken = await take(t, p.id, 1, null, 'warranty', claimId);
      await t.add('saleCosts', { id: claimId, kind: 'claim', lines: [taken] });
      const at = nowIso();
      const fresh = await t.add('warranties', { saleId: w.saleId, productId: p.id, name: productName(p), serial: serial.trim(), serialKey: serialKey(serial),
        customerId: w.customerId, startAt: at, endAt: s.replacementWarranty === 'new' ? addMonths(at, p.warrantyMonths) : w.endAt, months: p.warrantyMonths, replaces: w.id });
      await t.put('warranties', { ...w, replacedBy: fresh.id });
      claim.newWarrantyId = fresh.id;
    }
    await t.add('claims', claim);
    await log(t, 'claim', { result, productId: w.productId });
    return claimId;
  });
}

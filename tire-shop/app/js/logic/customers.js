import { read, tx } from '../storage/storage.js';
import { need, needOwner, needLogin, log, user } from './session.js';
import { AppError, norm, phoneKey, wholeNumber, digits } from './text.js';

// Reuses a customer with the same phone, otherwise adds one.
export async function resolveCustomer(t, c) {
  if (!c) return null;
  if (c.id) { const found = await t.get('customers', c.id); if (found) return found; }
  const name = String(c.name || '').trim(); const phone = digits(c.phone || '').trim();
  if (!name && !phone) return null;
  const pk = phoneKey(phone);
  if (pk) {
    const same = (await t.all('customers')).find((x) => x.phone && phoneKey(x.phone) === pk);
    if (same) return same;
  }
  return t.add('customers', { name, phone });
}

export const balanceOf = async (t, customerId) => (await t.by('debtEntries', 'customerId', customerId)).reduce((a, e) => a + e.amount, 0);

export const matchCustomer = (c, query) => {
  const q = norm(query); const d = phoneKey(query);
  return !q || norm(c.name).includes(q) || (d.length >= 3 && phoneKey(c.phone).includes(d));
};

export async function listCustomers(query = '') {
  needLogin();
  return read(['customers', 'debtEntries'], async (t) => {
    const sums = new Map();
    for (const e of await t.all('debtEntries')) sums.set(e.customerId, (sums.get(e.customerId) || 0) + e.amount);
    return (await t.all('customers')).filter((c) => !c.removed && matchCustomer(c, query))
      .map((c) => ({ ...c, balance: sums.get(c.id) || 0 }))
      .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name)).slice(0, 200);
  });
}

export async function getCustomer(id) {
  needLogin();
  return read(['customers', 'debtEntries', 'users'], async (t) => {
    const names = Object.fromEntries((await t.all('users')).map((u) => [u.id, u.name]));
    const entries = (await t.by('debtEntries', 'customerId', id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((e) => ({ ...e, userName: names[e.userId] }));
    return { ...await t.get('customers', id), entries, balance: entries.reduce((a, e) => a + e.amount, 0) };
  });
}

export async function payDebt(customerId, amount) {
  need('debt');
  const n = wholeNumber(amount);
  return tx(['debtEntries', 'activityLog'], async (t) => {
    const bal = await balanceOf(t, customerId);
    if (!n || n > bal) throw new AppError('err.payTooMuch', { n: bal });
    await t.add('debtEntries', { customerId, kind: 'payment', amount: -n, userId: user().id });
    await log(t, 'debtPay', { customerId, amount: n });
  });
}

// Debts from the paper notebook, before the shop used this system.
export async function openingBalance({ name, phone, amount }) {
  needOwner();
  const n = wholeNumber(amount);
  if (!n) throw new AppError('err.number');
  if (!String(name || '').trim()) throw new AppError('err.name');
  return tx(['customers', 'debtEntries', 'activityLog'], async (t) => {
    const c = await resolveCustomer(t, { name, phone });
    await t.add('debtEntries', { customerId: c.id, kind: 'opening', amount: n, userId: user().id });
    await log(t, 'debtOpen', { customerId: c.id, amount: n });
    return c.id;
  });
}

export async function removeDetails(customerId) {
  needOwner();
  return tx(['customers', 'debtEntries', 'activityLog'], async (t) => {
    const bal = await balanceOf(t, customerId);
    if (bal) throw new AppError('err.hasDebt', { n: bal });
    await t.put('customers', { ...await t.get('customers', customerId), name: '', phone: '', removed: true });
    await log(t, 'customerRemove', { customerId });
  });
}

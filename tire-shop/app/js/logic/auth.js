import { read, tx } from '../storage/storage.js';
import { hashPin, sameHash } from './crypto.js';
import { AppError, digits } from './text.js';
import { now, dayKey, monthKey } from './clock.js';
import { setUser, user, needOwner, needLogin, log, PERMS } from './session.js';

export function checkPin(pin) {
  const p = digits(pin);
  if (!/^\d{6}$/.test(p)) throw new AppError('err.pinFormat');
  const n = [...p].map(Number);
  const step = (d) => n.every((v, i) => i === 0 || v - n[i - 1] === d);
  if (step(0) || step(1) || step(-1) || p.slice(0, 3) === p.slice(3) || p.slice(0, 2).repeat(3) === p) throw new AppError('err.pinEasy');
  return p;
}

// Names for the login screen: nothing secret.
export const loginList = () => read(['users'], async (t) => (await t.all('users'))
  .filter((u) => u.active).sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'owner' ? -1 : 1))
  .map(({ id, name, role, lockedUntil }) => ({ id, name, role, lockedUntil: lockedUntil || 0 })));

const lockCheck = (u) => {
  if ((u.lockedUntil || 0) > now()) throw new AppError('err.locked', { min: Math.ceil((u.lockedUntil - now()) / 60000) });
};

export async function login(userId, pin) {
  const u = await read(['users'], (t) => t.get('users', userId));
  if (!u?.active) throw new AppError('err.login');
  lockCheck(u);
  const { hash } = await hashPin(digits(pin), u.pin.salt, u.pin.iterations);
  const ok = sameHash(hash, u.pin.hash);
  const left = await tx(['users', 'activityLog'], async (t) => {
    const cur = await t.get('users', userId);
    lockCheck(cur);
    if (ok) {
      await t.put('users', { ...cur, fails: 0, lockLevel: 0, lockedUntil: 0 });
      await log(t, 'login', {}, cur);
      return null;
    }
    const fails = (cur.fails || 0) + 1;
    const next = { ...cur, fails };
    if (fails >= 5) {
      next.fails = 0;
      next.lockLevel = (cur.lockLevel || 0) + 1;
      next.lockedUntil = now() + 5 * 60000 * 2 ** (next.lockLevel - 1);
    }
    await t.put('users', next);
    await log(t, 'pinFail', {}, cur);
    return fails >= 5 ? { locked: Math.ceil((next.lockedUntil - now()) / 60000) } : { tries: 5 - fails };
  });
  if (left?.locked) throw new AppError('err.locked', { min: left.locked });
  if (left) throw new AppError('err.pinWrong', { n: left.tries });
  setUser(u);
  return user();
}

export const logout = () => setUser(null);

// First owner only: refuses once any user exists.
export async function createOwner(name, pin) {
  const hashed = await hashPin(checkPin(pin));
  return tx(['users'], async (t) => {
    if ((await t.all('users')).length) throw new AppError('err.permission');
    return t.add('users', { name, role: 'owner', perms: {}, active: true, pin: hashed });
  });
}

export async function saveWorker({ id, name, pin, perms, active = true }) {
  needOwner();
  const clean = String(name || '').trim();
  if (!clean) throw new AppError('err.name');
  const hashed = (pin || !id) ? await hashPin(checkPin(pin)) : null;
  return tx(['users', 'activityLog'], async (t) => {
    const old = id ? await t.get('users', id) : null;
    if (old?.role === 'owner') throw new AppError('err.permission');
    const rec = { ...old, name: clean, role: 'worker', active, perms: Object.fromEntries(PERMS.map((p) => [p, !!perms?.[p]])) };
    if (hashed) Object.assign(rec, { pin: hashed, fails: 0, lockLevel: 0, lockedUntil: 0 });
    const out = old ? await t.put('users', rec) : await t.add('users', rec);
    await log(t, old ? 'workerEdit' : 'workerAdd', { workerId: out.id, pinReset: !!(old && hashed) });
    return out.id;
  });
}

export async function changeOwnPin(oldPin, newPin) {
  needLogin();
  const id = user().id;
  await login(id, oldPin);
  const hashed = await hashPin(checkPin(newPin));
  return tx(['users', 'activityLog'], async (t) => {
    await t.put('users', { ...await t.get('users', id), pin: hashed });
    await log(t, 'pinChange');
  });
}

export async function listWorkers() {
  needOwner();
  return read(['users', 'sales', 'cancellations'], async (t) => {
    const month = `${monthKey()}-01`;
    const from = new Date(Date.parse(`${month}T00:00:00Z`) - 3 * 3600e3).toISOString();
    const sales = await t.range('sales', 'createdAt', from, '9');
    const gone = new Set((await t.all('cancellations')).map((c) => c.id));
    const today = dayKey();
    return (await t.all('users')).map(({ pin, ...u }) => {
      const mine = sales.filter((s) => s.userId === u.id && !gone.has(s.id));
      const sum = (l) => l.reduce((a, s) => a + s.net, 0);
      return { ...u, today: sum(mine.filter((s) => dayKey(s.createdAt) === today)), month: sum(mine) };
    });
  });
}

export async function readLog(limit = 200) {
  needOwner();
  return read(['activityLog', 'users'], async (t) => {
    const names = Object.fromEntries((await t.all('users')).map((u) => [u.id, u.name]));
    return (await t.latest('activityLog', 'createdAt', limit)).map((r) => ({ ...r, userName: names[r.userId] || '' }));
  });
}

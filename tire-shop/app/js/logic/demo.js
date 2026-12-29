// Fills the demo database by using the real logic, so demo numbers add up like real ones.
// The demo has its own database (tbshop-demo) and can never mix with a real shop's data.
import { tx, read } from '../storage/storage.js';
import { BACKUP_STORES } from '../storage/schema.js';
import { setClock } from './clock.js';
import { createOwner, login, logout, saveWorker } from './auth.js';
import { saveSettings, saveService } from './settings.js';
import { saveProduct, receive } from './stock.js';
import { finishSale, cancelSale } from './sales.js';
import { openingBalance, payDebt, listCustomers } from './customers.js';
import { addClaim, findWarranties } from './warranty.js';
import { setPassword } from './backup.js';

export const DEMO_DB = 'tbshop-demo';
export const DEMO = { ownerPin: '258036', workerPin: '147096', password: 'demo-2026' };

export const isEmpty = () => read(['users'], async (t) => (await t.all('users')).length === 0);

export async function clearAll() {
  await tx([...BACKUP_STORES, 'device'], async (t) => { for (const s of BACKUP_STORES.concat('device')) await t.clear(s); });
}

const T = (brand, model, size, li, speed, sellPrice, minStock, shelf, barcode, batches) => {
  const [width, profile, rim] = size.split(' ');
  return { type: 'tire', brand, model, width, profile, rim, loadIndex: li, speed, sellPrice, minStock, shelf, barcode, batches };
};
const B = (brand, model, ah, cca, terminal, warrantyMonths, sellPrice, minStock, barcode, batches) => ({
  type: 'battery', brand, model, ah, cca, voltage: 12, terminal, warrantyMonths, sellPrice, minStock, shelf: 'B1', barcode, batches,
});
// batches: [days ago, quantity, cost, DOT]
const PRODUCTS = [
  T('Hankook', 'Ventus Prime 4', '205 55 16', '91', 'V', 95000, 6, 'A1', '8808563001', [[90, 8, 68000, '0826'], [20, 12, 72000, '3026']]),
  T('Michelin', 'Primacy 4', '205 55 16', '91', 'V', 165000, 4, 'A1', '3528700002', [[45, 8, 128000, '1826']]),
  T('Bridgestone', 'Turanza T005', '215 60 17', '96', 'H', 155000, 4, 'A2', '3286340003', [[60, 6, 118000, '1526']]),
  T('Kumho', 'Ecsta HS52', '195 65 15', '91', 'H', 75000, 8, 'A3', '8808956004', [[75, 16, 54000, '1026']]),
  T('Hankook', 'Dynapro HP2', '265 65 17', '112', 'H', 185000, 4, 'C1', '8808563005', [[40, 10, 142000, '2226']]),
  T('Dunlop', 'Grandtrek AT5', '285 60 18', '116', 'T', 230000, 4, 'C2', '4038526006', [[100, 6, 178000, '1923']]),
  T('Toyo', 'Proxes CF2', '225 45 17', '94', 'V', 118000, 4, 'A4', '4981910007', [[35, 8, 86000, '2526']]),
  T('Lassa', 'Driveways', '185 65 15', '88', 'H', 62000, 8, 'A3', '8697322008', [[80, 7, 44000, '0526']]),
  B('Varta', 'Blue Dynamic', 74, 680, 'right', 18, 145000, 3, '4016987101', [[50, 10, 112000]]),
  B('Varta', 'Blue Dynamic', 60, 540, 'right', 18, 118000, 3, '4016987102', [[50, 8, 90000]]),
  B('Bosch', 'S4', 70, 630, 'left', 12, 128000, 3, '4047024103', [[220, 4, 98000], [15, 6, 101000]]),
  B('Solite', 'CMF', 100, 850, 'right', 12, 158000, 2, '8803010104', [[70, 5, 121000]]),
];

export async function seedDemo() {
  const real = Date.now();
  let at = real - 230 * 86400e3;
  setClock(() => (at += 1000));
  const daysAgo = (d, hour = 11) => { at = real - d * 86400e3; const day = new Date(at); day.setUTCHours(hour - 3, 10 + (d * 7) % 45, 0, 0); at = Math.min(day.getTime(), real - (30 - hour) * 60000); };
  try {
    const owner = await createOwner('أبو أحمد (تجريبي)', DEMO.ownerPin);
    await login(owner.id, DEMO.ownerPin);
    await saveSettings({ shopName: 'محل الإطارات التجريبي', shopPhone: '0750 000 0000', shopAddress: 'أربيل - شارع تجريبي', receiptNote: 'شكراً لزيارتكم' });
    const workerId = await saveWorker({ name: 'كاروان (تجريبي)', pin: DEMO.workerPin, perms: { discount: true, stock: true, debt: true, cancel: false } });
    const services = [];
    for (const [name, price] of [['تركيب إطار', 5000], ['ترصيص (بلنص)', 5000], ['تصليح بنچر', 3000]]) services.push((await saveService({ name, price })).id);
    const ids = [];
    const loads = [];
    for (const { batches, ...p } of PRODUCTS) {
      const id = await saveProduct(p); ids.push(id);
      for (const [d, qty, cost, dot] of batches) loads.push({ d, productId: id, qty, cost, dot });
    }
    loads.sort((a, b) => b.d - a.d);
    for (const l of loads) { daysAgo(l.d, 9); await receive({ ...l, reason: 'opening' }); }

    const C = [['علي حسن (تجريبي)', '0750 000 0001'], ['سارا كريم (تجريبي)', '0750 000 0002'], ['عمر جمال (تجريبي)', '0750 000 0003']].map(([name, phone]) => ({ name, phone }));
    const p = (i, qty, extra = {}) => ({ kind: 'product', productId: ids[i], qty, ...extra });
    const s = (i, qty) => ({ kind: 'service', serviceId: services[i], qty });
    const sell = async (d, hour, draft) => { daysAgo(d, hour); return finishSale(draft); };

    daysAgo(28); await openingBalance({ ...C[2], amount: 175000 });
    await sell(24, 10, { items: [p(8, 1, { serials: ['VR74-55120'] })], customer: C[0], tradeIn: [{ size: 'medium', count: 1 }] });
    await sell(18, 12, { items: [p(0, 4), s(0, 4), s(1, 4)], discount: { mode: 'final', value: 410000 } });
    const wrong = await sell(12, 13, { items: [p(4, 2)], customer: C[1] });
    daysAgo(12, 14); await cancelSale(wrong, 'الزبون أراد قياساً آخر');
    await sell(9, 11, { items: [p(4, 4), s(0, 4)], customer: C[1], paid: 500000 });
    daysAgo(5, 12); await payDebt((await findCustomer(C[1].phone)), 100000);
    await sell(6, 15, { items: [p(9, 1, { serials: ['VR60-18834'] })], customer: C[1] });
    daysAgo(3, 12); await addClaim({ warrantyId: (await findWarranties('VR60-18834'))[0].id, result: 'repaired', note: 'شحن البطارية وفحصها' });
    await sell(2, 16, { items: [p(3, 4), s(1, 4)] });
    // A delivery added by the worker: no cost, so the owner is asked for it.
    logout(); daysAgo(1, 10); await login(workerId, DEMO.workerPin);
    await receive({ productId: ids[2], qty: 4, dot: '3526' });
    await sell(0, 8, { items: [p(6, 2), s(0, 2)] });
    await sell(0, 9, { items: [p(10, 1, { serials: ['BS70-90417'] })], customer: C[2], tradeIn: [{ size: 'medium', count: 1 }] });
    await sell(0, 10, { items: [p(1, 4), s(0, 4), s(1, 4)], discount: { mode: 'percent', value: 5 }, customer: C[0], paid: 400000 });
    logout(); await login(owner.id, DEMO.ownerPin);
    setClock(null);
    await setPassword(DEMO.password, DEMO.password);
  } finally { setClock(null); logout(); }
}

const findCustomer = async (phone) => (await listCustomers(phone))[0].id;

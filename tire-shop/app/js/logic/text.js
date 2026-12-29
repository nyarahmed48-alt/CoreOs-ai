// An error the user can act on. `key` is a translation key.
export class AppError extends Error {
  constructor(key, vars = {}) { super(key); this.key = key; this.vars = vars; }
}

// Arabic (٠-٩) and Kurdish/Persian (۰-۹) digits become Western digits.
export const digits = (s) => String(s ?? '')
  .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x0660)
  .replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 0x06f0);

// Same letter typed on Arabic and Kurdish keyboards should match.
export const norm = (s) => digits(s).toLowerCase()
  .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه')
  .replace(/\s+/g, ' ').trim();

export const onlyDigits = (s) => digits(s).replace(/\D/g, '');
export const phoneKey = (s) => onlyDigits(s).replace(/^(00)?964/, '0');
export const serialKey = (s) => norm(s).replace(/[\s-]/g, '');

export function wholeNumber(v, key = 'err.number') {
  const s = digits(v).replace(/[,٬\s]/g, '');
  if (!/^\d+$/.test(s) || Number(s) > 1e12) throw new AppError(key);
  return Number(s);
}

export const money = (n) => (n < 0 ? '-' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const round250 = (n) => Math.round(n / 250) * 250;

export const productName = (p) => (p.type === 'tire'
  ? `${p.brand} ${p.model} ${sizeText(p)}`
  : `${p.brand} ${p.model} ${p.ah}Ah`);
export const sizeText = (p) => `${p.width}/${p.profile}R${p.rim}`;

const haystack = (p) => norm(p.type === 'tire'
  ? `${p.brand} ${p.model} ${sizeText(p)} ${p.width}${p.profile}${p.rim}`
  : `${p.brand} ${p.model} ${p.ah}ah ${p.cca}`);

export function matchProduct(p, query) {
  const q = norm(query);
  if (!q) return true;
  const hay = haystack(p);
  if (q.split(' ').every((w) => hay.includes(w))) return true;
  // Barcodes match from the start, so "70" does not find every barcode containing 70.
  if (p.barcode && q.length >= 4 && norm(p.barcode).startsWith(q)) return true;
  // "205 55 16", "205/55R16" and "2055516" are the same tire.
  if (p.type !== 'tire' || !/^[\d\s/.\-x*r]+$/.test(q)) return false;
  const d = q.replace(/\D/g, '');
  return d.length >= 3 && `${p.width}${p.profile}${p.rim}`.startsWith(d);
}

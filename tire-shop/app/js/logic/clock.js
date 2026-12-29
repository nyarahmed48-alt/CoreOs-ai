// One clock for the whole app. The demo seed and the tests replace it.
let source = () => Date.now();
export const setClock = (fn) => { source = fn || (() => Date.now()); };
export const now = () => source();
export const nowIso = () => new Date(source()).toISOString();

// Iraq is UTC+3 all year (no summer time), so a fixed offset is exact.
const OFFSET = 3 * 3600e3;
const local = (v) => new Date(new Date(v).getTime() + OFFSET);
export const dayKey = (v = now()) => local(v).toISOString().slice(0, 10);
export const monthKey = (v = now()) => dayKey(v).slice(0, 7);
export const fmtDate = (v) => dayKey(v).split('-').reverse().join('/');
export const fmtTime = (v) => local(v).toISOString().slice(11, 16);
export const fmtDateTime = (v) => `${fmtDate(v)} ${fmtTime(v)}`;
export const dayRange = (day = dayKey()) => {
  const start = Date.parse(`${day}T00:00:00Z`) - OFFSET;
  return [new Date(start).toISOString(), new Date(start + 86400e3 - 1).toISOString()];
};
export function addMonths(v, months) {
  const d = local(v);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return new Date(d.getTime() - OFFSET).toISOString();
}
// DOT is week + year, e.g. 2325 = week 23 of 2025.
export function dotDate(dot) {
  const year = 2000 + Number(dot.slice(2));
  return Date.UTC(year, 0, 1) + (Number(dot.slice(0, 2)) - 1) * 7 * 86400e3;
}

// Entry for the demo as a claude.ai page: no printing, no sharing, no offline copy, no address-bar routes, and files are saved through claude.ai.
import { host, visit } from '../app/js/ui/host.js';
import { AppError } from '../app/js/logic/text.js';

Object.assign(host, { print: false, share: false, offline: false, route: '#/home', save: async (name, text) => {
  const downloads = await globalThis.claude?.use?.('downloads');
  if (!downloads) throw new AppError('err.save');
  // claude.ai saves only known file types, so the name ends in .txt. Restore accepts it.
  try { await downloads.save({ filename: `${name}.txt`, data: text }); } catch (e) { console.warn(e?.code); throw new AppError('err.save'); }
} });
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#/"]');
  if (a) { e.preventDefault(); visit(a.getAttribute('href')); }
}, true);
import('./single-entry.js');

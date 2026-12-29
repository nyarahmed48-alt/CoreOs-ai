import { makeBackup, confirmBackup } from '../logic/backup.js';
import { AppError } from '../logic/text.js';
import { dialog, h, ltr, toast } from './dom.js';
import { host } from './host.js';
import { t } from '../i18n.js';

// On Android this lands in the Downloads folder of the file manager.
export async function download({ name, text }) {
  if (host.save) { await host.save(name, text); return; }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const askConfirm = async (name) => {
  const ok = await dialog({ title: t('backup.checkTitle'), submit: t('backup.checkYes'),
    body: [h('p', {}, t('backup.checkBody')), h('p.filename', {}, ltr(name)), h('p.hint', {}, t('backup.offDevice'))], onsubmit: confirmBackup });
  if (ok) toast(t('backup.done'));
};

export async function saveBackup({ auto = false } = {}) {
  const file = await makeBackup({ auto, deliver: download });
  await askConfirm(file.name);
}

// Chrome only shares known file types, so the shared copy ends in .txt.
const asShare = (name, text) => new File([text], `${name}.txt`, { type: 'text/plain' });
export const canShare = () => host.share && !!navigator.canShare?.({ files: [asShare('x.tbshop', 'x')] });
export async function shareBackup() {
  const file = await makeBackup();
  try { await navigator.share({ files: [asShare(file.name, file.text)], title: file.name }); } catch (e) {
    if (e.name === 'AbortError') return;
    throw new AppError('err.share');
  }
  await confirmBackup();
  toast(t('backup.done'));
}

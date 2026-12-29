import { h, fill, icon, btn } from './dom.js';
import { t } from '../i18n.js';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
export const hasCamera = () => 'BarcodeDetector' in globalThis && !!navigator.mediaDevices?.getUserMedia;

// Takes codes from a USB or Bluetooth scanner (it types the code, then Enter), the camera, or typing.
// onscan(code) returns { ok, body } to show. samples: codes for the demo button.
export function scanPanel({ onscan, samples = [] }) {
  const out = h('div.scan-out', { role: 'status', 'aria-live': 'polite' }, h('p', {}, t('scan.ready')));
  const video = h('video', { playsinline: true, hidden: true }); video.muted = true;
  const input = h('input.search.scan-input', { type: 'text', dir: 'ltr', autocomplete: 'off', enterkeyhint: 'done', placeholder: t('scan.type'), 'aria-label': t('scan.type'),
    onkeydown: (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const code = input.value.trim(); input.value = ''; scan(code); } });
  let queue = Promise.resolve(); let next = 0; let stream = null; let live = false;

  // One at a time, so quick scans never overwrite each other.
  function scan(code) {
    if (!code) return;
    queue = queue.then(async () => { const r = await onscan(code); out.className = `scan-out ${r.ok ? 'ok' : 'bad'}`; fill(out, icon(r.ok ? 'check' : 'warn'), h('div.grow', {}, r.body)); }).catch((e) => { console.error(e); out.className = 'scan-out bad'; fill(out, t('err.unknown')); });
  }

  const stop = () => { live = false; stream?.getTracks().forEach((x) => x.stop()); stream = null; video.hidden = true; label(); };
  async function start() {
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch { out.className = 'scan-out bad'; fill(out, t('scan.noCamera')); return; }
    if (!panel.isConnected) { stop(); return; }
    video.srcObject = stream; video.hidden = false; live = true; label();
    const known = await BarcodeDetector.getSupportedFormats(); const detector = new BarcodeDetector({ formats: FORMATS.filter((f) => known.includes(f)) });
    await video.play().catch(() => {});
    let last = ''; let seen = 0;
    while (live && panel.isConnected && !document.hidden) {
      const code = (await detector.detect(video).catch(() => []))[0]?.rawValue;
      // The same code counts again only after it has left the picture.
      if (code) { if (code !== last || Date.now() - seen > 1200) { navigator.vibrate?.(60); scan(code); } last = code; seen = Date.now(); }
      await new Promise((r) => { setTimeout(r, 150); });
    }
    stop();
  }
  const cam = hasCamera() && btn(t('scan.camera'), () => (live ? stop() : start()), { ic: 'camera' });
  const label = () => { if (cam) cam.querySelector('span').textContent = t(live ? 'scan.cameraOff' : 'scan.camera'); };

  const panel = h('div.scan', {}, out, video, input, h('div.chips', {}, cam, samples.length > 0 && btn(t('scan.try'), () => scan(samples[next++ % samples.length]), { ic: 'barcode' })),
    h('p.hint', {}, t(cam ? 'scan.help' : 'scan.helpNoCamera')));
  // A scanner types wherever the focus is, so bring it to the box.
  const keys = (e) => {
    if (!panel.isConnected) { if (opened) document.removeEventListener('keydown', keys, true); return; }
    opened = true;
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || e.key === ' ') return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) || (document.querySelector('dialog') && !panel.closest('dialog'))) return;
    input.focus();
  };
  let opened = false;
  document.addEventListener('keydown', keys, true);
  setTimeout(() => { if (panel.isConnected) { opened = true; if (matchMedia('(hover:hover)').matches) input.focus(); } }, 60);
  return panel;
}

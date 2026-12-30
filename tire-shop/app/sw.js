// Keeps the whole app on the device. Raise VERSION for every release.
// tests/unit/files.test.mjs fails if a file is missing from this list.
const VERSION = 'demo-7';
const FILES = [
  './',
  'css/app.css',
  'fonts/barlow-500.woff2',
  'fonts/barlow-600.woff2',
  'fonts/barlow-700.woff2',
  'fonts/barlow-condensed-700.woff2',
  'fonts/noto-kufi-arabic.woff2',
  'fonts/noto-sans-arabic.woff2',
  'i18n/ar.js',
  'i18n/ckb.js',
  'i18n/en.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon.svg',
  'js/i18n.js',
  'js/logic/auth.js',
  'js/logic/backup.js',
  'js/logic/clock.js',
  'js/logic/crypto.js',
  'js/logic/customers.js',
  'js/logic/demo.js',
  'js/logic/sales.js',
  'js/logic/session.js',
  'js/logic/settings.js',
  'js/logic/stock.js',
  'js/logic/text.js',
  'js/logic/warranty.js',
  'js/main.js',
  'js/screens/debts.js',
  'js/screens/home.js',
  'js/screens/login.js',
  'js/screens/more.js',
  'js/screens/sales.js',
  'js/screens/sell.js',
  'js/screens/stock.js',
  'js/screens/warranty.js',
  'js/storage/schema.js',
  'js/storage/storage.js',
  'js/ui/backup.js',
  'js/ui/dom.js',
  'js/ui/host.js', 'js/ui/product.js',
  'js/ui/receipt.js', 'js/ui/scan.js',
  'manifest.webmanifest',
];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});

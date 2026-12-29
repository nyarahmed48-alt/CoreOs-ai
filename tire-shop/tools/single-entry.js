// Entry for the one-file demo. Some phones open a local file without storage, so it then keeps data in memory.
const say = (text) => {
  const p = document.createElement('p');
  p.setAttribute('role', 'status');
  p.className = 'one-file-note';
  p.textContent = text;
  document.body.prepend(p);
};
const hasStorage = () => new Promise((resolve) => {
  try {
    const req = indexedDB.open('tbshop-probe');
    req.onsuccess = () => { req.result.close(); indexedDB.deleteDatabase('tbshop-probe'); resolve(true); };
    req.onerror = () => resolve(false);
  } catch { resolve(false); }
});
(async () => {
  if (!globalThis.crypto?.subtle) {
    say('هذا المتصفح لا يفتح النسخة كملف. افتحها في Chrome على اللابتوب أو من رابط https. | ئەم وێبگەڕە ناتوانێت وەک فایل بیکاتەوە. لە Chrome لەسەر لاپتۆپ یان لە لینکی https بیکەرەوە. | This browser cannot open the demo as a file. Use Chrome on a laptop, or an https link.');
    return;
  }
  if (!await hasStorage()) {
    const { indexedDB: memory, IDBKeyRange: range } = await import('fake-indexeddb');
    Object.defineProperty(globalThis, 'indexedDB', { value: memory, configurable: true });
    Object.defineProperty(globalThis, 'IDBKeyRange', { value: range, configurable: true });
    say('التغييرات تُمسح عند إغلاق هذا الملف. | گۆڕانکارییەکان لەگەڵ داخستنی ئەم فایلە دەسڕێنەوە. | Changes are cleared when this file is closed.');
  }
  await import('../app/js/main.js');
})();

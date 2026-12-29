import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appFiles } from '../files.mjs';
import ar from '../../app/i18n/ar.js';
import ckb from '../../app/i18n/ckb.js';
import en from '../../app/i18n/en.js';
const src = (f) => readFileSync(new URL(`../../app/${f}`, import.meta.url), 'utf8');
const js = appFiles().filter((f) => f.startsWith('js/'));

test('every app file is saved for offline use', () => {
  const listed = [...src('sw.js').split('const FILES = [')[1].split('];')[0].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(listed.sort(), appFiles().sort());
});
test('the three languages have the same keys and variables, and every key used exists', () => {
  const vars = (s) => (s.match(/\{\w+\}/g) || []).sort();
  for (const l of [ar, ckb]) { assert.deepEqual(Object.keys(l), Object.keys(en)); for (const k in en) assert.deepEqual(vars(l[k]), vars(en[k]), k); }
  for (const f of js) for (const m of src(f).matchAll(/(?:\bt\(|AppError\(|, )'([a-z]\w*(?:\.\w+)*)'(?=[,)])/g)) if (/\bt\(|AppError/.test(m[0])) assert.ok(en[m[1]], `${f}: ${m[1]}`);
});
test('no screen touches the database, innerHTML or the internet', () => {
  for (const f of js) {
    const s = src(f);
    if (f !== 'js/storage/storage.js') assert.ok(!/indexedDB|IDB/.test(s), f);
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|eval\(|fetch\(/.test(s), f);
    if (/screens|ui\//.test(f)) assert.ok(!/storage\.js/.test(s), f);
    assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(s), f);
  }
});

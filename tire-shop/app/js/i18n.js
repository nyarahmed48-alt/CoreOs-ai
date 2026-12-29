import ar from '../i18n/ar.js';
import ckb from '../i18n/ckb.js';
import en from '../i18n/en.js';

const TABLES = { ar, ckb, en };
export const LANGS = [['ar', 'العربية'], ['ckb', 'کوردی'], ['en', 'English']];
let lang = 'ar';
export const getLang = () => lang;
export function setLang(l) {
  lang = TABLES[l] ? l : 'ar';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
  document.title = t('app.name');
}
export const t = (key, vars = {}) => (TABLES[lang][key] ?? TABLES.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

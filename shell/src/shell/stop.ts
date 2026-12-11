// STOP codes: the crash table. CoreScript compile errors (layer violations)
// will reuse this format, so keep it in one place.

import type { Lang } from '../i18n/strings';

export const LAYER_NAMES = ['', 'HARDWARE', 'CORE', 'SERVICES', 'APP'] as const;
export type Layer = 1 | 2 | 3 | 4;

export interface StopInfo {
  code: number;
  name: string;
  layer: Layer;
  /** What the shop worker should do, per language. */
  hint: Record<Lang, string[]>;
  /** Optional extra detail line (file, line number, module). */
  detail?: string;
}

export function hex(code: number): string {
  return '0x' + code.toString(16).toUpperCase().padStart(4, '0');
}

/** "STOP: CORE-0x0021 (PRINTER NOT FOUND) — Layer 1: HARDWARE" */
export function formatStop(s: Pick<StopInfo, 'code' | 'name' | 'layer'>): string {
  return `STOP: CORE-${hex(s.code)} (${s.name}) — Layer ${s.layer}: ${LAYER_NAMES[s.layer]}`;
}

type StopDef = Omit<StopInfo, 'detail'>;

export const STOPS = {
  UNEXPECTED: {
    code: 0x0001,
    name: 'UNEXPECTED ERROR',
    layer: 4,
    hint: {
      en: ['Press any key to restart.', 'If this keeps happening, call CoreOs support.'],
      ar: ['اضغط أي مفتاح لإعادة التشغيل.', 'إذا تكرر هذا، اتصل بدعم CoreOs.'],
      ku: ['هەر دوگمەیەک دابگرە بۆ دەستپێکردنەوە.', 'ئەگەر دووبارە بووەوە، پەیوەندی بە CoreOs بکە.'],
    },
  },
  LAYER_VIOLATION: {
    code: 0x0010,
    name: 'LAYER VIOLATION',
    layer: 4,
    hint: {
      en: ['A layer may only call the layer directly below it.', 'Move the statement to the right layer and run again.'],
      ar: ['كل طبقة تستدعي الطبقة التي تحتها مباشرة فقط.', 'انقل السطر إلى الطبقة الصحيحة وشغّل من جديد.'],
      ku: ['هەر چینێک تەنها چینی ژێر خۆی بانگ دەکات.', 'دێڕەکە بگوازەوە بۆ چینی دروست و دووبارە کاری پێبکە.'],
    },
  },
  PRINTER_NOT_FOUND: {
    code: 0x0021,
    name: 'PRINTER NOT FOUND',
    layer: 1,
    hint: {
      en: ['Check that the receipt printer is switched on,', 'has paper, and its cable is plugged in.'],
      ar: ['تأكد أن طابعة الوصولات مشغلة،', 'وفيها ورق، وأن الكابل موصول.'],
      ku: ['دڵنیابە کە چاپکەری وەسڵ هەڵکراوە،', 'کاغەزی تێدایە، و وایەرەکەی بەستراوە.'],
    },
  },
  SCANNER_NOT_FOUND: {
    code: 0x0022,
    name: 'SCANNER NOT FOUND',
    layer: 1,
    hint: {
      en: ['Check the barcode scanner cable,', 'then press any key to restart.'],
      ar: ['تحقق من كابل قارئ الباركود،', 'ثم اضغط أي مفتاح لإعادة التشغيل.'],
      ku: ['وایەری سکانەری بارکۆد بپشکنە،', 'پاشان هەر دوگمەیەک دابگرە.'],
    },
  },
  STORAGE_UNAVAILABLE: {
    code: 0x0031,
    name: 'STORAGE UNAVAILABLE',
    layer: 2,
    hint: {
      en: ['The browser refused offline storage.', 'Leave private browsing mode, or free some disk space.'],
      ar: ['رفض المتصفح التخزين دون اتصال.', 'اخرج من وضع التصفح الخاص أو وفّر مساحة.'],
      ku: ['وێبگەڕەکە هەڵگرتنی بێ ئینتەرنێتی ڕەتکردەوە.', 'لە دۆخی تایبەت دەربچۆ یان شوێن بەتاڵ بکە.'],
    },
  },
} satisfies Record<string, StopDef>;

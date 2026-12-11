// Shell interface text in English, Arabic and Sorani Kurdish.
// (CoreScript keywords will live in their own table: src/lang/keywords.ts.)

export type Lang = 'en' | 'ar' | 'ku';

export const LANGS: Lang[] = ['en', 'ar', 'ku'];

export const LANG_NAMES: Record<Lang, string> = {
  en: 'English',
  ar: 'العربية',
  ku: 'کوردی',
};

export function isRtlLang(lang: Lang): boolean {
  return lang !== 'en';
}

const en = {
  pressAnyKey: 'Press any key to continue',
  memTest: 'Memory test',
  bootLines: [
    'Detecting keyboard',
    'Detecting display: 80x25 text mode',
    'Opening offline storage (IndexedDB)',
    'Loading CoreScript runtime',
  ],
  ok: 'OK',
  failed: 'FAILED',
  menuTitle: 'CoreOs Shell',
  choose: 'Choose an option:',
  items: ['CoreCashier', 'CoreSign', 'CoreScript Editor', 'Settings', 'About', 'Shut down'],
  hints: [
    'Sell items, total in IQD, print a receipt.',
    'Full-screen menu board for your shop window.',
    'Write and run .core programs.',
    'Language, exchange rate, shop name.',
    'Version, credits and font licences.',
    'Close CoreOs Shell safely.',
  ],
  keyMove: 'Move',
  keySelect: 'Select',
  keyBack: 'Back',
  keyLang: 'Language',
  keyAny: 'Any key',
  notYet: 'This program is not installed yet.',
  notYetHint: 'It arrives in the next build of CoreOs Shell.',
  shutdown: 'CoreOs has shut down.',
  shutdownHint: 'It is now safe to close this window.',
  shutdownRestart: 'Press any key to start again.',
  stopIntro: 'CoreOs stopped so that no data is lost.',
  stopWhat: 'What to do:',
  stopTech: 'Technical information:',
  stopRestart: 'Press any key to restart',
};

export type Strings = typeof en;

const ar: Strings = {
  pressAnyKey: 'اضغط أي مفتاح للمتابعة',
  memTest: 'فحص الذاكرة',
  bootLines: [
    'فحص لوحة المفاتيح',
    'فحص الشاشة: وضع نصي 80x25',
    'فتح التخزين دون اتصال',
    'تحميل CoreScript',
  ],
  ok: 'تم',
  failed: 'فشل',
  menuTitle: 'CoreOs Shell',
  choose: 'اختر أحد الخيارات:',
  items: ['الكاشير', 'لوحة العرض', 'محرر CoreScript', 'الإعدادات', 'حول', 'إيقاف التشغيل'],
  hints: [
    'بيع المواد، المجموع بالدينار، طباعة الوصل.',
    'لوحة قائمة بملء الشاشة لواجهة المحل.',
    'كتابة وتشغيل برامج core.',
    'اللغة، سعر الصرف، اسم المحل.',
    'الإصدار، الشكر، تراخيص الخطوط.',
    'إغلاق CoreOs Shell بأمان.',
  ],
  keyMove: 'تنقل',
  keySelect: 'اختيار',
  keyBack: 'رجوع',
  keyLang: 'اللغة',
  keyAny: 'أي مفتاح',
  notYet: 'هذا البرنامج غير مثبت بعد.',
  notYetHint: 'سيصل في الإصدار القادم من CoreOs Shell.',
  shutdown: 'تم إيقاف CoreOs.',
  shutdownHint: 'يمكنك الآن إغلاق هذه النافذة بأمان.',
  shutdownRestart: 'اضغط أي مفتاح للتشغيل من جديد.',
  stopIntro: 'توقف CoreOs حتى لا تضيع أي بيانات.',
  stopWhat: 'ماذا تفعل:',
  stopTech: 'معلومات فنية:',
  stopRestart: 'اضغط أي مفتاح لإعادة التشغيل',
};

const ku: Strings = {
  pressAnyKey: 'هەر دوگمەیەک دابگرە بۆ بەردەوامبوون',
  memTest: 'پشکنینی بیرگە',
  bootLines: [
    'پشکنینی تەختەکلیل',
    'پشکنینی شاشە: دۆخی دەق 80x25',
    'کردنەوەی هەڵگرتنی بێ ئینتەرنێت',
    'بارکردنی CoreScript',
  ],
  ok: 'باشە',
  failed: 'سەرنەکەوت',
  menuTitle: 'CoreOs Shell',
  choose: 'هەڵبژاردنێک بکە:',
  items: ['کاشێر', 'تابلۆی پیشاندان', 'دەستکاریکەری CoreScript', 'ڕێکخستنەکان', 'دەربارە', 'کوژاندنەوە'],
  hints: [
    'فرۆشتنی کاڵا، کۆی گشتی بە دینار، چاپکردنی وەسڵ.',
    'تابلۆی لیست بە پڕی شاشە بۆ دوکانەکەت.',
    'نووسین و کارپێکردنی بەرنامەی core.',
    'زمان، نرخی دراو، ناوی دوکان.',
    'وەشان، سوپاس، مۆڵەتی فۆنتەکان.',
    'داخستنی CoreOs Shell بە سەلامەتی.',
  ],
  keyMove: 'جووڵە',
  keySelect: 'هەڵبژاردن',
  keyBack: 'گەڕانەوە',
  keyLang: 'زمان',
  keyAny: 'هەر دوگمەیەک',
  notYet: 'ئەم بەرنامەیە هێشتا دانەمەزراوە.',
  notYetHint: 'لە وەشانی داهاتووی CoreOs Shell دێت.',
  shutdown: 'CoreOs کوژایەوە.',
  shutdownHint: 'ئێستا دەتوانیت ئەم پەنجەرەیە دابخەیت.',
  shutdownRestart: 'هەر دوگمەیەک دابگرە بۆ دەستپێکردنەوە.',
  stopIntro: 'CoreOs وەستا بۆ ئەوەی هیچ زانیارییەک ون نەبێت.',
  stopWhat: 'چی بکەیت:',
  stopTech: 'زانیاریی تەکنیکی:',
  stopRestart: 'هەر دوگمەیەک دابگرە بۆ دەستپێکردنەوە',
};

export const STRINGS: Record<Lang, Strings> = { en, ar, ku };

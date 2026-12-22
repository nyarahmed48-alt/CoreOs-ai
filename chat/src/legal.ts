import type { Lang } from "./strings";

// Drafts, not legal advice. Have a lawyer review them before launch.
// Text in [square brackets] is a business fact only the owner can supply; the
// page highlights it so it cannot be missed.
export const LEGAL_PAGES = ["privacy", "terms", "support", "delete-account"] as const;
export type LegalPage = (typeof LEGAL_PAGES)[number];

// The same public contact form the company website uses.
export const CONTACT_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdUwT349lsfBaom8nuhw3fWeJ7TjV0cIrM2Xd49RXhQKJxHFQ/viewform";

type Section = [heading: string, ...paragraphs: string[]];
interface Doc { title: string; sections: Section[] }

const en: Record<LegalPage, Doc> = {
  privacy: {
    title: "Privacy policy",
    sections: [
      ["Who we are", "CoreOs.ai is run by [legal business name], [registered address], Baghdad, Iraq. Contact: [support email], or the contact form below. Last updated: [launch date]."],
      ["What we collect", "Your email address, to sign you in.", "The messages you write and the replies you get, so you can read your chats.", "Which model you use, how many messages you send each day and what each reply costs, to apply limits.", "When you accepted the AI notice, and your app preferences.", "Our hosting providers also process technical data, such as your IP address, to run and protect the service.", "We do not ask for your name, phone number, location or contacts. Please do not put sensitive personal information in a chat."],
      ["Why we use it", "To provide the chat, keep it secure, and control cost and abuse. We do not sell your data, show ads, or use your chats to train AI models."],
      ["Who receives it", "Supabase stores accounts and chats, in Frankfurt, Germany.", "OpenRouter passes your message, and earlier messages from the same chat, to the AI provider that writes the reply. We ask OpenRouter to use only providers that say they do not collect user data. We do not send them your email address.", "[Email service] delivers sign-in codes. [Web host] serves the website.", "These companies may process data outside your country. We may also disclose data when the law requires it."],
      ["How long we keep it", "We keep your chats until you delete your account. Deleting it removes your email, chats and usage records from our live database at once. Copies in our providers' backups and security logs may last a little longer. We keep cost records that no longer identify you."],
      ["Your choices", "You can see your chats in the app and delete your account at any time. To ask for a copy of your data, a correction, or anything else, contact us. We reply within 30 days."],
      ["Cookies and storage", "We use no advertising or analytics cookies, and no trackers. The app keeps two necessary things in your browser's storage: your sign-in session, until you sign out, and your language. That is why there is no cookie banner."],
      ["Age", "CoreOs.ai is for people aged 18 or over. It is not for children. If you believe a child has used it, contact us and we will delete the account."],
      ["Changes", "If we change this policy in an important way, we will tell you in the app before the change applies."],
    ],
  },
  terms: {
    title: "Terms of service",
    sections: [
      ["The agreement", "These terms are between you and [legal business name], [registered address], Baghdad, Iraq. By using CoreOs.ai you accept them. You must be 18 or over."],
      ["The service", "CoreOs.ai lets you chat with AI assistants. They run on AI models made by third-party providers, which may change. The service is free at the moment, with daily limits that may change. Nothing is sold in the app."],
      ["AI can be wrong", "Replies are written by AI. They can be wrong, outdated or offensive, and similar replies may be given to others. Check anything important. Replies are not medical, legal, financial or other professional advice."],
      ["What you must not do", "Break the law or harm others. Create sexual content involving minors, threats, hatred, fraud, malware, or help with weapons or violence. Impersonate people to deceive. Share other people's private data without permission. Attack the service or get around its limits."],
      ["Your content", "You keep your rights to what you write. You let us store it and send it to AI providers so the service can work. As far as the law allows, you may use the replies, and you are responsible for how you use them."],
      ["Ending", "You can stop, or delete your account, at any time. We may suspend an account that breaks these terms, and may pause or end the service. Where we can, we will give notice."],
      ["Responsibility", "The service is provided as it is, and we do not promise it will always be available or correct. As far as the law allows, we are not liable for indirect losses or for decisions based on AI replies. Nothing here removes rights the law gives you."],
      ["Law and contact", "These terms follow the laws of [governing law, to be confirmed]. Questions: [support email], or the contact form below."],
    ],
  },
  support: {
    title: "Support",
    sections: [
      ["Contact us", "Email [support email] or use the contact form below. Never send us a password or a sign-in code."],
      ["The code did not arrive", "Check your spam folder and the spelling of your address. Wait one minute before you ask for another code. A code works for 10 minutes."],
      ["A limit was reached", "Each model has a number of messages per day. They come back at midnight, Baghdad time."],
      ["Harmful or wrong replies", "Tell us what happened through the contact form. If you or someone else is in danger, contact your local emergency services."],
    ],
  },
  "delete-account": {
    title: "Delete your account",
    sections: [
      ["What is deleted", "Your email, all your chats and your usage records are removed from our live database at once. This cannot be undone. Copies in our providers' backups and security logs may last a little longer. We keep cost records that no longer identify you."],
      ["If you cannot sign in", "Email [support email] from the address of the account, or use the contact form below, and ask us to delete it. We do this within 30 days."],
    ],
  },
};

const ar: Record<LegalPage, Doc> = {
  privacy: {
    title: "سياسة الخصوصية",
    sections: [
      ["من نحن", "تدير CoreOs.ai شركة [الاسم القانوني للشركة]، [العنوان المسجل]، بغداد، العراق. للتواصل: [بريد الدعم] أو نموذج التواصل أدناه. آخر تحديث: [تاريخ الإطلاق]."],
      ["ما الذي نجمعه", "بريدك الإلكتروني لتسجيل دخولك.", "الرسائل التي تكتبها والردود التي تصلك، لتتمكن من قراءة محادثاتك.", "النموذج الذي تستخدمه وعدد رسائلك اليومية وتكلفة كل رد، لتطبيق الحدود.", "وقت موافقتك على تنبيه الذكاء الاصطناعي، وتفضيلاتك في التطبيق.", "يعالج مزوّدو الاستضافة أيضًا بيانات تقنية، مثل عنوان IP، لتشغيل الخدمة وحمايتها.", "لا نطلب اسمك أو رقم هاتفك أو موقعك أو جهات اتصالك. نرجو ألا تكتب معلومات شخصية حساسة في المحادثة."],
      ["لماذا نستخدمه", "لتقديم المحادثة وحمايتها وضبط التكلفة ومنع إساءة الاستخدام. لا نبيع بياناتك ولا نعرض إعلانات ولا نستخدم محادثاتك لتدريب نماذج الذكاء الاصطناعي."],
      ["من يستلمه", "تخزّن Supabase الحسابات والمحادثات في فرانكفورت، ألمانيا.", "تمرّر OpenRouter رسالتك، والرسائل السابقة من المحادثة نفسها، إلى مزوّد الذكاء الاصطناعي الذي يكتب الرد. نطلب منها استخدام المزوّدين الذين يصرّحون بأنهم لا يجمعون بيانات المستخدمين فقط. لا نرسل إليهم بريدك الإلكتروني.", "توصل [خدمة البريد] رموز الدخول، وتستضيف [شركة الاستضافة] الموقع.", "قد تعالج هذه الشركات البيانات خارج بلدك. وقد نكشف بيانات عندما يُلزمنا القانون."],
      ["مدة الاحتفاظ", "نحتفظ بمحادثاتك حتى تحذف حسابك. عند الحذف يُزال بريدك ومحادثاتك وسجلات استخدامك من قاعدة بياناتنا الفعلية فورًا. قد تبقى نسخ في النسخ الاحتياطية وسجلات الأمان لدى مزوّدينا مدة أطول قليلًا. ونحتفظ بسجلات تكلفة لا تدل عليك."],
      ["خياراتك", "يمكنك رؤية محادثاتك في التطبيق وحذف حسابك في أي وقت. لطلب نسخة من بياناتك أو تصحيحها أو غير ذلك، تواصل معنا. نرد خلال 30 يومًا."],
      ["ملفات الارتباط والتخزين", "لا نستخدم ملفات ارتباط للإعلانات أو التحليلات، ولا أدوات تتبع. يحفظ التطبيق شيئين ضروريين في متصفحك: جلسة دخولك حتى تسجّل الخروج، ولغتك. لذلك لا توجد نافذة موافقة على ملفات الارتباط."],
      ["العمر", "CoreOs.ai لمن بلغ 18 عامًا أو أكثر، وليست للأطفال. إذا اعتقدت أن طفلًا استخدمها فتواصل معنا وسنحذف الحساب."],
      ["التغييرات", "إذا غيّرنا هذه السياسة تغييرًا مهمًا فسنخبرك في التطبيق قبل سريانه."],
    ],
  },
  terms: {
    title: "شروط الخدمة",
    sections: [
      ["الاتفاق", "هذه الشروط بينك وبين [الاسم القانوني للشركة]، [العنوان المسجل]، بغداد، العراق. باستخدامك CoreOs.ai فإنك تقبلها. يجب أن يكون عمرك 18 عامًا أو أكثر."],
      ["الخدمة", "تتيح لك CoreOs.ai التحدث مع مساعدين يعملون بالذكاء الاصطناعي، وتعتمد على نماذج من مزوّدين خارجيين قد تتغير. الخدمة مجانية حاليًا ولها حدود يومية قد تتغير. لا يُباع أي شيء داخل التطبيق."],
      ["الذكاء الاصطناعي قد يخطئ", "الردود يكتبها الذكاء الاصطناعي، وقد تكون خاطئة أو قديمة أو مسيئة، وقد يحصل غيرك على ردود مشابهة. تحقق من كل ما هو مهم. الردود ليست نصيحة طبية أو قانونية أو مالية أو مهنية."],
      ["ما لا يجوز لك", "مخالفة القانون أو إيذاء الآخرين. إنشاء محتوى جنسي يتعلق بالقاصرين أو تهديدات أو كراهية أو احتيال أو برامج ضارة أو المساعدة في الأسلحة أو العنف. انتحال شخصية الآخرين للخداع. نشر بيانات الآخرين الخاصة دون إذن. مهاجمة الخدمة أو التحايل على حدودها."],
      ["محتواك", "تبقى حقوقك فيما تكتبه لك. وتسمح لنا بتخزينه وإرساله إلى مزوّدي الذكاء الاصطناعي لتعمل الخدمة. يمكنك استخدام الردود بقدر ما يسمح به القانون، وأنت مسؤول عن طريقة استخدامها."],
      ["الإنهاء", "يمكنك التوقف أو حذف حسابك في أي وقت. يجوز لنا إيقاف حساب يخالف هذه الشروط، أو إيقاف الخدمة مؤقتًا أو نهائيًا. وسنُخطرك متى أمكن."],
      ["المسؤولية", "تُقدَّم الخدمة كما هي، ولا نعد بأنها ستكون متاحة أو صحيحة دائمًا. بقدر ما يسمح به القانون، لا نتحمل الخسائر غير المباشرة أو نتائج القرارات المبنية على ردود الذكاء الاصطناعي. لا ينتقص ما ورد هنا من حقوق يمنحك إياها القانون."],
      ["القانون والتواصل", "تخضع هذه الشروط لقوانين [القانون الحاكم، بانتظار التأكيد]. للأسئلة: [بريد الدعم] أو نموذج التواصل أدناه."],
    ],
  },
  support: {
    title: "الدعم",
    sections: [
      ["تواصل معنا", "راسلنا على [بريد الدعم] أو استخدم نموذج التواصل أدناه. لا ترسل إلينا كلمة مرور أو رمز دخول أبدًا."],
      ["لم يصل الرمز", "تحقق من مجلد الرسائل غير المرغوبة ومن كتابة بريدك. انتظر دقيقة قبل طلب رمز آخر. الرمز صالح لمدة 10 دقائق."],
      ["بلغت الحد", "لكل نموذج عدد من الرسائل يوميًا، ويتجدد عند منتصف الليل بتوقيت بغداد."],
      ["ردود ضارة أو خاطئة", "أخبرنا بما حدث عبر نموذج التواصل. إذا كنت أنت أو غيرك في خطر فاتصل بخدمات الطوارئ المحلية."],
    ],
  },
  "delete-account": {
    title: "حذف حسابك",
    sections: [
      ["ما الذي يُحذف", "يُزال بريدك وجميع محادثاتك وسجلات استخدامك من قاعدة بياناتنا الفعلية فورًا. لا يمكن التراجع عن ذلك. قد تبقى نسخ في النسخ الاحتياطية وسجلات الأمان لدى مزوّدينا مدة أطول قليلًا. ونحتفظ بسجلات تكلفة لا تدل عليك."],
      ["إذا لم تتمكن من تسجيل الدخول", "راسل [بريد الدعم] من بريد الحساب نفسه، أو استخدم نموذج التواصل أدناه، واطلب حذفه. ننفذ ذلك خلال 30 يومًا."],
    ],
  },
};

export const legal: Record<Lang, Record<LegalPage, Doc>> = { en, ar };
export const legalPageAt = (path: string) => LEGAL_PAGES.find((p) => path.replace(/\/$/, "") === `/${p}`);

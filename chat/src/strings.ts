export type Lang = "ar" | "en"; // Kurdish Sorani arrives in Phase 3

const en = {
  tagline: "Where your needs meet reality.",
  email: "Email", sendCode: "Send me a code", codeSent: "We sent a 6-digit code to",
  code: "Code", signIn: "Sign in", otherEmail: "Use another email", signOut: "Sign out",
  noticeTitle: "Before you start",
  noticeWrong: "AI can be wrong. Check important information, especially about health, money or law.",
  noticeProviders: "Your messages are sent to third-party AI providers to write the replies. Do not share passwords or other secrets.",
  age: "I am 18 or older", agree: "I understand and agree",
  signInTerms: "CoreOs.ai is for people aged 18 or over. By continuing you accept the terms and the privacy policy:",
  back: "Back to CoreOs.ai", contactForm: "Contact form", cancel: "Cancel",
  deleteAccount: "Delete my account", deleteYes: "Yes, delete everything", deleteSure: "Delete your account and all your chats? This cannot be undone.",
  deleteSignIn: "Sign in first, then come back to this page to delete your account.", deleted: "Your account and chats have been deleted.",
  err_delete: "We could not delete your account. Try again, or contact us.",
  model: "Model", newChat: "New chat", placeholder: "Ask CoreOs.ai", send: "Send", stop: "Stop",
  menu: "Menu", close: "Close", recent: "Recent chats", noChats: "Your chats will appear here.",
  err_chats: "We could not load your chats.", err_chat: "We could not open that chat. Try again.",
  morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening",
  effort: "Effort", low: "Low", medium: "Medium", high: "High",
  lowAbout: "Short, quick answers", mediumAbout: "Balanced for most questions", highAbout: "Careful, more detailed answers",
  thinking: "Thinking", loading: "Loading", retry: "Try again",
  you: "You", stopped: "Stopped", truncated: "The reply was cut short. Ask to continue.",
  verano: "Fast, everyday chat", aurelis: "Deeper reasoning and analysis", calyx: "Writing, ideas and marketing",
  err_offline: "You are offline. Check your connection and try again.",
  err_failed: "The reply failed. Please try again.",
  err_busy: "The AI is busy right now. Try again in a moment.",
  err_user_limit: "You have used today's {limit} messages for this model. Try another model, or come back tomorrow.",
  err_global_cap: "CoreOs.ai has reached today's limit. Please come back tomorrow.",
  err_paused: "The AI is paused right now. Please try again later.",
  err_not_configured: "The AI is not set up yet.",
  err_too_long: "That message is too long. The limit is {limit} characters.",
  err_session: "Please sign in again.",
  err_email: "We could not send the code. Check the address and try again.",
  err_email_wait: "Too many codes were requested. Wait a minute and try again.",
  err_code: "That code is wrong or has expired.",
  err_load: "We could not load your account.",
  demo: "Demo with sample replies. Nothing is sent or saved. Sign in with any email and the code 123456.",
  setup: "This copy of the app is not connected to Supabase yet. Fill in chat/.env.local.",
};
export type Key = keyof typeof en;

const ar: Record<Key, string> = {
  tagline: "حيث تلتقي احتياجاتك بالواقع.",
  email: "البريد الإلكتروني", sendCode: "أرسل لي الرمز", codeSent: "أرسلنا رمزًا من 6 أرقام إلى",
  code: "الرمز", signIn: "تسجيل الدخول", otherEmail: "استخدام بريد آخر", signOut: "تسجيل الخروج",
  noticeTitle: "قبل أن تبدأ",
  noticeWrong: "قد يخطئ الذكاء الاصطناعي. تحقق من المعلومات المهمة، خاصةً ما يتعلق بالصحة أو المال أو القانون.",
  noticeProviders: "تُرسل رسائلك إلى مزوّدي ذكاء اصطناعي خارجيين لكتابة الردود. لا تشارك كلمات المرور أو أي معلومات سرية.",
  age: "عمري 18 عامًا أو أكثر", agree: "فهمت وأوافق",
  signInTerms: "CoreOs.ai لمن بلغ 18 عامًا أو أكثر. بالمتابعة فإنك تقبل الشروط وسياسة الخصوصية:",
  back: "العودة إلى CoreOs.ai", contactForm: "نموذج التواصل", cancel: "إلغاء",
  deleteAccount: "حذف حسابي", deleteYes: "نعم، احذف كل شيء", deleteSure: "هل تريد حذف حسابك وجميع محادثاتك؟ لا يمكن التراجع عن ذلك.",
  deleteSignIn: "سجّل الدخول أولًا، ثم عُد إلى هذه الصفحة لحذف حسابك.", deleted: "تم حذف حسابك ومحادثاتك.",
  err_delete: "تعذّر حذف حسابك. حاول مجددًا أو تواصل معنا.",
  model: "النموذج", newChat: "محادثة جديدة", placeholder: "اسأل CoreOs.ai", send: "إرسال", stop: "إيقاف",
  menu: "القائمة", close: "إغلاق", recent: "المحادثات الأخيرة", noChats: "ستظهر محادثاتك هنا.",
  err_chats: "تعذّر تحميل محادثاتك.", err_chat: "تعذّر فتح المحادثة. حاول مجددًا.",
  morning: "صباح الخير", afternoon: "مساء الخير", evening: "مساء الخير",
  effort: "الجهد", low: "منخفض", medium: "متوسط", high: "عالٍ",
  lowAbout: "إجابات قصيرة وسريعة", mediumAbout: "متوازن لمعظم الأسئلة", highAbout: "إجابات متأنية وأكثر تفصيلًا",
  thinking: "يفكّر", loading: "جارٍ التحميل", retry: "حاول مجددًا",
  you: "أنت", stopped: "تم الإيقاف", truncated: "انقطع الرد قبل اكتماله. اطلب المتابعة.",
  verano: "محادثة يومية سريعة", aurelis: "تفكير وتحليل أعمق", calyx: "كتابة وأفكار وتسويق",
  err_offline: "أنت غير متصل بالإنترنت. تحقق من الاتصال وحاول مجددًا.",
  err_failed: "تعذّر إكمال الرد. حاول مجددًا.",
  err_busy: "الذكاء الاصطناعي مشغول الآن. حاول بعد قليل.",
  err_user_limit: "استخدمت رسائل اليوم لهذا النموذج، والحد هو {limit}. جرّب نموذجًا آخر أو عُد غدًا.",
  err_global_cap: "وصل CoreOs.ai إلى حد اليوم. عُد غدًا من فضلك.",
  err_paused: "الذكاء الاصطناعي متوقف مؤقتًا. حاول لاحقًا.",
  err_not_configured: "لم يتم إعداد الذكاء الاصطناعي بعد.",
  err_too_long: "الرسالة طويلة جدًا. الحد الأقصى {limit} حرف.",
  err_session: "سجّل الدخول مرة أخرى من فضلك.",
  err_email: "تعذّر إرسال الرمز. تحقق من البريد وحاول مجددًا.",
  err_email_wait: "طُلبت رموز كثيرة. انتظر دقيقة ثم حاول مجددًا.",
  err_code: "الرمز غير صحيح أو انتهت صلاحيته.",
  err_load: "تعذّر تحميل حسابك.",
  demo: "نسخة تجريبية بردود جاهزة. لا يُرسل أو يُحفظ أي شيء. ادخل بأي بريد والرمز 123456.",
  setup: "هذه النسخة غير مرتبطة بـ Supabase بعد. املأ الملف chat/.env.local.",
};

export const strings: Record<Lang, Record<Key, string>> = { ar, en };
export type T = (key: Key, limit?: number) => string;
export const translator = (lang: Lang): T => (key, limit) =>
  strings[lang][key].replace("{limit}", limit === undefined ? "" : String(limit));

export const readLang = (): Lang => {
  try { return localStorage.getItem("lang") === "ar" ? "ar" : "en"; } catch { return "en"; }
};

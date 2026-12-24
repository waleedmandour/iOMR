/**
 * Bilingual UI strings (English / Arabic) for the student PWA.
 * The language persists in localStorage; Arabic switches the document to
 * right-to-left. No external font or CDN is used (offline constraint):
 * Arabic falls back to system fonts.
 */
import { createContext, useContext } from "react";

export type Lang = "en" | "ar";

const en = {
  appTitle: "iOMR",
  appTag: "student marking · offline · on-device",
  langName: "English",
  otherLangName: "العربية",
  langHeading: "Language",

  tabHome: "Home",
  tabUnlock: "Unlock",
  tabScan: "Scan",
  tabReview: "Review",
  tabResults: "Results",
  tabSettings: "Settings",

  homeTitle: "Mark your paper answer sheet",
  homeStep1: "Ask your teacher for the .omrkey answer-key file and the Unlock QR page.",
  homeStep2: "Open Unlock, import the file, then scan the QR once. This saves the marking key on this device only.",
  homeStep3: "After the test, photograph your answer sheet and open Scan. Bubbles and digit grids are read on-device; handwritten answers are recognised literally and shown to you for confirmation.",
  homeStep4: "Check everything in Review, then export the result for your teacher. Nothing is marked without you seeing it.",
  homeUnlocked: (n: number): string => `${n} assessment${n === 1 ? "" : "s"} unlocked on this device.`,
  homeNoneUnlocked: "No assessment unlocked yet. Start at Unlock.",
  homeStart: "Start: Unlock",
  homeScan: "Scan a sheet",

  importTitle: "1 · Import the answer-key bundle (.omrkey)",
  importHint: "The file is encrypted; nothing in it is readable until this device holds the unlock key.",
  qrTitle: "2 · Scan the Unlock QR (one photo of the printed page)",
  qrHint: "The QR carries the unlock key. The key stays on this device.",
  pendingBundles: (names: string): string => `Pending bundles: ${names}`,
  listTitle: "Unlocked assessments",
  thAssessment: "Assessment",
  thTemplate: "Template",
  thStatus: "Status",
  thKey: "Key",
  statusUnlocked: "unlocked",
  statusPendingQr: "pending QR",
  statusSignatureInvalid: "signature invalid",
  keyOnDevice: "on device",
  noKey: "-",
  nothingImported: "Nothing imported yet.",

  unlockedTemplate: (n: number, title: string): string => `Unlocked template ${n}: ${title}`,
  noBundleYet: (n: number): string => `No imported bundle for template ${n} yet. Import the .omrkey file first.`,
  unlockFailed: (msg: string): string => `Unlock failed: ${msg}`,
  importedUnlocked: (n: number): string => `Imported and unlocked template ${n}.`,
  importedPending: (n: number): string => `Imported bundle for template ${n}. Now scan the Unlock QR on the Unlock page to unlock marking.`,
  importFailed: (msg: string): string => `Import failed: ${msg}`,
  noUnlockQrInPhoto: "No Unlock QR found in that photo. Photograph the whole Unlock QR page straight-on and retake.",
  templateNoBundle: (n: number): string => `Template ${n} has no imported bundle yet. Import the .omrkey file first, then scan again.`,
  qrScanFailed: (msg: string): string => `QR scan failed: ${msg}`,
  sigWarning: " (warning: signature invalid)",

  scanTitle: "Scan the filled answer sheet",
  scanStep1: "Pick the assessment (unlocked on this device):",
  chooseAssessment: "Choose an assessment",
  scanStep2: "Photograph the sheet straight-on: all four dark corner squares visible, even light, no shadows.",
  pickAssessmentFirst: "Pick an assessment first (unlock one at the Unlock tab).",
  notUnlockedYet: "That template is not unlocked yet.",
  manifestMissing: "Sheet manifest missing. Re-import the .omrkey bundle (it embeds the manifest).",
  stageReadingPhoto: "Reading the photo…",
  stageFindingMarkers: "Finding corner markers…",
  stageReadingHandwriting: "Reading handwriting…",
  ocrNotReady: "The handwriting recogniser is not downloaded yet. Finish bubbles now, download the model in Settings, then re-scan or type answers in Review.",
  scanFailed: (msg: string): string => `Scan failed: ${msg}`,
  measured: (px: number): string => `Measured ${px.toFixed(1)} px/mm`,
  bubbleGatePass: (n: number): string => `bubble gate PASS (≥ ${n})`,
  bubbleGateFail: (n: number): string => `below bubble gate (${n})`,
  handwritingGatePass: (n: number): string => `handwriting gate PASS (≥ ${n})`,
  handwritingGateFail: (n: number): string => `handwriting gate FAIL (≤ ${n}), crops skipped`,
  ocrCardTitle: "Handwriting recogniser",
  ocrReady: "Model cached on this device. Handwriting reads offline.",
  ocrHint: "One-time ~64 MB download (in Settings). Bubble marking works without it; handwritten answers are typed in Review instead.",

  reviewNothingTitle: "Nothing to review",
  reviewNothingBody: "Scan a sheet first. Every reading is shown here before it is recorded.",
  reviewTitle: "Review: nothing is recorded until you confirm",
  reviewZoneRules: "Zone rules: bubbles with exactly one (or zero) marks are auto-confirmed; double marks are flagged. Handwritten answers are ALWAYS review-first (D-26).",
  studentId: "Student ID",
  section: "Section",
  uncertainChip: "uncertain: tap digits",
  mcqTitle: (n: number): string => `Multiple choice (${n})`,
  chipAuto: "auto",
  chipReview: "REVIEW",
  chipFaint: "faint or partly erased — check with the teacher",
  handwrittenTitle: "Handwritten answers: confirm the literal reading",
  handwrittenHint: "No spell correction. What you confirm is what is graded (missing spelling = wrong, like the exam).",
  blankInk: (pct: string): string => `blank (ink ${pct}%)`,
  matchesKey: "matches key",
  notMatchesKey: "does not match key",
  typeAnswerPlaceholder: "type the answer as written",
  lowResPlaceholder: "resolution too low: type what the student wrote",
  confirmAndSave: "Confirm and record result",
  savedHint: "Saved on this device only; export at Results.",

  resultsTitle: (n: number): string => `Recorded results (${n})`,
  resultsEmpty: "No results yet. Scan and confirm a sheet first.",
  thStudentId: "Student ID",
  thSection: "Section",
  thScore: "Score",
  thReviewItems: "Review items",
  exportJson: "JSON",
  exportCsv: "Export CSV for teacher",
  exportNote: "The JSON and CSV exports always include full marks and answers - they are the files your teacher imports.",
  exportNoteWithheld: "Assessments whose marks your teacher withholds export your readings only (answers and review flags, no scores). Your teacher's app re-grades them with its own answer key.",
  scoreWithheld: "withheld",

  scanLinkUnlocked: (n: number): string => `Assessment ${n} is ready - go to Scan and photograph your answer sheet.`,
  scanLinkInvalid: "That scan code is not valid. Ask your teacher for a fresh Scan QR page.",
  withheldNotice: "Answers recorded. Your teacher will review the class results and share your marks.",
  scoreTitle: "Your result",
  scoreOf: (total: number, max: number): string => `${total} / ${max}`,
  correctLabel: "correct",
  wrongLabel: "wrong",
  unansweredLabel: "unanswered",
  reviewPendingNote: "flagged readings for your teacher",
  scoreSavedNote: "Saved on this device only. Export the JSON or CSV file so your teacher can archive your details.",
  scoreDismiss: "Hide this summary",

  settingsModelTitle: "Handwriting recogniser (offline model)",
  settingsModelDesc: "TrOCR-small q8, ~64 MB, self-hosted with this app (no third-party server). Downloaded once, cached by the service worker, then fully offline (D-9).",
  downloadModel: "Download model (~64 MB)",
  modelCached: "Model cached",
  clearTitle: "Clear all local data",
  clearDesc: "Removes recorded results, unlocked bundles and keys, settings, cached model files and the service worker caches. Nothing is ever uploaded, so this erases everything.",
  clearBtn: "Clear everything",
  allCleared: "All local data cleared.",
  aboutHeading: "About",
  aboutText: "iOMR: privacy-first offline paper-assessment marking. Review-first marking (D-26); literal handwriting reading without spell correction (D-10). Not affiliated with or endorsed by IELTS, the British Council, IDP or Cambridge. Created by Dr. Waleed Mandour, 2026.",

  footer: "No photo, text or report ever leaves this device. No server, no telemetry. Created by Dr. Waleed Mandour, 2026.",
};

export type Dict = typeof en;

const ar: Dict = {
  appTitle: "iOMR",
  appTag: "تصحيح الطالب · دون اتصال · على الجهاز",
  langName: "العربية",
  otherLangName: "English",
  langHeading: "اللغة",

  tabHome: "الرئيسية",
  tabUnlock: "فتح التصحيح",
  tabScan: "المسح",
  tabReview: "المراجعة",
  tabResults: "النتائج",
  tabSettings: "الإعدادات",

  homeTitle: "صحّح ورقة الإجابة الورقية الخاصة بك",
  homeStep1: "اطلب من معلمك ملف مفتاح الإجابات (.omrkey) وصفحة رمز QR لفتح التصحيح.",
  homeStep2: "افتح صفحة «فتح التصحيح»، واستورد الملف، ثم امسح رمز QR مرة واحدة. يُحفظ مفتاح التصحيح على هذا الجهاز فقط.",
  homeStep3: "بعد الاختبار، صوّر ورقة الإجابة وافتح صفحة «المسح». تُقرأ الدوائر وشبكات الأرقام على الجهاز نفسه، وتُقرأ الإجابات المكتوبة بخط اليد حرفياً وتُعرض عليك للتأكيد.",
  homeStep4: "راجع كل شيء في صفحة «المراجعة» ثم صدّر النتيجة لمعلمك. لا يُسجَّل شيء دون أن تراه بنفسك.",
  homeUnlocked: (n: number): string => `يوجد ${n} اختبار مفتوح على هذا الجهاز.`,
  homeNoneUnlocked: "لا يوجد اختبار مفتوح بعد. ابدأ من صفحة «فتح التصحيح».",
  homeStart: "ابدأ: فتح التصحيح",
  homeScan: "امسح ورقة ضوئياً",

  importTitle: "1 · استورد ملف مفتاح الإجابات (.omrkey)",
  importHint: "الملف مشفّر، ولا يمكن قراءة أي شيء فيه حتى يحمل هذا الجهاز مفتاح الفتح.",
  qrTitle: "2 · امسح رمز QR لفتح التصحيح (صورة واحدة للصفحة المطبوعة)",
  qrHint: "يحمل الرمز مفتاح الفتح، ويبقى المفتاح على هذا الجهاز.",
  pendingBundles: (names: string): string => `ملفات بانتظار الرمز: ${names}`,
  listTitle: "الاختبارات المفتوحة",
  thAssessment: "الاختبار",
  thTemplate: "القالب",
  thStatus: "الحالة",
  thKey: "المفتاح",
  statusUnlocked: "مفتوح",
  statusPendingQr: "بانتظار رمز QR",
  statusSignatureInvalid: "التوقيع غير صالح",
  keyOnDevice: "على الجهاز",
  noKey: "-",
  nothingImported: "لم يُستورد شيء بعد.",

  unlockedTemplate: (n: number, title: string): string => `تم فتح القالب ${n}: ${title}`,
  noBundleYet: (n: number): string => `لا يوجد ملف مستورد للقالب ${n} بعد. استورد ملف .omrkey أولاً.`,
  unlockFailed: (msg: string): string => `فشل الفتح: ${msg}`,
  importedUnlocked: (n: number): string => `تم استيراد القالب ${n} وفتحه.`,
  importedPending: (n: number): string => `تم استيراد ملف القالب ${n}. امسح الآن رمز QR لفتح التصحيح من صفحة «فتح التصحيح».`,
  importFailed: (msg: string): string => `فشل الاستيراد: ${msg}`,
  noUnlockQrInPhoto: "لم يُعثر على رمز الفتح في تلك الصورة. صوّر صفحة الرمز كاملة من الأعلى مباشرة وأعد المحاولة.",
  templateNoBundle: (n: number): string => `القالب ${n} ليس له ملف مستورد بعد. استورد ملف .omrkey أولاً ثم امسح مجدداً.`,
  qrScanFailed: (msg: string): string => `فشل مسح الرمز: ${msg}`,
  sigWarning: " (تحذير: التوقيع غير صالح)",

  scanTitle: "امسح ورقة الإجابة الممتلئة",
  scanStep1: "اختر الاختبار (المفتوح على هذا الجهاز):",
  chooseAssessment: "اختر اختباراً",
  scanStep2: "صوّر الورقة من الأعلى مباشرة: تظهر المربعات الداكنة الأربع في الزوايا، بإضاءة متساوية ودون ظلال.",
  pickAssessmentFirst: "اختر اختباراً أولاً (افتح واحداً من صفحة «فتح التصحيح»).",
  notUnlockedYet: "هذا القالب غير مفتوح بعد.",
  manifestMissing: "ملف التخطيط مفقود. أعد استيراد ملف .omrkey (الملف يتضمن التخطيط).",
  stageReadingPhoto: "جارٍ قراءة الصورة…",
  stageFindingMarkers: "جارٍ إيجاد علامات الزوايا…",
  stageReadingHandwriting: "جارٍ قراءة الخط اليدوي…",
  ocrNotReady: "مُعرّف الخط اليدوي غير منزّل بعد. أكمل الدوائر الآن، ونزّل النموذج من «الإعدادات»، ثم أعد المسح أو اكتب الإجابات في «المراجعة».",
  scanFailed: (msg: string): string => `فشل المسح: ${msg}`,
  measured: (px: number): string => `الدقة ${px.toFixed(1)} بكسل/مم`,
  bubbleGatePass: (n: number): string => `الدوائر: ناجحة (≥ ${n})`,
  bubbleGateFail: (n: number): string => `أقل من حد الدوائر (${n})`,
  handwritingGatePass: (n: number): string => `الخط اليدوي: ناجح (≥ ${n})`,
  handwritingGateFail: (n: number): string => `الخط اليدوي: غير كافٍ (≤ ${n})، تم تخطي المقاطع`,
  ocrCardTitle: "مُعرّف الخط اليدوي",
  ocrReady: "النموذج محفوظ على هذا الجهاز. قراءة الخط اليدوي تعمل دون اتصال.",
  ocrHint: "تنزيل لمرة واحدة (~64 ميجابايت) من «الإعدادات». تصحيح الدوائر يعمل بدونه، وتُكتب الإجابات اليدوية في «المراجعة».",

  reviewNothingTitle: "لا يوجد ما تتم مراجعته",
  reviewNothingBody: "امسح ورقة أولاً. تُعرض كل قراءة هنا قبل تسجيلها.",
  reviewTitle: "مراجعة: لا يُسجَّل شيء حتى تؤكد",
  reviewZoneRules: "قواعد المناطق: الدوائر ذات علامة واحدة (أو صفر) تُعتمد تلقائياً، والعلامتان تُبلَّغان للمراجعة. الإجابات المكتوبة بخط اليد تمر بالمراجعة دائماً (D-26).",
  studentId: "رقم الطالب",
  section: "الشعبة",
  uncertainChip: "غير مؤكد: انقر الأرقام",
  mcqTitle: (n: number): string => `أسئلة متعددة الخيارات (${n})`,
  chipAuto: "تلقائي",
  chipReview: "مراجعة",
  chipFaint: "خفيف أو ممحو جزئياً — راجعه مع المعلم",
  handwrittenTitle: "الإجابات المكتوبة بخط اليد: أكّد القراءة الحرفية",
  handwrittenHint: "لا تصحيح إملائي. ما تؤكده هو ما يُصحَّح (الإملاء الناقص يُحتسب خطأً، كما في الاختبار).",
  blankInk: (pct: string): string => `فارغة (حبر ${pct}%)`,
  matchesKey: "تطابق المفتاح",
  notMatchesKey: "لا يطابق المفتاح",
  typeAnswerPlaceholder: "اكتب الإجابة كما كُتبت",
  lowResPlaceholder: "الدقة منخفضة: اكتب ما كتبه الطالب",
  confirmAndSave: "تأكيد وتسجيل النتيجة",
  savedHint: "تُحفظ على هذا الجهاز فقط؛ الصدّار من صفحة «النتائج».",

  resultsTitle: (n: number): string => `النتائج المسجّلة (${n})`,
  resultsEmpty: "لا نتائج بعد. امسح ورقة وأكّدها أولاً.",
  thStudentId: "رقم الطالب",
  thSection: "الشعبة",
  thScore: "الدرجة",
  thReviewItems: "عناصر المراجعة",
  exportJson: "JSON",
  exportCsv: "تصدير CSV للمعلم",
  exportNote: "ملفات JSON و CSV تتضمن دائماً الدرجات والإجابات كاملة - وهي الملفات التي يستوردها معلمك.",
  exportNoteWithheld: "الاختبارات التي يحتجب معلمك درجاتها تُصدَّر بقراءاتك فقط (الإجابات وعلامات المراجعة، دون درجات)، ويعيد تطبيق المعلم تصحيحها بمفتاحه الخاص على جهازه.",
  scoreWithheld: "مُحتجَبة",

  scanLinkUnlocked: (n: number): string => `الاختبار ${n} جاهز - انتقل إلى «المسح» وصوّر ورقة إجابتك.`,
  scanLinkInvalid: "رمز المسح غير صالح. اطلب من معلمك صفحة رمز مسح جديدة.",
  withheldNotice: "تم تسجيل الإجابات. سيراجع معلمك نتائج الصف ويشاركك درجاتك.",
  scoreTitle: "نتيجتك",
  scoreOf: (total: number, max: number): string => `${total} / ${max}`,
  correctLabel: "صحيحة",
  wrongLabel: "خطأ",
  unansweredLabel: "بلا إجابة",
  reviewPendingNote: "قراءة مُبلَّغة للمراجعة لدى معلمك",
  scoreSavedNote: "محفوظة على هذا الجهاز فقط. صدّر ملف JSON أو CSV ليتسنى لمعلمك أرشفة بياناتك.",
  scoreDismiss: "إخفاء هذا الملخص",

  settingsModelTitle: "مُعرّف الخط اليدوي (نموذج دون اتصال)",
  settingsModelDesc: "TrOCR-small q8، بحجم ~64 ميجابايت، مستضاف مع هذا التطبيق (لا خادم خارجي). يُنزَّل مرة واحدة، ويخزّنه عامل الخدمة، ثم يعمل دون اتصال بالكامل (D-9).",
  downloadModel: "تنزيل النموذج (~64 ميجابايت)",
  modelCached: "النموذج محفوظ",
  clearTitle: "مسح كل البيانات المحلية",
  clearDesc: "يزيل النتائج المسجّلة، والملفات والمفاتيح المفتوحة، والإعدادات، وملفات النموذج المخزّنة، وذاكرة عامل الخدمة. لا يُرسل أي شيء أبداً، لذا هذا يمسح كل شيء.",
  clearBtn: "مسح كل شيء",
  allCleared: "تم مسح جميع البيانات المحلية.",
  aboutHeading: "حول التطبيق",
  aboutText: "iOMR: تصحيح أوراق الاختبار دون اتصال وبخصوصية أولاً. المراجعة قبل التسجيل (D-26)، وقراءة حرفية للخط اليدوي دون تصحيح إملائي (D-10). غير منتسب إلى أو معتمد من IELTS أو British Council أو IDP أو Cambridge. أنشأه د. وليد منصور، 2026.",

  footer: "لا تغادر أي صورة أو نص أو تقرير هذا الجهاز أبداً. لا خادم ولا تتبّع. أنشأه د. وليد منصور، 2026.",
};

export const dictionaries: Record<Lang, Dict> = { en, ar };

const LS_KEY = "iomr.lang";

export function getLang(): Lang {
  try {
    const v = localStorage.getItem(LS_KEY);
    if (v === "ar" || v === "en") return v;
  } catch {
    /* fallthrough */
  }
  return "en";
}

export function storeLang(lang: Lang): void {
  try {
    localStorage.setItem(LS_KEY, lang);
  } catch {
    /* ignore */
  }
}

/** Translation context: the active dictionary. */
export const TContext = createContext<Dict>(en);
export const useT = (): Dict => useContext(TContext);

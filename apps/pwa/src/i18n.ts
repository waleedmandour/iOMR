/**
 * Bilingual UI strings (English / Arabic) for the student PWA.
 * The language persists in localStorage; Arabic switches the document to
 * right-to-left. No external font or CDN is used (offline constraint):
 * Arabic falls back to system fonts.
 */
import { createContext, useContext } from "react";

export type Lang = "en" | "ar";

/**
 * Arabic plural categories (Intl.PluralRules "ar"): zero, one, two, few
 * (3-10), many (11-99), other (100+). One selector, used by every Arabic
 * string that embeds a count — no more "one form for every number".
 */
const arPluralRules = new Intl.PluralRules("ar");
export type ArCategory = ReturnType<typeof arPluralRules.select>;
function arCategory(n: number): ArCategory {
  return arPluralRules.select(n);
}

const en = {
  appTitle: "iOMR",
  appTag: "offline sheet marking · on-device · Teacher Mode",
  langName: "English",
  otherLangName: "العربية",
  langHeading: "Language",

  tabHome: "Home",
  tabUnlock: "Unlock",
  tabScan: "Scan",
  tabReview: "Review",
  tabResults: "Results",
  tabSettings: "Settings",
  tabTeacher: "Teacher Mode",

  teacherTitle: "Teacher Mode: scan a whole class",
  teacherSubtitle: "Pair this phone with your teacher desktop app once, then scan a stack of answer sheets. The phone never holds an answer key - the desktop grades. Submissions are encrypted to your desktop's key; the relay holds ciphertext only and deletes it on receipt.",
  teacherLockedInactivity: "Teacher Mode locked after 5 minutes of inactivity. Unlock to continue.",
  teacherGateIntro: "Protect Teacher Mode on this device. Use a passkey (fingerprint or face) when available, or a 6-digit PIN. Wrong PIN entries lock the gate temporarily.",
  teacherUsePasskey: "Use a passkey (fingerprint / face)",
  teacherPinLabel: "6-digit PIN",
  teacherPinConfirm: "Repeat the PIN",
  teacherSavePin: "Save PIN",
  teacherPinDigits: "The PIN must be exactly 6 digits.",
  teacherPinMismatch: "The two PINs do not match.",
  teacherPasskeyFailed: (m: string): string => `Passkey setup failed${m ? ` (${m})` : ""}. Use the 6-digit PIN instead.`,
  teacherPinWrong: (n: number): string => `Wrong PIN. ${n} failed attempt${n === 1 ? "" : "s"}.`,
  teacherLockedFor: (s: number): string => `Locked - try again in ${s} s.`,
  teacherUnlockPasskey: "Unlock with passkey",
  teacherUnlockBtn: "Unlock",
  teacherPairHint: "On the desktop app open Teacher Mode, show the pairing QR, and photograph it here. The QR expires after 2 minutes - generate a fresh one if it is late.",
  teacherPairInvalid: "That is not a valid iOMR pairing QR. Check the expiry on the desktop and try a fresh one.",
  teacherPairRejected: (m: string): string => `The pairing was rejected (${m}). Generate a fresh QR on the desktop.`,
  teacherPairFailed: (m: string): string => `Pairing failed: ${m}`,
  teacherPairNoSpec: "This pairing does not carry the sheet layout. Generate a fresh pairing QR on the desktop.",
  teacherPairedAs: (name: string): string => `Paired: ${name}`,
  teacherStartCamera: "Start scanning",
  teacherStopCamera: "Stop",
  teacherCaptureNow: "Capture now",
  teacherSendWaiting: "Send waiting now",
  teacherUnpair: "Unpair device",
  teacherLive: (pxmm: string): string => `Reading (${pxmm} px/mm)`,
  teacherBlurry: "hold steady - focus is low",
  teacherShowAllCorners: "Show all four corner squares",
  teacherTooFar: "Move closer - bubbles are too small to read reliably.",
  teacherQualityReject: (why: string): string => `Sheet rejected: ${why}.`,
  teacherGradingFrames: "Holding 3 frames for consensus…",
  teacherFrameDisagree: "Frames disagree — affected rows go to review.",
  teacherDuplicate: (id: string): string => `Student ID ${id} was already captured - sheet skipped.`,
  teacherCameraFailed: (m: string): string => `Camera could not start: ${m}. Allow camera access and try again.`,
  teacherPhotoInput: "Scan a photo instead (no camera needed - works with printed photos too)",
  teacherPhotoFailed: (m: string): string => `Could not read that photo: ${m}`,
  teacherCaptured: (n: number): string => `Captured ${n}`,
  teacherLastId: (id: string): string => `Last Student ID: ${id}`,
  teacherSessionCount: (n: number): string => `Captured this session: ${n}`,
  teacherOnline: "online",
  teacherOffline: "offline - captures are queued on this device and sent automatically",
  teacherWaiting: (n: number): string => `waiting to send: ${n}`,
  teacherSent: (n: number): string => `sent: ${n}`,
  teacherRowQueued: "queued",
  teacherRowDuplicate: "duplicate - skipped",
  teacherRowUncertain: "uncertain ID - flagged",
  teacherPrivacyNote: "What is sent: encrypted readings of the sheet (bubbles, shaded digits, written-answer crops) to your paired desktop, via a relay that stores ciphertext only and deletes it when the desktop confirms receipt. No answer key is on this phone; no scores come back here.",

  teacherConsentTitle: "Send answer readings to your desktop?",
  teacherConsentStep1: "Scan the stack. Each sheet is captured when sharp and steady, and is saved on this phone first.",
  teacherConsentStep2: (host: string): string => `When you agree, each reading is encrypted to your desktop's key and sent through the relay server at ${host}. No answer key is on this phone.`,
  teacherConsentStep3: "Your desktop decrypts, grades and saves the results. The relay deletes its copy of each sheet once the desktop confirms receipt, or after 24 hours at the latest.",
  teacherConsentWhy: "Results appear on your desktop while it is online.",
  teacherConsentOk: "Agree and send encrypted",
  teacherConsentDecline: "Not now",
  teacherConsentPaused: "Sending is paused: scanned sheets are kept on this phone until you agree above. Nothing leaves this device before that.",

  homeTitle: "Mark your paper answer sheet",
  homeStep1: "Ask your teacher for the .omrkey answer-key file and the Unlock QR page.",
  homeStep2: "Open Unlock, import the file, then scan the QR once. This saves the marking key on this device only.",
  homeStep3: "After the test, photograph your answer sheet and open Scan. Bubbles and digit grids are read on-device; handwritten answers are recognised literally and shown to you for confirmation.",
  homeStep4: "Check everything in Review, then export the result for your teacher. Nothing is marked without you seeing it.",
  homeUnlocked: (n: number): string => `${n} assessment${n === 1 ? "" : "s"} unlocked on this device.`,
  homeNoneUnlocked: "No assessment unlocked yet. Start at Unlock.",
  homeStart: "Start: Unlock",
  homeScan: "Scan a sheet",

  homeTeacherTitle: "Are you a teacher? Scan a whole class from one phone.",
  homeTeacherBody: "Pair this phone with your desktop app once (a signed pairing QR that expires after 2 minutes), then batch-scan a stack of answer sheets: each page is captured automatically when sharp and steady, and the readings travel encrypted to your desktop, where the grading happens. The phone never holds an answer key, and the relay stores ciphertext only.",
  homeTeacherBtn: "Open Teacher Mode",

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
  qualityLowRes: (n: number): string => `resolution too low (needs ${n} px/mm or more)`,
  qualityBlur: "the photo is blurred",
  qualityGlare: "glare is washing out the sheet",
  qualityReject: (why: string): string =>
    `Photo rejected: ${why}. Retake with all four corner markers visible, the whole sheet in frame, held steady, no glare.`,
  handwritingGatePass: (n: number): string => `handwriting gate PASS (≥ ${n})`,
  handwritingGateFail: (n: number): string => `handwriting gate FAIL (≤ ${n}), crops skipped`,
  ocrCardTitle: "Handwriting recogniser",
  ocrReady: "Model cached on this device. Handwriting reads offline.",
  ocrHint: "One-time ~64 MB download (in Settings). Bubble marking works without it; handwritten answers are typed in Review instead.",

  reviewNothingTitle: "Nothing to review",
  reviewNothingBody: "Scan a sheet first. Every reading is shown here before it is recorded.",
  reviewTitle: "Review: nothing is recorded until you confirm",
  reviewZoneRules: "How readings are graded: bubbles with exactly one (or zero) marks are auto-confirmed; double marks are flagged. Handwritten answers are ALWAYS review-first.",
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
  settingsModelDesc: "TrOCR-small q8, about 64 MB, self-hosted with this app (no third-party server). Downloaded once, cached by the app, then fully offline.",
  downloadModel: "Download model (~64 MB)",
  modelCached: "Model cached",
  clearTitle: "Clear all local data",
  clearDesc: "Removes recorded results, unlocked bundles and keys, settings, cached model files and the app's offline caches. Nothing is ever uploaded, so this erases everything.",
  clearBtn: "Clear everything",
  allCleared: "All local data cleared.",
  aboutHeading: "About",
  aboutText: "iOMR: privacy-first offline paper-assessment marking, plus an opt-in Teacher Mode that batch-scans a whole class for the teacher's desktop. Review-first marking; literal handwriting reading without spell correction. Not affiliated with or endorsed by IELTS, the British Council, IDP or Cambridge. Created by Dr. Waleed Mandour, 2026.",

  footer: "Student marking never connects: no photo, text or report leaves this device. Teacher Mode (opt-in) sends encrypted readings only, to your paired desktop, via a relay that stores ciphertext. No telemetry. Created by Dr. Waleed Mandour, 2026.",
};

export type Dict = typeof en;

const ar: Dict = {
  appTitle: "iOMR",
  appTag: "تصحيح أوراق الإجابة دون اتصال · على الجهاز · وضع المعلم",
  langName: "العربية",
  otherLangName: "English",
  langHeading: "اللغة",

  tabHome: "الرئيسية",
  tabUnlock: "فتح التصحيح",
  tabScan: "المسح الضوئي",
  tabReview: "المراجعة",
  tabResults: "النتائج",
  tabTeacher: "وضع المعلم",
  tabSettings: "الإعدادات",

  teacherTitle: "وضع المعلم: المسح الضوئي لصف كامل",
  teacherSubtitle: "اربط هذا الهاتف بتطبيق المعلم على الحاسوب مرة واحدة، ثم امسح رزمة أوراق الإجابة ضوئياً. الهاتف لا يحمل مفتاح الإجابات إطلاقاً - التصحيح يجري على الحاسوب. تُرسَل القراءات مشفّرة بمفتاح حاسوبك، ويحتفظ خادم الترحيل بالنص المشفر فقط ويحذفه عند تأكيد الاستلام.",
  teacherLockedInactivity: "أُقفل وضع المعلم بعد 5 دقائق من عدم النشاط. افتحه للمتابعة.",
  teacherGateIntro: "احمِ وضع المعلم على هذا الجهاز. استخدم مفتاح المرور (بصمة أو وجه) عند توفره، أو رقمًا سريًا من 6 أرقام. تؤدي المحاولات الخاطئة إلى قفل مؤقت.",
  teacherUsePasskey: "استخدام مفتاح المرور (بصمة / وجه)",
  teacherPinLabel: "الرمز السري (6 أرقام)",
  teacherPinConfirm: "أعد إدخال الرمز",
  teacherSavePin: "حفظ الرمز",
  teacherPinDigits: "يجب أن يتكون الرمز السري من 6 أرقام تماماً.",
  teacherPinMismatch: "الرقمان السريان غير متطابقين.",
  teacherPasskeyFailed: (m: string): string => `فشل إعداد مفتاح المرور${m ? ` (${m})` : ""}. استخدم الرمز السري من 6 أرقام بدلاً منه.`,
  teacherPinWrong: (n: number): string => `الرمز السري خاطئ. عدد المحاولات الفاشلة: ${n}.`,
  teacherLockedFor: (s: number): string => `مقفل - حاول مجدداً بعد ${s} ثانية.`,
  teacherUnlockPasskey: "فتح بمفتاح المرور",
  teacherUnlockBtn: "فتح",
  teacherPairHint: "افتح وضع المعلم في تطبيق الحاسوب، واعرض رمز الارتباط، ثم صوّره من هنا. ينتهي الرمز بعد دقيقتين - أنشئ رمزاً جديداً إذا تأخرت.",
  teacherPairInvalid: "هذا ليس رمز ارتباط iOMR صالحاً. تحقق من الانتهاء على الحاسوب وجرّب رمزاً جديداً.",
  teacherPairRejected: (m: string): string => `تم رفض الارتباط (${m}). أنشئ رمزاً جديداً على الحاسوب.`,
  teacherPairFailed: (m: string): string => `فشل الارتباط: ${m}`,
  teacherPairNoSpec: "لا يحمل هذا الارتباط تخطيط الورقة. أنشئ رمز ارتباط جديد على الحاسوب.",
  teacherPairedAs: (name: string): string => `مرتبط: ${name}`,
  teacherStartCamera: "بدء المسح الضوئي للأوراق",
  teacherStopCamera: "إيقاف",
  teacherCaptureNow: "التقاط الآن",
  teacherSendWaiting: "إرسال المعلّق الآن",
  teacherUnpair: "إلغاء الربط",
  teacherLive: (pxmm: string): string => `جارٍ القراءة (${pxmm} بكسل/مم)`,
  teacherBlurry: "ثبّت اليد - الوضوح منخفض",
  teacherShowAllCorners: "أظهر مربعات الزوايا الأربعة",
  teacherTooFar: "اقترب أكثر - الدوائر صغيرة جدًا لقراءتها قراءةً موثوقة.",
  teacherQualityReject: (why: string): string => `تم رفض الورقة: ${why}.`,
  teacherGradingFrames: "جارٍ تثبيت ثلاثة إطارات للتأكيد…",
  teacherFrameDisagree: "الإطارات غير متفقة — الصفوف المتأثرة تُحال إلى المراجعة.",
  teacherDuplicate: (id: string): string => `رقم الطالب ${id} أُمسح مسبقاً - تم تجاهل الورقة.`,
  teacherCameraFailed: (m: string): string => `تعذر تشغيل الكاميرا: ${m}. اسمح بالوصول إلى الكاميرا وحاول مجدداً.`,
  teacherPhotoInput: "المسح الضوئي لصورة بدلاً من الكاميرا (يعمل مع الصور المطبوعة أيضاً)",
  teacherPhotoFailed: (m: string): string => `تعذرت قراءة الصورة: ${m}`,
  teacherCaptured: (n: number): string => {
    const c = arCategory(n);
    if (c === "one") return "أُمسحت ورقة واحدة";
    if (c === "two") return "أُمسحت ورقتان";
    return `عدد الأوراق الممسوحة: ${n}`;
  },
  teacherLastId: (id: string): string => `آخر رقم طالب: ${id}`,
  teacherSessionCount: (n: number): string => {
    const c = arCategory(n);
    if (c === "zero") return "لم تُمسح أي ورقة في هذه الجلسة";
    if (c === "one") return "أُمسحت ورقة واحدة في هذه الجلسة";
    if (c === "two") return "أُمسحت ورقتان في هذه الجلسة";
    return `عدد الأوراق الممسوحة في هذه الجلسة: ${n}`;
  },
  teacherOnline: "متصل",
  teacherOffline: "غير متصل - تُحفَظ عمليات المسح الضوئي على هذا الجهاز وتُرسل تلقائياً",
  teacherWaiting: (n: number): string => {
    const c = arCategory(n);
    if (c === "zero") return "لا شيء بانتظار الإرسال";
    if (c === "one") return "ورقة واحدة بانتظار الإرسال";
    if (c === "two") return "ورقتان بانتظار الإرسال";
    return `${n} أوراق بانتظار الإرسال`;
  },
  teacherSent: (n: number): string => {
    const c = arCategory(n);
    if (c === "zero") return "لم تُرسل أي ورقة بعد";
    if (c === "one") return "أُرسلت ورقة واحدة";
    if (c === "two") return "أُرسلت ورقتان";
    return `عدد الأوراق المرسلة: ${n}`;
  },
  teacherRowQueued: "في قائمة الإرسال",
  teacherRowDuplicate: "مكرر - تم التجاهل",
  teacherRowUncertain: "رقم غير مؤكد - مُعلَّم للمراجعة",
  teacherPrivacyNote: "ما يُرسَل: قراءات مشفّرة للورقة (الدوائر، الأرقام المظللة، صور الإجابات المكتوبة) إلى حاسوبك المرتبط، عبر خادم الترحيل الذي يحتفظ بالنص المشفر فقط ويحذفه عند تأكيد الاستلام. لا يوجد مفتاح إجابات على هذا الهاتف، ولا تعود أي درجات إلى هنا.",

  teacherConsentTitle: "إرسال قراءات الإجابات إلى حاسوبك؟",
  teacherConsentStep1: "امسح رزمة الأوراق ضوئياً. تُلتقط كل ورقة تلقائياً عند ثبات الصورة ووضوحها، وتُحفَظ أولاً على هذا الهاتف.",
  teacherConsentStep2: (host: string): string => `عند موافقتك، تُشفَّر كل قراءة بمفتاح حاسوبك وتُرسَل عبر خادم الترحيل على ${host}. لا يوجد مفتاح إجابات على هذا الهاتف.`,
  teacherConsentStep3: "يفكّ حاسوبك التشفير ويصحّح الإجابات ويحفظ النتائج. يحذف خادم الترحيل نسخته من كل ورقة فور تأكيد الحاسوب استلامها، أو بعد 24 ساعة كحدّ أقصى.",
  teacherConsentWhy: "تظهر النتائج على حاسوبك عند اتصاله بالإنترنت.",
  teacherConsentOk: "أوافق على الإرسال المشفّر",
  teacherConsentDecline: "ليس الآن",
  teacherConsentPaused: "الإرسال متوقف: تُحفَظ الأوراق الممسوحة ضوئياً على هذا الهاتف إلى أن توافق أعلاه، ولا يغادر أي شيء هذا الجهاز قبل ذلك.",

  homeTitle: "صحّح ورقة إجابتك الورقية",
  homeStep1: "اطلب من معلمك ملف مفتاح الإجابات (.omrkey) وصفحة رمز QR لفتح التصحيح.",
  homeStep2: "افتح صفحة «فتح التصحيح»، واستورد الملف، ثم امسح رمز QR ضوئياً مرة واحدة. يُحفظ مفتاح التصحيح على هذا الجهاز فقط.",
  homeStep3: "بعد الاختبار، صوّر ورقة الإجابة وافتح صفحة «المسح الضوئي». تُقرأ الدوائر وشبكات الأرقام على الجهاز نفسه، وتُقرأ الإجابات المكتوبة بخط اليد حرفياً وتُعرض عليك للتأكيد.",
  homeStep4: "راجع كل شيء في صفحة «المراجعة» ثم صدّر النتيجة لمعلمك. لا يُسجَّل شيء دون أن تراه بنفسك.",
  homeUnlocked: (n: number): string => {
    const c = arCategory(n);
    if (c === "one") return "يوجد اختبار واحد مفتوح على هذا الجهاز.";
    if (c === "two") return "يوجد اختباران مفتوحان على هذا الجهاز.";
    if (c === "few") return `توجد ${n} اختبارات مفتوحة على هذا الجهاز.`;
    return `يوجد ${n} اختباراً مفتوحاً على هذا الجهاز.`;
  },
  homeNoneUnlocked: "لا يوجد اختبار مفتوح بعد. ابدأ من صفحة «فتح التصحيح».",
  homeStart: "ابدأ: فتح التصحيح",
  homeScan: "مسح ورقة ضوئياً",

  homeTeacherTitle: "هل أنت معلم؟ امسح أوراق الصف كاملاً ضوئياً من هاتف واحد.",
  homeTeacherBody: "اربط هذا الهاتف بتطبيق المعلم على الحاسوب مرة واحدة عبر رمز ارتباط موقّع تنتهي صلاحيته بعد دقيقتين، ثم امسح رزمة أوراق الإجابة ضوئياً: تُلتقط كل ورقة تلقائياً عند ثبات الصورة ووضوحها، وتُرسَل القراءات مشفّرة إلى الحاسوب حيث يجري التصحيح. الهاتف لا يحمل مفتاح الإجابات، وخادم الترحيل يحتفظ بالنص المشفر فقط.",
  homeTeacherBtn: "افتح وضع المعلم",

  importTitle: "1 · استورد ملف مفتاح الإجابات (.omrkey)",
  importHint: "الملف مشفّر، ولا يمكن قراءة أي شيء فيه حتى يحمل هذا الجهاز مفتاح الفتح.",
  qrTitle: "2 · امسح رمز QR ضوئياً لفتح التصحيح (صورة واحدة للصفحة المطبوعة)",
  qrHint: "يحمل الرمز مفتاح الفتح، ويبقى المفتاح على هذا الجهاز.",
  pendingBundles: (names: string): string => `ملفات بانتظار رمز QR: ${names}`,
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
  importedPending: (n: number): string => `تم استيراد ملف القالب ${n}. امسح رمز QR ضوئياً لفتح التصحيح من صفحة «فتح التصحيح».`,
  importFailed: (msg: string): string => `فشل الاستيراد: ${msg}`,
  noUnlockQrInPhoto: "لم يُعثر على رمز الفتح في تلك الصورة. صوّر صفحة الرمز كاملة من الأعلى مباشرة وأعد المحاولة.",
  templateNoBundle: (n: number): string => `القالب ${n} ليس له ملف مستورد بعد. استورد ملف .omrkey أولاً ثم امسح ضوئياً مجدداً.`,
  qrScanFailed: (msg: string): string => `فشل المسح الضوئي للرمز: ${msg}`,
  sigWarning: " (تحذير: التوقيع غير صالح)",

  scanTitle: "امسح ورقة الإجابة الممتلئة ضوئياً",
  scanStep1: "اختر الاختبار (المفتوح على هذا الجهاز):",
  chooseAssessment: "اختر اختباراً",
  scanStep2: "صوّر الورقة من الأعلى مباشرة: تظهر المربعات الداكنة الأربع في الزوايا، بإضاءة متساوية ودون ظلال.",
  pickAssessmentFirst: "اختر اختباراً أولاً (افتح واحداً من صفحة «فتح التصحيح»).",
  notUnlockedYet: "هذا القالب غير مفتوح بعد.",
  manifestMissing: "بيانات تخطيط الورقة مفقودة. أعد استيراد ملف .omrkey (الملف يتضمن التخطيط).",
  stageReadingPhoto: "جارٍ قراءة الصورة…",
  stageFindingMarkers: "جارٍ إيجاد علامات الزوايا…",
  stageReadingHandwriting: "جارٍ قراءة خط اليد…",
  ocrNotReady: "أداة التعرّف على خط اليد غير منزّلة بعد. أكمل تعبئة الدوائر الآن، ونزّل النموذج من «الإعدادات»، ثم أعد المسح الضوئي أو اكتب الإجابات في «المراجعة».",
  scanFailed: (msg: string): string => `فشل المسح الضوئي: ${msg}`,
  measured: (px: number): string => `الدقة ${px.toFixed(1)} بكسل/مم`,
  bubbleGatePass: (n: number): string => `الدوائر: مطابِقة (≥ ${n})`,
  bubbleGateFail: (n: number): string => `أقل من حد الدوائر (${n})`,
  qualityLowRes: (n: number): string => `الدقة منخفضة (مطلوب ${n} بكسل/مم أو أكثر)`,
  qualityBlur: "الصورة مهزّزة/غير واضحة",
  qualityGlare: "انعكاس الضوء يطمس الورقة",
  qualityReject: (why: string): string =>
    `تم رفض الصورة: ${why}. أعد التصوير مع إظهار مربعات الزوايا الأربعة، وتأطير الورقة كاملة، وثبات اليد، ودون انعكاس للضوء.`,
  handwritingGatePass: (n: number): string => `دقة خط اليد: مطابِقة (≥ ${n})`,
  handwritingGateFail: (n: number): string => `دقة خط اليد: غير كافية (≤ ${n})، تم تخطي المقاطع`,
  ocrCardTitle: "أداة التعرّف على خط اليد",
  ocrReady: "النموذج محفوظ على هذا الجهاز. تعمل قراءة خط اليد دون اتصال.",
  ocrHint: "تنزيل لمرة واحدة (~64 ميجابايت) من «الإعدادات». يعمل تصحيح الدوائر بدونه، وتُكتب الإجابات اليدوية في «المراجعة».",

  reviewNothingTitle: "لا شيء لمراجعته",
  reviewNothingBody: "امسح ورقة ضوئياً أولاً. تُعرض كل قراءة هنا قبل تسجيلها.",
  reviewTitle: "مراجعة: لا يُسجَّل شيء حتى تؤكد",
  reviewZoneRules: "قواعد تصنيف القراءات: الدوائر ذات علامة واحدة (أو بلا علامة) تُعتمد تلقائياً، والعلامتان تُرفعان للمراجعة. الإجابات المكتوبة بخط اليد تمر بالمراجعة دائماً.",
  studentId: "رقم الطالب",
  section: "الشعبة",
  uncertainChip: "غير مؤكد: انقر الأرقام",
  mcqTitle: (n: number): string => `أسئلة الاختيار من متعدد (${n})`,
  chipAuto: "تلقائي",
  chipReview: "مراجعة",
  chipFaint: "علامة خفيفة أو ممحوّة جزئياً - تحقق منها مع المعلم",
  handwrittenTitle: "الإجابات المكتوبة بخط اليد: أكّد القراءة الحرفية",
  handwrittenHint: "لا تصحيح إملائي. ما تؤكده هو ما يُصحَّح (يُحتسب الخطأ الإملائي إجابةً خاطئة، كما في الاختبار).",
  blankInk: (pct: string): string => `فارغة (حبر ${pct}%)`,
  matchesKey: "تطابق المفتاح",
  notMatchesKey: "لا يطابق المفتاح",
  typeAnswerPlaceholder: "اكتب الإجابة كما كُتبت",
  lowResPlaceholder: "الدقة منخفضة: اكتب ما كتبه الطالب",
  confirmAndSave: "تأكيد وتسجيل النتيجة",
  savedHint: "تُحفظ على هذا الجهاز فقط؛ ويمكن تصديرها من صفحة «النتائج».",

  resultsTitle: (n: number): string => `النتائج المسجّلة (${n})`,
  resultsEmpty: "لا توجد نتائج بعد. امسح ورقة ضوئياً وأكّدها أولاً.",
  thStudentId: "رقم الطالب",
  thSection: "الشعبة",
  thScore: "الدرجة",
  thReviewItems: "عناصر المراجعة",
  exportJson: "JSON",
  exportCsv: "تصدير CSV للمعلم",
  exportNote: "ملفا JSON و CSV يتضمنان دائماً الدرجات والإجابات كاملة - وهما الملفان الذي يستوردهما معلمك.",
  exportNoteWithheld: "الاختبارات التي يحتجب معلمك درجاتها تُصدَّر بقراءاتك فقط (الإجابات وعلامات المراجعة، دون درجات)، ويعيد تطبيق المعلم تصحيحها بمفتاحه الخاص على جهازه.",
  scoreWithheld: "مُحتجَبة",

  scanLinkUnlocked: (n: number): string => `الاختبار ${n} جاهز - انتقل إلى «المسح الضوئي» وصوّر ورقة إجابتك.`,
  scanLinkInvalid: "رمز المسح الضوئي غير صالح. اطلب من معلمك صفحة رمز مسح ضوئي جديدة.",
  withheldNotice: "تم تسجيل الإجابات. سيراجع معلمك نتائج الشعبة ويشاركك درجاتك.",
  scoreTitle: "نتيجتك",
  scoreOf: (total: number, max: number): string => `${total} / ${max}`,
  correctLabel: "صحيحة",
  wrongLabel: "خاطئة",
  unansweredLabel: "بلا إجابة",
  reviewPendingNote: "قراءات مُعلَّمة لمراجعة معلمك",
  scoreSavedNote: "محفوظة على هذا الجهاز فقط. صدّر ملف JSON أو CSV ليتسنى لمعلمك أرشفة بياناتك.",
  scoreDismiss: "إخفاء هذا الملخص",

  settingsModelTitle: "أداة التعرّف على خط اليد (نموذج دون اتصال)",
  settingsModelDesc: "نموذج TrOCR-small q8، بحجم 64 ميجابايت تقريباً، مستضاف مع هذا التطبيق (لا خادم خارجي). يُنزَّل مرة واحدة، ويحفظه التطبيق محلياً، ثم يعمل دون اتصال بالكامل.",
  downloadModel: "تنزيل النموذج (~64 ميجابايت)",
  modelCached: "النموذج محفوظ",
  clearTitle: "حذف كل البيانات المحلية",
  clearDesc: "يحذف النتائج المسجّلة، والملفات والمفاتيح المفتوحة، والإعدادات، وملفات النموذج المحفوظة، وذاكرة التطبيق المؤقتة. لا يُرسَل أي شيء أبداً، لذا يحذف هذا كل شيء.",
  clearBtn: "حذف كل شيء",
  allCleared: "تم حذف جميع البيانات المحلية.",
  aboutHeading: "حول التطبيق",
  aboutText: "iOMR: تصحيح أوراق الاختبار دون اتصال مع إعطاء الأولوية للخصوصية، مع «وضع المعلم» الاختياري للمسح الضوئي لأوراق الصف كاملاً إلى حاسوب المعلم. المراجعة قبل التسجيل، وقراءة حرفية لخط اليد دون تصحيح إملائي. غير منتسب إلى أو معتمد من IELTS أو British Council أو IDP أو Cambridge. أنشأه د. وليد منصور، 2026.",

  footer: "تصحيح الطالب لا يتصل بشيء: لا تغادر أي صورة أو نص أو تقرير هذا الجهاز. «وضع المعلم» (اختياري) يرسل القراءات مشفّرة فقط إلى حاسوبك المرتبط، عبر وسيط يحتفظ بالنص المشفر. لا تتبّع. أنشأه د. وليد منصور، 2026.",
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

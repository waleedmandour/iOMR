# Arabic UI review — v0.3 formal Modern Standard Arabic (FOR APPROVAL)

Full review of every string in `apps/pwa/src/i18n.ts` into clear MSA suited
to a university. **Nothing merges until the owner approves this table.**
Terminology is normative per `docs/GLOSSARY.md` (one term per concept).

## 1. Required fixes (from the brief)

| key | English | Old Arabic (problem) | New Arabic | Reason |
| --- | --- | --- | --- | --- |
| appTag | student marking · offline · on-device | تصحيح الطالب · دون اتصال · على الجهاز | تصحيح أوراق الإجابة · دون اتصال · على الجهاز | «تصحيح الطالب» reads as *correcting the student*; the object is the papers |
| savedHint | Saved on this device only; export at Results. | تُحفظ على هذا الجهاز فقط؛ الصدّار من صفحة «النتائج». | تُحفظ على هذا الجهاز فقط؛ ويمكن تصديرها من صفحة «النتائج». | «الصدّار» is not a word (typo for تصدير); rephrased as a full clause |
| tabScan | Scan | المسح | المسح الضوئي | «مسح/امسح» alone means both *scan* and *delete/wipe*; the full term removes the ambiguity |
| clearTitle / clearBtn / allCleared | Clear all local data / Clear everything / All local data cleared. | مسح كل البيانات المحلية / مسح كل شيء / تم مسح جميع البيانات المحلية. | حذف كل البيانات المحلية / حذف كل شيء / تم حذف جميع البيانات المحلية. | destructive actions use حذف; المسح is reserved for scanning |
| homeScan / resultsEmpty / scanFailed / qrScanFailed | Scan a sheet / Scan and confirm a sheet first / Scan failed / QR scan failed | امسح ورقة ضوئياً … فشل المسح … | مسح ورقة ضوئياً / امسح ورقة ضوئياً وأكّدها أولاً / فشل المسح الضوئي / فشل المسح الضوئي للرمز | same scan/delete disambiguation |
| handwrittenHint | No spell correction. What you confirm is what is graded (missing spelling = wrong, like the exam). | لا تصحيح إملائي. ما تؤكده هو ما يُصحَّح (الإملاء الناقص يُحتسب خطأً، كما في الاختبار). | لا تصحيح إملائي. ما تؤكده هو ما يُصحَّح (يُحتسب الخطأ الإملائي إجابةً خاطئة، كما في الاختبار). | the required rewording: the SPELLING ERROR is counted as a WRONG ANSWER (agreement fixed) |
| ocrNotReady / ocrCardTitle / settingsModelTitle | Handwriting recogniser | مُعرّف الخط اليدوي | أداة التعرّف على خط اليد | «مُعرّف» reads as *identifier/definition*; «أداة التعرّف» = *recognition tool* |
| reviewZoneRules | How readings are graded: … | قواعد المناطق: … | قواعد تصنيف القراءات: … | «المناطق» is geometry jargon; the rule is about classifying readings |
| wrongLabel | wrong | خطأ | خاطئة | feminine agreement with الإجابة; «خطأ» next to «صحيحة» is grammatically broken |
| withheldNotice | Answers recorded. Your teacher will review the class results… | … سيراجع معلمك نتائج الصف ويشاركك درجاتك. | … سيراجع معلمك نتائج الشعبة ويشاركك درجاتك. | الصف = school class/grade; the sheet grid is الشعبة (section) — one term |
| aboutText | … privacy-first offline marking … | … وبخصوصية أولاً … | … مع إعطاء الأولوية للخصوصية … | calque of "privacy first" replaced with idiomatic MSA |

## 2. Consistency and register (full pass)

| key | English | Old Arabic | New Arabic | Reason |
| --- | --- | --- | --- | --- |
| homeTitle | Mark your paper answer sheet | صحّح ورقة الإجابة الورقية الخاصة بك | صحّح ورقة إجابتك الورقية | smoother possessive; same meaning |
| homeStep2 | … scan the QR once … | ثم امسح رمز QR مرة واحدة | ثم امسح رمز QR ضوئياً مرة واحدة | scan term consistency |
| homeStep3 | … open Scan. | افتح صفحة «المسح». | افتح صفحة «المسح الضوئي». | matches the renamed tab |
| qrTitle | Scan the Unlock QR (one photo…) | امسح رمز QR لفتح التصحيح (…) | امسح رمز QR ضوئياً لفتح التصحيح (…) | consistency |
| importedPending | … scan the Unlock QR … | امسح الآن رمز QR لفتح التصحيح | امسح رمز QR ضوئياً لفتح التصحيح | word order + consistency |
| templateNoBundle | … then scan again. | ثم امسح مجدداً | ثم امسح ضوئياً مجدداً | consistency |
| resultsEmpty | No results yet. Scan and confirm a sheet first. | لا نتائج بعد. امسح ورقة وأكّدها أولاً. | لا توجد نتائج بعد. امسح ورقة ضوئياً وأكّدها أولاً. | fuller sentence + scan term |
| reviewNothingTitle / Body | Nothing to review / Scan a sheet first. | لا يوجد ما تتم مراجعته / امسح ورقة أولاً. | لا شيء لمراجعته / امسح ورقة ضوئياً أولاً. | lighter, correct structure |
| scanLinkUnlocked | Assessment N is ready - go to Scan… | انتقل إلى «المسح» وصوّر… | انتقل إلى «المسح الضوئي» وصوّر… | matches renamed tab |
| chipFaint | faint or partly erased — check with the teacher | خفيف أو ممحو جزئياً — راجعه مع المعلم | علامة خفيفة أو ممحوّة جزئياً - تحقق منها مع المعلم | the MARK is the noun (علامة); agreement fixed |
| measured | Measured X px/mm | الدقة X بكسل/مم | الدقة X بكسل/مم | unchanged (already correct) |
| bubbleGatePass / handwritingGatePass | PASS (≥ n) | ناجحة | مطابِقة | "ناجحة/ناجح" mixed genders across the two gates; one term, agrees with الدقة |
| exportNote | The JSON and CSV exports always include… | ملفات JSON و CSV تتضمن دائماً… | ملفا JSON و CSV يتضمنان دائماً… وهما الملفان الذي يستوردهما معلمك. | dual agreement (ملفا/يتضمنان) — grammatical number, not word order |
| reviewPendingNote | flagged readings for your teacher | قراءة مُبلَّغة للمراجعة لدى معلمك | قراءات مُعلَّمة لمراجعة معلمك | plural + clearer verb |
| manifestMissing | Sheet manifest missing… | ملف التخطيط مفقود… | بيانات تخطيط الورقة مفقودة… | "manifest" jargon removed |
| teacherSubtitle | …scan a stack of answer sheets… | ثم امسح رزمة أوراق الإجابة | ثم امسح رزمة أوراق الإجابة ضوئياً | scan term consistency |
| teacherStartCamera / teacherOffline / teacherDuplicate | Start scanning / offline - captures are queued… / already captured | بدء المسح / عمليات الالتقاط / مُسَح سابقاً | بدء مسح الأوراق / عمليات المسح الضوئي / أُمسح مسبقاً | consistency in Teacher Mode strings too |
| settingsModelDesc | … cached by the service worker, then fully offline (D-9). | ويخزّنه عامل الخدمة، ثم يعمل دون اتصال بالكامل (D-9). | ويحفظه التطبيق محلياً، ثم يعمل دون اتصال بالكامل. | "service worker" jargon + D-code removed (EN text cleaned identically) |
| clearDesc | Removes … the service worker caches. | وذاكرة عامل الخدمة | وذاكرة التطبيق المؤقتة | jargon removed |
| settingsModelTitle | Handwriting recogniser (offline model) | مُعرّف الخط اليدوي (نموذج دون اتصال) | أداة التعرّف على خط اليد (نموذج دون اتصال) | required fix in the settings card too |

## 3. Internal codes removed from user-facing text (both languages)

| key | Removed | Now |
| --- | --- | --- |
| reviewZoneRules (EN+AR) | "(D-26)" | sentence explains the rule itself |
| settingsModelDesc (EN+AR) | "(D-9)", "service worker" | "cached by the app" / "يحفظه التطبيق محلياً" |
| aboutText (EN+AR) | "(D-26)", "(D-10)" | plain sentences |

No other decision codes existed in user-facing strings; `docs/` keeps them.

## 4. Proper Arabic plurals (`Intl.PluralRules("ar")`)

A shared `arCategory(n)` helper selects zero/one/two/few/many/other; every
count-bearing Arabic string now uses it:

| key | Before (one form for all n) | Now |
| --- | --- | --- |
| homeUnlocked | يوجد 3 اختبار مفتوح… | one: «يوجد اختبار واحد مفتوح» · two: «يوجد اختباران مفتوحان» · few: «توجد 5 اختبارات مفتوحة» · many: «يوجد 15 اختباراً مفتوحاً» |
| teacherCaptured | تم التقاط 3 | one: «أُمسحت ورقة واحدة» · two: «أُمسحت ورقتان» · else: «عدد الأوراق الممسوحة: n» |
| teacherSessionCount | المُلتقط في هذه الجلسة: 0 | zero: «لم تُمسح أي ورقة…» · one/two/few forms as above |
| teacherWaiting / teacherSent | بانتظار الإرسال: 0 | zero/one/two/few forms («لا شيء بانتظار الإرسال» / «ورقة واحدة…» / «ورقتان…» / «n أوراق…») |
| teacherPinWrong / teacherLockedFor | fixed plural-safe wording retained |
| mcqTitle / resultsTitle | counts in parentheses — no agreement issue | unchanged |

## 5. One term per concept

Enforced by `docs/GLOSSARY.md` (normative for future strings): المسح الضوئي
(scan) vs حذف (delete) vs تصدير (export); الشعبة (section) vs الصف; أداة
التعرّف على خط اليد; رمز QR everywhere.

## 6. RTL with mixed Arabic / English / numbers

- The app already sets `dir="rtl"` on `<html>` for Arabic; embedded Latin
  runs (iOMR, QR, .omrkey, TrOCR-small q8, CSV/JSON) and digit runs render
  as LTR islands per the Unicode Bidirectional Algorithm.
- Checked that no Arabic sentence now STARTS with a Latin/digit run (e.g.
  error messages embed values mid-sentence), which is where bidi flipping
  was a real risk. Template ids inside Arabic notices keep «القالب ${n}»
  word-first.

## 7. Send-consent strings (relay messaging, THIS PR — PENDING OWNER APPROVAL)

The one-time send-consent card on the phone (Teacher Mode) and its paused
state. English is the source of truth; the Arabic column is what ships.
**Status: pending owner approval — nothing here is approved yet; do not
merge this PR with these strings marked approved.**

| key | English | العربية | Status |
| --- | --- | --- | --- |
| teacherConsentStep1 | Scan the stack. Each sheet is captured when sharp and steady, and is saved on this phone first. | امسح رزمة الأوراق ضوئياً. تُلتقط كل ورقة تلقائياً عند ثبات الصورة ووضوحها، وتُحفَظ أولاً على هذا الهاتف. | pending owner approval |
| teacherConsentStep2 | When you agree, each reading is encrypted to your desktop's key and sent through the relay server at ${host}. No answer key is on this phone. | عند موافقتك، تُشفَّر كل قراءة بمفتاح حاسوبك وتُرسَل عبر خادم الترحيل على ${host}. لا يوجد مفتاح إجابات على هذا الهاتف. | pending owner approval |
| teacherConsentStep3 | Your desktop decrypts, grades and saves the results. The relay deletes its copy of each sheet once the desktop confirms receipt, or after 24 hours at the latest. | يفكّ حاسوبك التشفير ويصحّح الإجابات ويحفظ النتائج. يحذف خادم الترحيل نسخته من كل ورقة فور تأكيد الحاسوب استلامها، أو بعد 24 ساعة كحدّ أقصى. | pending owner approval |
| teacherConsentWhy | Results appear on your desktop while it is online. | تظهر النتائج على حاسوبك عند اتصاله بالإنترنت. | pending owner approval |
| teacherConsentPaused | Sending is paused: scanned sheets are kept on this phone until you agree above. Nothing leaves this device before that. | الإرسال متوقف: تُحفَظ الأوراق الممسوحة ضوئياً على هذا الهاتف إلى أن توافق أعلاه، ولا يغادر أي شيء هذا الجهاز قبل ذلك. | pending owner approval |

Glossary decisions applied across ALL Teacher Mode strings in this PR
(existing strings included):

| change | Before | Now | Where |
| --- | --- | --- | --- |
| relay | الوسيط | خادم الترحيل | teacherSubtitle, teacherPrivacyNote, teacherConsentStep2/3, homeTeacherBody |
| scanning (noun phrases) | مسح / مسح الأوراق / مسح صورة | المسح الضوئي / المسح الضوئي للأوراق / المسح الضوئي لصورة | teacherTitle, teacherStartCamera, teacherPhotoInput, homeTeacherTitle, scanLinkInvalid, aboutText |
| scanning (verbs — unchanged, approved in the v0.3 review) | أُمسحت ورقة واحدة · أُمسح مسبقاً | unchanged | capture counters, duplicate notice |

Unchanged consent-card buttons (already in the v0.3 review): 
teacherConsentTitle «إرسال قراءات الإجابات إلى حاسوبك؟», 
teacherConsentOk «أوافق على الإرسال المشفّر», 
teacherConsentDecline «ليس الآن».

## Approval

- [ ] Approved by Dr. Waleed Mandour — merge `phase3-arabic` (sections 1–6).
- [ ] Approved by Dr. Waleed Mandour — send-consent strings + glossary changes in section 7 (this PR).
- Changes requested: (write below or comment on the PR)

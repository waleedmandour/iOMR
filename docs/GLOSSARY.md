# iOMR glossary — one term per concept

Applies to BOTH apps and BOTH languages (English / العربية). When a new
string is added, pick the term from this table; do not invent synonyms.

| Concept | English | العربية | Notes |
| --- | --- | --- | --- |
| Reading a sheet with the camera | scan | المسح الضوئي | NEVER "مسح" alone (reads as "delete" and "wipe") |
| Removing data | delete | حذف | for buttons/labels that destroy data |
| Answer sheet | answer sheet | ورقة الإجابة | |
| Marking | marking | التصحيح | |
| Answer key | answer key | مفتاح الإجابات | |
| Unlock flow | unlock | فتح التصحيح | page/tab name |
| The recognizer model | handwriting recogniser | أداة التعرّف على خط اليد | never "مُعرّف الخط اليدوي" |
| Reading classification zones | reading zones | قواعد تصنيف القراءات | never "قواعد المناطق" |
| Assessment group of students | section | الشعبة | the printed 3-digit grid; never "الصف" (class) |
| Student identifier | Student ID | رقم الطالب | |
| Marks shown to students | score | الدرجة | |
| Withheld marks | withheld | مُحتجَبة | |
| Wrong answer | wrong | خاطئة | agrees with الإجابة؛ never "خطأ" next to "صحيحة" |
| Review before recording | review | المراجعة | |
| Uncertain reading | uncertain | غير مؤكد | |
| Faint or partly erased mark | faint | خفيفة أو ممحوّة جزئياً | |
| The relay (Teacher Mode) | relay | خادم الترحيل | plain words; jargon-free. Changed from «الوسيط» in v0.3 (owner decision, pending AR sign-off) — «خادم الترحيل» says what it is: a server that relays |
| Paired device | paired device | جهاز مرتبط | |
| Passkey | passkey | مفتاح المرور | |
| PIN | PIN | الرمز السري | |
| Export a file | export | تصدير | |
| Offline | offline | دون اتصال | |
| On-device | on-device | على الجهاز / على هذا الجهاز | |
| Privacy-first | privacy-first | مع إعطاء الأولوية للخصوصية | never "بخصوصية أولاً" |
| QR code | QR code | رمز QR | one term everywhere |
| Teacher Mode | Teacher Mode | وضع المعلم | |

## Internal codes and jargon

Decision codes (D-9, D-26, …) and implementation jargon ("service worker",
"manifest", "envelope") NEVER appear in user-facing text, in either
language. They live in `docs/` only.

## Numbers and plurals

- English: simple 1/many handling is fine.
- Arabic: every count-bearing string uses `Intl.PluralRules("ar")`
  categories (zero / one / two / few / many / other) via the `arCategory`
  helper in `i18n.ts`. No single "form for every number".

## RTL with mixed content

The app sets `dir="rtl"` for Arabic. Embedded Latin runs (iOMR, QR,
.omrkey, TrOCR-small) and numbers render as LTR runs inside the RTL
paragraph per the Unicode Bidirectional Algorithm; Arabic strings are
written so a sentence never STARTS with a Latin/digit run where the
sentence-initial position would flip meaning (checked in the v0.3 review).

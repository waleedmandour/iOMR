# Student notice and consent form — Teacher Mode (DRAFT)

> **DRAFT FOR REVIEW — NOT YET APPROVED.** This one-page notice must be
> reviewed and approved by Sultan Qaboos University's data protection
> contact before any real student data is collected under it. It is a
> plain-language summary written for the classroom; it does NOT state or
> imply that the process satisfies any law or regulation — the legal
> review is the owner's. Until the owner confirms the consent process is
> approved, only **dummy students** are used.

**Fill in before printing:** teacher name, course/section, contact,
term. Print one page, English on the front, Arabic on the back.

---

## English

### What your teacher does with your answer sheet

When your teacher scans the class's answer sheets with a phone (Teacher
Mode), this is what happens to your work:

**What is collected.** The bubbles you fill in (your answers), the
digits of your **Student ID** and **Section** printed as shaded grids,
and — for written-answer questions — a small **image of your
handwritten answer** (the crop of that box only). Your name and college
boxes are never machine-read; handwritten names are not collected at
all.

**Why.** To mark your sheet and record your result for this course.
The phone does not grade: it only reads the sheet.

**Where it is processed.** Each sheet's reading is **encrypted on the
phone** and sent to your teacher's computer through a relay server.
The relay stores the encrypted data only — it cannot read it. The
relay server is hosted **outside Oman** (currently Mumbai, India); a
teacher's computer may also be on campus. Nothing goes to any other
company, and there is no advertising or analytics anywhere in the
apps.

**How long it is kept.**
- On the relay: each encrypted sheet is deleted as soon as your
  teacher's computer confirms receipt, and **at the latest after 24
  hours**.
- On the teacher's computer: the marked results (Student ID, section,
  marks, and the images of written answers) are kept while the course
  needs them; the teacher deletes them when the course record ends.

**Who sees it.** Your teacher (and, on request, the course
coordinator in case of a mark query). Results are not published and
not shared with other students.

**Your choice.** Scanning is a classroom convenience, not a
requirement. If you prefer, your sheet is marked by hand instead.

**To refuse or withdraw:** tell your teacher before the sheets are
scanned, or any time afterwards. Withdrawal means your sheet is removed
from the scanned results and marked by hand; your mark is not affected
by refusing. **If you refuse, your answer sheet is marked by hand by
the teacher — same marking, same feedback.**

**Questions or concerns:** contact your teacher, whose name and email
appear below.

Teacher: ______________________  Course/Section: ______________
Contact (email): ______________________  Term: ______________

Student signature (optional, for the record): __________________ Date: ____________

---

## العربية

### ما يفعله معلمك بورقة إجابتك

عندما يمسح معلمك أوراق الصف ضوئياً بالهاتف (وضع المعلم)، يحدث ما يلي
لأوراقك:

**ما يُجمع.** الدوائر التي تظللها (إجاباتك)، وأرقام **رقم الطالب**
و**الشعبة** المطبوعة كشبكات مظللة، وفي أسئلة الإجابة المكتوبة **صورة
مكتوبة بخط يدك** (اقتطاع صندوق الإجابة فقط). صندوقا الاسم والكلية لا
يُقرآن آلياً إطلاقاً؛ الأسماء المكتوبة بخط اليد لا تُجمع.

**السبب.** لتصحيح ورقتك وتسجيل نتيجتك في هذا المقرر. الهاتف لا يصحّح:
يقرأ الورقة فقط.

**أين تُعالَج.** تُشفَّر قراءة كل ورقة **على الهاتف** ثم تُرسَل إلى
حاسوب معلمك عبر خادم الترحيل. يخزّن خادم الترحيل البيانات المشفّرة فقط
— لا يستطيع قراءتها. ويستضيف خادم الترحيل **خارج عُمان** (حالياً
مومباي في الهند)؛ وقد يكون حاسوب المعلم داخل الحرم الجامعي. لا يذهب
أي شيء إلى أي شركة أخرى، ولا يوجد إعلان أو تتبع في التطبيقات إطلاقاً.

**مدة الحفظ.**
- على خادم الترحيل: تُحذف كل ورقة مشفّرة فور تأكيد حاسوب معلمك
  استلامها، وبحدّ أقصى **بعد 24 ساعة**.
- على حاسوب المعلم: تُحفَظ النتائج المصحّحة (رقم الطالب، الشعبة،
  الدرجات، وصور الإجابات المكتوبة) طوال حاجة المقرر إليها، ويحذفها
  المعلم عند إغلاق سجل المقرر.

**من يراها.** معلمك (ومنسق المقرر عند طلب استعلام عن درجة). لا تُنشر
النتائج ولا تُشارك مع الطلاب الآخرين.

**خيارك.** المسح الضوئي وسيلة تنظيمية في الصف، وليست شرطاً. إن أردت،
تُصحَّح ورقتك يدوياً بدلاً من ذلك.

**للاعتراض أو السحب:** أخبر معلمك قبل المسح الضوئي للأوراق، أو في أي
وقت بعده. السحب يعني إزالة ورقتك من النتائج الممسوحة ضوئياً وتصحيحها
يدوياً؛ لا تتأثر درجتك بالاعتراض. **إن اعترضت، تصحّح ورقة إجابتك يدوياً
بمعرفة المعلم — التصحيح نفسه والتغذية الراجعة نفسها.**

**للاستفسار أو المخاوف:** تواصل مع معلمك، ويظهر اسمه وبريده الإلكتروني
أدناه.

المعلم: ______________________  المقرر/الشعبة: ______________
بريد التواصل: ______________________  الفصل: ______________

توقيع الطالب (اختياري، للسجل): __________________ التاريخ: ____________

---

## Review checklist for the data protection contact (do not remove)

- [ ] Purpose and data inventory above match the actual Teacher Mode
      behaviour (`docs/PRIVACY.md` §12: encrypted readings, crops of
      written-answer boxes, Student ID + section grids; no name OCR).
- [ ] The "outside Oman" statement matches the configured relay region
      (Upstash database in ap-south-1, Mumbai; function region bom1).
- [ ] Retention matches the implementation: relay deletes on desktop
      acknowledgement or 24 h (submission TTL); teacher's computer keeps
      results until the teacher deletes them (local IndexedDB, exportable).
- [ ] The refusal alternative (hand marking) is operationally true for
      this course.
- [ ] **This draft is NOT a statement of legal compliance** — the
      reviewer decides whether the process satisfies institutional
      requirements; the owner records that decision before any real
      student data is collected (see docs/DECISIONS.md and
      docs/VALIDATION-v0.3.0.md).

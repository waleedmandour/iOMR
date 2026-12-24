import React, { useEffect, useMemo, useState } from "react";
import {
  APP_MAX_MCQ,
  APP_MAX_SECTIONS,
  computeLayout,
  safeFilename,
  type AssessmentSpec,
  type ScanResult,
  type SectionSpec,
} from "@iomr/schema";
import { buildExport, defaultDraft, type AssessmentDraft, type ExportResult } from "./lib/assessment.js";
import { checkPwaOnline, expandWindowForResults, isTauri, loadFonts, loadOrCreateSigningKeypair, nextKeyId, saveFile } from "./lib/platform.js";
import { resultRowsFromJsonFiles, resultsToCsv } from "./lib/results.js";
import { saveTeacherKeys } from "./lib/teacher-keys.js";
import { needsTeacherKey } from "./lib/regrade.js";
import { bucketize, groupByTemplate, questionDifficulty, type StoredResultEntry } from "./lib/results-store.js";
import {
  addEntries,
  clearEntries,
  loadClassList,
  loadEntries,
  removeEntry,
  type TeacherResultEntry,
} from "./lib/results-db.js";
import TeacherRelay from "./TeacherRelay.js";

const LS_DRAFT = "iomr.teacher.draft";
const LS_PWA_URL = "iomr.pwaUrl";
const DEFAULT_PWA_URL = "https://iomr.vercel.app";

/** Well-known part names offered as suggestions (free text still allowed). */
const SECTION_PRESETS = [
  "Reading",
  "Listening",
  "Vocabulary",
  "Grammar",
  "Writing",
  "Use of English",
  "Speaking",
];

type StatusKind = "ok" | "warn" | "error";
interface SheetStatus {
  kind: StatusKind;
  message: string;
  bubbles?: number;
}

const APP_TITLE = "iOMR: The Smart OMR Assessment Suite for Teachers and Students";

export default function App(): React.ReactElement {
  const [draft, setDraft] = useState<AssessmentDraft>(() => {
    try {
      const raw = localStorage.getItem(LS_DRAFT);
      if (raw) {
        const parsed = JSON.parse(raw) as AssessmentDraft;
        if (parsed?.spec?.title && parsed.spec?.mcqCount) {
          // drafts saved before the release-grades setting default to "off"
          return { ...parsed, spec: { releaseGrades: "off", ...parsed.spec } };
        }
      }
    } catch {
      /* fallthrough */
    }
    return defaultDraft();
  });
  const [keypair, setKeypair] = useState<{ privateKey: Uint8Array; publicKey: Uint8Array } | null>(null);
  const [fingerprint, setFingerprint] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pwaUrl, setPwaUrl] = useState<string>(() => localStorage.getItem(LS_PWA_URL) || DEFAULT_PWA_URL);
  const [pwaStatus, setPwaStatus] = useState<{ online: boolean; detail: string } | null>(null);
  const [pwaChecking, setPwaChecking] = useState(false);
  const [entries, setEntries] = useState<TeacherResultEntry[]>([]);
  const [classNames, setClassNames] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    void loadEntries().then(setEntries);
    void loadClassList().then(setClassNames);
  }, []);

  useEffect(() => {
    localStorage.setItem(LS_DRAFT, JSON.stringify(draft));
  }, [draft]);

  useEffect(() => {
    localStorage.setItem(LS_PWA_URL, pwaUrl);
  }, [pwaUrl]);

  useEffect(() => {
    void loadOrCreateSigningKeypair().then(async (kp) => {
      setKeypair(kp);
      const { keyFingerprint } = await import("@iomr/schema");
      setFingerprint(await keyFingerprint(kp.publicKey));
    });
  }, []);

  useEffect(() => {
    document.title = APP_TITLE;
  }, []);

  // Sections own the MCQ total: the sheet always prints exactly the union of
  // the parts. The count is clamped to the 40-question design limit and the
  // over-limit case surfaces as a professional warning (export stays blocked).
  const sections = draft.spec.sections ?? [];
  const sectionsTotal = sections.reduce((s, x) => s + x.mcqCount, 0);
  const overLimit = sectionsTotal > APP_MAX_MCQ;
  const effectiveSpec = useMemo<AssessmentSpec>(() => {
    if (!sections.length) return draft.spec;
    return { ...draft.spec, mcqCount: Math.min(sectionsTotal, APP_MAX_MCQ) };
  }, [draft.spec, sections.length, sectionsTotal]);

  const sheetStatus = useMemo<SheetStatus>(() => {
    try {
      const m = computeLayout(effectiveSpec);
      const parts = sections.length
        ? ` · ${sections.length} part${sections.length > 1 ? "s" : ""}`
        : "";
      return {
        kind: "ok",
        message: `Layout verified: ${m.bubbles.length} bubbles · ${m.textBoxes.length} write-in boxes · ${effectiveSpec.paper}${parts}`,
        bubbles: m.bubbles.length,
      };
    } catch (e) {
      return { kind: "error", message: friendlyLayoutError((e as Error).message, effectiveSpec) };
    }
  }, [effectiveSpec, sections.length]);

  const keyProgress = useMemo(() => {
    const set = Object.keys(draft.mcqKeys).filter((q) => Number(q) <= effectiveSpec.mcqCount).length;
    return { set, total: effectiveSpec.mcqCount };
  }, [draft.mcqKeys, effectiveSpec.mcqCount]);

  const exportBlocked: string | null = overLimit
    ? `The sheet design supports at most ${APP_MAX_MCQ} multiple-choice questions. Your sections total ${sectionsTotal}. Trim ${sectionsTotal - APP_MAX_MCQ} question${sectionsTotal - APP_MAX_MCQ === 1 ? "" : "s"} across the parts, then export.`
    : sheetStatus.kind === "error"
      ? sheetStatus.message
      : null;

  const doExport = async (): Promise<void> => {
    if (!keypair) return;
    if (exportBlocked) return;
    setBusy(true);
    setError(null);
    try {
      const fonts = await loadFonts();
      const out = await buildExport({ draft: { ...draft, spec: effectiveSpec }, signing: keypair, keyId: nextKeyId(), fonts, pwaUrl });
      setResult(out);
      // D-41: archive the key so marks-withheld student exports (readings
      // only) can be re-graded here at import time.
      saveTeacherKeys({ templateId: effectiveSpec.templateId, mcqKeys: draft.mcqKeys, shortKeys: draft.shortKeys });
      await saveFile(out.filenames.sheet, out.sheetPdf);
      await saveFile(out.filenames.unlock, out.unlockPdf);
      await saveFile(out.filenames.scanQr, out.scanQrPdf);
      await saveFile(out.filenames.bundle, out.bundleJson);
      // the layout expands horizontally once the files are built (owner
      // request): CSS grid widens, Tauri window follows where supported
      void expandWindowForResults();
    } catch (e) {
      setError(friendlyExportError((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const checkPwa = async (): Promise<void> => {
    setPwaChecking(true);
    setPwaStatus(await checkPwaOnline(pwaUrl));
    setPwaChecking(false);
  };

  const updateSpec = (patch: Partial<AssessmentSpec>): void => {
    setDraft((d) => ({ ...d, spec: { ...d.spec, ...patch } }));
  };

  return (
    <main className={result ? "app expanded" : "app"}>
      <header className="hero">
        <div className="hero-brand">
          <img src="./icon-128.png" alt="iOMR icon" className="hero-icon" width={56} height={56} />
          <div>
            <h1>
              <span className="hero-wordmark">iOMR:</span> The Smart OMR Assessment Suite for Teachers and Students
            </h1>
            <p className="hero-sub">Machine-readable OMR sheets · encrypted answer keys · fully offline</p>
          </div>
        </div>
        <span className="chip chip-light">{isTauri() ? "Teacher desktop · offline" : "Browser mode · offline"}</span>
      </header>

      <section className="card">
        <h2><span className="step">1</span> Assessment</h2>
        <div className="row">
          <label className="field grow">
            Assessment title
            <input
              type="text"
              value={draft.spec.title}
              maxLength={80}
              placeholder="e.g. Term 1 Placement Test"
              onChange={(e) => updateSpec({ title: e.target.value })}
            />
          </label>
          <label className="field">
            Template ID
            <input
              type="number"
              min={1}
              max={65535}
              value={draft.spec.templateId}
              onChange={(e) => updateSpec({ templateId: Math.max(1, Math.min(65535, Number(e.target.value) || 1)) })}
            />
          </label>
          <label className="field">
            Paper
            <select value={draft.spec.paper} onChange={(e) => updateSpec({ paper: e.target.value as "A4" | "Letter" })}>
              <option value="A4">A4</option>
              <option value="Letter">US Letter</option>
            </select>
          </label>
          <label className="field">
            MCQ questions {sections.length > 0 && <span className="hint">(from sections)</span>}
            <input
              type="number"
              min={1}
              max={40}
              disabled={sections.length > 0}
              value={sections.length > 0 ? Math.min(sectionsTotal, APP_MAX_MCQ) : draft.spec.mcqCount}
              onChange={(e) => updateSpec({ mcqCount: Math.max(1, Math.min(40, Number(e.target.value) || 1)) })}
            />
          </label>
          <label className="field">
            Options
            <select
              value={draft.spec.optionsPerQuestion}
              disabled={sections.length > 0}
              onChange={(e) => updateSpec({ optionsPerQuestion: Number(e.target.value) as 4 | 5 })}
            >
              <option value={4}>A to D (4)</option>
              <option value={5}>A to E (5)</option>
            </select>
          </label>
          <label className="field">
            Written answers (optional, 0 to 4)
            <input
              type="number"
              min={0}
              max={4}
              value={draft.spec.shortAnswerCount}
              onChange={(e) => updateSpec({ shortAnswerCount: Math.max(0, Math.min(4, Number(e.target.value) || 0)) })}
            />
          </label>
          <label className="field">
            Sheets per page
            <select
              value={draft.spec.sheetsPerPage ?? 1}
              disabled={draft.spec.mcqCount > 20}
              aria-disabled={draft.spec.mcqCount > 20}
              onChange={(e) => updateSpec({ sheetsPerPage: Number(e.target.value) === 2 ? 2 : undefined })}
            >
              <option value={1}>1 (full page)</option>
              <option value={2}>2 (two-up, cut apart)</option>
            </select>
          </label>
        </div>
        <p className="muted">
          Written answers are optional. Keep 0 for a purely multiple-choice paper; add up to 4
          handwritten answer boxes (numbered after the MCQs) if the assessment needs them.
          {draft.spec.mcqCount > 20
            ? " Two-up sheets (two half-page sheets per page) need 20 questions or fewer — two columns of 10 per half — so the option is disabled."
            : " Two-up prints two complete half-page sheets on one page (marker ids 0-3 top, 4-7 bottom) with a dashed cut line; each half scans on its own."}
        </p>

        <div className="row">
          <fieldset className="release-field" role="radiogroup" aria-label="Release grades">
            <legend>Release grades to students</legend>
            <label className="release-option">
              <input
                type="radio"
                name="releaseGrades"
                checked={(draft.spec.releaseGrades ?? "off") === "off"}
                onChange={() => updateSpec({ releaseGrades: "off" })}
              />
              <span>
                <strong>Off — teacher releases marks</strong>
                <small>Students never see scores in the app. All answers and details are saved here; review the class, then share marks yourself.</small>
              </span>
            </label>
            <label className="release-option">
              <input
                type="radio"
                name="releaseGrades"
                checked={(draft.spec.releaseGrades ?? "off") === "auto"}
                onChange={() => updateSpec({ releaseGrades: "auto" })}
              />
              <span>
                <strong>Auto — students see their score immediately</strong>
                <small>Right after a student confirms the review of their scanned sheet, the score appears on their phone. Every detail is still saved here.</small>
              </span>
            </label>
          </fieldset>
        </div>

        <SectionsEditor draft={draft} onChange={setDraft} effectiveSpec={effectiveSpec} />

        <StatusBanner kind={sheetStatus.kind} message={sheetStatus.message} />
      </section>

      <section className="card">
        <h2><span className="step">2</span> Answer key</h2>
        <AnswerKeyEditor draft={draft} effectiveSpec={effectiveSpec} onChange={setDraft} />
        <p className="muted">
          Written answers are compared literally (no spell correction); UK/US spelling variants of the
          key are accepted automatically (colour/color).
        </p>
      </section>

      <section className="card">
        <h2><span className="step">3</span> Export</h2>
        <div className="row">
          <button className="primary" disabled={busy || !keypair || exportBlocked !== null} onClick={() => void doExport()}>
            {busy ? "Generating…" : "Generate sheet + Scan QR + Unlock QR + .omrkey"}
          </button>
          {!keypair && <span className="muted">Preparing your signing key…</span>}
        </div>
        <label className="field" style={{ marginTop: "0.6rem", maxWidth: 460 }}>
          Student app URL (embedded in the Scan QR that students photograph)
          <input
            type="text"
            value={pwaUrl}
            placeholder={DEFAULT_PWA_URL}
            onChange={(e) => setPwaUrl(e.target.value.trim())}
          />
        </label>
        <div className="row" style={{ marginTop: "0.5rem" }}>
          <button className="secondary" disabled={pwaChecking} onClick={() => void checkPwa()}>
            {pwaChecking ? "Checking…" : "Check connection"}
          </button>
          {pwaStatus && (
            <span className={`chip ${pwaStatus.online ? "chip-ok" : "chip-neutral"}`}>{pwaStatus.detail}</span>
          )}
        </div>
        {exportBlocked && <StatusBanner kind="warn" message={exportBlocked} />}
        {error && <StatusBanner kind="error" message={error} />}
        {result && (
          <div className="export-grid">
            <div>
              <StatusBanner kind="ok" message="All four files were saved. Print the sheet at 100 % scale (no fit-to-page)." />
              <ul className="files">
                <li><code>{result.filenames.sheet}</code>: the OMR answer sheet, one per student</li>
                <li><code>{result.filenames.scanQr}</code>: print or project — one camera scan unlocks marking on any phone</li>
                <li><code>{result.filenames.unlock}</code>: keep with the papers; the classic unlock route for one device</li>
                <li><code>{result.filenames.bundle}</code>: give to students (encrypted answer key)</li>
              </ul>
              <p className="muted">
                Layout hash {result.layoutHash.slice(0, 16)}… · teacher key fingerprint {fingerprint}
              </p>
            </div>
            <div>
              <p className="muted">
                Grades: <strong>{result.releaseGrades === "auto" ? "auto release — students see their score right after confirming" : "off — all details are saved here; you review and release marks"}</strong>
              </p>
              {result.releaseGrades === "off" && (
                <p className="muted">
                  <strong>Key protection note:</strong> in Off mode the phone never shows or exports marks, but the printed
                  Scan QR still carries the answer key inside its link — anyone holding that page can recover the marking
                  key offline. Hand the Scan QR page out only for the test, keep it with the papers, and destroy it after
                  marking. The offline fallback (.omrkey file, Unlock QR, JSON import) cannot fully protect the key; the
                  Teacher Mode relay (upcoming) sends sheets without any key.
                </p>
              )}
              <p className="muted">
                Scan QR payload {result.scanLinkBytes} bytes. Send the unlock fragment only over a channel you
                control; the key opens the marking key.
              </p>
              <p className="muted">
                The encrypted bundle itself is the single source of truth — its full payload travels in the
                saved <code>{result.filenames.bundle}</code> file, not on this screen.
              </p>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <h2><span className="step">4</span> Results &amp; dashboard</h2>
        <TeacherRelay
          spec={effectiveSpec}
          keypairEd25519={keypair}
          onResultsChanged={(merged) => {
            setEntries(merged);
          }}
          onError={(msg) => setError(msg)}
        />
        <hr style={{ margin: "1rem 0", border: "none", borderTop: "1px solid #dbe4ee" }} />
        <Dashboard
          entries={entries}
          setEntries={setEntries}
          onImportError={(msg) => setError(msg)}
          classNames={classNames}
        />
      </section>

      <footer className="privacy">
        Everything stays on this machine. Created by Dr. Waleed Mandour, 2026. Not affiliated with or
        endorsed by IELTS, the British Council, IDP or Cambridge.
      </footer>
    </main>
  );
}

/** Map raw layout-contract errors to calm, actionable teacher guidance. */
function friendlyLayoutError(raw: string, spec: AssessmentSpec): string {
  if (/outside printer margins|bubble window outside margins/.test(raw)) {
    return `This plan does not fit on ${spec.paper}. Reduce the number of questions or sections, or split the test over two sheets.`;
  }
  if (/quiet-zone violation|bubble too close to marker/.test(raw)) {
    return "A section header would sit too close to the corner markers. Reduce the number of section breaks or questions.";
  }
  if (/enters bubble window/.test(raw)) {
    return "A section header would overlap the answer bubbles. Try fewer sections, or put each new part at the start of a block of questions.";
  }
  if (/collides with/.test(raw)) {
    return "Some sheet elements would overlap (section headers vs answer boxes). Reduce questions or sections.";
  }
  if (/sheet design allows at most/.test(raw)) {
    return raw;
  }
  return `The sheet cannot be laid out with this configuration: ${raw}`;
}

function friendlyExportError(raw: string): string {
  if (/answer key incomplete/.test(raw)) {
    const m = raw.match(/(\d+)\/(\d+)/);
    return m
      ? `The answer key is incomplete: ${m[1]} of ${m[2]} MCQ answers set. Fill every answer in step 2, then export.`
      : "The answer key is incomplete. Fill every answer in step 2, then export.";
  }
  if (/short answers incomplete/.test(raw)) {
    return "One or more written answers are empty. Type the expected answer for every written question in step 2.";
  }
  if (/Unknown font format|print font/i.test(raw)) return raw;
  return raw;
}

function StatusBanner({ kind, message }: { kind: StatusKind; message: string }): React.ReactElement {
  return (
    <div className={`banner ${kind}`} role={kind === "error" ? "alert" : "status"}>
      <span className="banner-icon">{kind === "ok" ? "✓" : kind === "warn" ? "!" : "✕"}</span>
      <span>{message}</span>
    </div>
  );
}

// --- sections editor ---------------------------------------------------------

interface SectionsEditorProps {
  draft: AssessmentDraft;
  effectiveSpec: AssessmentSpec;
  onChange: (d: AssessmentDraft) => void;
}

function SectionsEditor({ draft, effectiveSpec, onChange }: SectionsEditorProps): React.ReactElement {
  const sections = draft.spec.sections ?? [];
  const total = sections.reduce((s, x) => s + x.mcqCount, 0);
  const overLimit = total > APP_MAX_MCQ;

  const setSections = (next: SectionSpec[]): void => {
    onChange({ ...draft, spec: { ...draft.spec, sections: next.length ? next : undefined } });
  };

  const update = (i: number, patch: Partial<SectionSpec>): void => {
    setSections(sections.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  };

  const addSection = (): void => {
    if (sections.length >= APP_MAX_SECTIONS) return;
    const used = new Set(sections.map((s) => s.id));
    let n = sections.length + 1;
    while (used.has(`part-${n}`)) n++;
    setSections([
      ...sections,
      { id: `part-${n}`, title: SECTION_PRESETS[sections.length % SECTION_PRESETS.length], mcqCount: 10 },
    ]);
  };

  const removeSection = (i: number): void => setSections(sections.filter((_, j) => j !== i));

  const moveSection = (i: number, dir: -1 | 1): void => {
    const j = i + dir;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    setSections(next);
  };

  // ranges from the running sum
  let acc = 0;
  const ranges = sections.map((s) => {
    const from = acc + 1;
    acc += s.mcqCount;
    return { from, to: acc };
  });

  return (
    <div className="sections">
      <div className="sections-head">
        <h3>Test sections (optional)</h3>
        <p className="muted">
          Split long exams into named parts: Reading, Listening, Vocabulary and more. Each part prints
          a header band on the sheet, and the answer key groups questions under it. The sheet design
          supports at most {APP_MAX_MCQ} MCQ questions and {APP_MAX_SECTIONS} parts.
        </p>
        <div className="row">
          <button className="secondary" onClick={addSection} disabled={sections.length >= APP_MAX_SECTIONS}>
            + Add section
          </button>
          {sections.length > 0 && (
            <button className="ghost" onClick={() => setSections([])}>
              Remove all
            </button>
          )}
        </div>
      </div>

      {sections.length > 0 && (
        <>
          <div className="sections-grid">
            {sections.map((s, i) => (
              <div className="section-row" key={s.id}>
                <span className="section-no">{i + 1}</span>
                <label className="field">
                  Part name
                  <input
                    type="text"
                    list="iomr-section-presets"
                    value={s.title}
                    maxLength={30}
                    onChange={(e) => update(i, { title: e.target.value })}
                  />
                </label>
                <label className="field">
                  Questions
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={s.mcqCount}
                    onChange={(e) =>
                      update(i, { mcqCount: Math.max(1, Math.min(40, Math.round(Number(e.target.value) || 1))) })
                    }
                  />
                </label>
                <label className="field">
                  Options
                  <select
                    value={s.optionsPerQuestion ?? draft.spec.optionsPerQuestion}
                    onChange={(e) => update(i, { optionsPerQuestion: Number(e.target.value) as 4 | 5 })}
                  >
                    <option value={4}>A to D (4)</option>
                    <option value={5}>A to E (5)</option>
                  </select>
                </label>
                <div className="section-range">
                  Q{ranges[i].from}–{ranges[i].to}
                </div>
                <div className="section-actions">
                  <button className="icon-btn" title="Move up" onClick={() => moveSection(i, -1)} disabled={i === 0}>↑</button>
                  <button
                    className="icon-btn"
                    title="Move down"
                    onClick={() => moveSection(i, 1)}
                    disabled={i === sections.length - 1}
                  >
                    ↓
                  </button>
                  <button className="icon-btn danger" title="Remove section" onClick={() => removeSection(i)}>✕</button>
                </div>
              </div>
            ))}
          </div>
          <datalist id="iomr-section-presets">
            {SECTION_PRESETS.map((p) => (
              <option value={p} key={p} />
            ))}
          </datalist>
          <p className={`sections-total ${overLimit ? "bad-text" : ""}`}>
            {overLimit ? (
              <>Parts cover <strong>{total}</strong> questions; the design limit is {APP_MAX_MCQ}. Export is disabled until the total is ≤ {APP_MAX_MCQ}.</>
            ) : (
              <>
                Parts cover <strong>{total}</strong> of {effectiveSpec.mcqCount} questions
                {total < effectiveSpec.mcqCount
                  ? ` · the last ${effectiveSpec.mcqCount - total} question${effectiveSpec.mcqCount - total === 1 ? "" : "s"} print without a part header`
                  : " · fully sectioned"}
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
}

// --- answer key editor -------------------------------------------------------

interface KeyEditorProps {
  draft: AssessmentDraft;
  effectiveSpec: AssessmentSpec;
  onChange: (d: AssessmentDraft) => void;
}

function AnswerKeyEditor({ draft, effectiveSpec, onChange }: KeyEditorProps): React.ReactElement {
  const sections = effectiveSpec.sections ?? [];
  const letters = ["A", "B", "C", "D", "E"];
  const maxOptions = sections.length
    ? Math.max(...sections.map((s) => s.optionsPerQuestion ?? effectiveSpec.optionsPerQuestion), effectiveSpec.optionsPerQuestion)
    : effectiveSpec.optionsPerQuestion;
  const visibleLetters = letters.slice(0, maxOptions);

  const sectionOfQ = new Map<number, { title: string; from: number; to: number }>();
  let from = 1;
  for (const s of sections) {
    for (let q = from; q < from + s.mcqCount; q++) {
      sectionOfQ.set(q, { title: s.title, from, to: from + s.mcqCount - 1 });
    }
    from += s.mcqCount;
  }

  const setMcq = (q: number, option: string): void => {
    onChange({ ...draft, mcqKeys: { ...draft.mcqKeys, [q]: option } });
  };
  const setShort = (q: number, answer: string): void => {
    onChange({ ...draft, shortKeys: { ...draft.shortKeys, [q]: answer } });
  };

  const total = effectiveSpec.mcqCount;
  const half = Math.ceil(total / 2);
  const filled = Object.keys(draft.mcqKeys).filter((q) => Number(q) <= total).length;

  // per-part progress chips
  const partChips = sections.map((s, i) => {
    const fromQ = 1 + sections.slice(0, i).reduce((a, x) => a + x.mcqCount, 0);
    const toQ = fromQ + s.mcqCount - 1;
    const set = Array.from({ length: s.mcqCount }, (_, k) => fromQ + k).filter((q) => draft.mcqKeys[q]).length;
    return { name: s.title, fromQ, toQ, set, need: s.mcqCount };
  });

  return (
    <div>
      <p className="muted">
        {filled}/{total} MCQ keys set
        {filled === total && total > 0 ? " · ready to export ✓" : ""}
      </p>
      {partChips.length > 0 && (
        <div className="row" style={{ marginBottom: "0.5rem" }}>
          {partChips.map((c) => (
            <span key={`${c.fromQ}`} className={`chip ${c.set === c.need ? "chip-ok" : "chip-neutral"}`}>
              {c.name} · Q{c.fromQ}–{c.toQ} · {c.set}/{c.need}
            </span>
          ))}
        </div>
      )}
      <table className="key">
        <thead>
          <tr>
            <th>Q</th>
            <th>Answer</th>
            <th>Q</th>
            <th>Answer</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: half }, (_, row) => {
            const q1 = row + 1;
            const q2 = row + 1 + half;
            const divider =
              sectionOfQ.get(q1)?.from === q1 ? sectionOfQ.get(q1) : sectionOfQ.get(q2)?.from === q2 ? sectionOfQ.get(q2) : undefined;
            return (
              <React.Fragment key={row}>
                {divider && (
                  <tr className="secDiv">
                    <td colSpan={4}>
                      {divider.title}: Questions {divider.from} to {divider.to}
                    </td>
                  </tr>
                )}
                <tr>
                  <td>{q1 <= total ? q1 : ""}</td>
                  <td className="opts">
                    {q1 <= total &&
                      visibleLetters.map((opt) => (
                        <button
                          key={opt}
                          className={draft.mcqKeys[q1] === opt ? "sel" : ""}
                          onClick={() => setMcq(q1, opt)}
                          aria-pressed={draft.mcqKeys[q1] === opt}
                        >
                          {opt}
                        </button>
                      ))}
                  </td>
                  <td>{q2 <= total ? q2 : ""}</td>
                  <td className="opts">
                    {q2 <= total &&
                      visibleLetters.map((opt) => (
                        <button
                          key={opt}
                          className={draft.mcqKeys[q2] === opt ? "sel" : ""}
                          onClick={() => setMcq(q2, opt)}
                          aria-pressed={draft.mcqKeys[q2] === opt}
                        >
                          {opt}
                        </button>
                      ))}
                  </td>
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      {Array.from({ length: effectiveSpec.shortAnswerCount }, (_, i) => {
        const q = effectiveSpec.mcqCount + i + 1;
        return (
          <div className="row" key={q} style={{ marginTop: "0.5rem" }}>
            <label className="field grow">
              {`Written answer Q${q}`}
              <input
                type="text"
                value={draft.shortKeys[q] ?? ""}
                placeholder="expected answer, e.g. council"
                onChange={(e) => setShort(q, e.target.value)}
              />
            </label>
          </div>
        );
      })}
    </div>
  );
}

function Dashboard({
  entries,
  setEntries,
  onImportError,
  classNames,
}: {
  entries: TeacherResultEntry[];
  setEntries: (e: TeacherResultEntry[]) => void;
  onImportError: (msg: string) => void;
  classNames: Map<string, string>;
}): React.ReactElement {
  const groups = useMemo(() => groupByTemplate(entries), [entries]);
  const allResults = useMemo<ScanResult[]>(() => entries.map((e) => e.result), [entries]);

  const importFiles = async (files: FileList): Promise<void> => {
    try {
      const parsed = await resultRowsFromJsonFiles(files);
      const { entries: merged } = await addEntries(parsed.results, { source: "student" });
      setEntries(merged);
    } catch (e) {
      onImportError(String((e as Error).message));
    }
  };

  const downloadCsv = (results: ScanResult[], name: string): void => {
    const blob = new Blob([resultsToCsv(results)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div>
      <p className="muted">
        Every scan result a student or you import is saved on this machine for good: marks, answers,
        student IDs and review flags. Import result JSON files here, review the class performance, then
        download Excel-safe CSV files. Results leave this machine only when you save a file.
      </p>
      <div className="row" style={{ marginBottom: "0.4rem" }}>
        <input
          type="file"
          multiple
          accept=".json,application/json"
          aria-label="Import result JSON files"
          onChange={(e) => {
            if (e.target.files) void importFiles(e.target.files);
          }}
        />
        {allResults.length > 0 && (
          <>
            <button
              className="secondary"
              onClick={() => downloadCsv(allResults, `iomr-all-results-${new Date().toISOString().slice(0, 10)}.csv`)}
            >
              Download all results CSV
            </button>
            <button
              className="ghost"
              onClick={() => {
                void clearEntries().then(() => setEntries([]));
              }}
            >
              Clear saved results
            </button>
          </>
        )}
      </div>

      {groups.length === 0 ? (
        <p className="muted">No results saved yet. Students export JSON from the app (Results tab); import one or many files above.</p>
      ) : (
        groups.map((g) => (
          <AssessmentPanel
            key={g.templateId}
            group={g}
            onDeleteRow={(id) => void removeEntry(id).then(setEntries)}
            onDownloadCsv={downloadCsv}
            classNames={classNames}
          />
        ))
      )}
    </div>
  );
}

interface AssessmentGroup {
  templateId: number;
  title: string;
  entries: TeacherResultEntry[];
  /** null when every entry is an ungraded reading (answer key missing, D-41) */
  stats: {
    count: number;
    mean: number | null;
    median: number | null;
    min: number | null;
    max: number | null;
    maxScore: number | null;
    percentages: number[];
    needsReview: number;
  } | null;
}

function AssessmentPanel({
  group,
  onDeleteRow,
  onDownloadCsv,
  classNames,
}: {
  group: AssessmentGroup;
  onDeleteRow: (id: string) => void;
  onDownloadCsv: (results: ScanResult[], name: string) => void;
  classNames: Map<string, string>;
}): React.ReactElement {
  const s = group.stats;
  const buckets = s ? bucketize(s.percentages) : null;
  const difficulty = useMemo(() => questionDifficulty(group.entries), [group.entries]);
  const base = safeFilename(group.title.replace(/\s+/g, "-").toLowerCase());
  // Student IDs that ALSO have a teacher scan: the teacher scan is primary,
  // the student one stays flagged (duplicate policy, v0.3 brief)
  const teacherIds = useMemo(() => {
    const set = new Set<string>();
    for (const e of group.entries) {
      if (e.source === "teacher") {
        const id = e.result.studentId.digits.map((d) => (d === null ? "?" : String(d))).join("");
        if (id !== "?") set.add(id);
      }
    }
    return set;
  }, [group.entries]);

  return (
    <div className="dash-assessment">
      <div className="dash-head">
        <h3>{group.title}</h3>
        <span className="chip chip-neutral">Template {group.templateId}</span>
        <button
          className="secondary"
          onClick={() => onDownloadCsv(group.entries.map((e) => e.result), `${base}-results-${new Date().toISOString().slice(0, 10)}.csv`)}
        >
          Download CSV
        </button>
      </div>

      {!s && (
        <p className="muted">
          Statistics appear once results can be graded: generate or import this assessment's answer key on this
          machine, then re-import the student JSON files.
        </p>
      )}
      {s && (
      <>
      <div className="stat-chips">
        <span className="stat"><strong>{s.count}</strong> result{s.count === 1 ? "" : "s"}</span>
        <span className="stat">mean <strong>{s.mean === null ? "-" : `${s.mean.toFixed(1)} %`}</strong></span>
        <span className="stat">median <strong>{s.median === null ? "-" : `${s.median.toFixed(0)} %`}</strong></span>
        <span className="stat">range <strong>{s.min === null ? "-" : `${s.min.toFixed(0)} - ${s.max?.toFixed(0)} %`}</strong></span>
        {s.maxScore !== null && <span className="stat">out of <strong>{s.maxScore}</strong></span>}
        {s.needsReview > 0 && <span className="stat warn-stat"><strong>{s.needsReview}</strong> need review</span>}
      </div>

      {buckets && <ScoreChart buckets={buckets} />}

      {difficulty.some((d) => d.answered > 0) && (
        <details className="dash-details">
          <summary>Question difficulty (share of students answering each question wrong)</summary>
          <div className="difficulty-strip">
            {difficulty.map((d) => (
              <span
                key={d.q}
                className="difficulty-cell"
                title={`Q${d.q}: ${Math.round(d.wrongPct)} % wrong of ${d.answered} answered`}
                style={{ opacity: d.answered === 0 ? 0.25 : 1, background: `rgba(179, 38, 30, ${Math.min(0.85, 0.12 + d.wrongPct / 100)})` }}
              >
                {d.q}
              </span>
            ))}
          </div>
        </details>
      )}
      </>
      )}

      <div className="table-scroll">
        <table className="key dash-table">
          <thead>
            <tr>
              <th>Student ID</th>
              <th>Section</th>
              <th>Score</th>
              <th>%</th>
              <th>Review items</th>
              <th>Graded at</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {group.entries.map((e) => {
              const r = e.result;
              const pct = r.score.max > 0 ? Math.round((r.score.total / r.score.max) * 100) : null;
              const sid = r.studentId.digits.map((d) => (d === null ? "?" : String(d))).join("") || "?";
              const keyNeeded = needsTeacherKey(r);
              return (
                <tr key={e.id}>
                  <td>
                    {sid}
                    {r.studentId.uncertain ? " (uncertain)" : ""}
                    {e.source === "teacher" ? <span className="chip chip-ok">teacher scan</span> : teacherIds.has(sid) ? <span className="chip chip-neutral">student scan</span> : null}
                    {classNames.get(sid) ? <span className="muted"> · {classNames.get(sid)}</span> : null}
                  </td>
                  <td>{r.section.digits.map((d) => (d === null ? "?" : String(d))).join("") || "?"}</td>
                  <td>{keyNeeded ? <span className="muted">not graded — import or generate this assessment's key on this machine</span> : `${r.score.total}/${r.score.max}`}</td>
                  <td>{keyNeeded ? "-" : pct === null ? "-" : `${pct} %`}</td>
                  <td>{r.reviewCount}</td>
                  <td className="dash-date">{r.gradedAt.replace("T", " ").slice(0, 19)}</td>
                  <td>
                    {e.answerImages && e.answerImages.length > 0 && (
                      <details style={{ marginBottom: "0.2rem" }}>
                        <summary style={{ cursor: "pointer", fontSize: "0.85em" }}>written answers ({e.answerImages.length})</summary>
                        {e.answerImages.map((img) => (
                          <img key={img.q} src={img.dataUrl} alt={`written answer Q${img.q}`} style={{ maxWidth: 220, display: "block", margin: "0.2rem 0", border: "1px solid #dbe4ee" }} />
                        ))}
                      </details>
                    )}
                    <button className="icon-btn danger" title="Delete this result" onClick={() => onDeleteRow(e.id)} aria-label="Delete this result">✕</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ScoreChart({ buckets }: { buckets: { counts: number[]; labels: string[] } }): React.ReactElement {
  const max = Math.max(1, ...buckets.counts);
  const W = 340;
  const H = 130;
  const barW = (W - 10 * 6 - 14) / 10;
  return (
    <figure className="score-chart" aria-label="Score distribution">
      <figcaption className="muted">Score distribution (10 % bands)</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img">
        {buckets.counts.map((c, i) => {
          const h = (c / max) * (H - 46);
          const x = 10 + i * (barW + 6);
          return (
            <g key={i}>
              <rect
                x={x}
                y={H - 22 - h}
                width={barW}
                height={Math.max(c > 0 ? 3 : 0, h)}
                rx={3}
                fill={c > 0 ? "url(#iomr-bar)" : "#e6edf4"}
              />
              <text x={x + barW / 2} y={H - 26 - h} textAnchor="middle" fontSize="9" fill="#101b2d">{c > 0 ? c : ""}</text>
              <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize="7.5" fill="#5b6b7d">{buckets.labels[i]}</text>
            </g>
          );
        })}
        <defs>
          <linearGradient id="iomr-bar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" />
            <stop offset="100%" stopColor="#14b8a6" />
          </linearGradient>
        </defs>
      </svg>
    </figure>
  );
}
import React, { useEffect, useMemo, useState } from "react";
import {
  APP_MAX_MCQ,
  APP_MAX_SECTIONS,
  computeLayout,
  safeFilename,
  type AssessmentSpec,
  type SectionSpec,
} from "@iomr/schema";
import { buildExport, defaultDraft, type AssessmentDraft, type ExportResult } from "./lib/assessment.js";
import { isTauri, loadFonts, loadOrCreateSigningKeypair, nextKeyId, saveFile } from "./lib/platform.js";
import { resultRowsFromJsonFiles, resultsToCsv } from "./lib/results.js";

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
        if (parsed?.spec?.title && parsed.spec?.mcqCount) return parsed;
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
      const out = await buildExport({ draft: { ...draft, spec: effectiveSpec }, signing: keypair, keyId: nextKeyId(), fonts });
      setResult(out);
      await saveFile(out.filenames.sheet, out.sheetPdf);
      await saveFile(out.filenames.unlock, out.unlockPdf);
      await saveFile(out.filenames.bundle, out.bundleJson);
    } catch (e) {
      setError(friendlyExportError((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const updateSpec = (patch: Partial<AssessmentSpec>): void => {
    setDraft((d) => ({ ...d, spec: { ...d.spec, ...patch } }));
  };

  return (
    <main className="app">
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
        </div>
        <p className="muted">
          Written answers are optional. Keep 0 for a purely multiple-choice paper; add up to 4
          handwritten answer boxes (numbered after the MCQs) if the assessment needs them.
        </p>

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
            {busy ? "Generating…" : "Generate sheet PDF + Unlock QR + .omrkey"}
          </button>
          {!keypair && <span className="muted">Preparing your signing key…</span>}
        </div>
        <label className="field" style={{ marginTop: "0.6rem", maxWidth: 460 }}>
          Student app URL (printed as the fallback unlock link)
          <input
            type="text"
            value={pwaUrl}
            placeholder={DEFAULT_PWA_URL}
            onChange={(e) => setPwaUrl(e.target.value.trim())}
          />
        </label>
        {exportBlocked && <StatusBanner kind="warn" message={exportBlocked} />}
        {error && <StatusBanner kind="error" message={error} />}
        {result && (
          <div>
            <StatusBanner kind="ok" message="All three files were saved. Print the sheet at 100 % scale (no fit-to-page)." />
            <ul className="files">
              <li><code>{result.filenames.sheet}</code>: the OMR answer sheet, one per student</li>
              <li><code>{result.filenames.unlock}</code>: keep with the papers; students scan this QR once</li>
              <li><code>{result.filenames.bundle}</code>: give to students (encrypted answer key)</li>
            </ul>
            <p className="muted">
              Layout hash {result.layoutHash.slice(0, 16)}… · teacher key fingerprint {fingerprint}
            </p>
            <p className="muted">
              Unlock link (fallback when a student cannot scan):{" "}
              <code>{pwaUrl.replace(/\/+$/, "")}/{result.unlockFragment.slice(0, 24)}…</code>. Send the full
              fragment only over a channel you control; the key opens the marking key.
            </p>
            <pre className="report">{result.bundleJson.slice(0, 1200)}</pre>
          </div>
        )}
      </section>

      <section className="card">
        <h2><span className="step">4</span> Import student results</h2>
        <ResultsImporter />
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

function ResultsImporter(): React.ReactElement {
  const [rows, setRows] = useState<Array<Array<string | number | null>>>([]);
  const [raw, setRaw] = useState<Array<unknown>>([]);
  const [error, setError] = useState<string | null>(null);

  const importFiles = async (files: FileList): Promise<void> => {
    try {
      const parsed = await resultRowsFromJsonFiles(files);
      setRaw(parsed.results);
      setRows(parsed.rows);
      setError(null);
    } catch (e) {
      setError(String((e as Error).message));
    }
  };

  return (
    <div>
      <p className="muted">
        Students export their result JSON from the iOMR app. Import one or many files, then export a
        class CSV (formula-injection-safe per D-28).
      </p>
      <input
        type="file"
        multiple
        accept=".json,application/json"
        onChange={(e) => {
          if (e.target.files) void importFiles(e.target.files);
        }}
      />
      {error && <StatusBanner kind="error" message={error} />}
      {rows.length > 0 && (
        <div>
          <table className="key" style={{ marginTop: "0.6rem" }}>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell === null ? "" : String(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: "0.6rem" }}>
            <button
              className="primary"
              onClick={() => {
                const blob = new Blob([resultsToCsv(raw as never)], { type: "text/csv" });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = `iomr-class-results-${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(a.href);
              }}
            >
              Export class CSV (Excel-safe)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}


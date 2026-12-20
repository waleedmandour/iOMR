import React, { useEffect, useMemo, useState } from "react";
import { computeLayout, finalizeManifest, fromBase64, safeFilename, type AssessmentSpec } from "@iomr/schema";
import { buildExport, defaultDraft, type AssessmentDraft, type ExportResult } from "./lib/assessment.js";
import { isTauri, loadFonts, loadOrCreateSigningKeypair, nextKeyId, saveFile } from "./lib/platform.js";
import { resultRowsFromJsonFiles, resultsToCsv } from "./lib/results.js";

const LS_DRAFT = "iomr.teacher.draft";

export default function App(): React.ReactElement {
  const [draft, setDraft] = useState<AssessmentDraft>(() => {
    try {
      const raw = localStorage.getItem(LS_DRAFT);
      if (raw) return JSON.parse(raw) as AssessmentDraft;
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

  useEffect(() => {
    localStorage.setItem(LS_DRAFT, JSON.stringify(draft));
  }, [draft]);

  useEffect(() => {
    void loadOrCreateSigningKeypair().then(async (kp) => {
      setKeypair(kp);
      const { keyFingerprint } = await import("@iomr/schema");
      setFingerprint(await keyFingerprint(kp.publicKey));
    });
  }, []);

  const manifestPreview = useMemo(() => {
    try {
      const m = computeLayout(draft.spec);
      return `${m.bubbles.length} bubbles · ${m.textBoxes.length} write-in boxes · ${draft.spec.paper}`;
    } catch (e) {
      return String((e as Error).message);
    }
  }, [draft.spec]);

  const doExport = async (): Promise<void> => {
    if (!keypair) return;
    setBusy(true);
    setError(null);
    try {
      const fonts = await loadFonts();
      const out = await buildExport({ draft, signing: keypair, keyId: nextKeyId(), fonts });
      setResult(out);
      await saveFile(out.filenames.sheet, out.sheetPdf);
      await saveFile(out.filenames.unlock, out.unlockPdf);
      await saveFile(out.filenames.bundle, out.bundleJson);
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const updateSpec = (patch: Partial<AssessmentSpec>): void => {
    setDraft((d) => ({ ...d, spec: { ...d.spec, ...patch } }));
  };

  return (
    <main className="app">
      <header className="appbar">
        <h1>iOMR — Teacher</h1>
        <span className="tag">{isTauri() ? "desktop app" : "browser mode"} · offline</span>
      </header>

      <section className="card">
        <h2>1 · Assessment</h2>
        <div className="row">
          <label className="field">
            Title
            <input
              type="text"
              value={draft.spec.title}
              maxLength={80}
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
            MCQ questions (1–40)
            <input
              type="number"
              min={1}
              max={40}
              value={draft.spec.mcqCount}
              onChange={(e) => updateSpec({ mcqCount: Math.max(1, Math.min(40, Number(e.target.value) || 1)) })}
            />
          </label>
          <label className="field">
            Options
            <select value={draft.spec.optionsPerQuestion} onChange={(e) => updateSpec({ optionsPerQuestion: Number(e.target.value) as 4 | 5 })}>
              <option value={4}>A–D</option>
              <option value={5}>A–E</option>
            </select>
          </label>
          <label className="field">
            Written answers (0–4)
            <input
              type="number"
              min={0}
              max={4}
              value={draft.spec.shortAnswerCount}
              onChange={(e) => updateSpec({ shortAnswerCount: Math.max(0, Math.min(4, Number(e.target.value) || 0)) })}
            />
          </label>
        </div>
        <p className="muted">Sheet preview: {manifestPreview}</p>
      </section>

      <section className="card">
        <h2>2 · Answer key</h2>
        <AnswerKeyEditor draft={draft} onChange={setDraft} />
        <p className="muted">
          Written answers are compared literally (no spell correction); UK/US spelling variants of the
          key are accepted automatically (colour/color).
        </p>
      </section>

      <section className="card">
        <h2>3 · Export</h2>
        <div className="row">
          <button className="primary" disabled={busy || !keypair} onClick={() => void doExport()}>
            {busy ? "Generating…" : "Generate sheet PDF + Unlock QR + .omrkey"}
          </button>
        </div>
        {error && <p className="bad">{error}</p>}
        {result && (
          <div>
            <h3>Files saved</h3>
            <ul>
              <li>{result.filenames.sheet} — print at 100 % scale (no fit-to-page)</li>
              <li>{result.filenames.unlock} — keep with the papers; students scan once</li>
              <li>{result.filenames.bundle} — give to students (encrypted)</li>
            </ul>
            <p className="muted">
              Layout hash {result.layoutHash.slice(0, 16)}… · teacher key fingerprint {fingerprint}
            </p>
            <p className="muted">
              Unlock link (fallback when a student cannot scan):{" "}
              <code>{`https://your-pwa-url/${result.unlockFragment.slice(0, 24)}…`}</code> — send the full
              fragment only over a channel you control; the key opens the marking key.
            </p>
            <pre className="report">{result.bundleJson.slice(0, 1200)}</pre>
          </div>
        )}
      </section>

      <section className="card">
        <h2>4 · Import student results</h2>
        <ResultsImporter />
      </section>

      <footer className="privacy">
        Everything stays on this machine. Created by Dr. Waleed Mandour, 2026. Not affiliated with or
        endorsed by IELTS, the British Council, IDP or Cambridge.
      </footer>
    </main>
  );
}

function AnswerKeyEditor({
  draft,
  onChange,
}: {
  draft: AssessmentDraft;
  onChange: (d: AssessmentDraft) => void;
}): React.ReactElement {
  const letters = draft.spec.optionsPerQuestion === 5 ? ["A", "B", "C", "D", "E"] : ["A", "B", "C", "D"];
  const setMcq = (q: number, option: string): void => {
    const next = { ...draft.mcqKeys, [q]: option };
    onChange({ ...draft, mcqKeys: next });
  };
  const setShort = (q: number, answer: string): void => {
    onChange({ ...draft, shortKeys: { ...draft.shortKeys, [q]: answer } });
  };
  const filled = Object.keys(draft.mcqKeys).length;
  return (
    <div>
      <p className="muted">
        {filled}/{draft.spec.mcqCount} MCQ keys set
      </p>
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
          {Array.from({ length: Math.ceil(draft.spec.mcqCount / 2) }, (_, row) => {
            const q1 = row + 1;
            const q2 = row + 1 + Math.ceil(draft.spec.mcqCount / 2);
            return (
              <tr key={row}>
                <td>{q1 <= draft.spec.mcqCount ? q1 : ""}</td>
                <td className="opts">
                  {q1 <= draft.spec.mcqCount &&
                    letters.map((opt) => (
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
                <td>{q2 <= draft.spec.mcqCount ? q2 : ""}</td>
                <td className="opts">
                  {q2 <= draft.spec.mcqCount &&
                    letters.map((opt) => (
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
            );
          })}
        </tbody>
      </table>
      {Array.from({ length: draft.spec.shortAnswerCount }, (_, i) => {
        const q = draft.spec.mcqCount + i + 1;
        return (
          <div className="row" key={q} style={{ marginTop: "0.5rem" }}>
            <label className="field">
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
      {error && <p className="bad">{error}</p>}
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

void fromBase64;
void safeFilename;

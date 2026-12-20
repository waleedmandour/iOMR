import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  computeLayout,
  finalizeManifest,
  gradeLiteral,
  type AnswerKeyPayload,
  type ScanResult,
  type SheetManifest,
} from "@iomr/schema";
import {
  clearAllData,
  listBundles,
  listSessions,
  putSession,
  type StoredBundle,
  type StoredSession,
} from "./lib/db.js";
import {
  importBundleFile,
  loadUnlocked,
  parseUnlockFragment,
  parseUnlockPayload,
  unlockStored,
  type StoredBundleWithKey,
} from "./lib/unlock.js";
import { resultsToCsv, download, resultToJson } from "./lib/exporters.js";
import { buildResult, type DraftState } from "./lib/session.js";
import { HANDWRITING_GATE_PXMM, BUBBLE_GATE_PXMM } from "./lib/pipeline.js";
import ScanWorker from "./scan.worker.ts?worker";
import OcrWorker from "./ocr.worker.ts?worker";

type Tab = "home" | "unlock" | "scan" | "review" | "results" | "settings";

interface OcrState {
  ready: boolean;
  progress: { stage: string; pct: number } | null;
  error: string | null;
}

export default function App(): React.ReactElement {
  const [tab, setTab] = useState<Tab>("home");
  const [bundles, setBundles] = useState<StoredBundle[]>([]);
  const [sessions, setSessions] = useState<StoredSession[]>([]);
  const [ocr, setOcr] = useState<OcrState>({ ready: false, progress: null, error: null });
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setBundles(await listBundles());
    setSessions(await listSessions());
  }, []);

  useEffect(() => {
    void refresh();
    // deep link #k=… (D-27: fragment, never query string). Runs on mount and
    // on hashchange — SPA navigation into /#k=… must also unlock.
    const applyUnlockFragment = (): void => {
      if (!location.hash.startsWith("#k=")) return;
      const parsed = parseUnlockFragment(location.hash);
      if (!parsed) return;
      void unlockStored(parsed.templateId, parsed.key)
        .then((r) => {
          setNotice(
            r
              ? `Unlocked template ${parsed.templateId}: ${r.title}`
              : `No imported bundle for template ${parsed.templateId} yet — import the .omrkey file first.`,
          );
          history.replaceState(null, "", location.pathname);
          return refresh();
        })
        .catch((e) => setNotice(`Unlock failed: ${String((e as Error).message)}`));
    };
    applyUnlockFragment();
    window.addEventListener("hashchange", applyUnlockFragment);
    return () => window.removeEventListener("hashchange", applyUnlockFragment);
  }, [refresh]);

  const unlockedBundles = useMemo(
    () => bundles.filter((b) => (b as StoredBundleWithKey).payload),
    [bundles],
  );

  const tabs: Array<[Tab, string]> = [
    ["home", "Home"],
    ["unlock", "Unlock"],
    ["scan", "Scan"],
    ["review", "Review"],
    ["results", "Results"],
    ["settings", "Settings"],
  ];

  return (
    <main className="app">
      <header className="appbar">
        <h1>iOMR</h1>
        <span className="tag">student marking · offline · on-device</span>
      </header>

      <nav className="tabs" aria-label="Sections">
        {tabs.map(([t, label]) => (
          <button key={t} aria-current={tab === t} onClick={() => setTab(t)}>
            {label}
            {t === "review" && pendingReviewCount(sessions) > 0 ? ` (${pendingReviewCount(sessions)})` : ""}
          </button>
        ))}
      </nav>

      {notice && (
        <section className="card">
          <p className="muted" role="status">{notice}</p>
        </section>
      )}

      {tab === "home" && <Home onGo={setTab} unlockedCount={unlockedBundles.length} />}
      {tab === "unlock" && (
        <UnlockPage
          bundles={bundles}
          onImported={async (msg) => { setNotice(msg); await refresh(); }}
        />
      )}
      {tab === "scan" && (
        <ScanPage
          bundles={unlockedBundles as StoredBundleWithKey[]}
          ocr={ocr}
          setOcr={setOcr}
          onDraftReady={(draft, key) => {
            scanDraftRef.current = draft;
            scanKeyRef.current = key;
            setTab("review");
            void refresh();
          }}
          onError={(msg) => setNotice(msg)}
        />
      )}
      {tab === "review" && (
        <ReviewPage
          draftRef={scanDraftRef}
          keyRef={scanKeyRef}
          onSaved={async () => { await refresh(); setTab("results"); }}
        />
      )}
      {tab === "results" && <ResultsPage sessions={sessions} onRefresh={refresh} />}
      {tab === "settings" && (
        <SettingsPage
          ocr={ocr}
          setOcr={setOcr}
          onClear={async () => { await refresh(); setNotice("All local data cleared."); }}
        />
      )}

      <footer className="privacy">
        No photo, text or report ever leaves this device. No server, no telemetry.
        Created by Dr. Waleed Mandour, 2026.
      </footer>
    </main>
  );
}

const scanDraftRef: { current: DraftState | null } = { current: null };
const scanKeyRef: { current: AnswerKeyPayload | null } = { current: null };

function pendingReviewCount(sessions: StoredSession[]): number {
  return sessions.filter((s) => (s.result as ScanResult).reviewCount > 0).length;
}

function Home({ onGo, unlockedCount }: { onGo: (t: Tab) => void; unlockedCount: number }): React.ReactElement {
  return (
    <section className="card">
      <h2>Mark your paper answer sheet</h2>
      <ol>
        <li>Ask your teacher for the <strong>.omrkey</strong> answer-key file and the <strong>Unlock QR</strong> page.</li>
        <li>Open <strong>Unlock</strong>, import the file, then scan the QR once. This saves the marking key on this device only.</li>
        <li>After the test, photograph your answer sheet and open <strong>Scan</strong>. Bubbles and digit grids are read on-device; handwritten answers are recognised literally and shown to you for confirmation.</li>
        <li>Check everything in <strong>Review</strong> — nothing is marked without you seeing it — then export the result for your teacher.</li>
      </ol>
      <p className="muted">
        {unlockedCount > 0
          ? `${unlockedCount} assessment${unlockedCount === 1 ? "" : "s"} unlocked on this device.`
          : "No assessment unlocked yet — start at Unlock."}
      </p>
      <div className="row">
        <button className="primary" onClick={() => onGo("unlock")}>Start: Unlock</button>
        <button onClick={() => onGo("scan")}>Scan a sheet</button>
      </div>
    </section>
  );
}

function UnlockPage({
  bundles,
  onImported,
}: {
  bundles: StoredBundle[];
  onImported: (msg: string) => Promise<void>;
}): React.ReactElement {
  const [importing, setImporting] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const pending = bundles.filter((b) => !(b as StoredBundleWithKey).payload);

  const doImport = async (file: File): Promise<void> => {
    setImporting(true);
    try {
      const text = await file.text();
      const out = await importBundleFile(text, null);
      await onImported(
        out.unlocked
          ? `Imported and unlocked template ${out.templateId}.`
          : `Imported bundle for template ${out.templateId} — now scan the Unlock QR (Unlock page) to unlock marking.`,
      );
    } catch (e) {
      await onImported(`Import failed: ${String((e as Error).message)}`);
    } finally {
      setImporting(false);
    }
  };

  const scanUnlockPhoto = async (file: File): Promise<void> => {
    setQrBusy(true);
    try {
      const { readBarcodes, setZXingModuleOverrides } = await import("zxing-wasm/reader");
      // self-hosted wasm (privacy: no third-party CDN)
      setZXingModuleOverrides({ locateFile: () => "/vendor/zxing_reader.wasm" });
      const results = await readBarcodes(file, { tryHarder: true });
      const payloadBytes = pickUnlockPayload(results);
      if (!payloadBytes) {
        await onImported("No Unlock QR found in that photo. Photograph the whole Unlock QR page straight-on and retake.");
        return;
      }
      const u = parseUnlockPayload(payloadBytes);
      const r = await unlockStored(u.templateId, u.key);
      await onImported(
        r
          ? `Unlocked template ${u.templateId}: ${r.title}${r.signatureValid ? "" : " (warning: signature invalid)"}`
          : `Template ${u.templateId} has no imported bundle yet — import the .omrkey file first, then scan again.`,
      );
    } catch (e) {
      await onImported(`QR scan failed: ${String((e as Error).message)}`);
    } finally {
      setQrBusy(false);
    }
  };

  return (
    <>
      <section className="card">
        <h2>1 · Import the answer-key bundle (.omrkey)</h2>
        <p className="muted">The file is encrypted; nothing in it is readable until this device holds the unlock key.</p>
        <input
          type="file"
          accept=".omrkey,application/json"
          disabled={importing}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void doImport(f);
          }}
        />
      </section>
      <section className="card">
        <h2>2 · Scan the Unlock QR (one photo of the printed page)</h2>
        <p className="muted">The QR carries the 32-byte key (36 B byte-mode payload, D-27). The key stays on this device.</p>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          disabled={qrBusy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void scanUnlockPhoto(f);
          }}
        />
        {pending.length > 0 && (
          <p className="muted">Pending bundles: {pending.map((b) => `template ${b.templateId}`).join(", ")}</p>
        )}
      </section>
      <section className="card">
        <h2>Unlocked assessments</h2>
        {bundles.length === 0 ? (
          <p className="muted">Nothing imported yet.</p>
        ) : (
          <table className="results">
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Template</th>
                <th>Status</th>
                <th>Key</th>
              </tr>
            </thead>
            <tbody>
              {bundles.map((b) => {
                const withKey = b as StoredBundleWithKey;
                return (
                  <tr key={b.templateId}>
                    <td>{withKey.title}</td>
                    <td>{b.templateId}</td>
                    <td>
                      {withKey.payload ? (
                        <span className="ok">unlocked</span>
                      ) : (
                        <span className="warn">pending QR</span>
                      )}
                    </td>
                    <td>
                      {withKey.signatureValid === false ? (
                        <span className="bad">signature invalid</span>
                      ) : withKey.keyB64 ? (
                        "on device"
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

/** From zxing results, extract the 36-byte unlock payload (schema v1). */
function pickUnlockPayload(results: Array<{ bytes?: Uint8Array; text?: string; format?: string }>): Uint8Array | null {
  for (const r of results) {
    if (r.bytes && r.bytes.length === 36 && r.bytes[0] === 1) return r.bytes;
    if (r.bytes && r.bytes.length === 24 && r.bytes[0] === 2) return null; // sheet QR: not an unlock key
  }
  return null;
}

function ScanPage({
  bundles,
  ocr,
  setOcr,
  onDraftReady,
  onError,
}: {
  bundles: StoredBundleWithKey[];
  ocr: OcrState;
  setOcr: React.Dispatch<React.SetStateAction<OcrState>>;
  onDraftReady: (draft: DraftState, key: AnswerKeyPayload) => void;
  onError: (msg: string) => void;
}): React.ReactElement {
  const [templateId, setTemplateId] = useState<number | "">(bundles[0]?.templateId ?? "");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<string>("");
  const [quality, setQuality] = useState<{ pxPerMm: number; handwritingGate: boolean } | null>(null);
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => () => workerRef.current?.terminate(), []);

  const scanFile = async (file: File): Promise<void> => {
    if (templateId === "") {
      onError("Pick an assessment first (unlock one at the Unlock tab).");
      return;
    }
    const stored = await loadUnlocked(Number(templateId));
    if (!stored?.payload) {
      onError("That template is not unlocked yet.");
      return;
    }
    const manifest = await manifestForTemplate(Number(templateId));
    if (!manifest) {
      onError("Sheet manifest missing — re-import the .omrkey bundle (it embeds the manifest).");
      return;
    }
    setBusy(true);
    setStage("reading photo…");
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const capW = Math.min(bmp.width, 3200);
      const scale = capW / bmp.width;
      const w = Math.round(bmp.width * scale);
      const h = Math.round(bmp.height * scale);
      const canvas = new OffscreenCanvas(w, h);
      const c2d = canvas.getContext("2d", { willReadFrequently: true })!;
      c2d.drawImage(bmp, 0, 0, w, h);
      const imageData = c2d.getImageData(0, 0, w, h);
      bmp.close();

      setStage("finding markers…");
      const worker = workerRef.current ?? new ScanWorker();
      workerRef.current = worker;
      const result = await new Promise<import("./scan.worker.js").ScanResponse>((resolve) => {
        const onMsg = (ev: MessageEvent<import("./scan.worker.js").ScanResponse>): void => {
          worker.removeEventListener("message", onMsg);
          resolve(ev.data);
        };
        worker.addEventListener("message", onMsg);
        worker.postMessage(
          { type: "scan", rgba: imageData.data, width: w, height: h, manifest, handwriting: true },
          [imageData.data.buffer],
        );
      });

      if (result.type !== "scan-result") {
        setBusy(false);
        setStage("");
        onError(result.detail);
        return;
      }
      setQuality({ pxPerMm: result.pxPerMm, handwritingGate: result.handwritingGate });

      // assemble draft
      const draft: DraftState = {
        manifest,
        pxPerMm: result.pxPerMm,
        handwritingGate: result.handwritingGate,
        questions: result.questions,
        idDigits: result.idDigits,
        sectionDigits: result.sectionDigits,
        crops: result.crops,
        literals: new Map(),
        scannedAt: new Date().toISOString(),
      };

      // handwriting OCR (only above the 11.8 px/mm gate)
      const inkedCrops = result.crops.filter((c) => c.inkFraction > 0.015);
      if (inkedCrops.length > 0) {
        if (!ocr.ready) {
          onError("The handwriting recogniser is not downloaded yet — finish bubbles now, download the model in Settings, then re-scan or type answers in Review.");
        } else {
          setStage("reading handwriting…");
          const literals = await runOcr(inkedCrops);
          for (const r of literals) draft.literals.set(r.q, r.literal);
        }
      }

      setBusy(false);
      setStage("");
      onDraftReady(draft, stored.payload);
    } catch (e) {
      setBusy(false);
      setStage("");
      onError(`Scan failed: ${String((e as Error).message)}`);
    }
  };

  return (
    <>
      <section className="card">
        <h2>Scan the filled answer sheet</h2>
        <ol>
          <li>Pick the assessment (unlocked on this device):{" "}
            <select value={templateId} onChange={(e) => setTemplateId(e.target.value === "" ? "" : Number(e.target.value))}>
              <option value="">— choose —</option>
              {bundles.map((b) => (
                <option key={b.templateId} value={b.templateId}>
                  {b.title} (template {b.templateId})
                </option>
              ))}
            </select>
          </li>
          <li>Photograph the sheet straight-on: all four dark corner squares visible, even light, no shadows.</li>
        </ol>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          disabled={busy || templateId === ""}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void scanFile(f);
          }}
        />
        {stage && <p role="status">{stage}</p>}
        {quality && (
          <p className="muted">
            Measured {quality.pxPerMm.toFixed(1)} px/mm —{" "}
            {quality.pxPerMm >= BUBBLE_GATE_PXMM ? (
              <span className="ok">bubble gate PASS (≥ {BUBBLE_GATE_PXMM})</span>
            ) : (
              <span className="bad">below bubble gate ({BUBBLE_GATE_PXMM})</span>
            )}
            {" · "}
            {quality.handwritingGate ? (
              <span className="ok">handwriting gate PASS (≥ {HANDWRITING_GATE_PXMM})</span>
            ) : (
              <span className="warn">handwriting gate FAIL (≤ {HANDWRITING_GATE_PXMM}) — crops skipped</span>
            )}
          </p>
        )}
      </section>
      <section className="card">
        <h2>Handwriting recogniser</h2>
        {ocr.ready ? (
          <p className="ok">Model cached on this device — handwriting reads offline.</p>
        ) : (
          <p className="muted">
            One-time ~64 MB download (goes to Settings → download). Bubble marking works without it;
            handwriting answers are typed in Review instead.
          </p>
        )}
        {ocr.progress && (
          <div className="progressbar" aria-live="polite">
            <div style={{ width: `${Math.round(ocr.progress.pct * 100)}%` }} />
          </div>
        )}
        {ocr.error && <p className="bad">{ocr.error}</p>}
      </section>
    </>
  );
}

/**
 * The scanner recomputes the layout deterministically from the assessment
 * spec inside the unlocked bundle (integer µm → identical manifest) and
 * verifies the hash against the bundle's layoutHash (AAD-bound, D-27).
 */
async function manifestForTemplate(templateId: number): Promise<SheetManifest | null> {
  const stored = await loadUnlocked(templateId);
  if (!stored?.payload) return null;
  const payload = stored.payload as AnswerKeyPayload;
  const manifest = await finalizeManifest(computeLayout(payload.spec));
  if (manifest.layoutHash !== stored.layoutHash) {
    throw new Error("layout hash mismatch — the bundle does not match this sheet layout");
  }
  return manifest;
}

async function runOcr(crops: Array<{ index: number; q: number; w: number; h: number; gray: Float32Array }>): Promise<Array<{ index: number; q: number; literal: string | null }>> {
  const worker = new OcrWorker();
  return new Promise((resolve, reject) => {
    const onMsg = async (ev: MessageEvent<import("./ocr.worker.js").OcrResponse>): Promise<void> => {
      const msg = ev.data;
      if (msg.type === "ready") {
        worker.postMessage({ type: "read", crops });
      } else if (msg.type === "read-result") {
        worker.terminate();
        resolve(msg.results);
      } else if (msg.type === "ocr-error") {
        worker.terminate();
        reject(new Error(msg.detail));
      }
    };
    worker.addEventListener("message", onMsg);
    worker.postMessage({ type: "load", modelRoot: "/models" });
  });
}

function ReviewPage({
  draftRef,
  keyRef,
  onSaved,
}: {
  draftRef: { current: DraftState | null };
  keyRef: { current: AnswerKeyPayload | null };
  onSaved: () => Promise<void>;
}): React.ReactElement {
  const draft = draftRef.current;
  const key = keyRef.current;
  const [overrides, setOverrides] = useState<{
    mcq: Map<number, string[]>;
    short: Map<number, string | null>;
    id: Map<number, number | null>;
    section: Map<number, number | null>;
  }>(() => ({ mcq: new Map(), short: new Map(), id: new Map(), section: new Map() }));

  if (!draft || !key) {
    return (
      <section className="card">
        <h2>Nothing to review</h2>
        <p className="muted">Scan a sheet first. Every reading is shown here before it is recorded.</p>
      </section>
    );
  }

  const letters = ["A", "B", "C", "D", "E"].slice(0, draft.manifest.spec.optionsPerQuestion);

  const toggleMcq = (q: number, opt: string): void => {
    const next = new Map(overrides.mcq);
    const cur = next.get(q) ?? draft.questions.find((x) => x.q === q)!.markedOptions;
    const now = cur.includes(opt) ? cur.filter((o) => o !== opt) : [...cur, opt];
    next.set(q, now);
    setOverrides({ ...overrides, mcq: next });
  };

  const save = async (): Promise<void> => {
    // apply review overrides onto the draft
    for (const [q, marked] of overrides.mcq) {
      const qq = draft.questions.find((x) => x.q === q);
      if (qq) qq.markedOptions = marked;
      if (qq) qq.zone = marked.length <= 1 ? "AUTO_CONFIRMED" : "REVIEW";
    }
    for (const [q, literal] of overrides.short) {
      draft.literals.set(q, literal);
    }
    for (const [col, digit] of overrides.id) {
      const d = draft.idDigits.find((x) => x.col === col);
      if (d) { d.digit = digit; d.uncertain = false; }
    }
    for (const [col, digit] of overrides.section) {
      const d = draft.sectionDigits.find((x) => x.col === col);
      if (d) { d.digit = digit; d.uncertain = false; }
    }
    const result = buildResult(draft, key);
    await putSession({ id: `${result.templateId}-${result.gradedAt}`, result, savedAt: result.gradedAt });
    draftRef.current = null;
    keyRef.current = null;
    await onSaved();
  };

  const idUncertain = draft.idDigits.some((d) => d.uncertain);
  const sectionUncertain = draft.sectionDigits.some((d) => d.uncertain);

  return (
    <>
      <section className="card">
        <h2>Review — nothing is recorded until you confirm</h2>
        <p className="muted">
          Zone rules: bubbles with exactly one (or zero) marks are auto-confirmed; double marks are
          flagged. Handwritten answers are ALWAYS review-first (D-26).
        </p>
        <DigitEditor
          label="Student ID"
          digits={draft.idDigits}
          overrides={overrides.id}
          setOverride={(col, digit) => {
            const next = new Map(overrides.id);
            next.set(col, digit);
            setOverrides({ ...overrides, id: next });
          }}
          uncertainBanner={idUncertain}
        />
        <DigitEditor
          label="Section"
          digits={draft.sectionDigits}
          overrides={overrides.section}
          setOverride={(col, digit) => {
            const next = new Map(overrides.section);
            next.set(col, digit);
            setOverrides({ ...overrides, section: next });
          }}
          uncertainBanner={sectionUncertain}
        />
      </section>

      <section className="card">
        <h2>Multiple choice ({draft.questions.length})</h2>
        {draft.questions.map((qq) => {
          const marked = overrides.mcq.get(qq.q) ?? qq.markedOptions;
          const zone = marked.length <= 1 ? "AUTO_CONFIRMED" : "REVIEW";
          return (
            <div className="review-q" key={qq.q}>
              <div>
                <strong>Q{qq.q}</strong>{" "}
                <span className={`zone-chip ${zone === "REVIEW" ? "review" : "auto"}`}>
                  {zone === "REVIEW" ? "REVIEW" : "auto"}
                </span>
              </div>
              <div className="opts">
                {letters.map((opt) => (
                  <button
                    key={opt}
                    className={marked.includes(opt) ? "sel" : ""}
                    aria-pressed={marked.includes(opt)}
                    onClick={() => toggleMcq(qq.q, opt)}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </section>

      {draft.manifest.spec.shortAnswerCount > 0 && (
        <section className="card">
          <h2>Handwritten answers — confirm the literal reading</h2>
          <p className="muted">
            No spell correction. What you confirm is what is graded (missing spelling = wrong, like the exam).
          </p>
          {draft.manifest.textBoxes.map((t) => {
            const crop = draft.crops.find((c) => c.index === t.index);
            const blank = crop ? crop.inkFraction <= 0.015 : true;
            const literal = overrides.short.get(t.q) ?? draft.literals.get(t.q) ?? "";
            const keyEntry = key.short.find((k) => k.q === t.q);
            const verdict = blank ? null : literal === "" ? null : gradeLiteral(literal, keyEntry?.answer ?? "").correct;
            return (
              <div className="review-q" key={t.q}>
                <div>
                  <strong>Q{t.q}</strong>{" "}
                  {blank ? (
                    <span className="muted">blank (ink {crop ? (crop.inkFraction * 100).toFixed(1) : "?"}%)</span>
                  ) : (
                    <span className={`zone-chip review`}>REVIEW</span>
                  )}
                  {verdict !== null && (
                    <span className={verdict ? "ok" : "bad"}> {verdict ? "matches key" : "does not match key"}</span>
                  )}
                </div>
                {crop && <CropPreview crop={crop} />}
                <input
                  type="text"
                  value={literal}
                  placeholder={blank ? "(blank)" : draft.handwritingGate ? "type the answer as written" : "resolution too low — type what the student wrote"}
                  onChange={(e) => {
                    const next = new Map(overrides.short);
                    next.set(t.q, e.target.value);
                    setOverrides({ ...overrides, short: next });
                  }}
                />
              </div>
            );
          })}
        </section>
      )}

      <section className="card">
        <div className="row">
          <button className="primary" onClick={() => void save()}>
            Confirm and record result
          </button>
          <span className="muted">Saved on this device only; export at Results.</span>
        </div>
      </section>
    </>
  );
}

function DigitEditor({
  label,
  digits,
  overrides,
  setOverride,
  uncertainBanner,
}: {
  label: string;
  digits: Array<{ col: number; digit: number | null; uncertain: boolean }>;
  overrides: Map<number, number | null>;
  setOverride: (col: number, digit: number | null) => void;
  uncertainBanner: boolean;
}): React.ReactElement {
  return (
    <div>
      <h3>
        {label}{" "}
        {uncertainBanner && <span className="zone-chip review">uncertain — tap digits</span>}
      </h3>
      <div className="digitgrid">
        {digits.map((d) => {
          const val = overrides.has(d.col) ? overrides.get(d.col) : d.digit;
          return (
            <div className="pos" key={d.col}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                <button
                  key={n}
                  className={val === n ? "sel" : ""}
                  aria-pressed={val === n}
                  onClick={() => setOverride(d.col, val === n ? null : n)}
                >
                  {n}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CropPreview({
  crop,
}: {
  crop: { gray: Float32Array; w: number; h: number };
}): React.ReactElement {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = crop.w;
    canvas.height = crop.h;
    const ctx = canvas.getContext("2d")!;
    const img = ctx.createImageData(crop.w, crop.h);
    for (let i = 0; i < crop.w * crop.h; i++) {
      const v = Math.round(Math.max(0, Math.min(1, crop.gray[i])) * 255);
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [crop]);
  return <canvas className="crop" ref={ref} aria-label="handwritten answer crop" />;
}

function ResultsPage({ sessions, onRefresh }: { sessions: StoredSession[]; onRefresh: () => Promise<void> }): React.ReactElement {
  const results = sessions.map((s) => s.result as ScanResult);
  return (
    <section className="card">
      <h2>Recorded results ({results.length})</h2>
      {results.length === 0 ? (
        <p className="muted">No results yet — scan and confirm a sheet first.</p>
      ) : (
        <>
          <table className="results">
            <thead>
              <tr>
                <th>Student ID</th>
                <th>Section</th>
                <th>Score</th>
                <th>Review items</th>
                <th>Assessment</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {results.map((r, i) => (
                <tr key={i}>
                  <td>{r.studentId.digits.map((d) => (d === null ? "?" : d)).join("")}{r.studentId.uncertain ? " ⚠" : ""}</td>
                  <td>{r.section.digits.map((d) => (d === null ? "?" : d)).join("")}{r.section.uncertain ? " ⚠" : ""}</td>
                  <td>{r.score.total}/{r.score.max}</td>
                  <td>{r.reviewCount}</td>
                  <td>{r.title}</td>
                  <td>
                    <button
                      onClick={() =>
                        download(`iomr-result-${r.studentId.digits.join("") || "unknown"}.json`, resultToJson(r), "application/json")
                      }
                    >
                      JSON
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: "0.8rem" }}>
            <button className="primary" onClick={() => download("iomr-results.csv", resultsToCsv(results), "text/csv")}>
              Export CSV for teacher (injection-safe, D-28)
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function SettingsPage({
  ocr,
  setOcr,
  onClear,
}: {
  ocr: OcrState;
  setOcr: React.Dispatch<React.SetStateAction<OcrState>>;
  onClear: () => Promise<void>;
}): React.ReactElement {
  const busyRef = useRef(false);

  const downloadModel = async (): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setOcr((s) => ({ ...s, error: null, progress: { stage: "starting", pct: 0 } }));
    const worker = new OcrWorker();
    worker.onmessage = (ev: MessageEvent<import("./ocr.worker.js").OcrResponse>) => {
      const msg = ev.data;
      if (msg.type === "progress") {
        const pct = msg.total > 0 ? msg.loaded / msg.total : 0;
        setOcr((s) => ({ ...s, progress: { stage: msg.stage, pct } }));
      } else if (msg.type === "ready") {
        setOcr({ ready: true, progress: null, error: null });
        worker.terminate();
        busyRef.current = false;
      } else if (msg.type === "ocr-error") {
        setOcr((s) => ({ ...s, progress: null, error: msg.detail }));
        worker.terminate();
        busyRef.current = false;
      }
    };
    worker.onerror = (e) => {
      setOcr((s) => ({ ...s, progress: null, error: String(e.message || "worker error") }));
      busyRef.current = false;
    };
    worker.postMessage({ type: "load", modelRoot: "/models" });
  };

  const clearEverything = async (): Promise<void> => {
    await clearAllData();
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    localStorage.clear();
    sessionStorage.clear();
    await onClear();
  };

  return (
    <>
      <section className="card">
        <h2>Handwriting recogniser (offline model)</h2>
        <p className="muted">
          TrOCR-small q8, ~64 MB, self-hosted with this app (no third-party server). Downloaded once,
          cached by the service worker, then fully offline (D-9).
        </p>
        {ocr.progress && (
          <div>
            <div className="progressbar" aria-live="polite">
              <div style={{ width: `${Math.round((ocr.progress.pct || 0) * 100)}%` }} />
            </div>
            <p className="muted">{ocr.progress.stage}: {Math.round((ocr.progress.pct || 0) * 100)}%</p>
          </div>
        )}
        <div className="row">
          <button className="primary" disabled={ocr.ready} onClick={() => void downloadModel()}>
            {ocr.ready ? "Model cached" : "Download model (~64 MB)"}
          </button>
        </div>
        {ocr.error && <p className="bad">{ocr.error}</p>}
      </section>
      <section className="card">
        <h2>Clear all local data</h2>
        <p className="muted">
          Removes recorded results, unlocked bundles + keys, settings, cached model files and the
          service worker caches. Nothing is ever uploaded, so this erases everything.
        </p>
        <button className="danger" onClick={() => void clearEverything()}>
          Clear everything
        </button>
      </section>
      <section className="card">
        <h2>About</h2>
        <p className="muted">
          iOMR — privacy-first offline paper-assessment marking. Review-first marking (D-26); literal
          handwriting reading without spell correction (D-10). Not affiliated with or endorsed by IELTS,
          the British Council, IDP or Cambridge. Created by Dr. Waleed Mandour, 2026.
        </p>
      </section>
    </>
  );
}

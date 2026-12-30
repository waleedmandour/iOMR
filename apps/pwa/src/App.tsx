import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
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
  importScanLink,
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
import { dictionaries, getLang, storeLang, TContext, useT, type Lang } from "./i18n.js";
import TeacherMode from "./teacher/TeacherMode.js";

type Tab = "home" | "unlock" | "scan" | "review" | "results" | "teacher" | "settings";

interface OcrState {
  ready: boolean;
  progress: { stage: string; pct: number } | null;
  error: string | null;
}

export default function App(): React.ReactElement {
  const [lang, setLang] = useState<Lang>(getLang());
  const t = dictionaries[lang];
  const [tab, setTab] = useState<Tab>("home");
  const [bundles, setBundles] = useState<StoredBundle[]>([]);
  const [sessions, setSessions] = useState<StoredSession[]>([]);
  const [ocr, setOcr] = useState<OcrState>({ ready: false, progress: null, error: null });
  const [notice, setNotice] = useState<string | null>(null);
  const [preferredTemplate, setPreferredTemplate] = useState<number | null>(null);
  const [justScored, setJustScored] = useState<ScanResult | null>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    storeLang(lang);
  }, [lang]);

  // A cached handwriting model loads automatically on boot (silent, no
  // download is ever started on its own — the Settings button stays the
  // only path to fetch the ~96 MB bundle).
  useEffect(() => {
    void isModelCached().then((cached) => {
      if (cached) void startOcrLoad(setOcr);
    });
  }, []);

  const refresh = useCallback(async () => {
    setBundles(await listBundles());
    setSessions(await listSessions());
  }, []);

  useEffect(() => {
    void refresh();
    // deep links (fragments, never query strings). #k= unlocks an already
    // imported bundle (D-27); #s= is the self-contained Scan QR link — it
    // imports the encrypted bundle + unlock key and lands on the scanner.
    const applyDeepLink = (): void => {
      if (location.hash.startsWith("#s=")) {
        void importScanLink(location.hash)
          .then(async (out) => {
            history.replaceState(null, "", location.pathname);
            if (!out) {
              setNotice(t.scanLinkInvalid);
              return refresh();
            }
            setPreferredTemplate(out.templateId);
            setNotice(t.scanLinkUnlocked(out.templateId) + (out.signatureValid ? "" : t.sigWarning));
            setTab("scan");
            return refresh();
          })
          .catch((e) => setNotice(t.unlockFailed(String((e as Error).message))));
        return;
      }
      if (!location.hash.startsWith("#k=")) return;
      const parsed = parseUnlockFragment(location.hash);
      if (!parsed) return;
      void unlockStored(parsed.templateId, parsed.key)
        .then((r) => {
          setNotice(
            r
              ? t.unlockedTemplate(parsed.templateId, r.title)
              : t.noBundleYet(parsed.templateId),
          );
          history.replaceState(null, "", location.pathname);
          return refresh();
        })
        .catch((e) => setNotice(t.unlockFailed(String((e as Error).message))));
    };
    applyDeepLink();
    window.addEventListener("hashchange", applyDeepLink);
    return () => window.removeEventListener("hashchange", applyDeepLink);
  }, [refresh, t]);

  const unlockedBundles = useMemo(
    () => bundles.filter((b) => (b as StoredBundleWithKey).payload),
    [bundles],
  );

  // Assessments whose marks the teacher keeps (releaseGrades "off"):
  // the score column and the score screen stay hidden on this device.
  const withheldTemplates = useMemo(
    () =>
      new Set(
        unlockedBundles
          .filter((b) => ((b as StoredBundleWithKey).payload as AnswerKeyPayload | null)?.spec?.releaseGrades !== "auto")
          .map((b) => b.templateId),
      ),
    [unlockedBundles],
  );

  const tabs: Array<[Tab, string, React.ReactElement]> = [
    ["home", t.tabHome, <IconHome key="i" />],
    ["unlock", t.tabUnlock, <IconKey key="i" />],
    ["scan", t.tabScan, <IconCamera key="i" />],
    ["review", t.tabReview, <IconCheck key="i" />],
    ["results", t.tabResults, <IconList key="i" />],
    ["teacher", t.tabTeacher, <IconUsers key="i" />],
    ["settings", t.tabSettings, <IconGear key="i" />],
  ];

  return (
    <TContext.Provider value={t}>
      <div className="shell">
        <header className="appbar">
          <div className="appbar-text">
            <h1>iOMR</h1>
            <span className="tag">{t.appTag}</span>
          </div>
          <div className="lang-switch" role="group" aria-label={t.langHeading}>
            <button
              className={lang === "en" ? "lang sel" : "lang"}
              onClick={() => setLang("en")}
              aria-pressed={lang === "en"}
            >
              English
            </button>
            <button
              className={lang === "ar" ? "lang sel" : "lang"}
              onClick={() => setLang("ar")}
              aria-pressed={lang === "ar"}
              lang="ar"
            >
              العربية
            </button>
          </div>
        </header>

        {notice && (
          <section className="card">
            <p className="muted" role="status">{notice}</p>
          </section>
        )}

        <main className="content">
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
              preferredTemplateId={preferredTemplate}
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
              withheld={scanKeyRef.current ? withheldTemplates.has(scanKeyRef.current.templateId) : false}
              onSaved={async (result) => {
                await refresh();
                if (scanDraftQueue.current.length > 0) {
                  setTab("review");
                  setNotice(null);
                  return;
                }
                setTab("results");
                if (withheldTemplates.has(result.templateId)) {
                  setJustScored(null);
                  setNotice(t.withheldNotice);
                } else {
                  setJustScored(result);
                  setNotice(null);
                }
              }}
            />
          )}
          {tab === "results" && (
            <ResultsPage
              sessions={sessions}
              onRefresh={refresh}
              withheldTemplates={withheldTemplates}
              justScored={justScored}
              onDismissScore={() => setJustScored(null)}
            />
          )}
          {tab === "teacher" && <TeacherMode />}
          {tab === "settings" && (
            <SettingsPage
              ocr={ocr}
              setOcr={setOcr}
              lang={lang}
              setLang={setLang}
              onClear={async () => { await refresh(); setNotice(t.allCleared); }}
            />
          )}
        </main>

        <nav className="tabbar" aria-label="Sections">
          {tabs.map(([tb, label, icon]) => (
            <button key={tb} aria-current={tab === tb} onClick={() => setTab(tb)}>
              {icon}
              <span className="tab-label">
                {label}
                {tb === "review" && pendingReviewCount(sessions) > 0 ? ` (${pendingReviewCount(sessions)})` : ""}
              </span>
            </button>
          ))}
        </nav>

        <footer className="privacy">{t.footer}</footer>
      </div>
    </TContext.Provider>
  );
}

const scanDraftQueue: { current: DraftState[] } = { current: [] };
const scanDraftRef: { current: DraftState | null } = { current: null };
const scanKeyRef: { current: AnswerKeyPayload | null } = { current: null };

function pendingReviewCount(sessions: StoredSession[]): number {
  return sessions.filter((s) => (s.result as ScanResult).reviewCount > 0).length;
}

function Home({ onGo, unlockedCount }: { onGo: (tb: Tab) => void; unlockedCount: number }): React.ReactElement {
  const t = useT();
  return (
    <>
      <section className="card">
        <h2>{t.homeTitle}</h2>
        <ol>
          <li>{t.homeStep1}</li>
          <li>{t.homeStep2}</li>
          <li>{t.homeStep3}</li>
          <li>{t.homeStep4}</li>
        </ol>
        <p className="muted">
          {unlockedCount > 0 ? t.homeUnlocked(unlockedCount) : t.homeNoneUnlocked}
        </p>
        <div className="row">
          <button className="primary" onClick={() => onGo("unlock")}>{t.homeStart}</button>
          <button onClick={() => onGo("scan")}>{t.homeScan}</button>
        </div>
      </section>
      <section className="card">
        <h2>{t.homeTeacherTitle}</h2>
        <p>{t.homeTeacherBody}</p>
        <div className="row">
          <button className="primary" onClick={() => onGo("teacher")}>{t.homeTeacherBtn}</button>
        </div>
      </section>
    </>
  );
}

function UnlockPage({
  bundles,
  onImported,
}: {
  bundles: StoredBundle[];
  onImported: (msg: string) => Promise<void>;
}): React.ReactElement {
  const t = useT();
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
          ? t.importedUnlocked(out.templateId)
          : t.importedPending(out.templateId),
      );
    } catch (e) {
      await onImported(t.importFailed(String((e as Error).message)));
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
        await onImported(t.noUnlockQrInPhoto);
        return;
      }
      const u = parseUnlockPayload(payloadBytes);
      const r = await unlockStored(u.templateId, u.key);
      await onImported(
        r
          ? t.unlockedTemplate(u.templateId, r.title) + (r.signatureValid ? "" : t.sigWarning)
          : t.templateNoBundle(u.templateId),
      );
    } catch (e) {
      await onImported(t.qrScanFailed(String((e as Error).message)));
    } finally {
      setQrBusy(false);
    }
  };

  return (
    <>
      <section className="card">
        <h2>{t.importTitle}</h2>
        <p className="muted">{t.importHint}</p>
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
        <h2>{t.qrTitle}</h2>
        <p className="muted">{t.qrHint}</p>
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
          <p className="muted">{t.pendingBundles(pending.map((b) => `${b.templateId}`).join(", "))}</p>
        )}
      </section>
      <section className="card">
        <h2>{t.listTitle}</h2>
        {bundles.length === 0 ? (
          <p className="muted">{t.nothingImported}</p>
        ) : (
          <div className="table-scroll">
            <table className="results">
              <thead>
                <tr>
                  <th>{t.thAssessment}</th>
                  <th>{t.thTemplate}</th>
                  <th>{t.thStatus}</th>
                  <th>{t.thKey}</th>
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
                          <span className="ok">{t.statusUnlocked}</span>
                        ) : (
                          <span className="warn">{t.statusPendingQr}</span>
                        )}
                      </td>
                      <td>
                        {withKey.signatureValid === false ? (
                          <span className="bad">{t.statusSignatureInvalid}</span>
                        ) : withKey.keyB64 ? (
                          t.keyOnDevice
                        ) : (
                          t.noKey
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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
  preferredTemplateId,
  ocr,
  setOcr,
  onDraftReady,
  onError,
}: {
  bundles: StoredBundleWithKey[];
  preferredTemplateId?: number | null;
  ocr: OcrState;
  setOcr: React.Dispatch<React.SetStateAction<OcrState>>;
  onDraftReady: (draft: DraftState, key: AnswerKeyPayload) => void;
  onError: (msg: string) => void;
}): React.ReactElement {
  const t = useT();
  const [templateId, setTemplateId] = useState<number | "">(preferredTemplateId ?? bundles[0]?.templateId ?? "");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<string>("");
  const [quality, setQuality] = useState<{ pxPerMm: number; handwritingGate: boolean } | null>(null);
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => () => workerRef.current?.terminate(), []);

  const scanFile = async (file: File): Promise<void> => {
    if (templateId === "") {
      onError(t.pickAssessmentFirst);
      return;
    }
    const stored = await loadUnlocked(Number(templateId));
    if (!stored?.payload) {
      onError(t.notUnlockedYet);
      return;
    }
    const manifest = await manifestForTemplate(Number(templateId));
    if (!manifest) {
      onError(t.manifestMissing);
      return;
    }
    setBusy(true);
    setStage(t.stageReadingPhoto);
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

      setStage(t.stageFindingMarkers);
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
      const first = result.sheets[0];
      setQuality({ pxPerMm: first.pxPerMm, handwritingGate: first.handwritingGate });

      // ONE quality gate in both modes (plan change 3): resolution, blur
      // and glare — the student screen REJECTS instead of only warning
      // (pilot finding 6: the worker ignored BUBBLE_GATE_PXMM).
      if (!first.quality.ok) {
        setBusy(false);
        setStage("");
        const why: string[] = [];
        if (!first.quality.bubbleGate) why.push(t.qualityLowRes(BUBBLE_GATE_PXMM));
        if (!first.quality.blurGate) why.push(t.qualityBlur);
        if (!first.quality.glareGate) why.push(t.qualityGlare);
        onError(t.qualityReject(why.join(" · ")));
        return;
      }

      // one draft per printed sheet on the photo (two-up pages yield two)
      scanDraftQueue.current = [];
      let lastDraft: DraftState | null = null;
      for (const sheet of result.sheets) {
        const draft: DraftState = {
          manifest,
          pxPerMm: sheet.pxPerMm,
          handwritingGate: sheet.handwritingGate,
          reader: sheet.reader,
          questions: sheet.questions,
          idDigits: sheet.idDigits,
          sectionDigits: sheet.sectionDigits,
          crops: sheet.crops,
          literals: new Map(),
          scannedAt: new Date().toISOString(),
        };
        // handwriting OCR (only above the 11.8 px/mm gate)
        const inkedCrops = sheet.crops.filter((c) => c.inkFraction > 0.015);
        if (inkedCrops.length > 0) {
          if (!ocr.ready) {
            onError(t.ocrNotReady);
          } else {
            setStage(t.stageReadingHandwriting);
            const literals = await runOcr(inkedCrops);
            for (const r of literals) draft.literals.set(r.q, r.literal);
          }
        }
        scanDraftQueue.current.push(draft);
        lastDraft = draft;
      }

      setBusy(false);
      setStage("");
      onDraftReady(lastDraft!, stored.payload);
    } catch (e) {
      setBusy(false);
      setStage("");
      onError(t.scanFailed(String((e as Error).message)));
    }
  };

  return (
    <>
      <section className="card">
        <h2>{t.scanTitle}</h2>
        <ol>
          <li>
            {t.scanStep1}{" "}
            <select value={templateId} onChange={(e) => setTemplateId(e.target.value === "" ? "" : Number(e.target.value))}>
              <option value="">{t.chooseAssessment}</option>
              {bundles.map((b) => (
                <option key={b.templateId} value={b.templateId}>
                  {b.title} ({b.templateId})
                </option>
              ))}
            </select>
          </li>
          <li>{t.scanStep2}</li>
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
            {t.measured(quality.pxPerMm)}{" · "}
            {quality.pxPerMm >= BUBBLE_GATE_PXMM ? (
              <span className="ok">{t.bubbleGatePass(BUBBLE_GATE_PXMM)}</span>
            ) : (
              <span className="bad">{t.bubbleGateFail(BUBBLE_GATE_PXMM)}</span>
            )}
            {" · "}
            {quality.handwritingGate ? (
              <span className="ok">{t.handwritingGatePass(HANDWRITING_GATE_PXMM)}</span>
            ) : (
              <span className="warn">{t.handwritingGateFail(HANDWRITING_GATE_PXMM)}</span>
            )}
          </p>
        )}
      </section>
      <section className="card">
        <h2>{t.ocrCardTitle}</h2>
        {ocr.ready ? (
          <p className="ok">{t.ocrReady}</p>
        ) : (
          <p className="muted">{t.ocrHint}</p>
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
    throw new Error("layout hash mismatch: the bundle does not match this sheet layout");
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

/** Model files that must be present in Cache Storage for an offline load. */
const MODEL_CACHE_PROBES = [
  "/models/Xenova/trocr-small-handwritten/config.json",
  "/models/Xenova/trocr-small-handwritten/tokenizer.json",
  "/models/Xenova/trocr-small-handwritten/onnx/encoder_model_quantized.onnx",
  "/models/Xenova/trocr-small-handwritten/onnx/decoder_model_merged_quantized.onnx",
];

/**
 * True when every required model file is already in Cache Storage (the
 * transformers.js file cache and/or the service-worker runtime cache).
 * Used to auto-load a model the student already downloaded — the app used
 * to forget a cached model after every reload because the ready flag lived
 * in memory only. Never starts a download on its own.
 */
export async function isModelCached(): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  try {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      let all = true;
      for (const probe of MODEL_CACHE_PROBES) {
        if (!(await cache.match(new URL(probe, location.origin).href))) {
          all = false;
          break;
        }
      }
      if (all) return true;
    }
  } catch {
    /* private mode or storage restrictions — treat as not cached */
  }
  return false;
}

let ocrLoadInFlight = false;
let ocrLoadPromise: Promise<void> | null = null;

/**
 * Load the handwriting model once (worker + progress → OcrState), shared by
 * the Settings button and the automatic cached-model boot. Concurrent calls
 * share one worker. Resolves when loading settles (ready or error).
 */
function startOcrLoad(setOcr: React.Dispatch<React.SetStateAction<OcrState>>): Promise<void> {
  if (ocrLoadInFlight && ocrLoadPromise) return ocrLoadPromise;
  ocrLoadInFlight = true;
  ocrLoadPromise = new Promise<void>((resolve) => {
    setOcr((s) => ({ ...s, error: null, progress: { stage: "starting", pct: 0 } }));
    const worker = new OcrWorker();
    const settle = (err: string | null): void => {
      worker.terminate();
      ocrLoadInFlight = false;
      resolve();
      if (err) setOcr((s) => (s.ready ? s : { ...s, progress: null, error: err }));
    };
    worker.onmessage = (ev: MessageEvent<import("./ocr.worker.js").OcrResponse>) => {
      const msg = ev.data;
      if (msg.type === "progress") {
        setOcr((s) => ({ ...s, progress: { stage: msg.stage, pct: msg.total > 0 ? msg.loaded / msg.total : 0 } }));
      } else if (msg.type === "ready") {
        setOcr({ ready: true, progress: null, error: null });
        settle(null);
      } else if (msg.type === "ocr-error") {
        settle(msg.detail);
      }
    };
    worker.onerror = (e) => {
      settle(String(e.message || "worker error"));
    };
    worker.postMessage({ type: "load", modelRoot: "/models" });
  });
  return ocrLoadPromise;
}

function ReviewPage({
  draftRef,
  keyRef,
  withheld,
  onSaved,
}: {
  draftRef: { current: DraftState | null };
  keyRef: { current: AnswerKeyPayload | null };
  /** releaseGrades "off": no correct/wrong verdict is shown on this screen (D-41). */
  withheld: boolean;
  onSaved: (result: ScanResult) => Promise<void>;
}): React.ReactElement {
  const t = useT();
  const draft = draftRef.current ?? scanDraftQueue.current[0] ?? null;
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
        <h2>{t.reviewNothingTitle}</h2>
        <p className="muted">{t.reviewNothingBody}</p>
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
    // two-up pages queue one draft per printed sheet — review them in order
    scanDraftQueue.current.shift();
    scanDraftRef.current = scanDraftQueue.current[0] ?? null;
    if (scanDraftQueue.current.length === 0) keyRef.current = null;
    await onSaved(result);
  };

  const idUncertain = draft.idDigits.some((d) => d.uncertain);
  const sectionUncertain = draft.sectionDigits.some((d) => d.uncertain);

  return (
    <>
      <section className="card">
        <h2>{t.reviewTitle}</h2>
        <p className="muted">{t.reviewZoneRules}</p>
        <DigitEditor
          label={t.studentId}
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
          label={t.section}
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
        <h2>{t.mcqTitle(draft.questions.length)}</h2>
        {draft.questions.map((qq) => {
          const marked = overrides.mcq.get(qq.q) ?? qq.markedOptions;
          const zone = marked.length <= 1 ? "AUTO_CONFIRMED" : "REVIEW";
          // the grader flagged this row REVIEW while nothing (or one faint
          // mark) is selected: a faint or partly erased pencil mark
          const faint = qq.zone === "REVIEW" && marked.length <= 1 && !overrides.mcq.has(qq.q);
          return (
            <div className="review-q" key={qq.q}>
              <div>
                <strong>Q{qq.q}</strong>{" "}
                <span className={`zone-chip ${zone === "REVIEW" ? "review" : "auto"}`}>
                  {zone === "REVIEW" ? t.chipReview : t.chipAuto}
                </span>
                {faint && <span className="zone-chip faint">{t.chipFaint}</span>}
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
          <h2>{t.handwrittenTitle}</h2>
          <p className="muted">{t.handwrittenHint}</p>
          {draft.manifest.textBoxes.map((tx) => {
            const crop = draft.crops.find((c) => c.index === tx.index);
            const blank = crop ? crop.inkFraction <= 0.015 : true;
            const literal = overrides.short.get(tx.q) ?? draft.literals.get(tx.q) ?? "";
            const keyEntry = key.short.find((k) => k.q === tx.q);
            // D-41: with marks withheld (releaseGrades "off") the verdict is
            // teacher-only — the student confirms the reading, never its mark.
            const verdict = withheld
              ? null
              : blank
                ? null
                : literal === ""
                  ? null
                  : gradeLiteral(literal, keyEntry?.answer ?? "").correct;
            return (
              <div className="review-q" key={tx.q}>
                <div>
                  <strong>Q{tx.q}</strong>{" "}
                  {blank ? (
                    <span className="muted">{t.blankInk(crop ? (crop.inkFraction * 100).toFixed(1) : "?")}</span>
                  ) : (
                    <span className={`zone-chip review`}>{t.chipReview}</span>
                  )}
                  {verdict !== null && (
                    <span className={verdict ? "ok" : "bad"}> {verdict ? t.matchesKey : t.notMatchesKey}</span>
                  )}
                </div>
                {crop && <CropPreview crop={crop} />}
                <input
                  type="text"
                  value={literal}
                  placeholder={blank ? "(blank)" : draft.handwritingGate ? t.typeAnswerPlaceholder : t.lowResPlaceholder}
                  onChange={(e) => {
                    const next = new Map(overrides.short);
                    next.set(tx.q, e.target.value);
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
            {t.confirmAndSave}
          </button>
          <span className="muted">{t.savedHint}</span>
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
  const t = useT();
  return (
    <div>
      <h3>
        {label}{" "}
        {uncertainBanner && <span className="zone-chip review">{t.uncertainChip}</span>}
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

function ResultsPage({
  sessions,
  onRefresh,
  withheldTemplates,
  justScored,
  onDismissScore,
}: {
  sessions: StoredSession[];
  onRefresh: () => Promise<void>;
  withheldTemplates: Set<number>;
  justScored: ScanResult | null;
  onDismissScore: () => void;
}): React.ReactElement {
  const t = useT();
  const results = sessions.map((s) => s.result as ScanResult);
  return (
    <>
      {justScored && <ScorePanel result={justScored} onDismiss={onDismissScore} />}
      <section className="card">
        <h2>{t.resultsTitle(results.length)}</h2>
        {results.length === 0 ? (
          <p className="muted">{t.resultsEmpty}</p>
        ) : (
          <>
            <div className="table-scroll">
              <table className="results">
                <thead>
                  <tr>
                    <th>{t.thStudentId}</th>
                    <th>{t.thSection}</th>
                    <th>{t.thScore}</th>
                    <th>{t.thReviewItems}</th>
                    <th>{t.thAssessment}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r, i) => (
                    <tr key={i}>
                      <td>{r.studentId.digits.map((d) => (d === null ? "?" : d)).join("")}{r.studentId.uncertain ? " ⚠" : ""}</td>
                      <td>{r.section.digits.map((d) => (d === null ? "?" : d)).join("")}{r.section.uncertain ? " ⚠" : ""}</td>
                      <td>{withheldTemplates.has(r.templateId) ? <span className="muted">{t.scoreWithheld}</span> : `${r.score.total}/${r.score.max}`}</td>
                      <td>{r.reviewCount}</td>
                      <td>{r.title}</td>
                      <td>
                        <button
                          onClick={() =>
                            download(
                              `iomr-result-${r.studentId.digits.join("") || "unknown"}.json`,
                              resultToJson(r, (x) => withheldTemplates.has(x.templateId)),
                              "application/json",
                            )
                          }
                        >
                          {t.exportJson}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">
              {results.some((r) => withheldTemplates.has(r.templateId)) ? t.exportNoteWithheld : t.exportNote}
            </p>
            <div className="row" style={{ marginTop: "0.8rem" }}>
              <button
                className="primary"
                onClick={() =>
                  download(
                    "iomr-results.csv",
                    resultsToCsv(results, true, (x) => withheldTemplates.has(x.templateId)),
                    "text/csv",
                  )
                }
              >
                {t.exportCsv}
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}

/**
 * Immediate score screen for releaseGrades "auto" (learner autonomy):
 * the student sees their mark right after confirming the review, with a
 * per-question breakdown from the recorded result. Nothing is uploaded —
 * the panel renders from the result saved in IndexedDB.
 */
function ScorePanel({ result, onDismiss }: { result: ScanResult; onDismiss: () => void }): React.ReactElement {
  const t = useT();
  const pct = result.score.max > 0 ? Math.round((result.score.total / result.score.max) * 100) : 0;
  const nCorrect = result.mcq.filter((m) => m.correct === true).length + result.short.filter((s2) => s2.correct === true).length;
  const nWrong = result.mcq.filter((m) => m.correct === false).length + result.short.filter((s2) => s2.correct === false).length;
  const nUnanswered = result.mcq.filter((m) => m.marked.length === 0).length;
  return (
    <section className="card score-panel" aria-live="polite">
      <h2>{t.scoreTitle}</h2>
      <p className="score-big">
        {t.scoreOf(result.score.total, result.score.max)} <span className="muted">({pct} %)</span>
      </p>
      <div className="stat-chips">
        <span className="stat ok"><strong>{nCorrect}</strong> {t.correctLabel}</span>
        <span className="stat bad"><strong>{nWrong}</strong> {t.wrongLabel}</span>
        {nUnanswered > 0 && <span className="stat"><strong>{nUnanswered}</strong> {t.unansweredLabel}</span>}
        {result.reviewCount > 0 && <span className="stat warn-stat"><strong>{result.reviewCount}</strong> {t.reviewPendingNote}</span>}
      </div>
      <div className="qgrid">
        {result.mcq.map((m) => (
          <span key={m.q} className={`qchip ${m.correct === true ? "ok" : m.correct === false ? "bad" : "muted"}`} title={`Q${m.q}: ${m.marked.join("/") || "-"}`}>
            {m.q}{m.correct === true ? "✓" : m.correct === false ? "✗" : ""}
          </span>
        ))}
        {result.short.map((s2) => (
          <span key={`w${s2.q}`} className={`qchip ${s2.correct === true ? "ok" : s2.correct === false ? "bad" : "muted"}`} title={`Q${s2.q}: ${s2.literal ?? ""}`}>
            {s2.q}{s2.correct === true ? "✓" : s2.correct === false ? "✗" : ""}
          </span>
        ))}
      </div>
      <p className="muted">{t.scoreSavedNote}</p>
      <div className="row">
        <button className="ghost" onClick={onDismiss}>{t.scoreDismiss}</button>
      </div>
    </section>
  );
}


function SettingsPage({
  ocr,
  setOcr,
  lang,
  setLang,
  onClear,
}: {
  ocr: OcrState;
  setOcr: React.Dispatch<React.SetStateAction<OcrState>>;
  lang: Lang;
  setLang: (l: Lang) => void;
  onClear: () => Promise<void>;
}): React.ReactElement {
  const t = useT();
  const busyRef = useRef(false);

  const downloadModel = async (): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    // shared single-flight loader (also used by the cached-model auto-boot)
    await startOcrLoad(setOcr);
    busyRef.current = false;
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
        <h2>{t.langHeading}</h2>
        <div className="row">
          <button className={lang === "en" ? "lang sel" : "lang"} aria-pressed={lang === "en"} onClick={() => setLang("en")}>
            English
          </button>
          <button className={lang === "ar" ? "lang sel" : "lang"} aria-pressed={lang === "ar"} onClick={() => setLang("ar")}>
            العربية
          </button>
        </div>
      </section>
      <section className="card">
        <h2>{t.settingsModelTitle}</h2>
        <p className="muted">{t.settingsModelDesc}</p>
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
            {ocr.ready ? t.modelCached : t.downloadModel}
          </button>
        </div>
        {ocr.error && <p className="bad">{ocr.error}</p>}
      </section>
      <section className="card">
        <h2>{t.clearTitle}</h2>
        <p className="muted">{t.clearDesc}</p>
        <button className="danger" onClick={() => void clearEverything()}>
          {t.clearBtn}
        </button>
      </section>
      <section className="card">
        <h2>{t.aboutHeading}</h2>
        <p className="muted">{t.aboutText}</p>
      </section>
    </>
  );
}

// --- tab bar icons (inline SVG, stroke style, no external assets) -----------

function IconHome(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
    </svg>
  );
}

function IconKey(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="M10.8 12.2 21 2" />
      <path d="M16.5 6.5 20 10" />
    </svg>
  );
}

function IconCamera(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="14" r="3.5" />
    </svg>
  );
}

function IconCheck(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5 11 15l4.5-5.5" />
    </svg>
  );
}

function IconList(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
    </svg>
  );
}

function IconUsers(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <circle cx="17" cy="9.5" r="2.5" />
      <path d="M14.5 20a4.5 4.5 0 0 1 7-3.7" />
    </svg>
  );
}

function IconGear(): React.ReactElement {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01A1.7 1.7 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" />
    </svg>
  );
}

/**
 * Teacher Mode (v0.3): pair this phone to the teacher's desktop, then
 * batch-scan a stack of answer sheets — auto-capture when sharp and
 * steady, beep + vibration on success, running count + last Student ID,
 * offline queue (outbox), NO answer key on the phone (the desktop grades,
 * D-42). Entry is gated by a device passkey or a 6-digit PIN
 * (limited attempts, 5-minute inactivity lock).
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  computeLayout,
  finalizeManifest,
  sealEnvelope,
  verifyPairingQr,
  type AssessmentSpec,
  type PairingQr,
  type SheetManifest,
  type TeacherScan,
} from "@iomr/schema";
import { assessCaptureQuality, BUBBLE_GATE_PXMM, consensusOf3, DEFAULT_READER, detectSheetGroups, gradeSheet, qualityOk, rectifyBox, sheetGroups, toGray, type GradedSheet, type GrayView } from "../lib/pipeline.js";
import {
  clearTeacherPairing,
  enqueueSubmission,
  flushOutbox,
  getAttemptState,
  getGateRecord,
  getOrCreateDeviceKeypair,
  getSendConsent,
  getTeacherPairing,
  listOutbox,
  putAttemptState,
  putGateRecord,
  putTeacherPairing,
  relayHost,
  setDeviceToken,
  setSendConsent,
  type TeacherPairing,
} from "./store.js";
import {
  isLockedOut,
  makePinRecord,
  nextAttemptState,
  verifyPin,
  LOCK_INACTIVITY_MS,
  registerPasskey,
  passkeySupported,
  verifyPasskey,
  type GateRecord,
} from "./gate.js";
import { beep, ScanSession, SHARPNESS_GATE, sharpness, StabilityTracker, vibrate } from "./scan-session.js";
import { useT } from "../i18n.js";

type Phase = "loading" | "locked" | "setup" | "pair" | "ready";
/** One-time send consent: loading → needed (card shown) → given, or dismissed for this visit. */
type ConsentState = "loading" | "needed" | "given" | "dismissed";

export default function TeacherMode(): React.ReactElement {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("loading");
  const [pairing, setPairing] = useState<TeacherPairing | null>(null);
  const [gate, setGate] = useState<GateRecord | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const p = await getTeacherPairing();
      const g = (await getGateRecord()) as GateRecord | null;
      setPairing(p ?? null);
      setGate(g);
      if (!g) setPhase("setup");
      else if (!p) setPhase("pair");
      else setPhase("locked");
    })();
  }, []);

  // 5-minute inactivity lock: any pointer/key activity renews the timer
  useEffect(() => {
    if (phase !== "ready") return;
    let last = Date.now();
    const renew = (): void => {
      last = Date.now();
    };
    const timer = window.setInterval(() => {
      if (Date.now() - last > LOCK_INACTIVITY_MS) {
        setPhase("locked");
        setNotice(t.teacherLockedInactivity);
      }
    }, 10_000);
    window.addEventListener("pointerdown", renew);
    window.addEventListener("keydown", renew);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", renew);
      window.removeEventListener("keydown", renew);
    };
  }, [phase, t]);

  const onUnlocked = useCallback((): void => {
    setNotice(null);
    setPhase(pairing ? "ready" : "pair");
  }, [pairing]);

  const onPaired = useCallback((p: TeacherPairing): void => {
    setPairing(p);
    setPhase("ready");
  }, []);

  const onUnpaired = useCallback(async (): Promise<void> => {
    await clearTeacherPairing();
    setPairing(null);
    setPhase("pair");
  }, []);

  return (
    <section className="card">
      <h2>{t.teacherTitle}</h2>
      <p className="muted">{t.teacherSubtitle}</p>
      {notice && (
        <p className="muted" role="status">
          {notice}
        </p>
      )}
      {phase === "loading" && <p className="muted">…</p>}
      {phase === "setup" && <GateSetup onDone={(g) => { setGate(g); setPhase(pairing ? "ready" : "pair"); }} />}
      {phase === "locked" && gate && <GateUnlock gate={gate} onUnlocked={onUnlocked} />}
      {phase === "pair" && <PairingFlow onPaired={onPaired} />}
      {phase === "ready" && pairing && <BatchScan pairing={pairing} onUnpair={() => void onUnpaired()} />}
    </section>
  );
}

// --- gate setup / unlock ------------------------------------------------------

function GateSetup({ onDone }: { onDone: (g: GateRecord) => void }): React.ReactElement {
  const t = useT();
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const savePin = async (): Promise<void> => {
    setError(null);
    if (!/^\d{6}$/.test(pin)) {
      setError(t.teacherPinDigits);
      return;
    }
    if (pin !== confirm) {
      setError(t.teacherPinMismatch);
      return;
    }
    setBusy(true);
    const record = await makePinRecord(pin);
    await putGateRecord(record);
    setBusy(false);
    onDone(record);
  };

  const savePasskey = async (): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      const record = await registerPasskey("teacher");
      await putGateRecord(record);
      onDone(record);
    } catch (e) {
      setError(t.teacherPasskeyFailed(String((e as Error).message).slice(0, 80)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="muted">{t.teacherGateIntro}</p>
      {passkeySupported() && (
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => void savePasskey()}>
            {t.teacherUsePasskey}
          </button>
        </div>
      )}
      <div className="row" style={{ marginTop: "0.6rem" }}>
        <label className="field">
          {t.teacherPinLabel}
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
        </label>
        <label className="field">
          {t.teacherPinConfirm}
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={6}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
        </label>
        <button className="primary" disabled={busy || pin.length !== 6} onClick={() => void savePin()}>
          {t.teacherSavePin}
        </button>
      </div>
      {error && <p className="bad">{error}</p>}
    </div>
  );
}

function GateUnlock({ gate, onUnlocked }: { gate: GateRecord; onUnlocked: () => void }): React.ReactElement {
  const t = useT();
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<{ failures: number; lockedUntil: number | null } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getAttemptState().then(setAttempts);
  }, []);

  const lock = attempts ? isLockedOut(attempts, Date.now()) : { locked: true, remainingMs: 0 };

  const tryPasskey = async (): Promise<void> => {
    if (gate.kind !== "passkey") return;
    setBusy(true);
    const ok = await verifyPasskey(gate);
    setBusy(false);
    if (ok) {
      await putAttemptState({ failures: 0, lockedUntil: null });
      onUnlocked();
    } else {
      setError(t.teacherPasskeyFailed(""));
    }
  };

  const tryPin = async (): Promise<void> => {
    if (gate.kind !== "pin" || !attempts) return;
    setBusy(true);
    const ok = await verifyPin(pin, gate);
    const { state } = nextAttemptState(attempts, ok, Date.now());
    await putAttemptState(state);
    setAttempts(state);
    setBusy(false);
    setPin("");
    if (ok) {
      onUnlocked();
      return;
    }
    const l = isLockedOut(state, Date.now());
    setError(l.locked ? t.teacherLockedFor(Math.ceil(l.remainingMs / 1000)) : t.teacherPinWrong(state.failures));
  };

  if (lock.locked) {
    return (
      <div>
        <p className="bad">{t.teacherLockedFor(Math.ceil(lock.remainingMs / 1000))}</p>
      </div>
    );
  }

  return (
    <div>
      {gate.kind === "passkey" ? (
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => void tryPasskey()}>
            {t.teacherUnlockPasskey}
          </button>
        </div>
      ) : (
        <div className="row">
          <label className="field">
            {t.teacherPinLabel}
            <input
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && pin.length === 6) void tryPin();
              }}
            />
          </label>
          <button className="primary" disabled={busy || pin.length !== 6} onClick={() => void tryPin()}>
            {t.teacherUnlockBtn}
          </button>
        </div>
      )}
      {error && <p className="bad">{error}</p>}
    </div>
  );
}

// --- pairing ------------------------------------------------------------------

function PairingFlow({ onPaired }: { onPaired: (p: TeacherPairing) => void }): React.ReactElement {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const claimPairing = async (qrText: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const qr = verifyPairingQr(qrText);
      if (!qr) {
        setError(t.teacherPairInvalid);
        return;
      }
      const device = await getOrCreateDeviceKeypair();
      const res = await fetch(`${qr.relayUrl.replace(/\/+$/, "")}/api/relay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "pair-claim",
          pairId: qr.pairId,
          nonce: qr.nonce,
          devicePub: b64(device.publicKey),
          deviceName: navigator.userAgent.includes("Android") ? "Android phone" : "Phone",
        }),
      });
      const body = (await res.json()) as { deviceId?: string; token?: string; error?: string };
      if (!res.ok || !body.deviceId || !body.token) {
        setError(t.teacherPairRejected(String(body.error ?? res.status)));
        return;
      }
      await setDeviceToken(body.token);
      const pairing: TeacherPairing = {
        relayUrl: qr.relayUrl,
        deviceId: body.deviceId,
        devicePub: b64(device.publicKey),
        devicePrivB64: b64(device.privateKey),
        deviceName: "Phone",
        desktopSigPub: qr.sigPub,
        desktopX25519Pub: qr.pub,
        pairingQr: qr,
        spec: qr.spec ?? null,
        pairedAt: new Date().toISOString(),
      };
      await putTeacherPairing(pairing);
      onPaired(pairing);
    } catch (e) {
      setError(t.teacherPairFailed(String((e as Error).message).slice(0, 100)));
    } finally {
      setBusy(false);
    }
  };

  const scanPhoto = async (file: File): Promise<void> => {
    setBusy(true);
    try {
      const { readBarcodes, setZXingModuleOverrides } = await import("zxing-wasm/reader");
      setZXingModuleOverrides({ locateFile: () => "/vendor/zxing_reader.wasm" });
      const results = await readBarcodes(file, { tryHarder: true });
      const text = results.find((r) => r.text?.includes('"iOMR teacher relay"'))?.text;
      if (!text) {
        setError(t.teacherPairInvalid);
        return;
      }
      await claimPairing(text);
    } catch (e) {
      setError(t.teacherPairFailed(String((e as Error).message).slice(0, 100)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="muted">{t.teacherPairHint}</p>
      <input
        type="file"
        accept="image/*"
        capture="environment"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void scanPhoto(f);
        }}
      />
      {error && <p className="bad">{error}</p>}
    </div>
  );
}

function b64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

// --- batch scan ---------------------------------------------------------------

interface CapturedRow {
  n: number;
  studentId: string;
  duplicate: boolean;
  uncertain: boolean;
}

function BatchScan({ pairing, onUnpair }: { pairing: TeacherPairing; onUnpair: () => void }): React.ReactElement {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const workRef = useRef<HTMLCanvasElement | null>(null);
  const fullRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const trackerRef = useRef(new StabilityTracker());
  const sessionRef = useRef(new ScanSession());
  const manifestRef = useRef<SheetManifest | null>(null);
  const busyRef = useRef(false);
  const [running, setRunning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("");
  const [rows, setRows] = useState<CapturedRow[]>([]);
  const [outboxCounts, setOutboxCounts] = useState({ waiting: 0, sent: 0 });
  const [online, setOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [consent, setConsent] = useState<ConsentState>("loading");
  const spec = pairing.spec as AssessmentSpec | null;
  const specOk = Boolean(spec && spec.templateId && spec.mcqCount);
  const host = relayHost(pairing.relayUrl) ?? pairing.relayUrl;

  // One-time send consent, remembered per relay host: a new destination
  // (re-pairing to a different relay) asks again, the same host never
  // re-prompts while sending completes.
  useEffect(() => {
    void getSendConsent().then((c) => {
      setConsent(c && c.host === host ? "given" : "needed");
    });
  }, [host]);

  const agreeSend = async (): Promise<void> => {
    await setSendConsent(host);
    setConsent("given");
    void flushOutbox().then(refreshOutbox); // send what is already queued
  };

  const refreshOutbox = useCallback(async () => {
    const items = await listOutbox();
    setOutboxCounts({ waiting: items.filter((i) => !i.sentAt).length, sent: items.filter((i) => i.sentAt).length });
  }, []);

  useEffect(() => {
    void refreshOutbox();
    const onOnline = (): void => {
      setOnline(true);
      void flushOutbox().then(refreshOutbox);
    };
    const onOffline = (): void => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const timer = window.setInterval(() => {
      void flushOutbox().then(refreshOutbox);
    }, 5000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearInterval(timer);
    };
  }, [refreshOutbox]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const stopCamera = (): void => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setRunning(false);
  };

  const startCamera = async (): Promise<void> => {
    setCameraError(null);
    if (!specOk) {
      setCameraError(t.teacherPairNoSpec);
      return;
    }
    try {
      // the layout is computed from the SIGNED public spec — no key needed
      manifestRef.current = await finalizeManifest(computeLayout(spec!));
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 2592 }, height: { ideal: 1944 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      setRunning(true);
      rafRef.current = requestAnimationFrame(tick);
    } catch (e) {
      setCameraError(t.teacherCameraFailed(String((e as Error).message).slice(0, 100)));
    }
  };

  const tick = (): void => {
    rafRef.current = requestAnimationFrame(tick);
    const video = videoRef.current;
    const work = workRef.current;
    if (!video || !work || busyRef.current || video.readyState < 2) return;
    const now = performance.now();
    const last = (tick as unknown as { last?: number }).last ?? 0;
    if (now - last < 250) return;
    (tick as unknown as { last?: number }).last = now;
    busyRef.current = true;
    try {
      // search copy ~1100 px short edge for the steady/sharp loop
      const scale = Math.min(1, 1100 / Math.min(video.videoWidth, video.videoHeight));
      work.width = Math.round(video.videoWidth * scale);
      work.height = Math.round(video.videoHeight * scale);
      const ctx = work.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(video, 0, 0, work.width, work.height);
      const img = ctx.getImageData(0, 0, work.width, work.height);
      const gray = toGray(img.data, work.width, work.height);
      const det = detectSheetGroups(img.data, work.width, work.height, manifestRef.current!);
      const sharp = sharpness(gray.data, gray.w, gray.h) >= SHARPNESS_GATE;
      const pxmm = det.ok ? det.found.groups[0].pxPerMm : 0;
      setStatus(
        det.ok
          ? `${t.teacherLive(pxmm.toFixed(1))}${sharp ? "" : ` · ${t.teacherBlurry}`}`
          : t.teacherShowAllCorners,
      );
      const fired = trackerRef.current.update({
        found: det.ok,
        centers: det.ok ? det.found.groups[0].centers : [],
        shortEdgePx: Math.min(work.width, work.height),
        sharp,
      });
      if (fired) void captureCurrentFrame();
    } finally {
      busyRef.current = false;
    }
  };

  const grabVideoFrame = (): { rgba: Uint8ClampedArray; w: number; h: number } | null => {
    const video = videoRef.current;
    const full = fullRef.current;
    const manifest = manifestRef.current;
    if (!video || !full || !manifest) return null;
    const w = video.videoWidth;
    const h = video.videoHeight;
    full.width = w;
    full.height = h;
    const ctx = full.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(video, 0, 0);
    const img = ctx.getImageData(0, 0, w, h);
    return { rgba: img.data, w, h };
  };

  const captureCurrentFrame = async (): Promise<void> => {
    const frame = grabVideoFrame();
    const manifest = manifestRef.current;
    if (!frame || !manifest) return;
    // live capture grades THREE frames and requires consensus (plan
    // change 3) — disagreement means review
    await processFrame(frame.rgba, frame.w, frame.h, manifest, true);
  };

  const scanPhotoFile = async (file: File): Promise<void> => {
    const manifest = manifestRef.current ?? (specOk ? await finalizeManifest(computeLayout(spec!)) : null);
    if (!manifest) {
      setCameraError(t.teacherPairNoSpec);
      return;
    }
    manifestRef.current = manifest;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const w = bmp.width;
      const h = bmp.height;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      const img = ctx.getImageData(0, 0, w, h);
      await processFrame(img.data, w, h, manifest);
    } catch (e) {
      setCameraError(t.teacherPhotoFailed(String((e as Error).message).slice(0, 80)));
    }
  };

  /** Grade ONE captured frame: detect → per-group quality gate (plan
   *  change 3: the SAME gate the student scan worker applies — resolution,
   *  blur, glare) → grade. Returns per-group reads that passed, or null
   *  when the markers failed. */
  const gradeFrameReads = (
    rgba: Uint8ClampedArray,
    w: number,
    h: number,
    manifest: SheetManifest,
  ): Array<{ index: number; pxPerMm: number; gray: GrayView; H: Float64Array; graded: GradedSheet }> | null => {
    const det = detectSheetGroups(rgba, w, h, manifest);
    if (!det.ok) return null;
    const gray = toGray(rgba, w, h);
    const ranges = sheetGroups(manifest);
    const reads: Array<{ index: number; pxPerMm: number; gray: GrayView; H: Float64Array; graded: GradedSheet }> = [];
    for (const group of det.found.groups) {
      const quad = ranges[group.index].pageQuadMm;
      const xs = quad.map((p) => p.x);
      const ys = quad.map((p) => p.y);
      const rect: [number, number, number, number] = [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs) - Math.min(...xs),
        Math.max(...ys) - Math.min(...ys),
      ];
      const quality = assessCaptureQuality(gray, group.H, rect, group.pxPerMm);
      if (!qualityOk(quality)) {
        const why: string[] = [];
        if (!quality.bubbleGate) why.push(t.qualityLowRes(BUBBLE_GATE_PXMM));
        if (!quality.blurGate) why.push(t.qualityBlur);
        if (!quality.glareGate) why.push(t.qualityGlare);
        setStatus(t.teacherQualityReject(why.join(" · ")));
        trackerRef.current.reset();
        continue;
      }
      reads.push({
        index: group.index,
        pxPerMm: group.pxPerMm,
        gray,
        H: group.H,
        // the teacher's phone grades with the app default reader so the
        // stored reader label is always truthful
        graded: gradeSheet(manifest, gray, group.H, ranges[group.index].yRange, DEFAULT_READER),
      });
    }
    return reads;
  };

  /** Merge three frames' reads per sheet group: consensusOf3 on the graded
   *  sheets, with a disagreement flag (a row REVIEW after at least one
   *  frame auto-confirmed it). */
  const mergeFrameReads = (
    frames: Array<NonNullable<ReturnType<typeof gradeFrameReads>>>,
  ): Array<{ index: number; pxPerMm: number; gray: GrayView; H: Float64Array; graded: GradedSheet; disagreed: boolean }> | null => {
    const out: Array<{ index: number; pxPerMm: number; gray: GrayView; H: Float64Array; graded: GradedSheet; disagreed: boolean }> = [];
    for (const read of frames[0]) {
      const others = frames.slice(1).map((list) => list.find((x) => x.index === read.index));
      if (others.some((o) => !o)) return null; // sheet not visible in every frame
      const merged = consensusOf3(read.graded, others[0]!.graded, others[1]!.graded);
      const disagreed = merged.questions.some((qm) => {
        const zones = [read.graded, others[0]!.graded, others[1]!.graded].map((g) => g.questions.find((x) => x.q === qm.q)?.zone);
        return qm.zone === "REVIEW" && zones.some((z) => z === "AUTO_CONFIRMED");
      });
      out.push({ index: read.index, pxPerMm: read.pxPerMm, gray: read.gray, H: read.H, graded: merged, disagreed });
    }
    return out;
  };

  const processFrame = async (rgba: Uint8ClampedArray, w: number, h: number, manifest: SheetManifest, consensus = false): Promise<void> => {
    const first = gradeFrameReads(rgba, w, h, manifest);
    if (first === null) {
      trackerRef.current.reset();
      setStatus(t.teacherShowAllCorners);
      return;
    }
    let reads = first.map((r) => ({ index: r.index, pxPerMm: r.pxPerMm, gray: r.gray, H: r.H, graded: r.graded, disagreed: false }));
    if (consensus) {
      setStatus(t.teacherGradingFrames);
      const rest: Array<NonNullable<ReturnType<typeof gradeFrameReads>>> = [];
      for (let i = 0; i < 2; i++) {
        await new Promise((res) => setTimeout(res, 250));
        const frame = grabVideoFrame();
        if (!frame) return;
        const r = gradeFrameReads(frame.rgba, frame.w, frame.h, manifest);
        if (r === null) {
          trackerRef.current.reset();
          setStatus(t.teacherShowAllCorners);
          return;
        }
        rest.push(r);
      }
      const merged = mergeFrameReads([first, ...rest]);
      if (merged === null) {
        setStatus(t.teacherShowAllCorners);
        return;
      }
      reads = merged;
    }
    if (reads.some((r) => r.disagreed)) setStatus(t.teacherFrameDisagree);
    let captured = 0;
    let lastIdText = "";
    for (const read of reads) {
      const range = sheetGroups(manifest)[read.index].yRange;
      const graded = read.graded;
      const gray = read.gray;
      const H = read.H;
      const idDigits = graded.idDigits;
      const verdict = sessionRef.current.considerId(
        idDigits.map((d) => d.digit),
        idDigits.some((d) => d.uncertain),
      );
      const idText = idDigits.map((d) => (d.digit === null ? "?" : String(d.digit))).join("");
      lastIdText = idText;
      if (verdict === "duplicate") {
        beepDone(false);
        setRows((r) => [{ n: sessionRef.current.captured + 1, studentId: idText, duplicate: true, uncertain: false }, ...r].slice(0, 12));
        setStatus(t.teacherDuplicate(idText));
        continue;
      }
      // written-answer crops (handwriting is NOT read on the teacher's phone;
      // the desktop review shows the crops — D-37/D-42)
      const short = manifest.textBoxes
        .filter((tx) => tx.rect[1] >= range[0] && tx.rect[1] < range[1])
        .map((tx) => {
          const crop = rectifyBox(gray, H, tx.rect, read.pxPerMm);
          const blank = crop.inkFraction <= 0.015;
          return {
            q: tx.q,
            blank,
            crop: blank ? undefined : { w: crop.w, h: crop.h, png: grayToPngB64(crop.gray, crop.w, crop.h) },
          };
        });
      const scan: TeacherScan = {
        format: "iOMR teacher scan",
        v: 1,
        templateId: manifest.spec.templateId,
        title: manifest.spec.title,
        scannedAt: new Date().toISOString(),
        source: "teacher",
        layoutHash: manifest.layoutHash,
        studentId: { digits: idDigits.map((d) => d.digit), uncertain: idDigits.some((d) => d.uncertain) },
        section: {
          digits: graded.sectionDigits.map((d) => d.digit),
          uncertain: graded.sectionDigits.some((d) => d.uncertain),
        },
        questions: graded.questions.map((q) => ({ q: q.q, marked: q.markedOptions as Array<"A" | "B" | "C" | "D" | "E">, fills: q.fills, zone: q.zone })),
        short,
        deviceName: "Phone",
        reader: DEFAULT_READER,
      };
      const qr = pairing.pairingQr as PairingQr;
      const devicePriv = b64ToBytes(pairing.devicePrivB64);
      const devicePub = b64ToBytes(pairing.devicePub);
      const envelope = await sealEnvelope(scan, qr, { privateKey: devicePriv, publicKey: devicePub });
      await enqueueSubmission(envelope, { templateId: scan.templateId, studentIdDigits: scan.studentId.digits });
      captured++;
      setRows((r) =>
        [
          {
            n: sessionRef.current.captured,
            studentId: idText,
            duplicate: false,
            uncertain: scan.studentId.uncertain,
          },
          ...r,
        ].slice(0, 12),
      );
    }
    await flushOutbox();
    await refreshOutbox();
    if (captured > 0) {
      beepDone(true);
      setStatus(`${t.teacherCaptured(sessionRef.current.captured)} · ${t.teacherLastId(lastIdText)}`);
    }
  };

  const beepDone = (ok: boolean): void => {
    try {
      const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtor) beep(new AudioCtor());
    } catch {
      /* audio blocked until interaction — vibration still fires */
    }
    vibrate(ok ? 120 : [60, 60, 60]);
  };

  return (
    <div>
      <p className="muted">
        {t.teacherPairedAs(pairing.deviceName)} · {specOk ? `${spec!.title} (${spec!.templateId})` : t.teacherPairNoSpec}
      </p>
      {consent === "needed" && (
        <div className="consent-box" role="group" aria-label={t.teacherConsentTitle}>
          <h3>{t.teacherConsentTitle}</h3>
          <ol>
            <li>{t.teacherConsentStep1}</li>
            <li>{t.teacherConsentStep2(host)}</li>
            <li>{t.teacherConsentStep3}</li>
          </ol>
          <p>{t.teacherConsentWhy}</p>
          <div className="row">
            <button className="primary" onClick={() => void agreeSend()}>{t.teacherConsentOk}</button>
            <button className="ghost" onClick={() => setConsent("dismissed")}>{t.teacherConsentDecline}</button>
          </div>
        </div>
      )}
      {consent !== "given" && consent !== "loading" && <p className="warn" role="status">{t.teacherConsentPaused}</p>}
      <div className="row">
        {!running ? (
          <button className="primary" onClick={() => void startCamera()}>
            {t.teacherStartCamera}
          </button>
        ) : (
          <button onClick={stopCamera}>{t.teacherStopCamera}</button>
        )}
        <button className="secondary" onClick={() => void captureCurrentFrame()}>
          {t.teacherCaptureNow}
        </button>
        <button
          className="ghost"
          disabled={consent !== "given"}
          title={consent === "given" ? undefined : t.teacherConsentPaused}
          onClick={() => void flushOutbox().then(refreshOutbox)}
        >
          {t.teacherSendWaiting}
        </button>
        <button className="ghost" onClick={onUnpair}>
          {t.teacherUnpair}
        </button>
      </div>
      <label className="field" style={{ marginTop: "0.4rem" }}>
        {t.teacherPhotoInput}
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void scanPhotoFile(f);
          }}
        />
      </label>
      <div style={{ position: "relative", marginTop: "0.6rem" }}>
        <video ref={videoRef} playsInline muted style={{ width: "100%", maxHeight: "45vh", objectFit: "cover", background: "#111" }} />
        <canvas ref={workRef} style={{ display: "none" }} />
        <canvas ref={fullRef} style={{ display: "none" }} />
      </div>
      {cameraError && <p className="bad">{cameraError}</p>}
      {status && <p role="status">{status}</p>}
      <p className="muted">
        {t.teacherSessionCount(sessionRef.current.captured)} · {t.teacherLastId(sessionRef.current.lastStudentId ?? "-")}
      </p>
      <p className="muted">
        {online ? t.teacherOnline : t.teacherOffline} · {t.teacherWaiting(outboxCounts.waiting)} · {t.teacherSent(outboxCounts.sent)}
      </p>
      {rows.length > 0 && (
        <div className="table-scroll">
          <table className="results">
            <thead>
              <tr>
                <th>#</th>
                <th>{t.thStudentId}</th>
                <th>{t.thStatus}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.n}-${i}`}>
                  <td>{r.n}</td>
                  <td>{r.studentId}</td>
                  <td>
                    {r.duplicate ? (
                      <span className="warn">{t.teacherRowDuplicate}</span>
                    ) : r.uncertain ? (
                      <span className="warn">{t.teacherRowUncertain}</span>
                    ) : (
                      <span className="ok">{t.teacherRowQueued}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted">{t.teacherPrivacyNote}</p>
    </div>
  );
}

function grayToPngB64(gray: Float32Array, w: number, h: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = Math.round(Math.max(0, Math.min(1, gray[i])) * 255);
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const dataUrl = canvas.toDataURL("image/png");
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Desktop Teacher Mode (v0.3 Phase 1): show a one-time pairing QR (2-minute
 * expiry, signed with the teacher's Ed25519 identity, carrying the PUBLIC
 * sheet spec — no answers), register it with the relay, then poll for new
 * encrypted submissions, decrypt, grade with the archived key and archive
 * to the results database. Lists paired devices and can revoke them.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  computeLayout,
  finalizeManifest,
  generateX25519Keypair,
  makePairingQr,
  openEnvelope,
  type AssessmentSpec,
  type PairingQr,
  type RelayKeypair,
} from "@iomr/schema";
import { qrMatrixFor } from "@iomr/render";
import { addEntries, loadClassList, parseClassListCsv, putClassList, type TeacherResultEntry } from "./lib/results-db.js";
import { loadTeacherKeys } from "./lib/teacher-keys.js";
import { gradeTeacherScan } from "./lib/teacher-grade.js";
import { newPollState, processPollBatch, type PollState, type PreparedResult } from "./lib/relay-poll.js";

const LS_RELAY_URL = "iomr.relayUrl";
const LS_X25519 = "iomr.teacher.x25519";
/** Owner-issued enrolment code (A5): required by a production relay's
 * pair-start. Stored like the other pairing secrets on this machine (the
 * X25519 private key lives in the same localStorage bucket); OS-keychain
 * storage is the documented follow-up (DECISIONS D-46). */
const LS_ENROLMENT = "iomr.relayEnrolment";

interface PairingSession {
  qr: PairingQr;
  desktopToken: string;
  exp: number;
}

interface DeviceRow {
  deviceId: string;
  deviceName: string;
  createdAt: number;
  revoked: boolean;
}

interface LiveRow {
  id: string;
  at: string;
  templateId: number;
  studentId: string;
  reviewCount: number;
  keyNeeded: boolean;
  signatureValid: boolean;
  /** decryption/grading failed on this machine - kept on the relay 24 h */
  failed?: boolean;
}

export default function TeacherRelay({
  spec,
  keypairEd25519,
  onResultsChanged,
  onError,
}: {
  spec: AssessmentSpec | null;
  keypairEd25519: { privateKey: Uint8Array; publicKey: Uint8Array } | null;
  onResultsChanged: (entries: TeacherResultEntry[]) => void;
  onError: (msg: string) => void;
}): React.ReactElement {
  const [relayUrl, setRelayUrl] = useState<string>(() => localStorage.getItem(LS_RELAY_URL) || "https://iomr.vercel.app");
  const [enrolment, setEnrolment] = useState<string>(() => localStorage.getItem(LS_ENROLMENT) ?? "");
  const [session, setSession] = useState<PairingSession | null>(null);
  const [pairing, setPairing] = useState(false);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [live, setLive] = useState<LiveRow[]>([]);
  const [polling, setPolling] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [received, setReceived] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const x25519Ref = useRef<{ privateKey: Uint8Array; publicKey: Uint8Array } | null>(null);
  const sessionRef = useRef<PairingSession | null>(null);
  const pollStateRef = useRef<PollState>(newPollState());
  const namesRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    sessionRef.current = session;
    if (session && canvasRef.current) drawQr(canvasRef.current, session.qr);
  }, [session]);

  useEffect(() => {
    void loadClassList().then((m) => {
      namesRef.current = m;
    });
  }, []);

  // load the X25519 submission keypair once (generated + kept locally)
  useEffect(() => {
    const raw = localStorage.getItem(LS_X25519);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { priv: string; pub: string };
        x25519Ref.current = { privateKey: b64ToBytes(parsed.priv), publicKey: b64ToBytes(parsed.pub) };
        return;
      } catch {
        /* regenerate below */
      }
    }
    const kp = generateX25519Keypair();
    localStorage.setItem(LS_X25519, JSON.stringify({ priv: bytesToB64(kp.privateKey), pub: bytesToB64(kp.publicKey) }));
    x25519Ref.current = kp;
  }, []);

  useEffect(() => () => stopPolling(), []);

  const stopPolling = (): void => {
    if (pollTimerRef.current !== null) window.clearInterval(pollTimerRef.current);
    pollTimerRef.current = null;
    setPolling(false);
  };

  const relay = (url: string): string => url.trim().replace(/\/+$/, "");

  const api = useCallback(
    async (token: string, op: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> => {
      try {
        const res = await fetch(`${relay(relayUrl)}/api/relay`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ op, ...extra }),
        });
        const body = (await res.json()) as Record<string, unknown>;
        if (!res.ok) {
          onError(`relay ${op} failed: ${String(body.error ?? res.status)}`);
          return null;
        }
        return body;
      } catch (e) {
        onError(`relay ${op} unreachable: ${String((e as Error).message).slice(0, 80)}`);
        return null;
      }
    },
    [relayUrl, onError],
  );

  const startPairing = async (): Promise<void> => {
    if (!keypairEd25519 || !x25519Ref.current) return;
    if (!spec) {
      onError("complete the assessment (step 1) first — the pairing QR carries its public layout");
      return;
    }
    if (!/^https?:\/\//i.test(relayUrl)) {
      onError("the relay URL must start with http:// or https://");
      return;
    }
    setPairing(true);
    try {
      const keys: RelayKeypair = { ed25519: keypairEd25519, x25519: x25519Ref.current };
      const { qr, exp } = makePairingQr(relayUrl, keys, { spec });
      const res = await fetch(`${relay(relayUrl)}/api/relay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "pair-start",
          pairId: qr.pairId,
          nonce: qr.nonce,
          pub: qr.pub,
          sigPub: qr.sigPub,
          exp: qr.exp,
          ...(enrolment.trim() ? { enrolment: enrolment.trim() } : {}),
        }),
      });
      const body = (await res.json()) as { desktopToken?: string; error?: string };
      if (!res.ok || !body.desktopToken) {
        const code = String(body.error ?? res.status);
        onError(
          code === "storage-unconfigured"
            ? "this relay has no durable storage configured, so it refuses pairing outside localhost — deploy a relay with storage (IOMR_RELAY_STORAGE=upstash, see docs/VERCEL-DEPLOY.md) or point the Relay URL at a local dev relay (http://127.0.0.1:8787). Until a relay is configured, nothing leaves your devices."
            : code === "enrolment-unconfigured"
              ? "this relay requires an enrolment code but none is configured server-side — the owner must set IOMR_RELAY_ENROLMENT_CODE on the deployment (docs/VERCEL-DEPLOY.md)."
              : code === "enrolment-required"
                ? "this relay requires an enrolment code — enter the owner-issued code in the Relay enrolment code field and try again."
                : code === "rate-limited"
                  ? "too many pairing attempts — wait a few minutes and try again."
                  : `pairing could not start: ${code} — check the relay deployment`,
        );
        return;
      }
      const s: PairingSession = { qr, desktopToken: body.desktopToken, exp };
      setSession(s);
      setStatus(`Pairing QR ready — expires ${new Date(exp).toLocaleTimeString()}. Open Teacher Mode on the phone and photograph this code.`);
      localStorage.setItem(LS_RELAY_URL, relayUrl);
      refreshDevices(s);
    } finally {
      setPairing(false);
    }
  };

  const refreshDevices = async (s: PairingSession): Promise<void> => {
    const body = await api(s.desktopToken, "devices");
    if (body && Array.isArray(body.devices)) setDevices(body.devices as DeviceRow[]);
  };

  const revokeDevice = async (deviceId: string): Promise<void> => {
    const s = sessionRef.current;
    if (!s) return;
    await api(s.desktopToken, "revoke", { deviceId });
    await refreshDevices(s);
  };

  const pollOnce = async (): Promise<void> => {
    const s = sessionRef.current;
    if (!s) return;
    // overlapping-poll guard lives in the poll state (A2)
    if (pollStateRef.current.busy) return;
    const body = await api(s.desktopToken, "poll");
    if (!body || !Array.isArray(body.submissions)) return;
    const subs = body.submissions as Array<{ id: string; envelope: unknown; createdAt: number }>;
    const outcome = await processPollBatch(subs, pollStateRef.current, {
      decrypt: async (envelope): Promise<PreparedResult> => {
        const opened = await openEnvelope(envelope as never, x25519Ref.current!.privateKey);
        const scan = opened.scan;
        const keys = loadTeacherKeys(scan.templateId);
        const { result, keyNeeded } = gradeTeacherScan(scan, keys, (s.qr.spec as AssessmentSpec) ?? null);
        const images: Array<{ q: number; dataUrl: string }> = [];
        for (const c of scan.short) {
          if (c.crop) images.push({ q: c.q, dataUrl: `data:image/png;base64,${c.crop.png}` });
        }
        return {
          result,
          images,
          row: {
            templateId: scan.templateId,
            studentId: scan.studentId.digits.map((d) => (d === null ? "?" : String(d))).join(""),
            reviewCount:
              scan.questions.filter((q) => q.zone === "REVIEW").length +
              (scan.studentId.uncertain ? 1 : 0) +
              (scan.section.uncertain ? 1 : 0),
            keyNeeded,
            signatureValid: opened.deviceSignatureValid,
          },
        };
      },
      storeResults: async (prepared) => {
        // one addEntries call per submission so each entry carries its own
        // answer crops (a merged batch attached every crop to every entry);
        // addEntries is idempotent by result content (gradedAt comes from
        // the scan), so redeliveries update instead of duplicating
        let entries: TeacherResultEntry[] | null = null;
        for (const p of prepared) {
          const r = await addEntries([p.result], { source: "teacher", answerImages: p.images });
          entries = r.entries;
        }
        if (entries) onResultsChanged(entries);
      },
      ack: async (ids) => {
        await api(s.desktopToken, "ack", { ids });
      },
    });
    if (outcome.storedCount > 0) {
      setReceived((n) => n + outcome.storedCount);
      void refreshDevices(s); // a phone may have claimed since the last look
    }
    if (outcome.rows.length > 0) setLive((prev) => [...outcome.rows, ...prev].slice(0, 12));
  };

  const startPolling = (): void => {
    if (pollTimerRef.current !== null) return;
    setPolling(true);
    void pollOnce();
    pollTimerRef.current = window.setInterval(() => void pollOnce(), 3000);
  };

  const importClassList = async (file: File): Promise<void> => {
    try {
      const text = await file.text();
      const rows = parseClassListCsv(text);
      if (rows.length === 0) {
        onError("no Student ID / name rows found in that CSV");
        return;
      }
      await putClassList(rows);
      namesRef.current = await loadClassList();
      setStatus(`Class list saved: ${rows.length} students. The dashboard now shows their names.`);
    } catch (e) {
      onError(String((e as Error).message));
    }
  };

  const expiringSoon = session ? session.exp - Date.now() < 20_000 : false;

  return (
    <div className="teacher-relay">
      <details className="teacher-howto" open>
        <summary><strong>How Teacher Mode sends work — plain language</strong></summary>
        <ol>
          <li>
            <strong>Pair once.</strong> The phone photographs a one-time QR that expires in 2 minutes. It carries the
            sheet layout — never the answer key.
          </li>
          <li>
            <strong>Send encrypted.</strong> Every reading is encrypted to this machine's key before it leaves the
            phone, and the relay stores ciphertext only — it cannot read anything.
          </li>
          <li>
            <strong>Deleted on receipt.</strong> Each submission is removed from the relay the moment this desktop
            confirms receipt (24 h at the latest even if it never connects). Nothing is kept anywhere else, and the
            phone shows a one-time send-consent message per relay destination — scans stay on the phone until it is
            accepted.
          </li>
          <li>
            <strong>Your relay, your rules.</strong> Until a durable relay storage is configured, production relays
            refuse to enable — point the Relay URL at a local dev relay (http://127.0.0.1:8787) or deploy a durable
            one (docs/VERCEL-DEPLOY.md). With no relay configured nothing leaves your devices at all: by default no
            data crosses any border. Already-printed sheets stay readable — every sheet carries a layout hash and the
            apps never mix layouts.
          </li>
        </ol>
      </details>
      <div className="row">
        <label className="field grow" style={{ maxWidth: 420 }}>
          Relay URL (deployed with the student app)
          <input
            type="text"
            value={relayUrl}
            onChange={(e) => setRelayUrl(e.target.value.trim())}
            placeholder="https://iomr.vercel.app"
          />
        </label>
        <label className="field grow" style={{ maxWidth: 260 }}>
          Relay enrolment code (from the owner)
          <input
            type="password"
            value={enrolment}
            onChange={(e) => {
              setEnrolment(e.target.value);
              localStorage.setItem(LS_ENROLMENT, e.target.value);
            }}
            placeholder="required by a deployed relay"
            autoComplete="off"
          />
        </label>
        <button className="primary" disabled={pairing || !keypairEd25519} onClick={() => void startPairing()}>
          {pairing ? "Preparing…" : "New pairing QR (2 min)"}
        </button>
        {session &&
          (polling ? (
            <button onClick={stopPolling}>Pause receiving</button>
          ) : (
            <button className="primary" onClick={startPolling}>
              Start receiving
            </button>
          ))}
      </div>

      {session && (
        <div className="row" style={{ alignItems: "flex-start", marginTop: "0.8rem" }}>
          <div>
            <canvas ref={canvasRef} width={220} height={220} style={{ border: "1px solid #dbe4ee", background: "#fff" }} aria-label="pairing QR" />
            <p className="muted" style={{ maxWidth: 220 }}>
              {expiringSoon ? "This QR has expired — generate a new one." : "Scan this in the phone's Teacher Mode."}
            </p>
          </div>
          <div>
            <p className="muted">
              Receiving: <strong>{polling ? "on (polling every 3 s)" : "paused"}</strong> · received this session:{" "}
              <strong>{received}</strong>
            </p>
            <div className="row" style={{ marginTop: "0.4rem" }}>
              <input
                type="file"
                accept=".csv,text/csv"
                aria-label="Import class list CSV"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importClassList(f);
                }}
              />
            </div>
            <p className="muted" style={{ marginTop: "0.4rem" }}>
              Class list CSV: header or plain rows of <code>Student ID,name</code>. Names appear next to matching IDs in the
              dashboard (handwritten names are never machine-read).
            </p>
          </div>
        </div>
      )}

      {live.length > 0 && (
        <div className="table-scroll" style={{ marginTop: "0.8rem" }}>
          <table className="key dash-table">
            <thead>
              <tr>
                <th>Received</th>
                <th>Template</th>
                <th>Student ID</th>
                <th>Review items</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {live.map((r, i) => (
                <tr key={`${r.id}-${i}`}>
                  <td>{r.at}</td>
                  <td>{r.templateId}</td>
                  <td>{r.studentId}</td>
                  <td>{r.reviewCount}</td>
                  <td>
                    {r.failed ? (
                      <span className="bad-text">could not be read — kept on the relay for 24 h</span>
                    ) : !r.signatureValid ? (
                      <span className="bad-text">signature mismatch</span>
                    ) : r.keyNeeded ? (
                      <span className="muted">not graded — key missing on this machine</span>
                    ) : (
                      <span className="ok-text">graded &amp; archived</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {devices.length > 0 && (
        <div style={{ marginTop: "0.8rem" }}>
          <h3>Paired devices</h3>
          <ul className="files">
            {devices.map((d) => (
              <li key={d.deviceId}>
                <code>{d.deviceName || d.deviceId.slice(0, 14)}</code> · paired {new Date(d.createdAt).toLocaleString()} ·{" "}
                {d.revoked ? <span className="bad-text">revoked</span> : <span className="ok-text">active</span>}
                {!d.revoked && (
                  <button className="icon-btn danger" title="Revoke this device" aria-label={`Revoke ${d.deviceName}`} onClick={() => void revokeDevice(d.deviceId)}>
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="muted">
            Revoking stops the relay accepting submissions from that phone immediately. Re-pair it later with a fresh QR.
          </p>
        </div>
      )}

      <p className="muted" style={{ marginTop: "0.6rem" }}>
        Privacy: submissions arrive ENCRYPTED to this machine's key; the relay stores ciphertext only and deletes it once this
        desktop confirms receipt (or after 24 h). The phone never holds an answer key. Duplication is safe: if a student AND the
        teacher scan for the same Student ID, both results are kept and the teacher's scan is the primary one.
      </p>
    </div>
  );
}

/** Render a QR matrix for arbitrary UTF-8 bytes onto a canvas. */
function drawQr(canvas: HTMLCanvasElement, qr: PairingQr): void {
  const bytes = new TextEncoder().encode(JSON.stringify(qr));
  const matrix = qrMatrixFor(bytes, "L");
  const n = matrix.n;
  const scale = Math.floor(canvas.width / n) || 2;
  const offset = Math.floor((canvas.width - n * scale) / 2);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (matrix.modules[y * n + x]) ctx.fillRect(offset + x * scale, offset + y * scale, scale, scale);
    }
  }
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

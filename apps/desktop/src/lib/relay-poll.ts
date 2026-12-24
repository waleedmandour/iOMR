/**
 * Desktop relay poll processor (A2 fix). Extracted from TeacherRelay.tsx
 * so the no-lost-submissions rules are unit-testable:
 *
 *  - a submission ID enters the processed set ONLY after its result was
 *    stored (a failed store is retried on the next poll — the relay
 *    redelivers every unacknowledged submission);
 *  - ack covers ONLY IDs that were decrypted AND stored (never the
 *    failures);
 *  - decryption failures are shown to the teacher ONCE and then skipped
 *    (they stay on the relay until the 24 h expiry — nothing is lost,
 *    nothing is duplicated);
 *  - rows are deduplicated across polls, including while a store failure
 *    is being retried;
 *  - an ack failure clears the processed flag so the next poll re-acks
 *    (storing is idempotent by submission content: gradedAt comes from
 *    the scan itself, so the result entry id is stable);
 *  - overlapping polls are refused (the 3 s interval never stacks).
 */
import type { ScanResult } from "@iomr/schema";

export interface PollRow {
  id: string;
  at: string;
  templateId: number;
  studentId: string;
  reviewCount: number;
  keyNeeded: boolean;
  signatureValid: boolean;
  /** decryption/grading failed — kept on the relay until expiry */
  failed?: boolean;
}

export interface PreparedResult {
  result: ScanResult;
  images: Array<{ q: number; dataUrl: string }>;
  row: Omit<PollRow, "id" | "at">;
}

export interface PollSubmission {
  id: string;
  envelope: unknown;
  createdAt: number;
}

export interface PollState {
  /** IDs already displayed (never shown twice) */
  shown: Set<string>;
  /** IDs decrypted AND stored (never processed again) */
  acked: Set<string>;
  /** IDs that failed to decrypt (skipped until relay expiry) */
  failed: Set<string>;
  /** overlapping-poll guard */
  busy: boolean;
}

export function newPollState(): PollState {
  return { shown: new Set(), acked: new Set(), failed: new Set(), busy: false };
}

export interface RelayPollDeps {
  decrypt: (envelope: unknown) => Promise<PreparedResult>;
  /** Persist results (idempotent); throwing retries the whole batch. */
  storeResults: (prepared: PreparedResult[]) => Promise<void>;
  ack: (ids: string[]) => Promise<void>;
}

export interface PollBatchOutcome {
  /** true when a poll was already in flight — this call was skipped */
  skipped: boolean;
  rows: PollRow[];
  /** decrypted AND stored — to be acknowledged on the relay */
  ackedIds: string[];
  storedCount: number;
}

const at = (createdAt: number): string => new Date(createdAt).toLocaleTimeString();

export async function processPollBatch(
  subs: PollSubmission[],
  state: PollState,
  deps: RelayPollDeps,
): Promise<PollBatchOutcome> {
  if (state.busy) return { skipped: true, rows: [], ackedIds: [], storedCount: 0 };
  state.busy = true;
  try {
    const rows: PollRow[] = [];
    const prepared: PreparedResult[] = [];
    const preparedIds: string[] = [];
    for (const sub of subs) {
      if (state.acked.has(sub.id) || state.failed.has(sub.id)) continue;
      try {
        const p = await deps.decrypt(sub.envelope);
        prepared.push(p);
        preparedIds.push(sub.id);
        if (!state.shown.has(sub.id)) {
          state.shown.add(sub.id);
          rows.push({ id: sub.id, at: at(sub.createdAt), ...p.row });
        }
      } catch {
        // decryption/grading failed: show once, never retry (the envelope
        // will not get better), never ack — the relay keeps it until the
        // 24 h expiry, and the teacher still sees that it arrived
        state.failed.add(sub.id);
        if (!state.shown.has(sub.id)) {
          state.shown.add(sub.id);
          rows.push({
            id: sub.id,
            at: at(sub.createdAt),
            templateId: 0,
            studentId: "?",
            reviewCount: 0,
            keyNeeded: false,
            signatureValid: false,
            failed: true,
          });
        }
      }
    }

    let storedCount = 0;
    let ackedIds: string[] = [];
    if (prepared.length > 0) {
      try {
        await deps.storeResults(prepared);
        storedCount = prepared.length;
        ackedIds = preparedIds;
        for (const id of preparedIds) state.acked.add(id);
        try {
          await deps.ack(ackedIds);
        } catch {
          // ack failed: allow a re-ack next poll (storing is idempotent);
          // the relay redelivers, we skip the re-store via acked? No — the
          // ids were removed from acked below, so the batch is re-stored
          // (idempotent) and re-acked.
          for (const id of preparedIds) state.acked.delete(id);
        }
      } catch {
        // store failed: ack NOTHING, retry the whole batch next poll
        storedCount = 0;
        ackedIds = [];
      }
    }
    return { skipped: false, rows, ackedIds, storedCount };
  } finally {
    state.busy = false;
  }
}

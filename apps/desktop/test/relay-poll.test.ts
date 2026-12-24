/**
 * A2 desktop-side reproduction: the poll processor that replaced the
 * inline pollOnce body in TeacherRelay.tsx. Findings reproduced here as
 * unit tests BEFORE the fix:
 *  - the submission ID was added to processedRef BEFORE storing, so a
 *    failed addEntries was never retried;
 *  - ack sent every ID in the batch, including decryption failures;
 *  - failed items were re-shown on every poll;
 *  - overlapping polls were possible (the 3 s interval did not wait for
 *    the previous pass).
 */
import { describe, expect, it } from "vitest";
import type { ScanResult } from "@iomr/schema";
import { newPollState, processPollBatch, type PreparedResult, type RelayPollDeps } from "../src/lib/relay-poll.js";

const sub = (id: string) => ({ id, envelope: { ciphertext: id }, createdAt: 1_700_000_000_000 });

function prepared(id: string): PreparedResult {
  return {
    // the processor never inspects the result body — it passes it to
    // storeResults; the full ScanResult shape is irrelevant here
    result: { templateId: 1, gradedAt: "2026-01-01T00:00:00.000Z" } as unknown as ScanResult,
    images: [{ q: 1, dataUrl: "data:image/png;base64,x" }],
    // row.studentId doubles as the trace id for the harness
    row: { templateId: 1, studentId: id, reviewCount: 0, keyNeeded: false, signatureValid: true },
  };
}

function makeHarness() {
  const h = {
    decryptCalls: [] as string[],
    storeCalls: [] as string[][],
    ackCalls: [] as string[][],
    failDecryptFor: new Set<string>(),
    failStoreWhen: null as null | ((ids: string[]) => boolean),
    failAckTimes: 0,
  };
  const deps: RelayPollDeps = {
    decrypt: async (envelope) => {
      const id = (envelope as { ciphertext: string }).ciphertext;
      h.decryptCalls.push(id);
      if (h.failDecryptFor.has(id)) throw new Error("openEnvelope failed");
      return prepared(id);
    },
    storeResults: async (batch) => {
      const ids = batch.map((p) => p.row.studentId);
      h.storeCalls.push(ids);
      if (h.failStoreWhen && h.failStoreWhen(ids)) throw new Error("IndexedDB closed");
    },
    ack: async (ids) => {
      h.ackCalls.push([...ids]);
      if (h.failAckTimes > 0) {
        h.failAckTimes--;
        throw new Error("relay unreachable");
      }
    },
  };
  return { h, deps };
}

describe("processPollBatch (A2)", () => {
  it("acks only IDs that were decrypted AND stored", async () => {
    const { h, deps } = makeHarness();
    h.failDecryptFor.add("bad");
    const state = newPollState();
    const out = await processPollBatch([sub("good1"), sub("bad"), sub("good2")], state, deps);
    expect(out.ackedIds.sort()).toEqual(["good1", "good2"]);
    expect(out.storedCount).toBe(2);
    expect(h.ackCalls).toEqual([["good1", "good2"]]);
    expect(state.failed.has("bad")).toBe(true);
  });

  it("adds the ID to the processed set only AFTER storage succeeded; a failed store is retried", async () => {
    const { h, deps } = makeHarness();
    h.failStoreWhen = (ids) => ids.includes("s1") && h.storeCalls.length === 1;
    const state = newPollState();

    const out1 = await processPollBatch([sub("s1")], state, deps);
    expect(out1.ackedIds).toEqual([]); // nothing acked — the store failed
    expect(state.acked.has("s1")).toBe(false);
    expect(h.ackCalls.length).toBe(0);

    // next poll redelivers s1 and this time the store succeeds
    const out2 = await processPollBatch([sub("s1")], state, deps);
    expect(out2.ackedIds).toEqual(["s1"]);
    expect(out2.storedCount).toBe(1);
    expect(state.acked.has("s1")).toBe(true);
    expect(h.ackCalls).toEqual([["s1"]]);

    // a third delivery is skipped entirely (already processed)
    const out3 = await processPollBatch([sub("s1")], state, deps);
    expect(out3.ackedIds).toEqual([]);
    expect(out3.rows.length).toBe(0);
    expect(h.decryptCalls.filter((id) => id === "s1").length).toBe(2);
  });

  it("shows failed items once, without duplicating them on every poll", async () => {
    const { h, deps } = makeHarness();
    h.failDecryptFor.add("bad");
    const state = newPollState();
    const out1 = await processPollBatch([sub("bad")], state, deps);
    expect(out1.rows.length).toBe(1);
    expect(out1.rows[0].failed).toBe(true);
    expect(out1.rows[0].id).toBe("bad");

    // every later poll skips it: no new rows, no retry, no ack
    for (let i = 0; i < 3; i++) {
      const out = await processPollBatch([sub("bad")], state, deps);
      expect(out.rows.length).toBe(0);
      expect(out.ackedIds).toEqual([]);
    }
    expect(h.decryptCalls.filter((id) => id === "bad").length).toBe(1);
  });

  it("rows are deduplicated across polls even while a store failure retries", async () => {
    const { h, deps } = makeHarness();
    h.failStoreWhen = (ids) => ids.includes("s1") && h.storeCalls.length === 1;
    const state = newPollState();
    const out1 = await processPollBatch([sub("s1")], state, deps);
    expect(out1.rows.length).toBe(1);
    const out2 = await processPollBatch([sub("s1")], state, deps);
    expect(out2.rows.length).toBe(0); // stored again, but NOT shown again
    expect(out2.storedCount).toBe(1);
  });

  it("refuses overlapping polls for the same state", async () => {
    let releaseStore: (() => void) | null = null;
    const gate = new Promise<void>((res) => {
      releaseStore = res;
    });
    const state = newPollState();
    const deps: RelayPollDeps = {
      decrypt: async () => prepared("s1"),
      storeResults: async () => {
        await gate;
      },
      ack: async () => undefined,
    };
    const first = processPollBatch([sub("s1")], state, deps);
    const second = await processPollBatch([sub("s2")], state, deps);
    expect(second.skipped).toBe(true);
    expect(second.rows).toEqual([]);
    releaseStore!();
    const done = await first;
    expect(done.skipped).toBe(false);
    expect(done.ackedIds).toEqual(["s1"]);
  });

  it("an ack failure keeps the item queued for a re-ack (storage is idempotent)", async () => {
    const { h, deps } = makeHarness();
    h.failAckTimes = 1;
    const state = newPollState();
    const out1 = await processPollBatch([sub("s1")], state, deps);
    expect(out1.storedCount).toBe(1);
    // the ack failed → not considered processed; the next poll re-acks
    expect(state.acked.has("s1")).toBe(false);
    const out2 = await processPollBatch([sub("s1")], state, deps);
    expect(out2.ackedIds).toEqual(["s1"]);
    expect(h.ackCalls.length).toBe(2);
    // but it is not re-displayed
    expect(out2.rows.length).toBe(0);
  });
});

/**
 * Batch-scan session logic: sharpness metric, stability tracking
 * (N consecutive sharp frames with a stable centre), duplicate Student ID
 * suppression, and gate attempt limiting (5 tries → doubling lockout).
 */
import { describe, expect, it } from "vitest";
import { ScanSession, SHARPNESS_GATE, StabilityTracker, sharpness } from "../src/teacher/scan-session.js";
import { isLockedOut, nextAttemptState, PIN_BASE_LOCKOUT_MS } from "../src/teacher/gate.js";

function flat(w: number, h: number, v = 0.9): Float32Array {
  return new Float32Array(w * h).fill(v);
}

function noise(w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  // deterministic checkerboard: maximal high-frequency energy
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + x] = (x + y) % 2 === 0 ? 0.1 : 0.9;
    }
  }
  return out;
}

describe("sharpness", () => {
  it("a flat (blurry) page scores low; a noisy page scores high", () => {
    const flatScore = sharpness(flat(100, 100), 100, 100);
    const noisyScore = sharpness(noise(100, 100), 100, 100);
    expect(flatScore).toBeLessThan(SHARPNESS_GATE);
    expect(noisyScore).toBeGreaterThan(SHARPNESS_GATE);
  });
});

describe("StabilityTracker", () => {
  const centers = [
    { x: 100, y: 100 },
    { x: 900, y: 100 },
    { x: 900, y: 1200 },
    { x: 100, y: 1200 },
  ];
  const frame = { found: true, centers, shortEdgePx: 1200, sharp: true };

  it("fires only after 4 consecutive sharp, stable frames", () => {
    const t = new StabilityTracker();
    expect(t.update(frame)).toBe(false);
    expect(t.update(frame)).toBe(false);
    expect(t.update(frame)).toBe(false);
    expect(t.update(frame)).toBe(true);
    // the run resets after firing
    expect(t.update(frame)).toBe(false);
  });

  it("a blurry frame resets the run", () => {
    const t = new StabilityTracker();
    t.update(frame);
    t.update(frame);
    t.update(frame);
    t.update({ ...frame, sharp: false });
    expect(t.update(frame)).toBe(false);
    expect(t.update(frame)).toBe(false);
    expect(t.update(frame)).toBe(false);
    expect(t.update(frame)).toBe(true);
  });

  it("a moving frame resets the run (jitter tolerance)", () => {
    const t = new StabilityTracker();
    t.update(frame);
    t.update(frame);
    t.update(frame);
    // 30 px move on a 1200 px page = 2.5 % jitter, above the 1 % tolerance
    const moved = frame.centers.map((c) => ({ x: c.x + 30, y: c.y }));
    expect(t.update({ ...frame, centers: moved })).toBe(false);
  });
});

describe("ScanSession", () => {
  it("captures a new ID, skips the exact duplicate, keeps uncertain", () => {
    const s = new ScanSession();
    expect(s.considerId([1, 2, 3, 4, 5, 6, 7], false)).toBe("capture");
    expect(s.considerId([1, 2, 3, 4, 5, 6, 7], false)).toBe("duplicate");
    // duplicates do not increment the count
    expect(s.captured).toBe(1);
    // an uncertain ID is always captured (teacher will fix it)
    expect(s.considerId([1, 2, 3, 4, 5, 6, 7], true)).toBe("capture");
    expect(s.captured).toBe(2);
    expect(s.lastStudentId).toBe("1234567");
  });
});

describe("gate attempts", () => {
  const now = 1_000_000;
  it("locks after 5 failures with a doubling window", () => {
    let state = { failures: 0, lockedUntil: null as number | null };
    for (let i = 0; i < 4; i++) {
      const r = nextAttemptState(state, false, now);
      state = r.state;
      expect(r.lockoutMs).toBe(0);
    }
    const fifth = nextAttemptState(state, false, now);
    expect(fifth.lockoutMs).toBe(PIN_BASE_LOCKOUT_MS);
    state = fifth.state;
    const sixth = nextAttemptState(state, false, now);
    expect(sixth.lockoutMs).toBe(PIN_BASE_LOCKOUT_MS * 2);
    expect(isLockedOut(sixth.state, now).locked).toBe(true);
    // after the window passes the gate is usable again
    expect(isLockedOut(sixth.state, now + PIN_BASE_LOCKOUT_MS * 2 + 1).locked).toBe(false);
  });

  it("a success resets attempts", () => {
    const failed = nextAttemptState({ failures: 3, lockedUntil: null }, false, now).state;
    const reset = nextAttemptState(failed, true, now);
    expect(reset.state.failures).toBe(0);
    expect(reset.state.lockedUntil).toBeNull();
  });
});

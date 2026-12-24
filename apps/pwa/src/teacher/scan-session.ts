/**
 * Batch-scan session logic (pure, Node-testable): the continuous-camera
 * auto-capture rules.
 *
 * Auto-capture fires when a frame is (a) SHARP — enough high-frequency
 * energy in the bubble region, a crude Laplacian variance that needs no
 * extra dependencies — and (b) STEADY — the four corner markers found in
 * N consecutive frames with the homography centre moving less than the
 * jitter tolerance. On success the UI plays a beep and vibrates; the
 * phone never grades (no answer key — the desktop grades, D-37/D-42).
 *
 * Duplicate suppression: the same fully-read Student ID is not captured
 * twice in one session (running count + last ID shown in the UI). An
 * uncertain ID always captures (the teacher will fix it).
 */

export const STEADY_FRAMES = 4;
/** Homography centre jitter tolerance, in fractions of the page short edge. */
export const STEADY_JITTER = 0.01;

export interface FrameMarkers {
  found: boolean;
  /** detected marker centres in image px (length 4 when found) */
  centers: Array<{ x: number; y: number }>;
  /** short edge of the page in px (for relative tolerances) */
  shortEdgePx: number;
}

/** Crude sharpness metric: mean absolute neighbour difference (0..1). */
export function sharpness(gray: Float32Array, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y += 2) {
    for (let x = 1; x < w - 1; x += 2) {
      const i = y * w + x;
      sum += Math.abs(gray[i] - gray[i - 1]) + Math.abs(gray[i] - gray[i + 1]);
      n += 2;
    }
  }
  return n > 0 ? sum / n : 0;
}

/** Camera autofocus converges around ≥ 0.02; below this, sheets are blurry. */
export const SHARPNESS_GATE = 0.02;

export class StabilityTracker {
  private run = 0;
  private lastCenter: { x: number; y: number } | null = null;

  reset(): void {
    this.run = 0;
    this.lastCenter = null;
  }

  /**
   * Feed one frame's marker result. Returns true exactly once a run of
   * STEADY_FRAMES sharp frames with a stable centre is complete; the run
   * then resets so the next sheet needs its own steady period.
   */
  update(frame: FrameMarkers & { sharp: boolean }): boolean {
    const center = frame.found
      ? {
          x: frame.centers.reduce((a, p) => a + p.x, 0) / frame.centers.length,
          y: frame.centers.reduce((a, p) => a + p.y, 0) / frame.centers.length,
        }
      : null;
    const stable =
      frame.sharp &&
      center !== null &&
      this.lastCenter !== null &&
      Math.hypot(center.x - this.lastCenter.x, center.y - this.lastCenter.y) <
        STEADY_JITTER * frame.shortEdgePx;
    if (!frame.found || !frame.sharp) {
      this.reset();
      return false;
    }
    this.run = stable ? this.run + 1 : 1;
    this.lastCenter = center;
    if (this.run >= STEADY_FRAMES) {
      this.reset();
      return true;
    }
    return false;
  }
}

/** Session state: running count, last Student ID, duplicate detection. */
export class ScanSession {
  captured = 0;
  lastStudentId: string | null = null;
  readonly seenStudentIds = new Set<string>();

  /**
   * Decide what to do with a fully-read ID. Returns "capture" normally,
   * "duplicate" when this exact ID was already captured in this session
   * (the sheet is skipped — no second envelope for the same sheet).
   */
  considerId(digits: Array<number | null>, uncertain: boolean): "capture" | "duplicate" {
    const id = digits.every((d) => d !== null) ? digits.map((d) => String(d)).join("") : null;
    this.lastStudentId = id ?? digits.map((d) => (d === null ? "?" : String(d))).join("");
    if (id !== null && !uncertain && this.seenStudentIds.has(id)) return "duplicate";
    if (id !== null && !uncertain) this.seenStudentIds.add(id);
    this.captured++;
    return "capture";
  }
}

/** Short beep (WebAudio) — no external sound asset, offline constraint. */
export function beep(ctx: AudioContext): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = 880;
  gain.gain.setValueAtTime(0.001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.2);
}

export function vibrate(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported — silent */
  }
}

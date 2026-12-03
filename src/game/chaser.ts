/**
 * The angry waiter. Pure: tracks how far behind the runner he is. Normally far back. After a
 * stumble he catches up (eased, quick while still out of frame), stays at the heels for the rest
 * of STUMBLE_WINDOW, then falls back gradually out of frame.
 */
import { CHASER_CATCH_UP_TAU, CHASER_CATCH_UP_TIME, CHASER_FALL_BACK_TIME, CHASER_METER_RANGE, CHASER_SIDE_OFFSET, STUMBLE_WINDOW } from "./tuning";

/** Gap (m) when the waiter is "far behind". */
export const CHASER_FAR = 24;
/** Gap at the heels after a stumble (with sideOffset, the runner stays in full view: chaser.test.ts). */
export const CHASER_HEELS = 2.6;
/** Gap during the start countdown (in view, behind the runner). */
export const CHASER_INTRO = 4.5;
/** Gap when he grabs the runner. */
export const CHASER_GRAB = 0.55;
/** Seconds of HUD head start after the run begins. */
export const HEAD_START = 4;

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

const EDGE = Math.exp(-CHASER_CATCH_UP_TIME / CHASER_CATCH_UP_TAU);

/** Share of the stumble gap still to close `t` s after a stumble: ~e^(-t/TAU), exactly 0 from CATCH_UP_TIME. */
export function catchUpLeft(t: number): number {
  if (t >= CHASER_CATCH_UP_TIME) return 0;
  return (Math.exp(-Math.max(0, t) / CHASER_CATCH_UP_TAU) - EDGE) / (1 - EDGE);
}

/**
 * Sideways offset (m) of the waiter from the runner's path at a gap: CHASER_SIDE_OFFSET at the
 * heels and beyond, closing to 0 at the grab so a catch connects.
 */
export function sideOffset(gap: number): number {
  return CHASER_SIDE_OFFSET * Math.min(1, Math.max(0, (gap - CHASER_GRAB) / (CHASER_HEELS - CHASER_GRAB)));
}

/**
 * Which side of the runner the waiter keeps (+1 right, -1 left): towards the middle of the lanes
 * (`lo`..`hi`, lane centres), away from the nearer edge, so he never leaves the runnable area.
 * In the middle lane he keeps `prev` (no swapping on every lane change).
 */
export function heelsSide(laneX: number, lo: number, hi: number, prev: number): number {
  const mid = (lo + hi) / 2;
  if (laneX < mid - 0.5) return 1;
  if (laneX > mid + 0.5) return -1;
  return prev;
}

/** Share of the way back to far behind `t` s into the fall-back (cubic ease-in). */
export function fallBack(t: number): number {
  const u = Math.min(1, Math.max(0, t / CHASER_FALL_BACK_TIME));
  return u * u * u;
}

export class Chaser {
  gap = CHASER_INTRO;
  private mode: "intro" | "chase" | "stumble" | "grab" | "arrive" = "intro";
  private since = 0;
  private from = CHASER_INTRO;
  /** Extra metres he drops back by (e.g. while the runner flies). Eased. */
  lag = 0;
  private lagNow = 0;
  /** How fast the gap is shrinking (m/s; negative while he falls back): his ground speed is the runner's plus this. */
  closing = 0;

  reset(): void {
    this.gap = CHASER_INTRO;
    this.mode = "intro";
    this.since = 0;
    this.from = CHASER_INTRO;
    this.closing = 0;
  }

  /** The run started: he falls back from the intro position. */
  go(): void {
    this.mode = "chase";
    this.since = 0;
    this.from = this.gap;
    this.headStart = true;
  }

  /** Right after "go" the HUD shows a head start (0.5 fading to 0 over HEAD_START s). */
  private headStart = false;

  /** Jump straight to far behind (debug warp). */
  far(): void {
    this.mode = "chase";
    this.since = 10;
    this.gap = CHASER_FAR;
  }

  stumble(): void {
    this.headStart = false;
    this.mode = "stumble";
    this.since = 0;
    this.from = this.gap;
  }

  grab(): void {
    this.mode = "grab";
    this.since = 0;
    this.from = this.gap;
  }

  /** After a crash he runs up to the runner. */
  arrive(): void {
    this.mode = "arrive";
    this.since = 0;
    this.from = this.gap;
  }

  /** Recently stumbled and still close enough to grab on a second stumble. */
  get close(): boolean {
    return this.mode === "stumble" && this.since < STUMBLE_WINDOW;
  }

  update(dt: number): void {
    const before = this.gap;
    this.since += dt;
    this.lagNow += (this.lag - this.lagNow) * Math.min(1, dt * 0.8);
    switch (this.mode) {
      case "intro":
        this.gap = CHASER_INTRO;
        break;
      case "chase":
        this.gap = this.from + (CHASER_FAR - this.from) * smooth(this.since / 4);
        break;
      case "stumble": {
        // Catch up, stay at the heels while a second stumble would catch you, then fall back.
        const near = CHASER_HEELS + (this.from - CHASER_HEELS) * catchUpLeft(this.since);
        this.gap = near + (CHASER_FAR - CHASER_HEELS) * fallBack(this.since - STUMBLE_WINDOW);
        if (this.since >= STUMBLE_WINDOW + CHASER_FALL_BACK_TIME) {
          this.mode = "chase";
          this.since = 10;
          this.from = CHASER_FAR;
        }
        break;
      }
      case "grab":
        this.gap = this.from + (CHASER_GRAB - this.from) * smooth(this.since / 0.35);
        break;
      case "arrive":
        this.gap = this.from + (1.3 - this.from) * smooth(this.since / 1.0);
        break;
    }
    this.closing = dt > 0 ? (before - this.gap) / dt : 0;
  }

  /** Gap including the extra lag. */
  get distance(): number {
    return this.gap + this.lagNow;
  }

  /** For the HUD: like `value`, but capped by the head start at the beginning of a run. */
  get hudValue(): number {
    const v = this.value;
    if (this.headStart && this.mode === "chase" && this.since < HEAD_START) {
      return Math.min(v, 0.5 * (1 - this.since / HEAD_START));
    }
    return v;
  }

  /** 0 = out of sight behind, 1 = on your heels: the meter follows what the camera shows. */
  get value(): number {
    return Math.min(1, Math.max(0, 1 - (this.gap - CHASER_HEELS) / CHASER_METER_RANGE));
  }
}

export interface PathSample {
  x: number;
  y: number;
  rolling: boolean;
  airborne: boolean;
}

/**
 * The runner's recent path (by distance), so the waiter can follow it a few metres behind:
 * same lane changes, jumps over the same barriers, onto the same roofs. Pure ring buffer.
 */
export class PathRecorder {
  private readonly ps: Float64Array;
  private readonly xs: Float32Array;
  private readonly ys: Float32Array;
  private readonly flags: Uint8Array;
  private head = 0;
  private count = 0;

  constructor(private readonly capacity = 2048) {
    this.ps = new Float64Array(capacity);
    this.xs = new Float32Array(capacity);
    this.ys = new Float32Array(capacity);
    this.flags = new Uint8Array(capacity);
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  private at(i: number): number {
    // i-th oldest sample's slot.
    return (this.head - this.count + i + this.capacity * 2) % this.capacity;
  }

  record(p: number, x: number, y: number, rolling: boolean, airborne: boolean): void {
    if (this.count > 0) {
      const last = this.ps[this.at(this.count - 1)] ?? 0;
      if (p < last) this.clear(); // Went backwards (warp/new run): start over.
      else if (p - last < 0.05) return;
    }
    const slot = this.head;
    this.ps[slot] = p;
    this.xs[slot] = x;
    this.ys[slot] = y;
    this.flags[slot] = (rolling ? 1 : 0) | (airborne ? 2 : 0);
    this.head = (this.head + 1) % this.capacity;
    this.count = Math.min(this.capacity, this.count + 1);
  }

  /** Where the runner was when at distance `p`. False if `p` is older than the history. */
  sample(p: number, out: PathSample): boolean {
    if (this.count === 0) return false;
    const first = this.ps[this.at(0)] ?? 0;
    if (p < first) return false;
    let lo = 0;
    let hi = this.count - 1;
    if (p >= (this.ps[this.at(hi)] ?? 0)) lo = hi;
    else {
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if ((this.ps[this.at(mid)] ?? 0) <= p) lo = mid;
        else hi = mid;
      }
    }
    const a = this.at(lo);
    const b = this.at(Math.min(lo + 1, this.count - 1));
    const pa = this.ps[a] ?? 0;
    const pb = this.ps[b] ?? 0;
    const t = pb > pa ? Math.min(1, Math.max(0, (p - pa) / (pb - pa))) : 0;
    out.x = (this.xs[a] ?? 0) + ((this.xs[b] ?? 0) - (this.xs[a] ?? 0)) * t;
    out.y = (this.ys[a] ?? 0) + ((this.ys[b] ?? 0) - (this.ys[a] ?? 0)) * t;
    const f = this.flags[a] ?? 0;
    out.rolling = (f & 1) !== 0;
    out.airborne = (f & 2) !== 0;
    return true;
  }
}

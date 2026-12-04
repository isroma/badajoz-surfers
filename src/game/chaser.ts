/**
 * The angry waiter. Pure: tracks how far behind the runner he is. At the start of a run he chases
 * right behind for a few seconds, then drops back; normally far back. After a
 * stumble he runs in from just out of frame (eased, slowing as he comes into view), stays at the
 * heels for the rest of STUMBLE_WINDOW, then falls back gradually out of frame. On a second
 * stumble he closes the last gap and grabs the runner.
 */
import {
  CATCH_REACH_TIME,
  CHASER_ENTER_SPEED,
  CHASER_ENTER_TIME,
  CHASER_ENTRY,
  CHASER_FALL_BACK_TIME,
  CHASER_METER_RANGE,
  CHASER_SIDE_OFFSET,
  CHASER_START_FALL_BACK,
  CHASER_START_GAP,
  CHASER_START_TIME,
  STUMBLE_WINDOW,
} from "./tuning";

/** Gap (m) when the waiter is "far behind". */
export const CHASER_FAR = 24;
/** Gap at the heels after a stumble (with sideOffset, the runner stays in full view: chaser.test.ts). */
export const CHASER_HEELS = 2.6;
/** Gap during the start countdown (in view, behind the runner). */
export const CHASER_INTRO = 4.5;
/** Gap when he grabs the runner: his outstretched hand on the runner's shoulder (characters' arm reach). */
export const CHASER_GRAB = 0.66;
/** Closing speed (m/s) of the grab when he is further back: CATCH_REACH_TIME at least, longer from afar. */
const GRAB_SPEED = 9;
/** The HUD chase meter turns "hot" (red) above this (ui/hud.ts). */
export const HUD_HOT = 0.6;

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Where the chase camera starts to show him (m behind the runner) when nothing else is known: the wide-street camera. */
export const FRAME_EDGE = 4.05;

/**
 * The run-in after a stumble, planned so he crosses the frame edge (`edge` m behind the runner)
 * CHASER_ENTER_TIME s after the stumble at CHASER_ENTER_SPEED m/s faster than the runner, then
 * slows to the heels: a cubic ease-out from `start` m back, at the heels after `time` s. With a
 * remaining share w of the way at the edge, speed there = 3E/(wT) (E: edge to heels), hence
 * wT = 3E/v and T = enter time + wT.
 */
export function runIn(edge: number): { start: number; time: number } {
  const e = Math.max(0.3, edge - CHASER_HEELS);
  const wt = (3 * e) / CHASER_ENTER_SPEED;
  const time = CHASER_ENTER_TIME + wt;
  const w = wt / time;
  return { start: CHASER_HEELS + e / (w * w * w), time };
}

/** Share of the stumble gap still to close `t` s into a run-in lasting `time` s: cubic ease-out. */
export function arriveLeft(t: number, time: number): number {
  const u = 1 - Math.min(1, Math.max(0, t / time));
  return u * u * u;
}

/** Seconds the grab takes from a gap: CATCH_REACH_TIME, longer if he is still further back. */
export function grabTime(gap: number): number {
  return Math.max(CATCH_REACH_TIME, (gap - CHASER_GRAB) / GRAB_SPEED);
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

  /** The run started: he chases right behind for CHASER_START_TIME s, then drops back. */
  go(): void {
    this.mode = "chase";
    this.since = 0;
    this.from = this.gap;
    this.opening = true;
  }

  /** The start-of-run chase is on (see go). */
  private opening = false;

  /** Gap `t` s after "go", from `from` m back: in to CHASER_START_GAP, held, then back to far. Pure. */
  static startGap(t: number, from: number): number {
    const near = CHASER_START_GAP + (from - CHASER_START_GAP) * (1 - smooth(t / 0.8));
    return near + (CHASER_FAR - CHASER_START_GAP) * smooth((t - CHASER_START_TIME) / CHASER_START_FALL_BACK);
  }

  /** Jump straight to far behind (debug warp). */
  far(): void {
    this.opening = false;
    this.mode = "chase";
    this.since = 10;
    this.gap = CHASER_FAR;
  }

  /**
   * Gap (m) at which the camera starts to show him, kept up to date by the renderer (it depends
   * on the camera: closer in narrow streets). Plans the run-in after a stumble.
   */
  frameEdge = FRAME_EDGE;
  /** Seconds the current run-in to the heels takes. */
  private arriveTime = 1;

  stumble(): void {
    this.opening = false;
    this.mode = "stumble";
    this.since = 0;
    // From far behind (out of sight, behind the camera) he starts just out of frame, so he comes
    // into view on time; from closer (still falling back) he turns round where he is.
    const plan = runIn(this.frameEdge);
    this.from = Math.min(this.gap, plan.start);
    this.arriveTime = plan.time;
  }

  /** Seconds the current grab takes to close the gap (0 when not grabbing). */
  grabDuration = 0;

  /** A second stumble: he closes the last gap; returns the seconds until his hand lands. */
  grab(): number {
    this.mode = "grab";
    this.since = 0;
    this.from = Math.min(this.gap, CHASER_ENTRY);
    this.grabDuration = grabTime(this.from);
    return this.grabDuration;
  }

  /** 0..1: how far the grab has gone (1 once his hand is on the runner). */
  get grabbed(): number {
    return this.mode === "grab" ? Math.min(1, this.since / this.grabDuration) : 0;
  }

  /** After a crash he runs up to the runner. */
  arrive(): void {
    this.mode = "arrive";
    this.since = 0;
    // Like the run-in after a stumble: from just out of frame, not at a sprint from far behind.
    this.from = Math.min(this.gap, CHASER_ENTRY);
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
        if (this.opening) {
          this.gap = Chaser.startGap(this.since, this.from);
          if (this.since >= CHASER_START_TIME + CHASER_START_FALL_BACK) {
            this.opening = false;
            this.from = CHASER_FAR;
          }
        } else this.gap = this.from + (CHASER_FAR - this.from) * smooth(this.since / 4);
        break;
      case "stumble": {
        // Catch up, stay at the heels while a second stumble would catch you, then fall back.
        const near = CHASER_HEELS + (this.from - CHASER_HEELS) * arriveLeft(this.since, this.arriveTime);
        this.gap = near + (CHASER_FAR - CHASER_HEELS) * fallBack(this.since - STUMBLE_WINDOW);
        if (this.since >= STUMBLE_WINDOW + CHASER_FALL_BACK_TIME) {
          this.mode = "chase";
          this.since = 10;
          this.from = CHASER_FAR;
        }
        break;
      }
      case "grab": {
        // Ease-out: he arrives at speed and stops dead as his hand lands.
        const u = 1 - Math.min(1, this.since / this.grabDuration);
        this.gap = CHASER_GRAB + (this.from - CHASER_GRAB) * u * u;
        break;
      }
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

  /**
   * For the HUD: like `value` (how close he is on screen), but "hot" (above HUD_HOT) exactly while
   * a stumble would catch you: after a first stumble; never in the start-of-run chase, where a
   * stumble only brings him in.
   */
  get hudValue(): number {
    const v = this.value;
    if (this.mode === "stumble") return this.close ? Math.max(v, HUD_HOT + 0.02) : Math.min(v, HUD_HOT - 0.02);
    if (this.mode === "grab") return v;
    return Math.min(v, HUD_HOT - 0.02);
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

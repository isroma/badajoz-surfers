/**
 * Real building walls beside the route, and fitting the lane layouts between them.
 *
 * `computeWalls`: for each metre of the lap, the lateral of the nearest building footprint edge on
 * the left (≤ 0) and on the right (≥ 0). Footprint edges are sampled every WALL_SAMPLE m and
 * projected onto the track (near the building's own `s`); buildings flagged `passage` (the Arco
 * del Peso, which the route runs through) are ignored; nothing beyond WALL_FAR counts (±WALL_FAR
 * when there is no wall).
 *
 * `fitStretches`: per stretch and side, the metres where the wall comes within FIT_MARGIN of the
 * outer lane edge are grouped into runs. Runs shorter than PINCH_MAX are tolerated (reported as
 * pinches); while longer runs remain, the outermost lane on that side is narrowed (keeping its
 * inner edge; road and median lanes are never narrowed) down to the 3rd percentile of the
 * clearance over those runs minus FIT_MARGIN (CHECK_MARGIN when that is what keeps LANE_MIN), never
 * below LANE_MIN: a lane is never dropped (issue #47, always three lanes). Pavement strips for
 * drawing are clamped to the wall line.
 * Shared-street fallback: a non-ring stretch with at most one car lane (or a pedestrian street)
 * that still leaves an intrusion run ≥ SHARED_TRIGGER m (old-town streets 4–6 m between walls)
 * becomes three equal lanes without vehicles ("ped-1".."ped-3"), spread over the 3rd-percentile
 * walls less FIT_MARGIN (CHECK_MARGIN if that leaves less than LANE_MIN), each ≤ SHARED_MAX and ≥
 * LANE_MIN wide. Whatever still intrudes by more than CHECK_MARGIN is returned as a pinch.
 */
import type { CityData } from "./data";
import { LANE_MIN, PED_MAX_SPACING, relayout, sharedStreet, shiftLayout, type LaneLayout } from "./lanes";

export const WALL_FAR = 30;
export const WALL_SAMPLE = 0.5;
export const FIT_MARGIN = 0.3;
export const CHECK_MARGIN = 0.2;
export const PINCH_MAX = 25;
/** Lane width cap of the shared-street fallback. */
export const SHARED_MAX = 2.4;
/** A remaining intrusion this long on a one-way street triggers the shared-street fallback. */
export const SHARED_TRIGGER = 12;
/** A stretch is cut in two where one part gains this much runnable width (m); parts are at least SPLIT_MIN long. */
export const SPLIT_GAIN = 0.8;
export const SPLIT_MIN = 45;
/** The cut is this far (m) inside the wide part: half the lanes' blend length. */
const SPLIT_EASE = 6;

export interface Walls {
  /** Bin size (m): bin i covers s ∈ [i, i + 1). */
  readonly step: 1;
  /** Lateral of the nearest wall on the left per metre (≤ 0; −WALL_FAR when none). */
  readonly left: Float32Array;
  /** Lateral of the nearest wall on the right per metre (≥ 0; +WALL_FAR when none). */
  readonly right: Float32Array;
  /** Index into city.buildings of that nearest wall (−1 when none). */
  readonly leftBuilding: Int32Array;
  readonly rightBuilding: Int32Array;
}

export interface Pinch {
  fromS: number;
  toS: number;
  side: "left" | "right";
  /** How far (m) the wall reaches inside the outer lane edge, at worst. */
  intrusion: number;
  /** Ids of the buildings whose faces intrude (city.buildings[].id). */
  buildings: string[];
  /** True when the pipeline already flags one of them as reaching into the carriageway. */
  flagged: boolean;
}

type Project = (x: number, z: number, nearS?: number) => { s: number; lateral: number };

export function computeWalls(city: CityData, lap: number, project: Project): Walls {
  const n = Math.ceil(lap);
  const left = new Float32Array(n).fill(-WALL_FAR);
  const right = new Float32Array(n).fill(WALL_FAR);
  const leftBuilding = new Int32Array(n).fill(-1);
  const rightBuilding = new Int32Array(n).fill(-1);
  for (const [bi, b] of city.buildings.entries()) {
    if (b.passage || b.dist > WALL_FAR) continue;
    const r = b.ring;
    const m = r.length >> 1;
    let hint = b.s;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const ax = r[2 * i]!;
      const az = r[2 * i + 1]!;
      const bx = r[2 * j]!;
      const bz = r[2 * j + 1]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / WALL_SAMPLE));
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        const p = project(ax + (bx - ax) * t, az + (bz - az) * t, hint);
        hint = p.s;
        if (Math.abs(p.lateral) > WALL_FAR) continue;
        const bin = ((Math.floor(p.s) % n) + n) % n;
        if (p.lateral < 0) {
          if (p.lateral > left[bin]!) {
            left[bin] = p.lateral;
            leftBuilding[bin] = bi;
          }
        } else if (p.lateral < right[bin]!) {
          right[bin] = p.lateral;
          rightBuilding[bin] = bi;
        }
      }
    }
  }
  return { step: 1, left, right, leftBuilding, rightBuilding };
}

interface FitStretch {
  fromS: number;
  toS: number;
  layout: LaneLayout;
  section: { roundabout: unknown; bridge?: unknown };
}

const percentile = (vals: number[], p: number): number => {
  const v = [...vals].sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.max(0, Math.floor((p / 100) * v.length)))] ?? 0;
};

/** Metre bins of [fromS, toS). */
function bins(fromS: number, toS: number, n: number): number[] {
  const out: number[] = [];
  for (let s = Math.floor(fromS); s < Math.ceil(toS); s++) out.push(((s % n) + n) % n);
  return out;
}

/** Runs of consecutive true entries (indices into `flags`). */
function runs(flags: boolean[]): [number, number][] {
  const out: [number, number][] = [];
  let a = -1;
  flags.forEach((f, i) => {
    if (f && a < 0) a = i;
    if (!f && a >= 0) {
      out.push([a, i]);
      a = -1;
    }
  });
  if (a >= 0) out.push([a, flags.length]);
  return out;
}

/** Metres (as clearance values) inside runs ≥ PINCH_MAX where the wall is within `margin` of `edge`. */
function longRuns(clear: number[], edge: number, margin: number): number[] {
  const bad = clear.map((c) => c - margin < edge);
  return runs(bad)
    .filter(([a, b]) => b - a >= PINCH_MAX)
    .flatMap(([a, b]) => clear.slice(a, b));
}

/** True when the wall is within CHECK_MARGIN of `edge` over a run of at least `len` metres. */
function runsAtLeast(clear: number[], edge: number, len: number): boolean {
  return runs(clear.map((c) => c - CHECK_MARGIN < edge)).some(([a, b]) => b - a >= len);
}

/** Fits one side (sign +1 right, −1 left). Returns the new layout. */
function fitSide(layout: LaneLayout, clear: number[], sign: 1 | -1): LaneLayout {
  let l = layout;
  for (let guard = 0; guard < 6; guard++) {
    const edge = sign > 0 ? l.right : -l.left;
    const inLong = longRuns(clear, edge, FIT_MARGIN);
    if (inLong.length === 0) return l;
    const p3 = percentile(inLong, 3);
    // Prefer the comfortable margin; accept the minimum one if that is what lets the lane stay.
    const target = Math.min(edge - 0.01, p3 - FIT_MARGIN);
    const k = sign > 0 ? l.offsets.length - 1 : 0;
    if (l.kinds[k] === "road" || l.kinds[k] === "median") return l; // never narrowed: shared street or pinches
    const inner = sign > 0 ? l.offsets[k]! - l.widths[k]! / 2 : -(l.offsets[k]! + l.widths[k]! / 2);
    let avail = target - inner;
    if (avail < LANE_MIN && p3 - CHECK_MARGIN - inner >= LANE_MIN) avail = LANE_MIN;
    // Never below LANE_MIN: what still intrudes is the shared-street fallback's or a pinch.
    const w = Math.max(LANE_MIN, Math.min(l.widths[k]!, avail));
    if (w < l.widths[k]! - 1e-6) l = relayout(l, k, sign * (inner + w / 2), w, sign * p3);
    if (avail < LANE_MIN) return l;
  }
  return l;
}

/**
 * A street whose wall comes into the lanes on one side while the other side has room (the OSM
 * centreline drawn close to one facade, e.g. Avenida Enrique Segura Otaño 2 m from its left wall):
 * the whole street (lanes and strips) moves away from that wall, by the intrusion over the long
 * runs (3rd percentile, FIT_MARGIN) and at most the room on the other side.
 */
function shiftAway(l: LaneLayout, R: number[], L: number[]): LaneLayout {
  const intrusion = (clear: number[], edge: number): number => {
    const inLong = longRuns(clear, edge, FIT_MARGIN);
    return inLong.length === 0 ? 0 : edge - (percentile(inLong, 3) - FIT_MARGIN);
  };
  const room = (clear: number[], edge: number): number => Math.max(0, percentile(clear, 3) - FIT_MARGIN - edge);
  const inR = intrusion(R, l.right);
  const inL = intrusion(L, -l.left);
  if (inR > 0 && inL <= 0) return shiftLayout(l, -Math.min(inR, room(L, -l.left)));
  if (inL > 0 && inR <= 0) return shiftLayout(l, Math.min(inL, room(R, l.right)));
  return l;
}

/**
 * The walls a shared street is laid between: the real ones, but no further apart than three lanes
 * of `max` (an open side does not pull the lanes away from the route: they keep to the near wall,
 * or to the route line when both sides are open).
 */
function between(wl: number, wr: number, max: number): [number, number] {
  const W = 3 * max + 2 * FIT_MARGIN;
  if (wr - wl <= W) return [wl, wr];
  // (a few metres of gateway in a short stretch can pass for the wall: never further than
  // BETWEEN_DRIFT off the mapped line)
  const mid = Math.max(-BETWEEN_DRIFT, Math.min(BETWEEN_DRIFT, wl > -W / 2 ? wl + W / 2 : wr < W / 2 ? wr - W / 2 : 0));
  return [mid - W / 2, mid + W / 2];
}
const BETWEEN_DRIFT = 1;

/** Fits every stretch's layout between the walls and lists the remaining pinches. */
export function fitStretches<T extends FitStretch>(
  stretches: readonly T[],
  walls: Walls,
  buildings: readonly { id: string; passesThrough?: true }[],
  /** Stretches to fit (the rest keep the layout they come with); all of them when omitted. */
  only?: (st: T) => boolean,
): { stretches: T[]; pinches: Pinch[] } {
  const n = walls.left.length;
  const byId = new Map<string, LaneLayout>();
  const allPed = (l: LaneLayout): boolean => l.kinds.every((k) => k === "pedestrian");
  /**
   * A pedestrian street or square is run wall to wall (its OSM width is a guess): wider lanes
   * where the walls stand back, kept near the route line where one side is open. Widening is a
   * choice, so it is against the nearest wall of all (not the 3rd percentile), counting the 10 m
   * either side, where a corner building shows up a few metres early or late.
   */
  const widened = (st: T, fromS: number, toS: number, l: LaneLayout): LaneLayout => {
    if (st.section.roundabout || st.section.bridge) return l;
    const max = allPed(st.layout) ? PED_MAX_SPACING : SHARED_MAX;
    const near = bins(fromS - 10, toS + 10, n);
    const [wl, wr] = between(Math.max(...near.map((i) => walls.left[i]!)), Math.min(...near.map((i) => walls.right[i]!)), max);
    const wide = sharedStreet(wl, wr, FIT_MARGIN, max);
    return wide.right - wide.left > l.right - l.left + 0.3 ? wide : l;
  };
  /** The layout of [fromS, toS) of `st`; `parent` is the whole street's when this is a part of it. */
  const fitOne = (st: T, fromS: number, toS: number, parent: LaneLayout | null = null): LaneLayout => {
    // A street that is shared at its tightest stays shared along all of it (its car lane does
    // not come and go): a part of it is the same street, only wider where the walls allow.
    if (parent && allPed(parent)) return widened(st, fromS, toS, parent);
    const b = bins(fromS, toS, n);
    const R = b.map((i) => walls.right[i]!);
    const L = b.map((i) => -walls.left[i]!);
    let l = st.section.roundabout ? st.layout : shiftAway(st.layout, R, L);
    l = fitSide(fitSide(l, R, 1), L, -1);
    // Shared-street fallback: a one-lane street (or a pedestrian one) still too narrow for its
    // three lanes between the walls becomes three equal lanes without vehicles, wall to wall.
    const stuck = runsAtLeast(R, l.right, SHARED_TRIGGER) || runsAtLeast(L, -l.left, SHARED_TRIGGER);
    const oneLane = l.kinds.filter((k) => k === "road").length <= 1;
    if (stuck && !st.section.roundabout && oneLane) {
      if (parent) return parent; // (a part never turns shared by itself)
      const wl = -percentile(L, 3);
      const wr = percentile(R, 3);
      const margin = (wr - wl - 2 * FIT_MARGIN) / 3 >= LANE_MIN ? FIT_MARGIN : CHECK_MARGIN;
      l = sharedStreet(wl, wr, margin, SHARED_MAX);
    }
    return l;
  };
  const span = (l: LaneLayout): number => l.right - l.left;
  // A street is as wide as its walls let it be along each part of it, not as narrow as its
  // tightest point all the way (playtest of 4 December 2026: Calle Obispo ran 110 m at the width
  // of its last 30 m). A stretch is cut where that gains SPLIT_GAIN of runnable width on one side.
  const split = (st: T, fromS: number, toS: number, depth: number, parent: LaneLayout | null = null): T[] => {
    // a part keeps the whole street's layout unless its own is wider
    // (nor a part left shorter than SPLIT_MIN once its end was eased: a corner, not a street)
    const own = parent && toS - fromS < SPLIT_MIN ? parent : fitOne(st, fromS, toS, parent);
    const whole = parent && span(own) < span(parent) + 0.3 ? parent : own;
    let best: { cut: number; gain: number } | null = null;
    if (!st.section.roundabout && depth < 3) {
      for (let cut = fromS + SPLIT_MIN; cut <= toS - SPLIT_MIN; cut += 5) {
        const a = span(fitOne(st, fromS, cut, whole)) - span(whole);
        const b = span(fitOne(st, cut, toS, whole)) - span(whole);
        if (Math.max(a, b) < SPLIT_GAIN) continue;
        const gain = a * (cut - fromS) + b * (toS - cut);
        if (!best || gain > best.gain) best = { cut, gain };
      }
    }
    if (best) {
      // The wide part ends before the walls close in, with room for the lanes to ease over.
      let cut = best.cut;
      const a = fitOne(st, fromS, cut, whole);
      const b = fitOne(st, cut, toS, whole);
      const hits = (l: LaneLayout, s: number): boolean => {
        const i = ((Math.floor(s) % n) + n) % n;
        return l.right > walls.right[i]! - CHECK_MARGIN || l.left < walls.left[i]! + CHECK_MARGIN;
      };
      if (span(a) > span(b)) {
        while (cut - 1 > fromS + SPLIT_MIN / 2 && hits(a, cut - 1)) cut--;
        cut = Math.max(fromS + SPLIT_MIN / 2, cut - SPLIT_EASE);
      } else {
        while (cut < toS - SPLIT_MIN / 2 && hits(b, cut)) cut++;
        cut = Math.min(toS - SPLIT_MIN / 2, cut + SPLIT_EASE);
      }
      return [...split(st, fromS, cut, depth + 1, whole), ...split(st, cut, toS, depth + 1, whole)];
    }
    const layout = byId.get(whole.id) ?? whole;
    byId.set(whole.id, layout);
    return [{ ...st, fromS, toS, layout }];
  };
  const out: T[] = [];
  for (const st of stretches) {
    for (const piece of only && !only(st) ? [st] : split(st, st.fromS, st.toS, 0)) {
      const prev = out[out.length - 1];
      // two parts that came out alike are one stretch
      if (prev && prev.section === piece.section && prev.layout === piece.layout && prev.toS === piece.fromS) out[out.length - 1] = { ...prev, toS: piece.toS };
      else out.push(piece);
    }
  }

  // Remaining intrusions (beyond CHECK_MARGIN), grouped per side across stretch boundaries.
  const pinches: Pinch[] = [];
  for (const side of ["left", "right"] as const) {
    let cur: Pinch | null = null;
    for (const st of out) {
      for (const i of bins(st.fromS, st.toS, n)) {
        const intr = side === "right" ? st.layout.right - (walls.right[i]! - CHECK_MARGIN) : -(st.layout.left - (walls.left[i]! + CHECK_MARGIN));
        if (intr > 0) {
          const bi = (side === "right" ? walls.rightBuilding : walls.leftBuilding)[i]!;
          const bld = buildings[bi];
          if (!(cur && cur.toS === i)) {
            if (cur) pinches.push(cur);
            cur = { fromS: i, toS: i, side, intrusion: 0, buildings: [], flagged: false };
          }
          cur.toS = i + 1;
          cur.intrusion = Math.max(cur.intrusion, intr + CHECK_MARGIN);
          if (bld && !cur.buildings.includes(bld.id)) cur.buildings.push(bld.id);
          if (bld?.passesThrough) cur.flagged = true;
        }
      }
    }
    if (cur) pinches.push(cur);
  }
  pinches.sort((a, b) => a.fromS - b.fromS);
  // Stretch bins overlap by one metre at boundaries: merge touching pinches of the same side.
  const merged: Pinch[] = [];
  for (const p of pinches) {
    const prev = [...merged].reverse().find((q) => q.side === p.side);
    if (prev && p.fromS <= prev.toS) {
      prev.toS = Math.max(prev.toS, p.toS);
      prev.intrusion = Math.max(prev.intrusion, p.intrusion);
      for (const id of p.buildings) if (!prev.buildings.includes(id)) prev.buildings.push(id);
      prev.flagged ||= p.flagged;
    } else merged.push(p);
  }
  for (const p of merged) p.intrusion = Math.round(p.intrusion * 100) / 100;
  return { stretches: out, pinches: merged };
}

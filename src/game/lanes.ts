/**
 * Lane layouts in track space. Everything in the gameplay logic (player lane changes, generator,
 * solver, bots, collisions) asks `layoutAt(distance)` (or an injected `LayoutFn`) where the lanes
 * are and which way traffic flows in them. Lanes are indices into `offsets` (0 = leftmost).
 *
 * Spain drives on the right, and on the real lap the runner runs against the traffic (issue #40):
 * the runner's own carriageway carries oncoming traffic (-1); the other direction of a two-way
 * street (+1, the runner's way) is on its right. 0 = no vehicles (pavement, pedestrian streets:
 * only scooters and street clutter). The zone layouts below (no course installed) are the old
 * synthetic three lanes used by the unit tests.
 *
 * Pure: no three.js.
 */
import { LANE_WIDTH, type ZoneId } from "../contracts";
import { TRANSITION_LENGTH } from "../city/lanes";
import type { Track } from "../city/track";
import { getCourse } from "./course";
import { speedAt, zoneAt } from "./tuning";

export type Flow = 1 | -1 | 0;
export type LaneKind = "road" | "sidewalk" | "pedestrian" | "median";

/**
 * The gameplay view of a lane layout. The real route's layouts (src/city `LaneLayout`) carry all
 * the optional fields; test layouts may give only offsets and flow (then every lane is a 2.6 m
 * road lane, sidewalk-free).
 */
export interface LaneLayout {
  /** Lateral centre of each lane (metres, +X = right), left to right. */
  readonly offsets: readonly number[];
  /** Traffic direction in each lane. */
  readonly flow: readonly Flow[];
  /** Usable width of each lane. */
  readonly widths?: readonly number[];
  readonly kinds?: readonly LaneKind[];
  /** Outer limits of the runnable surface. */
  readonly left?: number;
  readonly right?: number;
}

export type LayoutFn = (distance: number) => LaneLayout;

const THREE_LANES = [-LANE_WIDTH, 0, LANE_WIDTH] as const;

/** Today's track: three lanes everywhere, traffic direction by zone. */
const ZONE_LAYOUTS: Readonly<Record<ZoneId, LaneLayout>> = {
  "puente-real": { offsets: THREE_LANES, flow: [-1, 1, 1] },
  valdepasillas: { offsets: THREE_LANES, flow: [-1, 1, 1] },
  "san-francisco": { offsets: THREE_LANES, flow: [-1, 1, 1] },
  "casco-antiguo": { offsets: THREE_LANES, flow: [0, 0, 0] },
  "alcazaba-palmas": { offsets: THREE_LANES, flow: [0, 0, 0] },
  "margen-derecha": { offsets: THREE_LANES, flow: [-1, -1, 1] },
};

/** Phase 2 reference: Puente Real and the big avenues, two lanes each way. */
export const FOUR_LANES: LaneLayout = { offsets: [-3.9, -1.3, 1.3, 3.9], flow: [-1, -1, 1, 1] };

/** The engine's lane layout at a distance: the real route's when a course is installed. */
export const layoutAt: LayoutFn = (distance) => {
  const course = getCourse();
  return course ? course.layoutAt(distance) : ZONE_LAYOUTS[zoneAt(distance).zone.id];
};

/**
 * Lateral centre of `lane` of `layout` at distance p: the real lap's continuous geometry
 * (`laneOffsetAt`) when `layout` is the installed course's layout at p, else the layout's offset.
 */
export function courseLaneX(layout: LaneLayout, lane: number, p: number): number {
  const course = getCourse();
  if (course && course.layoutAt(p) === layout) return laneOffsetAt(course.track, lane, p);
  return laneOffset(layout, lane);
}

/** Width of a lane (2.6 m when the layout does not say). */
export function laneWidth(layout: LaneLayout, lane: number): number {
  return layout.widths?.[lane] ?? LANE_WIDTH;
}

/** Kind of a lane ("road" when the layout does not say). */
export function laneKind(layout: LaneLayout, lane: number): LaneKind {
  return layout.kinds?.[lane] ?? "road";
}

/**
 * Lane to land in when the layout changes under the runner: the nearest lane of the same kind and
 * flow within 3.5 m if there is one (stay on the sidewalk, stay on your carriageway), else the
 * nearest lane.
 */
export function remapLane(layout: LaneLayout, x: number, kind: LaneKind | null, flow: Flow | null): number {
  let best = -1;
  let bestD = Infinity;
  if (kind !== null) {
    for (let i = 0; i < layout.offsets.length; i++) {
      if (laneKind(layout, i) !== kind || (layout.flow[i] ?? 0) !== flow) continue;
      const d = Math.abs((layout.offsets[i] ?? 0) - x);
      if (d < bestD - 1e-9) {
        best = i;
        bestD = d;
      }
    }
  }
  return best >= 0 && bestD <= 3.5 ? best : nearestLane(layout, x);
}

/** Runnable span of the street (outer edges of the outer lanes). */
export function runnableSpan(layout: LaneLayout): { centre: number; width: number } {
  if (layout.left !== undefined && layout.right !== undefined) return { centre: (layout.left + layout.right) / 2, width: layout.right - layout.left };
  return roadSpan(layout);
}

/** Same lane positions (flow may differ). */
export function sameOffsets(a: LaneLayout, b: LaneLayout): boolean {
  if (a === b || a.offsets === b.offsets) return true;
  if (a.offsets.length !== b.offsets.length) return false;
  for (let i = 0; i < a.offsets.length; i++) if (a.offsets[i] !== b.offsets[i]) return false;
  return true;
}

export function sameLayout(a: LaneLayout, b: LaneLayout): boolean {
  if (a === b) return true;
  if (!sameOffsets(a, b)) return false;
  for (let i = 0; i < a.flow.length; i++) if (a.flow[i] !== b.flow[i]) return false;
  return true;
}

export function laneCount(layout: LaneLayout): number {
  return layout.offsets.length;
}

/** Lateral centre of a lane (clamped to the layout). */
export function laneOffset(layout: LaneLayout, lane: number): number {
  const n = layout.offsets.length;
  const i = lane < 0 ? 0 : lane >= n ? n - 1 : lane;
  return layout.offsets[i] ?? 0;
}

/** Lane whose centre is nearest to `x`; ties go to the right-hand lane. */
export function nearestLane(layout: LaneLayout, x: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < layout.offsets.length; i++) {
    const d = Math.abs((layout.offsets[i] ?? 0) - x);
    if (d <= bestD + 1e-9) {
      best = i;
      bestD = Math.min(bestD, d);
    }
  }
  return best;
}

/**
 * The lane a fresh runner starts in: the road lane nearest the route centreline (the centre of
 * our carriageway), the right-hand one on a tie (Spain keeps right).
 */
export function centreLane(layout: LaneLayout): number {
  // The real layouts name their lanes: start in our kerb lane, "own-1".
  const ids = (layout as LaneLayout & { ids?: readonly string[] }).ids;
  const own = ids?.indexOf("own-1") ?? -1;
  if (own >= 0) return own;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < layout.offsets.length; i++) {
    if ((layout.kinds?.[i] ?? "road") !== "road" && layout.kinds?.some((k) => k === "road")) continue;
    const d = Math.abs(layout.offsets[i] ?? 0);
    if (d < bestD - 0.15 || (Math.abs(d - bestD) <= 0.15 && (layout.offsets[i] ?? 0) > (layout.offsets[best] ?? 0))) {
      best = i;
      bestD = Math.min(bestD, d);
    }
  }
  return best >= 0 ? best : nearestLane(layout, 0);
}

/** Centre and full width of the road surface covered by all lanes (for full-width obstacles). */
export function roadSpan(layout: LaneLayout): { centre: number; width: number } {
  const first = layout.offsets[0] ?? 0;
  const last = layout.offsets[layout.offsets.length - 1] ?? 0;
  return { centre: (first + last) / 2, width: last - first + LANE_WIDTH };
}

/** Lane indices `0..n-1`. */
export function laneIndices(layout: LaneLayout): number[] {
  return layout.offsets.map((_, i) => i);
}

/**
 * First distance in (from, to] where the lane positions differ from those at `from` (sampled
 * every `step` metres), or null.
 */
export function nextOffsetChange(layout: LayoutFn, from: number, to: number, step = 1): number | null {
  const base = layout(from);
  for (let d = from + step; d < to + step; d += step) {
    const at = Math.min(d, to);
    if (!sameOffsets(base, layout(at))) {
      // Refine to ~5 cm.
      let lo = at - step;
      let hi = at;
      while (hi - lo > 0.05) {
        const mid = (lo + hi) / 2;
        if (sameOffsets(base, layout(mid))) lo = mid;
        else hi = mid;
      }
      return hi;
    }
    if (at >= to) break;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Continuous lane geometry on the real lap: boundary blends
// ---------------------------------------------------------------------------

/** The boundary blend is at least this long, centred on the boundary. */
export const BLEND_LENGTH = TRANSITION_LENGTH;

/** The parts of the city Track this needs (so tests can pass a small fake). */
export type LaneTrack = Pick<Track, "lapLength" | "stretches" | "transitions" | "stretchIndexAt">;

interface Geometry {
  /** A boundary (layout change) at the start / end of each stretch. */
  before: boolean[];
  after: boolean[];
  /**
   * The boundary blend at the start of each stretch: how far it reaches back into the previous
   * stretch and on into this one. Symmetric where both stretches have room; a short stretch (a
   * corner clip of a ring) takes at most a third of its length and the long neighbour the rest.
   */
  preIn: number[];
  postIn: number[];
}

const geometries = new WeakMap<object, Geometry>();

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * The lap the geometry is sized for: every blend is long enough for its planned speed (one
 * geometry for all laps; slower laps are simply gentler).
 */
export const GEOMETRY_LAP = 4;

/** Engine blends last at least this long (s) at speed, so a 1 m shift never moves the runner faster than ~2.5 m/s. */
export const BLEND_TIME = 0.7;

/** The boundary blends keep the runner's sideways carry under this (m/s) where they can. */
export const BLEND_RATE = 2.5;

function geometry(track: LaneTrack): Geometry {
  const cached = geometries.get(track);
  if (cached) return cached;
  const v = (s: number): number => speedAt(s + (GEOMETRY_LAP - 1) * track.lapLength);
  /** The highest planned speed over [at − back, at]. */
  const vMax = (at: number, back: number): number => {
    let m = 0;
    for (let x = at - back; x <= at; x += 5) m = Math.max(m, v(x));
    return m;
  };
  const st = track.stretches;
  const NS = st.length;
  const before = st.map(() => false);
  const after = st.map(() => false);
  for (const t of track.transitions) {
    after[t.fromIndex] = true;
    before[t.toIndex] = true;
  }
  const len = (k: number): number => st[k]!.toS - st[k]!.fromS;
  const halfIn = st.map((_, k) => Math.min(BLEND_LENGTH / 2, len(k) / 2, len((k - 1 + NS) % NS) / 2));
  // Boundary blends: at least BLEND_TIME of running at the geometry's speed, and long enough that
  // the biggest shift there never moves the runner faster than BLEND_RATE m/s. Each side takes at
  // most a third of its stretch; what a short side cannot take, the other side does.
  // A ring's lanes are where its layout puts them (clear of the island) over the whole arc: the
  // blends into and out of a ring lie on the street side.
  const ring = (k: number): boolean => st[(k + NS) % NS]!.section.roundabout !== null;
  const preIn: number[] = [];
  const postIn: number[] = [];
  st.forEach((s2, k) => {
    const prev = st[(k - 1 + NS) % NS]!.layout.offsets;
    const shift = before[k] ? Math.max(...s2.layout.offsets.map((o, i) => Math.abs(o - (prev[i] ?? o)))) : 0;
    // (the fastest planned pace near the boundary: it eases into rings and bends, the blend may lie before)
    const vb = vMax(s2.fromS + 40, 80);
    const h = Math.max((BLEND_TIME * vb) / 2, (1.5 * shift * vb) / (2 * BLEND_RATE));
    if (before[k] && ring(k) !== ring(k - 1)) {
      // all of it on the street side (up to half of that stretch)
      const street = ring(k) ? len((k - 1 + NS) % NS) : len(k);
      const d = Math.max(1, Math.min(2 * h, street / 2));
      preIn.push(ring(k) ? d : 0);
      postIn.push(ring(k) ? 0 : d);
      return;
    }
    const capPre = len((k - 1 + NS) % NS) / 3;
    const capPost = len(k) / 3;
    let pre = Math.min(capPre, h);
    let post = Math.min(capPost, h);
    if (pre < h) post = Math.min(capPost, 2 * h - pre);
    if (post < h) pre = Math.min(capPre, 2 * h - post);
    preIn.push(Math.max(halfIn[k]!, pre));
    postIn.push(Math.max(halfIn[k]!, post));
  });
  const g: Geometry = { before, after, preIn, postIn };
  geometries.set(track, g);
  return g;
}

function wrapS(track: LaneTrack, s: number): number {
  const L = track.lapLength;
  const w = s - L * Math.floor(s / L);
  return w >= L ? 0 : w;
}

/**
 * Lateral centre of lane `lane` (0..2, the same lane on every stretch) at distance s (any lap):
 * continuous along the distance. Across a layout boundary the lane blends from its old offset to
 * its new one (a smoothstep over the boundary's blend window, see `geometry`). Pure; the art
 * draws the same geometry the engine carries the runner along.
 */
export function laneOffsetAt(track: LaneTrack, lane: number, s: number): number {
  const g = geometry(track);
  const st = track.stretches;
  const NS = st.length;
  const k = track.stretchIndexAt(s);
  const w = wrapS(track, s);
  const here = st[k]!;
  const n = here.layout.offsets.length;
  const i = lane < 0 ? 0 : lane >= n ? n - 1 : lane;
  const own = here.layout.offsets[i] ?? 0;
  const preIn = g.preIn[k]!;
  const postIn = g.postIn[k]!;
  if (g.before[k] && w < here.fromS + postIn) {
    const prev = st[(k - 1 + NS) % NS]!.layout.offsets[i] ?? own;
    return prev + (own - prev) * smooth((w - (here.fromS - preIn)) / (preIn + postIn));
  }
  const kn = (k + 1) % NS;
  const preOut = g.preIn[kn]!;
  if (g.after[k] && w > here.toS - preOut) {
    const next = st[kn]!.layout.offsets[i] ?? own;
    return own + (next - own) * smooth((w - (here.toS - preOut)) / (preOut + g.postIn[kn]!));
  }
  return own;
}

/** Width of lane `lane` at s, blended across boundaries like its centre. */
export function laneWidthAt(track: LaneTrack, lane: number, s: number): number {
  const g = geometry(track);
  const st = track.stretches;
  const NS = st.length;
  const k = track.stretchIndexAt(s);
  const w = wrapS(track, s);
  const here = st[k]!;
  const own = here.layout.widths[lane] ?? 0;
  if (g.before[k] && w < here.fromS + g.postIn[k]!) {
    const prev = st[(k - 1 + NS) % NS]!.layout.widths[lane] ?? own;
    return prev + (own - prev) * smooth((w - (here.fromS - g.preIn[k]!)) / (g.preIn[k]! + g.postIn[k]!));
  }
  const kn = (k + 1) % NS;
  if (g.after[k] && w > here.toS - g.preIn[kn]!) {
    const next = st[kn]!.layout.widths[lane] ?? own;
    return own + (next - own) * smooth((w - (here.toS - g.preIn[kn]!)) / (g.preIn[kn]! + g.postIn[kn]!));
  }
  return own;
}

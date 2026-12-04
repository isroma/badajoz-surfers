/**
 * The borders of the runner's three lanes (issue #47, docs/design.md "Lane borders"): one system
 * along the whole lap, on every surface (asphalt, pavements, pedestrian streets, bridges, rings),
 * by day and at night.
 *
 * - Edge bands: a low, continuous kerb-like band along both outer edges of the runnable area,
 *   sun-yellow with ink chevrons pointing the way the runner goes (the guide colour, the language of
 *   the bend boards). BAND_H high, with a sloped inner face: it reads as a painted kerb, not as
 *   something to jump. Unlit (the text atlas material), so it reads the same at night.
 * - Lane separators: white dashes (the road's 4 m / 6 m rhythm) between two lanes that have no
 *   road paint between them (pavement, median and pedestrian lanes); road lanes keep their markings.
 *
 * Everything follows the engine's lane geometry (laneOffsetAt / laneWidthAt), so it bends with the
 * lanes across every stretch boundary. Geometry goes into the chunk's existing material buckets
 * (text atlas, paint): no new draw calls beyond those.
 *
 * The chevrons are geometry coloured by their vertices, not a texture (issue #47, "the borders keep
 * re-rendering"): a dense printed pattern strobed at running speed, and the atlas's mip levels mixed
 * the band with its neighbouring slots at a distance.
 */
import * as THREE from "three";
import { ART, PAL } from "../palette";
import type { Bag, TS } from "./bag";
import { decalMaterial, flatMaterial, paintMaterial, signMaterial, signSlot } from "./cmats";
import type { CityCtx } from "./context";
import { inRingFootprint } from "./roundabouts";
import { buildLaneCrossings, onCrossing } from "./crossings";
import { buildWorks, inWorks, prewarmWorks, WORKS_YELLOW } from "./works";
import { laneOffsetAt, laneWidthAt } from "../../game/lanes";

/** Band height (m) and how far it reaches into the lane (its sloped face) and out beyond its edge (its top). */
export const BAND_H = 0.2;
export const BAND_IN = 0.22;
export const BAND_OUT = 0.22;
/** The band's top starts this far outside the lane edge: on the edge itself, so the band shows over raised kerbs and deck beams. */
const BAND_SLOPE = 0;
/**
 * One chevron per TILE m of band. The pattern repeats along the run, so its period must be long
 * against how far the runner moves in one frame: with a period near twice the per-frame step the
 * chevrons strobe (they seem to stand still, run backwards, vanish and come back). The old band
 * printed three chevrons per 1.8 m (0.6 m), half a period per frame at 18 m/s; 3 m is over five
 * frames' travel at SPEED_MAX at 60 Hz.
 */
export const TILE = 3;
/** The chevron: how far its tip runs ahead of its feet (m, along s) and its stroke (m, along s). */
export const CHEV_RUN = 0.9;
export const CHEV_STROKE = 0.55;
/** The fold between the sloped face and the top, as a fraction of the band's width (the chevron's tip lies on it). */
const FOLD = 0.45;
/** Lane separators: dash / gap (m, aligned to the lap's s like the road's lines), half width, height. */
const DASH = ART === "actual" ? 4 : 10;
const PERIOD = 10;
const SEP_HALF = ART === "actual" ? 0.07 : 0.2;
const SEP_Y = ART === "actual" ? 0.095 : 0.02;
/** No band closer than this to a wall (it would show through the facade). */
const WALL_GAP = 0.05;

const WHITE = new THREE.Color(PAL.white);
// (the postcard draft: strips of grass along and between the lanes, no chevrons, no painted lines)
const GRASS_STRIP = new THREE.Color(0x7fae55);
export const BAND_YELLOW = ART === "actual" ? new THREE.Color(PAL.sun) : GRASS_STRIP;
export const BAND_INK = ART === "actual" ? new THREE.Color(PAL.ink) : GRASS_STRIP;
const UP = new THREE.Vector3(0, 1, 0);

/** A plain white slot of the text atlas: the band takes its colours from its vertices. */
export function bandDraw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
}

/**
 * The one uv every band vertex uses: the middle of the plain slot. With no change of uv across a
 * triangle the sampler stays on the top mip level, so the band never takes the colour of its
 * neighbours in the atlas at a distance.
 */
export function bandUv(): [number, number] {
  const [u0, v0, u1, v1] = signSlot("lane-band", bandDraw);
  return [(u0 + u1) / 2, (v0 + v1) / 2];
}

export function prewarmBorders(): void {
  bandUv();
  prewarmWorks();
}

/** The back edge (s) of the chevron of the tile starting at a, at fraction v across the band (0 the foot on the lane, 1 the outer edge). */
export function chevronAt(a: number, v: number): number {
  return a + (TILE - CHEV_RUN - CHEV_STROKE) / 2 + CHEV_RUN * (v <= FOLD ? v / FOLD : (1 - v) / (1 - FOLD));
}

/** The postcard draft's ground: no pattern from the paving shader on these faces (their uv says so). */
const PLAIN: [number, number] = [500, 0];
const SLAB_TONES = [0xe9dfcd, 0xe2d6c1, 0xefe6d6, 0xdccfb9, 0xe6dac6, 0xe0d0bc].map((h) => new THREE.Color(h));
const JOINT = new THREE.Color(0x8f7f66);
const KERB_TOP = new THREE.Color(0xdcc9a2);
const KERB_SIDE = new THREE.Color(0xc2ad84);
const hash1 = (n: number, k: number): number => {
  const x = Math.sin(n * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** Slab n of a lane begins here (m along the lap): 1.5 m apart, each joint moved a little. */
const slabStart = (n: number, lane: number): number => n * 1.5 + (hash1(n, lane) - 0.5) * 0.5;

/**
 * The postcard draft's lanes (`?look=postal`): each lane a row of real stone slabs, every one its
 * own quad a few centimetres proud of the street and its own tone, with dark joints between them,
 * laid along the lane so they turn with it; and a row of chunky kerb stones along both outer edges
 * in place of the chevron bands.
 */
function postalGround(ctx: CityCtx, bag: Bag, ts: TS, s0: number, s1: number, edge: (s: number, side: 1 | -1) => number, wallAt: (s: number, side: 1 | -1) => number): void {
  const tr = ctx.track;
  const lit = bag.acc(flatMaterial());
  const under = bag.acc(decalMaterial(6));
  // (slabs lie on their bed: drawn over it by a stronger polygon offset, at any distance)
  const top = bag.acc(decalMaterial(8));
  const quad = (acc: typeof lit, A: THREE.Vector3, B: THREE.Vector3, C: THREE.Vector3, D: THREE.Vector3, c: THREE.Color): void => {
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(D, A)).normalize();
    if (n.y < 0) n.negate();
    acc.quad(A, B, C, D, PLAIN, PLAIN, PLAIN, PLAIN, c, c, c, c, n);
  };
  const both = (A: THREE.Vector3, B: THREE.Vector3, C: THREE.Vector3, D: THREE.Vector3, c: THREE.Color): void => {
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(D, A)).normalize();
    lit.quad(A, B, C, D, PLAIN, PLAIN, PLAIN, PLAIN, c, c, c, c, n);
    lit.quad(D, C, B, A, PLAIN, PLAIN, PLAIN, PLAIN, c, c, c, c, n.clone().negate());
  };
  const GAP = 0.035, TOP = 0.02, STRIP = 0.2;
  for (let k = 0; k < 3; k++) {
    const lo = (s: number): number => laneOffsetAt(tr, k, s) - laneWidthAt(tr, k, s) / 2 + (k === 0 ? 0.04 : STRIP);
    const hi = (s: number): number => laneOffsetAt(tr, k, s) + laneWidthAt(tr, k, s) / 2 - (k === 2 ? 0.04 : STRIP);
    for (let n = Math.floor(s0 / 1.5) - 1; slabStart(n, k) < s1; n++) {
      const a = slabStart(n, k), b = slabStart(n + 1, k);
      const mid = (a + b) / 2;
      // a slab belongs to the chunk its middle is in; none on a zebra (crossings.ts paints there)
      if (mid < s0 || mid >= s1) continue;
      if (onCrossing(ctx, mid, (lo(mid) + hi(mid)) / 2)) continue;
      // the dark bed the joints show
      quad(under, ts.p(a, lo(a), 0.01), ts.p(a, hi(a), 0.01), ts.p(b, hi(b), 0.01), ts.p(b, lo(b), 0.01), JOINT);
      // one slab across the lane, or two side by side
      const cut = hash1(n, k + 9) < 0.45 ? 0.35 + hash1(n, k + 5) * 0.3 : -1;
      const spans: [number, number][] = cut < 0 ? [[0, 1]] : [[0, cut], [cut, 1]];
      spans.forEach(([u0, u1], j) => {
        const l = (s: number, u: number, d: number): number => lo(s) + (hi(s) - lo(s)) * u + d;
        const A = ts.p(a + GAP, l(a, u0, GAP), TOP), B = ts.p(a + GAP, l(a, u1, -GAP), TOP);
        const C = ts.p(b - GAP, l(b, u1, -GAP), TOP), D = ts.p(b - GAP, l(b, u0, GAP), TOP);
        const tone = SLAB_TONES[Math.floor(hash1(n * 3 + j, k + 2) * SLAB_TONES.length)]!;
        quad(top, A, B, C, D, tone);
      });
    }
  }
  // kerb stones: one every 2.3 m along both outer edges
  for (let n = Math.floor(s0 / 2.3); n * 2.3 < s1; n++) {
    const a = n * 2.3 + 0.12, b = a + 2.06;
    if ((a + b) / 2 < s0 || (a + b) / 2 >= s1) continue;
    if (tr.sectionAt((a + b) / 2).bridge) continue; // (a bridge has its own parapets)
    for (const side of [1, -1] as const) {
      const lat = (s: number, d: number): number => {
        const w = wallAt(s, side) - side * WALL_GAP;
        const x = edge(s, side) + side * d;
        return side > 0 ? Math.min(x, w) : Math.max(x, w);
      };
      if (Math.abs(lat(a, 0.5) - lat(a, 0.06)) < 0.2 || Math.abs(lat(b, 0.5) - lat(b, 0.06)) < 0.2) continue; // (no room before the wall)
      if (onCrossing(ctx, (a + b) / 2, edge((a + b) / 2, side) - side * 0.5)) continue;
      const H = 0.3;
      const p = (s: number, d: number, y: number): THREE.Vector3 => ts.p(s, lat(s, d), y);
      const i0 = p(a, 0.06, H), i1 = p(b, 0.06, H), o0 = p(a, 0.5, H), o1 = p(b, 0.5, H);
      const gi0 = p(a, 0.06, 0), gi1 = p(b, 0.06, 0), go0 = p(a, 0.5, 0), go1 = p(b, 0.5, 0);
      both(i0, o0, o1, i1, KERB_TOP);
      both(gi0, i0, i1, gi1, KERB_SIDE);
      both(go0, o0, o1, go1, KERB_SIDE);
      both(gi0, go0, o0, i0, KERB_SIDE);
      both(gi1, go1, o1, i1, KERB_SIDE);
    }
  }
}

export function buildBorders(ctx: CityCtx, bag: Bag, ts: TS, s0: number, s1: number): void {
  const tr = ctx.track;
  const L = tr.lapLength;
  const uv = bandUv();
  const band = bag.acc(signMaterial(true));
  // (the postcard draft's grass strips lie over the slabs' bed on every surface, decks included)
  const paint = bag.acc(ART === "actual" ? paintMaterial() : decalMaterial(7));
  const wallAt = (s: number, side: 1 | -1): number => {
    const i = Math.min(tr.walls.left.length - 1, Math.max(0, Math.floor(((s % L) + L) % L)));
    return side > 0 ? tr.walls.right[i]! : tr.walls.left[i]!;
  };
  /** Outer edge of the runnable area on a side at s (lane 0's left edge, lane 2's right edge). */
  const edge = (s: number, side: 1 | -1): number => {
    const k = side > 0 ? 2 : 0;
    return laneOffsetAt(tr, k, s) + (side * laneWidthAt(tr, k, s)) / 2;
  };
  if (ART !== "actual") postalGround(ctx, bag, ts, s0, s1, edge, wallAt);
  // --- edge bands: one tile per TILE m, aligned to the lap's s --------------------------------
  const first = Math.floor(s0 / TILE) * TILE;
  for (let a = first; ART === "actual" && a < s1 - 1e-6; a += TILE) {
    const b = a + TILE;
    for (const side of [1, -1] as const) {
      const e0 = edge(a, side);
      const e1 = edge(b, side);
      // the band's laterals at both ends: inner foot, top inner, top outer (kept off the walls)
      const cut = (e: number, s: number, d: number): number => {
        const w = wallAt(s, side) - side * WALL_GAP;
        const x = e + side * d;
        return side > 0 ? Math.min(x, w) : Math.max(x, w);
      };
      const foot = (e: number): number => e - side * BAND_IN;
      const F0 = ts.p(a, foot(e0), 0.01), F1 = ts.p(b, foot(e1), 0.01);
      const I0 = ts.p(a, cut(e0, a, BAND_SLOPE), BAND_H), I1 = ts.p(b, cut(e1, b, BAND_SLOPE), BAND_H);
      const O0 = ts.p(a, cut(e0, a, BAND_OUT), BAND_H), O1 = ts.p(b, cut(e1, b, BAND_OUT), BAND_H);
      const G0 = ts.p(a, cut(e0, a, BAND_OUT), 0), G1 = ts.p(b, cut(e1, b, BAND_OUT), 0);
      /** The band's surface at s (within the tile) and fraction v across it: foot → fold (sloped face), fold → outer (top). */
      const at = (s: number, v: number): THREE.Vector3 => {
        const t = (s - a) / TILE;
        const F = F0.clone().lerp(F1, t), I = I0.clone().lerp(I1, t), O = O0.clone().lerp(O1, t);
        return v <= FOLD ? F.lerp(I, v / FOLD) : I.lerp(O, (v - FOLD) / (1 - FOLD));
      };
      /** A piece of one face between v = va and vb whose edges along s run from (sa at va, sa2 at vb) to (sb at va, sb2 at vb). */
      const piece = (va: number, vb: number, sa: number, sa2: number, sb: number, sb2: number, col: THREE.Color): void => {
        const A = at(sa, va), B = at(sb, va), C = at(sb2, vb), D = at(sa2, vb);
        // seen from the lanes (the right band's faces look left, at the runner)
        if (side > 0) band.quad(B, A, D, C, uv, uv, uv, uv, col);
        else band.quad(A, B, C, D, uv, uv, uv, uv, col);
      };
      // each face in three pieces side by side (no paint over paint): yellow, the chevron's arm in ink, yellow
      for (const [va, vb] of [[0, FOLD], [FOLD, 1]] as const) {
        const c0 = chevronAt(a, va), c1 = chevronAt(a, vb);
        piece(va, vb, a, a, c0, c1, BAND_YELLOW);
        piece(va, vb, c0, c1, c0 + CHEV_STROKE, c1 + CHEV_STROKE, BAND_INK);
        piece(va, vb, c0 + CHEV_STROKE, c1 + CHEV_STROKE, b, b, BAND_YELLOW);
      }
      // the outer face down to the ground
      if (side > 0) band.quad(O1, O0, G0, G1, uv, uv, uv, uv, BAND_YELLOW);
      else band.quad(O0, O1, G1, G0, uv, uv, uv, uv, BAND_YELLOW);
    }
  }
  // --- separators between lanes without road paint between them ------------------------------
  for (let d = Math.floor(s0 / PERIOD) * PERIOD; d < s1; d += PERIOD) {
    const a0 = Math.max(s0, d);
    const a1 = Math.min(s1, d + DASH);
    if (a1 - a0 < 0.2) continue;
    for (const k of [0, 1]) {
      const kinds = tr.layoutAt((a0 + a1) / 2).kinds;
      if (ART === "actual" && kinds[k] === "road" && kinds[k + 1] === "road") continue; // the road's own lane lines
      const mid = (s: number): number => (laneOffsetAt(tr, k, s) + laneWidthAt(tr, k, s) / 2 + laneOffsetAt(tr, k + 1, s) - laneWidthAt(tr, k + 1, s) / 2) / 2;
      for (let q = a0; q < a1 - 1e-6; q += 1) {
        const q1 = Math.min(a1, q + 1);
        const A = ts.p(q, mid(q) - SEP_HALF, SEP_Y);
        const B = ts.p(q, mid(q) + SEP_HALF, SEP_Y);
        const C = ts.p(q1, mid(q1) + SEP_HALF, SEP_Y);
        const D = ts.p(q1, mid(q1) - SEP_HALF, SEP_Y);
        // (a ring paints its own lanes: roundabouts.ts)
        if (inRingFootprint(ctx, (A.x + C.x) / 2, (A.z + C.z) / 2, -2.5)) continue;
        // (nor through a zebra: crossings.ts)
        const qm = (q + q1) / 2, lm = mid(qm);
        if (onCrossing(ctx, qm, lm - 0.4) || onCrossing(ctx, qm, lm + 0.4)) continue;
        // (temporary yellow paint inside a works zone)
        const c = ART !== "actual" ? GRASS_STRIP : inWorks(ctx, qm) ? WORKS_YELLOW : WHITE;
        paint.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], c, c, c, c, UP);
      }
    }
  }
  // --- zebras where a pavement lane crosses a carriageway ---------------------------------------
  buildLaneCrossings(ctx, bag, ts, s0, s1);
  // --- works zones: barriers, cones, boards (works.ts) -------------------------------------------
  buildWorks(ctx, bag, ts, s0, s1);
}

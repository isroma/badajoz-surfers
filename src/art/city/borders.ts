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
import { PAL } from "../palette";
import type { Bag, TS } from "./bag";
import { paintMaterial, signMaterial, signSlot } from "./cmats";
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
const DASH = 4;
const PERIOD = 10;
const SEP_HALF = 0.07;
const SEP_Y = 0.095;
/** No band closer than this to a wall (it would show through the facade). */
const WALL_GAP = 0.05;
/** The band rises at most this far (m) with the surface it stands on. */
const BAND_LIFT = 0.5;

const WHITE = new THREE.Color(PAL.white);
export const BAND_YELLOW = new THREE.Color(PAL.sun);
export const BAND_INK = new THREE.Color(PAL.ink);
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

export function buildBorders(ctx: CityCtx, bag: Bag, ts: TS, s0: number, s1: number): void {
  const tr = ctx.track;
  const L = tr.lapLength;
  const uv = bandUv();
  const band = bag.acc(signMaterial(true));
  const paint = bag.acc(paintMaterial());
  const wallAt = (s: number, side: 1 | -1): number => {
    const i = Math.min(tr.walls.left.length - 1, Math.max(0, Math.floor(((s % L) + L) % L)));
    return side > 0 ? tr.walls.right[i]! : tr.walls.left[i]!;
  };
  /** Outer edge of the runnable area on a side at s (lane 0's left edge, lane 2's right edge). */
  const edge = (s: number, side: 1 | -1): number => {
    const k = side > 0 ? 2 : 0;
    return laneOffsetAt(tr, k, s) + (side * laneWidthAt(tr, k, s)) / 2;
  };
  /**
   * A point of the band, standing on what is drawn there: a junction's pavement lies a little above
   * the route's own level, and the band sank into it until only its top edge showed, coming and
   * going as the camera moved (playtest of 5 December 2026: "this bit is loading as i move").
   */
  const on = (s: number, lat: number, y: number): THREE.Vector3 => {
    const p = ts.p(s, lat, 0);
    const g = ctx.surfaceAt(p.x, p.z);
    if (Number.isFinite(g) && g > p.y) p.y = Math.min(g, p.y + BAND_LIFT);
    p.y += y;
    return p;
  };
  // --- edge bands: one tile per TILE m, aligned to the lap's s --------------------------------
  const first = Math.floor(s0 / TILE) * TILE;
  for (let a = first; a < s1 - 1e-6; a += TILE) {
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
      const F0 = on(a, foot(e0), 0.01), F1 = on(b, foot(e1), 0.01);
      const I0 = on(a, cut(e0, a, BAND_SLOPE), BAND_H), I1 = on(b, cut(e1, b, BAND_SLOPE), BAND_H);
      const O0 = on(a, cut(e0, a, BAND_OUT), BAND_H), O1 = on(b, cut(e1, b, BAND_OUT), BAND_H);
      const G0 = on(a, cut(e0, a, BAND_OUT), 0), G1 = on(b, cut(e1, b, BAND_OUT), 0);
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
      if (kinds[k] === "road" && kinds[k + 1] === "road") continue; // the road's own lane lines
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
        const c = inWorks(ctx, qm) ? WORKS_YELLOW : WHITE;
        paint.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], c, c, c, c, UP);
      }
    }
  }
  // --- zebras where a pavement lane crosses a carriageway ---------------------------------------
  buildLaneCrossings(ctx, bag, ts, s0, s1);
  // --- works zones: barriers, cones, boards (works.ts) -------------------------------------------
  buildWorks(ctx, bag, ts, s0, s1);
}

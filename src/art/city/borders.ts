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
 */
import * as THREE from "three";
import { PAL } from "../palette";
import type { Bag, TS } from "./bag";
import { paintMaterial, signMaterial, signSlot } from "./cmats";
import type { CityCtx } from "./context";
import { inRingFootprint } from "./roundabouts";
import { laneOffsetAt, laneWidthAt } from "../../game/lanes";

/** Band height (m) and how far it reaches into the lane (its sloped face) and out beyond its edge (its top). */
export const BAND_H = 0.2;
export const BAND_IN = 0.22;
export const BAND_OUT = 0.22;
/** The band's top starts this far outside the lane edge: on the edge itself, so the band shows over raised kerbs and deck beams. */
const BAND_SLOPE = 0;
/** One chevron tile along the band (m): three chevrons. */
const TILE = 1.8;
/** Lane separators: dash / gap (m, aligned to the lap's s like the road's lines), half width, height. */
const DASH = 4;
const PERIOD = 10;
const SEP_HALF = 0.07;
const SEP_Y = 0.095;
/** No band closer than this to a wall (it would show through the facade). */
const WALL_GAP = 0.05;

const WHITE = new THREE.Color(PAL.white);
const C1 = new THREE.Color(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** The band's tile: sun-yellow, three ink chevrons pointing +x (the runner's way along u). */
export function bandDraw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#ffc53d";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#1f2328";
  for (let k = 0; k < 3; k++) {
    const x0 = (k * w) / 3 + 26;
    ctx.beginPath();
    ctx.moveTo(x0, 6);
    ctx.lineTo(x0 + 70, h / 2);
    ctx.lineTo(x0, h - 6);
    ctx.lineTo(x0 + 46, h - 6);
    ctx.lineTo(x0 + 116, h / 2);
    ctx.lineTo(x0 + 46, 6);
    ctx.closePath();
    ctx.fill();
  }
}

export function prewarmBorders(): void {
  signSlot("lane-band", bandDraw);
}

export function buildBorders(ctx: CityCtx, bag: Bag, ts: TS, s0: number, s1: number): void {
  const tr = ctx.track;
  const L = tr.lapLength;
  const [u0, v0, u1, v1] = signSlot("lane-band", bandDraw);
  const vm = v0 + (v1 - v0) * 0.45; // the sloped face takes the lower part of the tile, the top the rest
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
      const ti0 = cut(e0, a, BAND_SLOPE);
      const ti1 = cut(e1, b, BAND_SLOPE);
      const to0 = cut(e0, a, BAND_OUT);
      const to1 = cut(e1, b, BAND_OUT);
      const F0 = ts.p(a, foot(e0), 0.01);
      const F1 = ts.p(b, foot(e1), 0.01);
      const I0 = ts.p(a, ti0, BAND_H);
      const I1 = ts.p(b, ti1, BAND_H);
      const O0 = ts.p(a, to0, BAND_H);
      const O1 = ts.p(b, to1, BAND_H);
      const G0 = ts.p(a, to0, 0);
      const G1 = ts.p(b, to1, 0);
      // u runs with s (the chevrons point the runner's way), v across: foot → top → outer
      if (side > 0) {
        // right edge: seen from the lanes (its sloped face looks left, at the runner)
        band.quad(F1, F0, I0, I1, [u1, v0], [u0, v0], [u0, vm], [u1, vm], C1);
        band.quad(I1, I0, O0, O1, [u1, vm], [u0, vm], [u0, v1], [u1, v1], C1);
        band.quad(O1, O0, G0, G1, [u1, v1], [u0, v1], [u0, v1], [u1, v1], C1);
      } else {
        band.quad(F0, F1, I1, I0, [u0, v0], [u1, v0], [u1, vm], [u0, vm], C1);
        band.quad(I0, I1, O1, O0, [u0, vm], [u1, vm], [u1, v1], [u0, v1], C1);
        band.quad(O0, O1, G1, G0, [u0, v1], [u1, v1], [u1, v1], [u0, v1], C1);
      }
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
        paint.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], WHITE, WHITE, WHITE, WHITE, UP);
      }
    }
  }
}

/**
 * Where a runner's pavement or pedestrian lane crosses a carriageway (issue #47): a zebra across
 * that carriageway under the lane, so the lane reads as a real pedestrian crossing that the cars
 * cross, never as paving cutting a road. One rule from the lane kinds and the drawn surface: under
 * a non-road lane, wherever the ground is carriageway (a ring junction's road, a side street's
 * mouth, the route's own carriageway as a lane blends across it), white bars 0.5 m deep every
 * 1 m along the lane, across its width. The lane's bands stay continuous over it (borders.ts);
 * no lane line runs through it.
 */
import * as THREE from "three";
import type { Bag, TS } from "./bag";
import { paintMaterial } from "./cmats";
import type { CityCtx } from "./context";
import { junctionRingAt, partitionOf, SURF } from "./junctions";
import { inMouth } from "./mouths";
import { drawnCarriageways } from "./road";
import { inWorks } from "./works";
import { laneOffsetAt, laneWidthAt } from "../../game/lanes";
import { PAL } from "../palette";

/** Bar depth along the lane and the pitch of the bars (m). */
export const BAR = 0.5;
export const PITCH = 1;
/** Bars stop this far inside each edge of the lane (the bands' feet lie on the edges). */
const INSET = 0.25;
/** Cell width across the lane when finding where the carriageway is. */
const CELL = 0.25;

/** The drawn ground at (s, lateral) is a carriageway, and how high it is (route-relative null: use the partition's). */
export function carriagewayUnder(ctx: CityCtx, s: number, l: number): { road: boolean; y: number | null } {
  const tr = ctx.track;
  const f = tr.frameAt(((s % tr.lapLength) + tr.lapLength) % tr.lapLength);
  const x = f.x + f.nx * l, z = f.z + f.nz * l;
  const ring = junctionRingAt(ctx, x, z);
  if (ring) {
    const p = partitionOf(ctx, ring);
    const k = p.label(x, z);
    if (k !== SURF.NONE) return { road: k === SURF.ROAD, y: p.height(x, z) };
  }
  if (inMouth(ctx, s, l)) return { road: true, y: null };
  const w = ((s % tr.lapLength) + tr.lapLength) % tr.lapLength;
  return { road: drawnCarriageways(tr, tr.stretches[tr.stretchIndexAt(w)]!, w).some((c) => l > c.from && l < c.to), y: null };
}

/** A crossing is at most this long along the lane (m): a lane on a carriageway for longer runs along
 *  it (a ring's carriageway shared by a squeezed pavement lane), where the bands carry the message. */
export const MAX_CROSSING = 18;

/** Lane k's centre is over a carriageway for a crossing's length at most around s. */
function crossingAt(ctx: CityCtx, s: number, k: number): boolean {
  const tr = ctx.track;
  const on = (q: number): boolean => carriagewayUnder(ctx, q, laneOffsetAt(tr, k, q)).road;
  if (!on(s) || inWorks(ctx, s)) return false; // (a works zone runs along its street: works.ts)
  if (inMouth(ctx, s, laneOffsetAt(tr, k, s))) return true; // (a street running across: a crossing by construction)
  let n = 1;
  for (let d = 1; d <= MAX_CROSSING && on(s - d); d++) n++;
  for (let d = 1; d <= MAX_CROSSING && on(s + d); d++) n++;
  return n <= MAX_CROSSING;
}

/** A non-road lane at (s, lateral) lies over a carriageway there, crossing it (a zebra is painted). */
export function onCrossing(ctx: CityCtx, s: number, l: number): boolean {
  const tr = ctx.track;
  const lay = tr.layoutAt(((s % tr.lapLength) + tr.lapLength) % tr.lapLength);
  const k = lay.offsets.findIndex((_, i) => Math.abs(l - laneOffsetAt(tr, i, s)) < laneWidthAt(tr, i, s) / 2);
  return k >= 0 && lay.kinds[k] !== "road" && carriagewayUnder(ctx, s, l).road && crossingAt(ctx, s, k);
}

/** Paint the zebras of [s0, s1) into the bag. */
export function buildLaneCrossings(ctx: CityCtx, bag: Bag, ts: TS, s0: number, s1: number): void {
  const tr = ctx.track;
  const acc = bag.acc(paintMaterial());
  const white = new THREE.Color(PAL.white);
  const up = new THREE.Vector3(0, 1, 0);
  const at = (s: number, l: number, y: number | null): THREE.Vector3 => {
    if (y === null) return ts.p(s, l, 0.012);
    const p = ts.p(s, l, 0);
    p.y = y + 0.012;
    return p;
  };
  for (let s = Math.ceil(s0 / PITCH) * PITCH; s < s1; s += PITCH) {
    const sm = s + BAR / 2;
    const lay = tr.layoutAt(((sm % tr.lapLength) + tr.lapLength) % tr.lapLength);
    // the non-road lanes side by side make one crossing (no gap between their bars)
    const groups: [number, number][] = [];
    lay.kinds.forEach((kind, k) => {
      if (kind === "road") return;
      // (a lane running along a carriageway gets no zebra)
      if (carriagewayUnder(ctx, sm, laneOffsetAt(tr, k, sm)).road && !crossingAt(ctx, sm, k)) return;
      const c = laneOffsetAt(tr, k, sm);
      const w = laneWidthAt(tr, k, sm) / 2;
      const last = groups[groups.length - 1];
      if (last && c - w < last[1] + 0.3) last[1] = Math.max(last[1], c + w);
      else groups.push([c - w, c + w]);
    });
    for (const [g0, g1] of groups) {
      const lo = g0 + INSET, hi = g1 - INSET;
      const n = Math.max(1, Math.round((hi - lo) / CELL));
      const cw = (hi - lo) / n;
      // runs of cells over carriageway, each painted as one bar piece
      let run: { a: number; y: number | null } | null = null;
      const flush = (b: number): void => {
        if (!run) return;
        const r = run;
        acc.quad(at(s, r.a, r.y), at(s, b, r.y), at(s + BAR, b, r.y), at(s + BAR, r.a, r.y), [0, 0], [0, 0], [0, 0], [0, 0], white, white, white, white, up);
        run = null;
      };
      for (let i = 0; i < n; i++) {
        const l0 = lo + i * cw;
        const u = carriagewayUnder(ctx, sm, l0 + cw / 2);
        if (u.road && !run) run = { a: l0, y: u.y };
        else if (!u.road) flush(l0);
      }
      flush(hi);
    }
  }
}

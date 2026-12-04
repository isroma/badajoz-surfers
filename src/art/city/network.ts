/**
 * The street network round the route (every OSM street within 150 m that is not the route).
 *
 * Near field (≤ NEAR m from the route): REAL streets like the route's own — road-coloured
 * carriageway, raised pavements with kerb faces out to the building line, a dashed centre line on
 * two-way streets, zebras at the mapped crossings; pedestrian streets paved, footways and garden
 * paths in pavement colour with kerb-coloured edges. Pavements stop where they would cross another
 * street (junctions stay open) and nothing is drawn on the route's own surface.
 * Far field: streets in a muted road tint, without casing (blocks read from above).
 * Z-order by polygon offset: plaza / pedestrian paving < road < markings. Permanent layer.
 */
import * as THREE from "three";
import type { CityStreet } from "../../city/data";
import { Acc } from "./acc";
import { decalMaterial, flatMaterial, paintMaterial } from "./cmats";
import { PAL } from "../palette";
import type { CityCtx } from "./context";
import { Grid, pointInFlat } from "./geo";
import type { GroundLayer } from "./ground";
import { newFrame } from "./track";
import { absorbedStreets } from "./mouths";
import { inWorks } from "./works";
import { laneOffsetAt, laneWidthAt } from "../../game/lanes";
import { ARM_LEN, clipOutsideJunctions, onAnyCarriageway, ringsOf } from "./roundabouts";
import { SURF, SURF_DY, junctionRadius, junctionRingAt, partitionOf } from "./junctions";

/** Streets within this distance of a junction's circle are drawn in full (they carry on its arms). */
const HANDOVER = 40;
/** A street leaves a junction's circle at the junction's height and eases to its own over this distance (m). */
export const JUNCTION_EASE = 15;

const UP = new THREE.Vector3(0, 1, 0);
export const NEAR = 50;
const KERB_H = 0.12;

/** Drop (m) from a route deck down to a street that passes beneath it: the deck's box girder
 *  reaches 2.6 m below its road (landmarks.ts), plus headroom. */
export const UNDER_DECK = 5.2;
/** A route deck counts as standing over the ground where it is more than this above it (m): a
 *  street there passes under it or beside it on its own ground, it never ramps up to it. */
const DECK_CLEAR = 2.5;

/**
 * The route's deck height when the route point nearest (x, z) is on one of its bridge spans, and
 * whether (x, z) lies under the deck (inside the route's drawn span + margin); null elsewhere.
 */
export function deckNear(ctx: CityCtx, x: number, z: number, margin = 1): { h: number; under: boolean } | null {
  const pr = ctx.track.project(x, z);
  // (the river bridges, clear of their abutments: a short deck is a culvert the streets meet at grade)
  if (Math.abs(pr.lateral) > 60 || !ctx.city.meta.bridges.some((b) => b.length > 100 && pr.s >= b.fromS + 5 && pr.s <= b.toS - 5)) return null;
  const sp = ctx.routeSpan(pr.s);
  return { h: ctx.track.frameAt(pr.s).h, under: pr.lateral > sp.lo - margin && pr.lateral < sp.hi + margin };
}

export function widthOf(st: CityStreet): { road: number; walk: number; ped: boolean; path: boolean } {
  if (["footway", "cycleway", "steps", "path"].includes(st.highway)) return { road: st.highway === "cycleway" ? 2.4 : 2.6, walk: 0, ped: true, path: true };
  if (["pedestrian", "living_street"].includes(st.highway)) return { road: st.width ?? 6, walk: 0, ped: true, path: false };
  const lanes = st.lanes ?? (st.oneway ? 1 : 2);
  const lw = st.highway === "trunk" || st.highway === "primary" ? 3.4 : st.highway === "service" ? 2.8 : 3.1;
  const road = st.width ?? Math.max(st.highway === "service" ? 3.5 : 5.5, lanes * lw + (st.oneway ? 1.5 : 0.6));
  return { road, walk: st.highway === "service" || st.highway === "trunk_link" ? 0.8 : 2.4, ped: false, path: false };
}

/** A split arm's median is drawn while its two carriageways are less than this apart (m) or still
 *  converging: the junction's closing fills every gap under 2 × KERB_RETURN (12 m) the same way
 *  inside its circle. (A literal: junctions.ts imports this module, KERB_RETURN is not yet defined
 *  when this one is evaluated first.) */
const MEDIAN_MAX = 12;
/** Narrowest gap (m) that gets a raised island (1.8 m of island: the junction rounds splitter tips at 0.9 m). */
const ISLAND_MIN = 2.4;
/** Shortest island (m) worth a kerb; a shorter stretch of median is road. */
const ISLAND_LEN = 4;
/** Road left between an island's kerb and each carriageway (m), as the junction's splitters keep. */
const SPLIT_CLEAR = 0.3;
/** Width of the granite kerb top along an island's edge (m), as the junction draws it. */
const KERB_TOP = 0.22;

/** Nearest point of a flat polyline to (x, z), its distance, and whether it is one of the line's two ends. */
function nearestOn(pts: readonly number[], x: number, z: number): { x: number; z: number; d: number; end: boolean } {
  let best = { x: 0, z: 0, d: Infinity, end: false };
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i]!, az = pts[i + 1]!, bx = pts[i + 2]!, bz = pts[i + 3]!;
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const qx = ax + dx * t, qz = az + dz * t;
    const d = Math.hypot(x - qx, z - qz);
    if (d < best.d) best = { x: qx, z: qz, d, end: (i === 0 && t <= 0) || (i + 4 >= pts.length && t >= 1) };
  }
  return best;
}

/** Densify a polyline to pieces of at most `step` m. */
function densify(pts: { x: number; z: number }[], step: number): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  const last = pts[pts.length - 1];
  if (last) out.push(last);
  return out;
}

interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
  id: number;
}

export function buildNetwork(ctx: CityCtx, ground: GroundLayer): THREE.Group {
  const g = new THREE.Group();
  g.name = "network";
  // accumulators per 500 m tile (frustum / distance culling)
  const tiles = new Map<string, { farRoad: Acc; farCasing: Acc; paving: Acc; road: Acc; raised: Acc; paint: Acc }>();
  const tileFor = (x: number, z: number): { farRoad: Acc; farCasing: Acc; paving: Acc; road: Acc; raised: Acc; paint: Acc } => {
    const k = `${Math.floor(x / 500)},${Math.floor(z / 500)}`;
    let t = tiles.get(k);
    if (!t) tiles.set(k, (t = { farRoad: new Acc(), farCasing: new Acc(), paving: new Acc(), road: new Acc(), raised: new Acc(), paint: new Acc() }));
    return t;
  };
  let farRoad = new Acc();
  let paving = new Acc();
  let road = new Acc();
  let raised = new Acc();
  let paint = new Acc();
  const useTile = (x: number, z: number): void => {
    const t = tileFor(x, z);
    ({ farRoad, paving, road, raised, paint } = t);
  };
  const tr = ctx.track;
  const f = newFrame();
  const fo = newFrame();

  // the roundabouts the route uses: each whole ring is ONE smooth annulus round the real centre and
  // radius (drawn below); the OSM ring ways off the route are not drawn as polylines (they gave
  // polygonal arcs clipped segment by segment into a saw-tooth where they met the route's ring)
  // the roundabouts are whole objects (roundabouts.ts): their ring ways are not drawn here, and their
  // arms' first ARM_LEN m beyond the outer kerb belong to them too
  const rings = ringsOf(ctx);
  const isRingWay = (st: CityStreet): boolean => {
    if (!st.roundabout) return false;
    for (const r of rings) {
      let all = true;
      for (let i = 0; i + 1 < st.pts.length && all; i += 2) if (Math.abs(Math.hypot(st.pts[i]! - r.rb.cx, st.pts[i + 1]! - r.rb.cz) - (r.rb.rInner + r.rb.rOuter) / 2) > (r.rb.rOuter - r.rb.rInner) / 2 + 4) all = false;
      if (all) return true;
    }
    return false;
  };
  const absorbed = absorbedStreets(ctx);
  let corridorOnly = false;
  const streets = ctx.city.streets.filter((st) => (!st.onRoute || absorbed.has(st.osmWay)) && !st.tunnel && !isRingWay(st));
  // index the near vehicle streets' centrelines (pavements must not cross another street)
  const segGrid = new Grid<Seg>(30);
  streets.forEach((st, id) => {
    const w = widthOf(st);
    if (w.ped) return;
    for (let i = 0; i + 3 < st.pts.length; i += 2) {
      const ax = st.pts[i]!, az = st.pts[i + 1]!, bx = st.pts[i + 2]!, bz = st.pts[i + 3]!;
      segGrid.add({ ax, az, bx, bz, half: w.road / 2, id }, Math.min(ax, bx) - 8, Math.min(az, bz) - 8, Math.max(ax, bx) + 8, Math.max(az, bz) + 8);
    }
  });
  const inOtherStreet = (x: number, z: number, id: number, margin: number): boolean => {
    for (const sg of segGrid.query(x, z, x, z)) {
      if (sg.id === id) continue;
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / l2));
      if (Math.hypot(x - sg.ax - dx * t, z - sg.az - dz * t) < sg.half + margin) return true;
    }
    return false;
  };
  /** Inside the route's full drawn span (ctx.routeSpan) + margin: the route's own surfaces win there
   *  (unless, given the height y, the street passes well below the route's deck). */
  const onRoute = (x: number, z: number, margin: number, y?: number): boolean => {
    const pr = tr.project(x, z);
    if (Math.abs(pr.lateral) > 40) return false;
    // (a street the lap follows into a footway runs on up to the runner's corridor: mouths.ts)
    const sp = corridorOnly && inWorks(ctx, pr.s) ? { lo: laneOffsetAt(tr, 0, pr.s) - laneWidthAt(tr, 0, pr.s) / 2 - 0.6, hi: laneOffsetAt(tr, 2, pr.s) + laneWidthAt(tr, 2, pr.s) / 2 + 0.6 } : ctx.routeSpan(pr.s);
    if (!(pr.lateral > sp.lo - margin && pr.lateral < sp.hi + margin)) return false;
    return y === undefined || y > tr.frameAt(pr.s, fo).h - UNDER_DECK + 0.5 || deckNear(ctx, x, z, margin) === null;
  };

  const band = (acc: Acc, a: THREE.Vector3, b: THREE.Vector3, na: THREE.Vector2, nb: THREE.Vector2, l0: number, l1: number, dy: number, col: THREE.Color): void => {
    const A0 = new THREE.Vector3(a.x + na.x * l0, a.y + dy, a.z + na.y * l0);
    const A1 = new THREE.Vector3(a.x + na.x * l1, a.y + dy, a.z + na.y * l1);
    const B1 = new THREE.Vector3(b.x + nb.x * l1, b.y + dy, b.z + nb.y * l1);
    const B0 = new THREE.Vector3(b.x + nb.x * l0, b.y + dy, b.z + nb.y * l0);
    // final guard: no piece whose triangles reach into the route's span
    const c1x = (A0.x + A1.x + B1.x) / 3, c1z = (A0.z + A1.z + B1.z) / 3;
    const c2x = (A0.x + B1.x + B0.x) / 3, c2z = (A0.z + B1.z + B0.z) / 3;
    const yTop = Math.max(A0.y, A1.y, B0.y, B1.y);
    if (onRoute(c1x, c1z, 0.3, yTop) || onRoute(c2x, c2z, 0.3, yTop) || onRoute((c1x + c2x) / 2, (c1z + c2z) / 2, 0.3, yTop)) return;
    // a junction owns its whole domain: stop exactly at its circle
    if ([A0, A1, B1, B0].some((q) => junctionRingAt(ctx, q.x, q.z, 0.05))) {
      // (in strips at most 1 m wide: the clip follows the circle by its tangent, which across a
      // whole carriageway left a crescent of terrain at each edge)
      const n = Math.max(1, Math.ceil(Math.abs(l1 - l0)));
      for (let c = 0; c < n; c++) {
        const poly = clipOutsideJunctions(ctx, [A0.clone().lerp(A1, c / n), A0.clone().lerp(A1, (c + 1) / n), B0.clone().lerp(B1, (c + 1) / n), B0.clone().lerp(B1, c / n)]);
        if (poly === null) {
          flatQuad(acc, A0.clone().lerp(A1, c / n), B0.clone().lerp(B1, c / n), B0.clone().lerp(B1, (c + 1) / n), A0.clone().lerp(A1, (c + 1) / n), col);
          continue;
        }
        for (let t = 1; t + 1 < poly.length; t++) {
          const P0 = poly[0]!, P1 = poly[t]!, P2 = poly[t + 1]!;
          const up = (P1.z - P0.z) * (P2.x - P0.x) - (P1.x - P0.x) * (P2.z - P0.z);
          if (up > 0) acc.tri(P0, P1, P2, [0, 0], [0, 0], [0, 0], col, UP);
          else acc.tri(P0, P2, P1, [0, 0], [0, 0], [0, 0], col, UP);
        }
      }
      return;
    }
    const cy = (A1.z - A0.z) * (B0.x - A0.x) - (A1.x - A0.x) * (B0.z - A0.z);
    if (cy < 0) acc.quad(A0, B0, B1, A1, [0, 0], [0, 0], [0, 0], [0, 0], col, col, col, col, UP);
    else acc.quad(A0, A1, B1, B0, [0, 0], [0, 0], [0, 0], [0, 0], col, col, col, col, UP);
  };
  /** Vertical kerb face along lateral l (between the road at dy0 and the pavement at dy1), both windings. */
  const kerbFace = (a: THREE.Vector3, b: THREE.Vector3, na: THREE.Vector2, nb: THREE.Vector2, l: number, col: THREE.Color): void => {
    const A0 = new THREE.Vector3(a.x + na.x * l, a.y, a.z + na.y * l);
    const B0 = new THREE.Vector3(b.x + nb.x * l, b.y, b.z + nb.y * l);
    const B1 = B0.clone().setY(b.y + KERB_H);
    const A1 = A0.clone().setY(a.y + KERB_H);
    const kx = (A0.x + B0.x) / 2;
    const kz = (A0.z + B0.z) / 2;
    if (onRoute(kx, kz, 0.3, Math.max(A1.y, B1.y))) return;
    // a junction owns its whole domain: the kerb stops exactly at its circle
    const ja = junctionRingAt(ctx, A0.x, A0.z), jb = junctionRingAt(ctx, B0.x, B0.z);
    if (ja && jb) return;
    const jr = ja ?? jb;
    if (jr) {
      const R = jr.rb.rOuter + ARM_LEN;
      const da = Math.hypot(A0.x - jr.rb.cx, A0.z - jr.rb.cz), db = Math.hypot(B0.x - jr.rb.cx, B0.z - jr.rb.cz);
      const t = Math.max(0, Math.min(1, (R - da) / (db - da || 1)));
      if (ja) { A0.lerp(B0, t); A1.lerp(B1, t); } else { B0.lerpVectors(A0, B0, t); B1.lerpVectors(A1, B1, t); }
    }
    // face the road centre (one winding)
    const n = new THREE.Vector3().subVectors(B0, A0).cross(new THREE.Vector3(0, 1, 0));
    const towards = new THREE.Vector3(a.x - A0.x, 0, a.z - A0.z);
    if (n.dot(towards) > 0) raised.quad(A0, B0, B1, A1, [0, 0], [0, 0], [0, 0], [0, 0], col);
    else raised.quad(B0, A0, A1, B1, [0, 0], [0, 0], [0, 0], [0, 0], col);
  };

  const cRoad = new THREE.Color(PAL.road);
  const cPave = new THREE.Color(PAL.pavement);
  const cKerb = new THREE.Color(PAL.kerb);
  const cWhite = new THREE.Color(PAL.marking);
  const cFar = new THREE.Color(PAL.road).lerp(new THREE.Color(PAL.land), 0.45);

  /** A street's height at (x, z), and whether it is drawn in full there (near field). */
  const streetAt = (st: CityStreet, x: number, z: number): { y: number; near: boolean } => {
    const pr = tr.project(x, z);
    tr.frameAt(pr.s, f);
    const lay = tr.layoutAt(pr.s);
    const d = Math.max(0, pr.lateral < 0 ? lay.left - pr.lateral : pr.lateral - lay.right);
    const ter = ground.heightAt(x, z) + 0.06;
    const k = Math.min(1, d / 25);
    // never under the terrain (it would poke through the street in a saw-tooth near the route)
    let y = Math.max((f.h - 0.005) * (1 - k) + ter * k, ter + 0.1);
    if (st.bridge) y = Math.max(y, f.h);
    else {
      // beside or under a route deck that stands over the ground the street keeps to its own ground
      // (easing it up to the deck drew a ramp out over the bank towards the bridge); under the deck
      // it passes below the girder (ground.ts lowers the terrain there to match)
      const dk = deckNear(ctx, x, z);
      if (dk?.under) y = Math.min(ter + 0.1, dk.h - UNDER_DECK);
      else if (dk && dk.h - ter > DECK_CLEAR) y = ter + 0.1;
    }
    // next to a roundabout's junction: a full street (it carries on the junction's arm) that
    // starts at the junction's own height at its circle and eases to its own over JUNCTION_EASE m
    // (the terrain is lowered under it there: ground.ts)
    const jr = junctionRingAt(ctx, x, z, HANDOVER);
    if (jr) {
      const t = Math.max(0, Math.min(1, (Math.hypot(x - jr.rb.cx, z - jr.rb.cz) - junctionRadius(jr.rb)) / JUNCTION_EASE));
      const yj = partitionOf(ctx, jr).height(x, z) - 0.04;
      y = yj * (1 - t * t * (3 - 2 * t)) + y * (t * t * (3 - 2 * t));
    }
    return { y, near: Math.abs(pr.lateral) < NEAR || jr !== null };
  };

  /** Another vehicle street (not a nor b) covers (x, z). */
  const crossedBy = (x: number, z: number, a: number, b: number): boolean => {
    for (const sg of segGrid.query(x, z, x, z)) {
      if (sg.id === a || sg.id === b) continue;
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / l2));
      if (Math.hypot(x - sg.ax - dx * t, z - sg.az - dz * t) < sg.half + 0.3) return true;
    }
    return false;
  };
  /** A flat quad facing up whatever the corners' order. */
  const flatQuad = (acc: Acc, A: THREE.Vector3, B: THREE.Vector3, C: THREE.Vector3, D: THREE.Vector3, col: THREE.Color): void => {
    const cy = (B.z - A.z) * (D.x - A.x) - (B.x - A.x) * (D.z - A.z);
    if (cy > 0) acc.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], col, col, col, col, UP);
    else acc.quad(A, D, C, B, [0, 0], [0, 0], [0, 0], [0, 0], col, col, col, col, UP);
  };
  const medianGrid = new Grid<number[]>(30);
  const inMedian = (x: number, z: number): boolean => {
    for (const q of medianGrid.query(x, z, x, z)) if (pointInFlat(x, z, q)) return true;
    return false;
  };
  buildSplitMedians();

  /**
   * The medians of the split arms beyond their junction (issue #44). A split arm's two one-way
   * streets run side by side past the junction's circle until they part, converge or end; the
   * junction only draws up to its circle, so the land between them showed as a bare wedge. The gap
   * between the two carriageways is drawn as the junction draws it inside: road where it is too
   * narrow for an island (the junction's closing makes such gaps road), and where it is wide enough
   * a raised, kerbed island SPLIT_CLEAR m clear of each carriageway (the junction's splitter goes on
   * flush across the circle) with rounded noses. No pavement is drawn inside a median.
   */
  function buildSplitMedians(): void {
    const cHard = new THREE.Color(PAL.pavement);
    for (const ring of rings) {
      const rb = ring.rb;
      const R = junctionRadius(rb);
      const part = partitionOf(ctx, ring);
      const dc = (p: { x: number; z: number }): number => Math.hypot(p.x - rb.cx, p.z - rb.cz);
      for (const arm of rb.arms) {
        if (!arm.splitter || arm.onRoute !== null || arm.osmWays.length < 2) continue;
        const idA = streets.findIndex((s) => s.osmWay === arm.osmWays[0]);
        const idB = streets.findIndex((s) => s.osmWay === arm.osmWays[1]);
        if (idA < 0 || idB < 0) continue;
        const stA = streets[idA]!, stB = streets[idB]!;
        const wA = widthOf(stA), wB = widthOf(stB);
        if (wA.ped || wB.ped) continue;
        const hA = wA.road / 2, hB = wB.road / 2;
        // street A from 8 m inside the junction's circle outwards (everything is clipped to the
        // circle; the rows start inside it so the gap is covered right up to it on both sides)
        const raw: { x: number; z: number }[] = [];
        for (let i = 0; i + 1 < stA.pts.length; i += 2) raw.push({ x: stA.pts[i]!, z: stA.pts[i + 1]! });
        const line = densify(raw, 1);
        if (dc(line[0]!) > dc(line[line.length - 1]!)) line.reverse();
        const k0 = line.findIndex((p) => dc(p) >= R - 8);
        if (k0 < 0 || dc(line[line.length - 1]!) < R + 1) continue;
        const along = line.slice(k0);
        // rows across the pair: A's centre (p), the direction to B (n), B's centre at distance D
        const rows: { px: number; pz: number; nx: number; nz: number; D: number; gap: number; yA: number; yB: number; s: number; out: boolean; open: boolean }[] = [];
        let s = 0;
        for (let i = 0; i < along.length; i++) {
          const p = along[i]!;
          if (i > 0) s += Math.hypot(p.x - along[i - 1]!.x, p.z - along[i - 1]!.z);
          const u = along[Math.max(0, i - 1)]!, v = along[Math.min(along.length - 1, i + 1)]!;
          const tl = Math.hypot(v.x - u.x, v.z - u.z) || 1;
          const q = nearestOn(stB.pts, p.x, p.z);
          if (q.d < 0.1) break;
          const nx = (q.x - p.x) / q.d, nz = (q.z - p.z) / q.d;
          const gap = q.d - hA - hB;
          const ml = hA + Math.max(0, gap) / 2;
          const mx = p.x + nx * ml, mz = p.z + nz * ml;
          const out = dc({ x: mx, z: mz }) >= R;
          // the pair goes on while B runs alongside A (not past one of its ends; inside the circle,
          // where the ways flare into the ring, the rows start where it does)
          if (q.end || Math.abs((nx * (v.x - u.x) + nz * (v.z - u.z)) / tl) > 0.7) {
            if (!out && rows.length === 0) continue;
            break;
          }
          // (two ways wider apart than that and parting are separate streets with a block between)
          const prev = rows[rows.length - 1];
          if (out && gap > MEDIAN_MAX && (!prev || gap >= prev.gap)) break;
          // beyond the circle it stops at the route, another junction or the far field; where
          // another street crosses the median it stays open (that street's road is drawn there)
          const jr = junctionRingAt(ctx, mx, mz);
          if (jr !== null && (jr.rb.id !== rb.id || dc(p) > R + 1)) break;
          if (out && onRoute(mx, mz, 0.3)) break;
          const ia = streetAt(stA, p.x, p.z);
          if (out && !ia.near) break;
          rows.push({ px: p.x, pz: p.z, nx, nz, D: q.d, gap, yA: ia.y, yB: streetAt(stB, q.x, q.z).y, s, out, open: out && crossedBy(mx, mz, idA, idB) });
        }
        const cin = rows.findIndex((r) => r.out);
        if (cin < 0 || rows.length - cin < 2) continue;
        // another carriageway running inside the gap (a service road beside a main one): the two
        // ways are not one street's pair with a median between them
        if (rows.filter((r) => r.open).length > (rows.length - cin) / 2) continue;
        useTile(stA.pts[0]!, stA.pts[1]!); // (street A's own tile: no extra meshes)
        type Row = (typeof rows)[number];
        /** The point at lateral l (m from A's centre towards B) on a row, dy over the streets' road. */
        const P = (r: Row, l: number, dy: number): THREE.Vector3 => {
          const t = Math.max(0, Math.min(1, (l - hA) / Math.max(0.01, r.D - hA - hB)));
          return new THREE.Vector3(r.px + r.nx * l, r.yA + (r.yB - r.yA) * t + 0.04 + dy, r.pz + r.nz * l);
        };
        /** A polygon clipped to the outside of the junctions, fanned, every triangle facing `want`. */
        const emit = (acc: Acc, poly: THREE.Vector3[], col: THREE.Color, want: THREE.Vector3): void => {
          const pl = clipOutsideJunctions(ctx, poly) ?? poly;
          for (let t = 1; t + 1 < pl.length; t++) {
            const A = pl[0]!, B = pl[t]!, C = pl[t + 1]!;
            const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
            if (n.lengthSq() < 1e-10) continue;
            // (ground faces shade as the streets' do, with a straight-up normal)
            const nrm = want === UP ? UP : undefined;
            if (n.dot(want) > 0) acc.tri(A, B, C, [0, 0], [0, 0], [0, 0], col, nrm);
            else acc.tri(A, C, B, [0, 0], [0, 0], [0, 0], col, nrm);
          }
        };
        /** A flat strip across rows i and i + 1 between laterals lo..hi of each (in columns ≤ 1.5 m
         *  wide next to the circle, where the clip follows it by its tangent; one column elsewhere). */
        const strip = (acc: Acc, i: number, lo: [number, number], hi: [number, number], dy: number, col: THREE.Color): void => {
          const r0 = rows[i]!, r1 = rows[i + 1]!;
          const n = i > cin + 2 ? 1 : Math.max(1, Math.ceil(Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 1.5));
          for (let c = 0; c < n; c++) {
            const l00 = lo[0] + ((hi[0] - lo[0]) * c) / n, l01 = lo[0] + ((hi[0] - lo[0]) * (c + 1)) / n;
            const l10 = lo[1] + ((hi[1] - lo[1]) * c) / n, l11 = lo[1] + ((hi[1] - lo[1]) * (c + 1)) / n;
            emit(acc, [P(r0, l00, dy), P(r0, l01, dy), P(r1, l11, dy), P(r1, l10, dy)], col, UP);
          }
        };
        // no pavement inside the pair (between the two centrelines; from 8 m inside the circle, where
        // the middle of a pavement piece the circle clips can lie: pieces are up to 8 m long)
        for (let i = 0; i + 1 < rows.length; i++) {
          const r0 = rows[i]!, r1 = rows[i + 1]!;
          const q = [r0.px, r0.pz, r1.px, r1.pz, r1.px + r1.nx * r1.D, r1.pz + r1.nz * r1.D, r0.px + r0.nx * r0.D, r0.pz + r0.nz * r0.D];
          medianGrid.add(q, Math.min(q[0]!, q[2]!, q[4]!, q[6]!), Math.min(q[1]!, q[3]!, q[5]!, q[7]!), Math.max(q[0]!, q[2]!, q[4]!, q[6]!), Math.max(q[1]!, q[3]!, q[5]!, q[7]!));
        }
        // road over the whole gap (overlapping each carriageway by 0.4 m: the streets' 8 m pieces
        // are chords, their edges stray from the true offset where the ways curve into the ring)
        for (let i = Math.max(0, cin - 1); i + 1 < rows.length; i++) {
          const r0 = rows[i]!, r1 = rows[i + 1]!;
          if (r0.gap <= 0 && r1.gap <= 0) continue;
          strip(road, i, [hA - 0.4, hA - 0.4], [hA + Math.max(0, r0.gap) + 0.4, hA + Math.max(0, r1.gap) + 0.4], 0, cRoad);
        }
        // the island: flush with the junction's splitter where that reaches the circle, else from a
        // rounded nose at the circle; wherever the gap is wide enough, over at least ISLAND_LEN m
        const rc = rows[cin]!;
        const mlc = hA + rc.gap / 2;
        const xc = rc.px + rc.nx * mlc, zc = rc.pz + rc.nz * mlc;
        const dcc = dc({ x: xc, z: zc }) || 1;
        const flush = part.label(rb.cx + ((xc - rb.cx) * (R - 0.3)) / dcc, rb.cz + ((zc - rb.cz) * (R - 0.3)) / dcc) === SURF.HARD;
        const nose = (t: number, r: number): number => (t >= r ? Infinity : t <= 0 ? 0 : Math.sqrt(r * r - (r - t) * (r - t)));
        const top = SURF_DY[SURF.HARD]!; // (over the streets' road, as the junction's splitter)
        for (let i = flush ? 0 : cin; i < rows.length; ) {
          if (rows[i]!.gap < ISLAND_MIN || rows[i]!.open) { i++; continue; }
          let j = i;
          while (j + 1 < rows.length && rows[j + 1]!.gap >= ISLAND_MIN && !rows[j + 1]!.open) j++;
          const i0 = i, i1 = j;
          i = j + 1;
          const fromCircle = flush && i0 === 0;
          if (rows[i1]!.s - Math.max(rows[i0]!.s, rc.s) < (fromCircle ? 1 : ISLAND_LEN)) continue;
          const rS = rows[i0]!.gap / 2 - SPLIT_CLEAR, rE = rows[i1]!.gap / 2 - SPLIT_CLEAR;
          const hw = (k: number): number => {
            const r = rows[k]!;
            return Math.max(0, Math.min(r.gap / 2 - SPLIT_CLEAR, fromCircle ? Infinity : nose(r.s - rows[i0]!.s, rS), nose(rows[i1]!.s - r.s, rE)));
          };
          for (let k = i0; k < i1; k++) {
            const ra = rows[k]!, rb2 = rows[k + 1]!;
            const ca = hA + ra.gap / 2, cb = hA + rb2.gap / 2;
            const wa = hw(k), wb = hw(k + 1);
            if (wa <= 0 && wb <= 0) continue;
            strip(raised, k, [ca - wa, cb - wb], [ca + wa, cb + wb], top, cHard);
            // kerb faces along both edges (facing the carriageways), granite kerb tops
            for (const side of [-1, 1] as const) {
              const A0 = P(ra, ca + side * wa, 0), B0 = P(rb2, cb + side * wb, 0);
              emit(raised, [A0, B0, P(rb2, cb + side * wb, top), P(ra, ca + side * wa, top)], cKerb, new THREE.Vector3(ra.nx * side, 0, ra.nz * side));
              const ka = Math.min(KERB_TOP, wa), kb = Math.min(KERB_TOP, wb);
              const e0: [number, number] = side < 0 ? [ca - wa, cb - wb] : [ca + wa - ka, cb + wb - kb];
              const e1: [number, number] = side < 0 ? [ca - wa + ka, cb - wb + kb] : [ca + wa, cb + wb];
              strip(paint, k, e0, e1, top + 0.008, cKerb);
            }
          }
        }
      }
    }
  }

  streets.forEach((st, id) => {
    corridorOnly = absorbed.has(st.osmWay);
    const raw: { x: number; z: number }[] = [];
    for (let i = 0; i + 1 < st.pts.length; i += 2) raw.push({ x: st.pts[i]!, z: st.pts[i + 1]! });
    if (raw.length < 2) return;
    useTile(raw[0]!.x, raw[0]!.z);
    const w = widthOf(st);
    // 8 m pieces, and 2 m pieces only where the street comes within 30 m of the route, so a side
    // street stops cleanly at the route's span without densifying whole streets
    const coarse = densify(raw, 8);
    const latAt = coarse.map((p) => Math.abs(tr.project(p.x, p.z).lateral));
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i + 1 < coarse.length; i++) {
      const a = coarse[i]!;
      const b = coarse[i + 1]!;
      const n = Math.min(latAt[i]!, latAt[i + 1]!) < 20 ? Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2)) : 1;
      for (let k = 0; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    }
    if (coarse.length) pts.push(coarse[coarse.length - 1]!);
    const info = pts.map((p) => streetAt(st, p.x, p.z));
    let along = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[i + 1]!;
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 0.05) continue;
      const nrm = (k: number): THREE.Vector2 => {
        const u = pts[Math.max(0, k - 1)]!;
        const v = pts[Math.min(pts.length - 1, k + 1)]!;
        const l = Math.hypot(v.x - u.x, v.z - u.z) || 1;
        return new THREE.Vector2(-(v.z - u.z) / l, (v.x - u.x) / l);
      };
      const na = nrm(i);
      const nb = nrm(i + 1);
      const A = new THREE.Vector3(p.x, info[i]!.y, p.z);
      const B = new THREE.Vector3(q.x, info[i + 1]!.y, q.z);
      const mx = (p.x + q.x) / 2;
      const mz = (p.z + q.z) / 2;
      const near = info[i]!.near || info[i + 1]!.near;
      const yHi = Math.max(A.y, B.y) + KERB_H + 0.04;
      // the whole piece (its carriageway and pavements) must lie outside the route's span
      const reach = w.road / 2 + w.walk;
      const cornerIn = (c: { x: number; z: number }, n: THREE.Vector2): boolean => onRoute(c.x + n.x * reach, c.z + n.y * reach, 0.3, yHi) || onRoute(c.x - n.x * reach, c.z - n.y * reach, 0.3, yHi);
      const nm = new THREE.Vector2(na.x + nb.x, na.y + nb.y).normalize();
      const across = (f: number): boolean => onRoute(mx + nm.x * reach * f, mz + nm.y * reach * f, 0.3, yHi);
      if (onRoute(mx, mz, 0.3, yHi) || cornerIn(p, na) || cornerIn(q, nb) || [-1, -0.5, 0.5, 1].some(across)) {
        along += len;
        continue;
      }
      const h = w.road / 2;
      if (!near) {
        // far field: a muted road tint (lighter than the route's road, darker than the land), no
        // casing, so the city reads as blocks from above rather than as white map strips
        if (w.ped) band(paving, A, B, na, nb, -h, h, 0.02, cPave);
        else band(farRoad, A, B, na, nb, -h - w.walk * 0.5, h + w.walk * 0.5, 0.05, cFar);
        along += len;
        continue;
      }
      if (w.ped) {
        // pedestrian street / footway / garden path: paved with kerb-coloured edges
        band(paving, A, B, na, nb, -h, h, 0.03, cPave);
        band(paint, A, B, na, nb, -h, -h + 0.18, 0.035, cKerb);
        band(paint, A, B, na, nb, h - 0.18, h, 0.035, cKerb);
        along += len;
        continue;
      }
      // a real street: carriageway, centre line, kerbs and raised pavements out to the building line
      band(road, A, B, na, nb, -h, h, 0.04, cRoad);
      const twoWay = !st.oneway && !st.roundabout && w.road > 5.5;
      if (twoWay && along % 9 < 4) band(paint, A, B, na, nb, -0.06, 0.06, 0.045, cWhite);
      for (const side of [1, -1] as const) {
        const ex = mx + (na.x + nb.x) * 0.5 * side * (h + w.walk / 2);
        const ez = mz + (na.y + nb.y) * 0.5 * side * (h + w.walk / 2);
        // junctions stay open: no pavement across another street, nor on the route's surface, nor
        // between the two ways of a split arm (their median is drawn below)
        if (inOtherStreet(ex, ez, id, 0.3) || onRoute(ex, ez, 0.3, yHi) || inMedian(ex, ez)) continue;
        const l0 = side > 0 ? h : -h - w.walk;
        const l1 = side > 0 ? h + w.walk : -h;
        band(raised, A, B, na, nb, l0, l1, KERB_H + 0.04, cPave);
        kerbFace(A.clone().setY(A.y + 0.04), B.clone().setY(B.y + 0.04), na, nb, side * h, cKerb);
      }
      along += len;
    }
  });

  // zebra crossings mapped on the near side streets
  for (const fu of ctx.city.furniture) {
    if (fu.type !== "crossing" || Math.abs(fu.lateral) > NEAR || onRoute(fu.x, fu.z, 1)) continue;
    useTile(fu.x, fu.z);
    let best: { st: CityStreet; ax: number; az: number; bx: number; bz: number; d: number } | null = null;
    for (const sg of segGrid.query(fu.x, fu.z, fu.x, fu.z)) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((fu.x - sg.ax) * dx + (fu.z - sg.az) * dz) / l2));
      const d = Math.hypot(fu.x - sg.ax - dx * t, fu.z - sg.az - dz * t);
      if (d < 2 && (!best || d < best.d)) best = { st: streets[sg.id]!, ax: sg.ax, az: sg.az, bx: sg.bx, bz: sg.bz, d };
    }
    if (!best) continue;
    const ux = best.bx - best.ax, uz = best.bz - best.az;
    const ul = Math.hypot(ux, uz) || 1;
    const tx = ux / ul, tz = uz / ul;
    const half = widthOf(best.st).road / 2;
    const y = ground.heightAt(fu.x, fu.z);
    const pr = tr.project(fu.x, fu.z);
    tr.frameAt(pr.s, f);
    const yy = Math.abs(pr.lateral) < 25 ? f.h : y;
    for (let l = -half + 0.4; l < half - 0.3; l += 1.0) {
      const cx = fu.x - tz * l, cz = fu.z + tx * l;
      // stripes only on this street's drawn carriageway: never on the route's paving or a plaza
      if (onRoute(cx, cz, 0.3) || ctx.city.squares.some((q) => pointInFlat(cx, cz, q.ring))) continue;
      const A = new THREE.Vector3(cx - tx * 2, yy + 0.05, cz - tz * 2);
      const B = new THREE.Vector3(cx + tx * 2, yy + 0.05, cz + tz * 2);
      const n = new THREE.Vector2(-tz, tx);
      band(paint, A, B, n, n, 0, 0.5, 0, cWhite);
    }
  }

  for (const t of tiles.values()) {
    // casing and far streets go in one decal mesh (casing first, then streets over it at +offset)
    t.farCasing.append(t.paving);
    t.road.append(t.farRoad);
    for (const [acc, mat, name] of [
      [t.farCasing, decalMaterial(1), "net-casing"],
      [t.road, decalMaterial(2), "net-road"],
      [t.raised, flatMaterial(), "net-pavements"],
      [t.paint, paintMaterial(), "net-paint"],
    ] as const) {
      const m = acc.mesh(mat, name);
      if (m) g.add(m);
    }
  }
  // plazas from the squares polygons
  const sq = new Acc();
  for (const a of ctx.city.squares) {
    const sqKind = a.kind;
    const contour: THREE.Vector2[] = [];
    for (let i = 0; i + 1 < a.ring.length; i += 2) contour.push(new THREE.Vector2(a.ring[i]!, a.ring[i + 1]!));
    let tris: number[][];
    try {
      tris = THREE.ShapeUtils.triangulateShape(contour, []);
    } catch {
      continue;
    }
    const yOf = (p: THREE.Vector2): number => {
      const pr = tr.project(p.x, p.y);
      tr.frameAt(pr.s, f);
      return Math.abs(pr.lateral) < 12 ? f.h + 0.01 : Math.max(f.h + 0.01, ground.heightAt(p.x, p.y) + 0.25);
    };
    // a plaza triangle spanning the route used to lie over its carriageway (its far corners are
    // higher than the road): near the route, split the triangles down to ~4 m and drop the pieces on
    // the route's own surface, each vertex at its own height
    const latAbs = (x: number, z: number): number => Math.abs(tr.project(x, z).lateral);
    const emit = (a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2, depth: number): void => {
      const big = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
      const mx = (a.x + b.x + c.x) / 3;
      const mz = (a.y + b.y + c.y) / 3;
      if (big > 4 && depth < 7 && Math.min(latAbs(a.x, a.y), latAbs(b.x, b.y), latAbs(c.x, c.y), latAbs(mx, mz)) < big + 12) {
        const ab = a.clone().add(b).multiplyScalar(0.5);
        const bc = b.clone().add(c).multiplyScalar(0.5);
        const ca = c.clone().add(a).multiplyScalar(0.5);
        emit(a, ab, ca, depth + 1);
        emit(ab, b, bc, depth + 1);
        emit(ca, bc, c, depth + 1);
        emit(ab, bc, ca, depth + 1);
        return;
      }
      if (onRoute(mx, mz, 0.2)) return;
      // (a gate's plaza keeps off the carriageways round it, leaving them their pavements)
      if (sqKind === "gate-plaza" && (onAnyCarriageway(ctx, mx, mz, 2.4) || [a, b, c].some((q) => junctionRingAt(ctx, q.x, q.y) !== null))) return;
      const p0 = new THREE.Vector3(a.x, yOf(a), a.y);
      let p1 = new THREE.Vector3(b.x, yOf(b), b.y);
      let p2 = new THREE.Vector3(c.x, yOf(c), c.y);
      const cy = (p1.z - p0.z) * (p2.x - p0.x) - (p1.x - p0.x) * (p2.z - p0.z);
      if (cy < 0) [p1, p2] = [p2, p1];
      sq.tri(p0, p1, p2, [0, 0], [0, 0], [0, 0], cPave, UP);
    };
    for (const t of tris) emit(contour[t[0]!]!, contour[t[1]!]!, contour[t[2]!]!, 0);
  }
  const sm = sq.mesh(decalMaterial(1), "plazas");
  if (sm) g.add(sm);
  return g;
}

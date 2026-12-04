/**
 * Roundabouts, each built as ONE coherent object. The ground of the whole junction (circulating
 * carriageway, island, arms, kerb returns, splitter islands, median noses, pavements) is the planar
 * partition of junctions.ts: every face drawn once, kerbs wherever two faces of different height
 * meet. On top of it this module paints the ring (lane lines and arrows following the engine's
 * lanes, give-way lines, zebras) and adds the island's contents, its signs facing every entry,
 * hedges on the medians up to their noses and barrier rows a few metres into the arms the route
 * does not take. Inside a junction's domain the route (road.ts) and the street network draw no
 * ground (see `junctionRingAt`).
 */
import * as THREE from "three";
import type { CityRoundabout, CityRoundaboutArm } from "../../city/data";
import { PAL } from "../palette";
import type { Bag } from "./bag";
import { SURFACE_COLOUR, flatMaterial, paintMaterial, signMaterial, signSlot } from "./cmats";
import type { CityCtx } from "./context";
import { chevronDraw } from "./guides";
import { reportArrow } from "./arrows";
import { newFrame } from "./track";
import { widthOf } from "./network";
import { inMouth } from "./mouths";
import { laneOffsetAt, laneWidthAt } from "../../game/lanes";
import { KERB_RETURN, SURF, SURF_DY, atRadius, isRaised, junctionRadius, junctionRingAt, partitionOf, ringsOf, type Ring } from "./junctions";

export { ARM_LEN, ringHeight, ringsOf, type Ring } from "./junctions";

const UP = new THREE.Vector3(0, 1, 0);
const KERB = 0.14;
const LAWN = new THREE.Color(0xcde5ae);

/** Footprint radius of a ring (carriageway, island and outer pavement): the ring paints its own lanes inside. */
export const footR = (rb: { rOuter: number }): number => rb.rOuter + 2.5;

/**
 * Clip a convex polygon (xz, with heights) to the OUTSIDE of the circles radius(rb) it touches (the
 * circle is replaced by its tangent at the point nearest the polygon: pieces are ≤ ~2 m, so the
 * error is millimetres). Returns null when nothing is near, [] when it is all inside.
 */
function clipOutside(ctx: CityCtx, pts: THREE.Vector3[], radius: (rb: CityRoundabout) => number): THREE.Vector3[] | null {
  let cx = 0;
  let cz = 0;
  for (const q of pts) {
    cx += q.x;
    cz += q.z;
  }
  cx /= pts.length;
  cz /= pts.length;
  let out: THREE.Vector3[] | null = null;
  for (const r of ringsOf(ctx)) {
    const R = radius(r.rb);
    const d = Math.hypot(cx - r.rb.cx, cz - r.rb.cz);
    if (d > R + 6) continue;
    const ux = (cx - r.rb.cx) / (d || 1);
    const uz = (cz - r.rb.cz) / (d || 1);
    const f = (q: THREE.Vector3): number => (q.x - r.rb.cx) * ux + (q.z - r.rb.cz) * uz - R;
    const src = out ?? pts;
    const res: THREE.Vector3[] = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i]!;
      const b = src[(i + 1) % src.length]!;
      const fa = f(a);
      const fb = f(b);
      if (fa >= 0) res.push(a);
      if ((fa >= 0) !== (fb >= 0)) res.push(a.clone().lerp(b, fa / (fa - fb)));
    }
    out = res;
    if (out.length < 3) return [];
  }
  return out;
}

/** Clip a convex polygon to the outside of the ring footprints. */
export const clipOutsideRings = (ctx: CityCtx, pts: THREE.Vector3[]): THREE.Vector3[] | null => clipOutside(ctx, pts, footR);
/** Clip a convex polygon to the outside of the junction domains (where the junction owns the ground). */
export const clipOutsideJunctions = (ctx: CityCtx, pts: THREE.Vector3[]): THREE.Vector3[] | null => clipOutside(ctx, pts, junctionRadius);

const streetGridCache = new WeakMap<CityCtx, Map<string, { ax: number; az: number; bx: number; bz: number; h: number }[]>>();

/**
 * On any drawn carriageway: inside a junction its road surface (the partition), else the route's
 * own (both directions) or a side street's (as the network draws them, outside the route's span).
 * No prop may stand there.
 */
export function onAnyCarriageway(ctx: CityCtx, x: number, z: number, margin = 0.2): boolean {
  const jr = junctionRingAt(ctx, x, z, margin);
  if (jr) {
    const part = partitionOf(ctx, jr);
    const probes: [number, number][] = [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]];
    if (probes.some(([dx, dz]) => part.label(x + dx, z + dz) === SURF.ROAD)) return true;
    if (Math.hypot(x - jr.rb.cx, z - jr.rb.cz) < junctionRadius(jr.rb) - margin) return false;
  }
  const pr = ctx.track.project(x, z);
  const lay = ctx.track.layoutAt(pr.s);
  if (Math.abs(pr.lateral) < 40 && lay.carriageways.some((c) => pr.lateral > c.from - margin && pr.lateral < c.to + margin)) return true;
  let grid = streetGridCache.get(ctx);
  if (!grid) {
    grid = new Map();
    for (const st of ctx.city.streets) {
      if (st.onRoute || st.tunnel || st.roundabout) continue;
      const w = widthOf(st);
      if (w.ped) continue;
      for (let i = 0; i + 3 < st.pts.length; i += 2) {
        const g = { ax: st.pts[i]!, az: st.pts[i + 1]!, bx: st.pts[i + 2]!, bz: st.pts[i + 3]!, h: w.road / 2 };
        for (let gx = Math.floor(Math.min(g.ax, g.bx) / 20); gx <= Math.floor(Math.max(g.ax, g.bx) / 20); gx++)
          for (let gz = Math.floor(Math.min(g.az, g.bz) / 20); gz <= Math.floor(Math.max(g.az, g.bz) / 20); gz++) {
            const k = `${gx},${gz}`;
            let a = grid.get(k);
            if (!a) grid.set(k, (a = []));
            a.push(g);
          }
      }
    }
    streetGridCache.set(ctx, grid);
  }
  const sp = ctx.routeSpan(pr.s);
  // a side street's mouth across the route's pavement is carriageway (mouths.ts)
  if (Math.abs(pr.lateral) < 40 && pr.lateral > sp.lo - 0.5 && pr.lateral < sp.hi + 0.5 && inMouth(ctx, pr.s, pr.lateral)) return true;
  if (Math.abs(pr.lateral) < 40 && pr.lateral > sp.lo - 0.5 && pr.lateral < sp.hi + 0.5) return false; // the route's own ground
  return (grid.get(`${Math.floor(x / 20)},${Math.floor(z / 20)}`) ?? []).some((g) => {
    const dx = g.bx - g.ax, dz = g.bz - g.az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - g.ax) * dx + (z - g.az) * dz) / l2));
    return Math.hypot(x - g.ax - dx * t, z - g.az - dz * t) < g.h + margin;
  });
}

/** Inside a ring's footprint (carriageway, island and outer pavement + margin): the ring paints there. */
export function inRingFootprint(ctx: CityCtx, x: number, z: number, margin = 0): Ring | null {
  for (const r of ringsOf(ctx)) if (Math.hypot(x - r.rb.cx, z - r.rb.cz) < r.rb.rOuter + 2.5 + margin) return r;
  return null;
}

/** Colour of each surface of the partition (palette colours only). */
const surfColour = (k: number): THREE.Color =>
  k === SURF.ROAD ? new THREE.Color(SURFACE_COLOUR.asphalt)
    : k === SURF.RUN ? new THREE.Color(PAL.runnable)
      : k === SURF.PED ? new THREE.Color(SURFACE_COLOUR.slabs)
        : k === SURF.GREEN ? new THREE.Color(SURFACE_COLOUR.grass)
          : k === SURF.ISLAND ? LAWN
            : new THREE.Color(SURFACE_COLOUR.hydraulic);

/** Build one ring's junction into the bag: the partition's ground, kerbs, paint and props. */
export function buildRoundabout(ctx: CityCtx, bag: Bag, ring: Ring): void {
  const { rb, y, dir } = ring;
  const part = partitionOf(ctx, ring);
  const flat = bag.acc(flatMaterial());
  const paint = bag.acc(paintMaterial());
  const p = bag.props;
  const m = flatMaterial();
  const kerbC = new THREE.Color(PAL.kerb);
  const white = new THREE.Color(PAL.white);
  const yAt = (x: number, z: number): number => part.height(x, z);
  const P = (a: number, r: number, dy: number): THREE.Vector3 => {
    const x = rb.cx + Math.cos(a) * r;
    const z = rb.cz + Math.sin(a) * r;
    return new THREE.Vector3(x, yAt(x, z) + dy, z);
  };
  const up = (acc: typeof flat, A: THREE.Vector3, B: THREE.Vector3, C: THREE.Vector3, D: THREE.Vector3, col: THREE.Color): void => {
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(D, A));
    if (n.y > 0) acc.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], col, col, col, col, UP);
    else acc.quad(A, D, C, B, [0, 0], [0, 0], [0, 0], [0, 0], col, col, col, col, UP);
  };
  const sector = (acc: typeof flat, a0: number, a1: number, r0: number, r1: number, dy: number, col: THREE.Color): void => up(acc, P(a0, r0, dy), P(a0, r1, dy), P(a1, r1, dy), P(a1, r0, dy), col);
  const tri = (acc: typeof flat, A: THREE.Vector3, B: THREE.Vector3, C: THREE.Vector3, col: THREE.Color): void => {
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
    if (n.y > 0) acc.tri(A, B, C, [0, 0], [0, 0], [0, 0], col, UP);
    else acc.tri(A, C, B, [0, 0], [0, 0], [0, 0], col, UP);
  };
  const V = (x: number, z: number, dy: number): THREE.Vector3 => new THREE.Vector3(x, yAt(x, z) + dy, z);

  // --- 0. the ground: every face of the partition once, kerbs on the boundaries ---------------
  for (let lab = 1; lab < part.tris.length; lab++) {
    const t = part.tris[lab]!;
    const col = surfColour(lab);
    const dy = SURF_DY[lab]!;
    for (let i = 0; i + 5 < t.length; i += 6) {
      // (stored counter-clockwise seen from above)
      flat.tri(V(t[i]!, t[i + 1]!, dy), V(t[i + 2]!, t[i + 3]!, dy), V(t[i + 4]!, t[i + 5]!, dy), [0, 0], [0, 0], [0, 0], col, UP);
    }
  }
  const R = part.R;
  const sg = part.segs;
  for (let i = 0; i + 5 < sg.length; i += 6) {
    const ax = sg[i]!, az = sg[i + 1]!, bx = sg[i + 2]!, bz = sg[i + 3]!;
    const lA = sg[i + 4]!, lB = sg[i + 5]!; // lA on the side (−(bz−az), bx−ax) of a→b
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    // at the domain circle the route's and the network's own surfaces continue: a skirt below the
    // edge (hidden where the ground goes on at the same level, a kerb where it goes on lower)
    if ((lA === SURF.NONE || lB === SURF.NONE) && Math.hypot(mx - rb.cx, mz - rb.cz) > R - 0.6) {
      const lab = lA === SURF.NONE ? lB : lA;
      if (lab === SURF.NONE) continue;
      const top = SURF_DY[lab]!;
      const A0 = V(ax, az, -0.6), B0 = V(bx, bz, -0.6), A1 = V(ax, az, top - 0.002), B1 = V(bx, bz, top - 0.002);
      const fn = new THREE.Vector3().subVectors(B0, A0).cross(UP);
      const out = new THREE.Vector3(mx - rb.cx, 0, mz - rb.cz);
      if (fn.dot(out) > 0) flat.quad(A0, B0, B1, A1, [0, 0], [0, 0], [0, 0], [0, 0], kerbC);
      else flat.quad(B0, A0, A1, B1, [0, 0], [0, 0], [0, 0], [0, 0], kerbC);
      continue;
    }
    const yA = lA === SURF.NONE ? -0.6 : SURF_DY[lA]!;
    const yB = lB === SURF.NONE ? -0.6 : SURF_DY[lB]!;
    if (Math.abs(yA - yB) < 0.004) continue;
    const lo = Math.min(yA, yB), hi = Math.max(yA, yB);
    // the face looks towards the lower side
    const nx = -(bz - az), nz = bx - ax;
    const towardsA = yA < yB;
    const A0 = V(ax, az, lo), B0 = V(bx, bz, lo), A1 = V(ax, az, hi), B1 = V(bx, bz, hi);
    const fn = new THREE.Vector3().subVectors(B0, A0).cross(UP);
    const wantA = new THREE.Vector3(nx, 0, nz);
    if ((fn.dot(wantA) > 0) === towardsA) flat.quad(A0, B0, B1, A1, [0, 0], [0, 0], [0, 0], [0, 0], kerbC);
    else flat.quad(B0, A0, A1, B1, [0, 0], [0, 0], [0, 0], [0, 0], kerbC);
    // granite kerb top on the raised side, where it meets a flush surface
    const raisedLab = towardsA ? lB : lA;
    const lowLab = towardsA ? lA : lB;
    if (isRaised(raisedLab) && lowLab !== SURF.NONE && !isRaised(lowLab)) {
      const l = Math.hypot(nx, nz) || 1;
      const k = (towardsA ? -0.22 : 0.22) / l;
      const ox = nx * k, oz = nz * k;
      up(paint, V(ax, az, hi + 0.008), V(bx, bz, hi + 0.008), V(bx + ox, bz + oz, hi + 0.008), V(ax + ox, az + oz, hi + 0.008), kerbC);
    }
  }

  const lanes = Math.max(1, rb.lanes);
  const W = rb.rOuter - rb.rInner;
  const lw = W / lanes;
  const N = Math.max(40, Math.ceil((2 * Math.PI * rb.rOuter) / 3.5));
  /** A mouth of the ring at angle a (± extra rad): flush ground continues outwards across the outer kerb. */
  const mouth = (a: number): boolean => {
    const at = (q: number, r: number): number => part.label(rb.cx + Math.cos(q) * r, rb.cz + Math.sin(q) * r);
    return [rb.rOuter + 0.5, rb.rOuter + 1.5].some((r) => {
      const l = at(a, r);
      return l === SURF.ROAD || l === SURF.PED;
    });
  };
  const inOpening = (a: number, extra = 0): boolean => mouth(a) || (extra > 0 && (mouth(a - extra) || mouth(a + extra)));
  /** A through carriageway crosses the inner kerb at angle a (± extra rad): no inner edge line there. */
  const islandGap = (a: number, extra = 0): boolean =>
    rb.through.length > 0 && [a - extra, a, a + extra].some((q) => part.label(rb.cx + Math.cos(q) * (rb.rInner - 0.8), rb.cz + Math.sin(q) * (rb.rInner - 0.8)) === SURF.ROAD);
  const onIsland = (x: number, z: number): boolean => part.label(x, z) === SURF.ISLAND;

  const runBand = new Array<boolean>(lanes).fill(false);
  {
    const f = newFrame();
    const L = ctx.track.lapLength;
    const len = (((rb.passToS - rb.passFromS) % L) + L) % L;
    for (let d = 0; d <= len; d += 2) {
      const s = (rb.passFromS + d) % L;
      ctx.track.frameAt(s, f);
      const lay = ctx.track.layoutAt(s);
      lay.offsets.forEach((_, k) => {
        const o = laneOffsetAt(ctx.track, k, s);
        const r = Math.hypot(f.x + f.nx * o - rb.cx, f.z + f.nz * o - rb.cz);
        const j = Math.floor((r - rb.rInner) / lw);
        if (r > rb.rInner && r < rb.rOuter && j >= 0 && j < lanes) runBand[j] = true;
      });
    }
    if (!runBand.some(Boolean)) runBand.fill(true);
  }

  // --- 1. the circulating carriageway, complete, with lane lines, edge lines and arrows --------
  // Where the route runs on the ring, the lane paint follows the runner's own lanes (the engine's
  // laneOffsetAt along the solved line); concentric lines only on the arc the route does not use,
  // faded out over ~6 m where the two sets meet.
  const BINS = 360;
  const covered = new Array<boolean>(BINS).fill(false);
  const crossing = new Array<boolean>(BINS).fill(false);
  const onRing: number[] = [];
  {
    const f = newFrame();
    const L = ctx.track.lapLength;
    const len = (((rb.passToS - rb.passFromS) % L) + L) % L;
    for (let d = 0; d <= len; d += 1) {
      const s = (rb.passFromS + d) % L;
      ctx.track.frameAt(s, f);
      const r = Math.hypot(f.x - rb.cx, f.z - rb.cz);
      // the runner's lane paint covers the whole footprint (it continues road.ts's lines exactly)
      if (r < rb.rOuter + 1.5) onRing.push(s);
      // where the runner's lanes (≈ 4 m either side of the line) cross the outer kerb line
      if (r > rb.rOuter - 0.9 && r < rb.rOuter + 6) crossing[Math.floor((((Math.atan2(f.z - rb.cz, f.x - rb.cx) / (2 * Math.PI)) % 1) + 1) % 1 * BINS)] = true;
      if (r < rb.rInner || r > rb.rOuter - 0.3) continue;
      const bin = Math.floor((((Math.atan2(f.z - rb.cz, f.x - rb.cx) / (2 * Math.PI)) % 1) + 1) % 1 * BINS);
      for (let k = -2; k <= 2; k++) covered[(bin + k + BINS) % BINS] = true;
    }
  }
  // Where the runner's lanes lie on the ring (every offered lane's full width, from the engine's
  // laneOffsetAt): a polar grid. Ring-side paint (concentric lines, edge lines, arrows, tints)
  // fades out over ~6 m before it and never runs inside it; the route's own lane paint takes over.
  const AB = 720;
  const R0 = rb.rInner - 1;
  const RS = 0.25;
  const RB = Math.ceil((rb.rOuter + 1.5 - R0) / RS);
  const laneCov = new Uint8Array(AB * RB);
  {
    const f = newFrame();
    const L = ctx.track.lapLength;
    const len = (((rb.passToS - rb.passFromS) % L) + L) % L;
    for (let d = 0; d <= len; d += 0.5) {
      const s = (rb.passFromS + d) % L;
      ctx.track.frameAt(s, f);
      const lay = ctx.track.layoutAt(s);
      for (let k = 0; k < lay.offsets.length; k++) {
        const o = laneOffsetAt(ctx.track, k, s);
        const w = laneWidthAt(ctx.track, k, s);
        for (let t = -w / 2; t <= w / 2 + 1e-6; t += 0.2) {
          const x = f.x + f.nx * (o + t);
          const z = f.z + f.nz * (o + t);
          const r = Math.hypot(x - rb.cx, z - rb.cz);
          const ri = Math.floor((r - R0) / RS);
          if (ri < 0 || ri >= RB) continue;
          const ai = Math.floor((((Math.atan2(z - rb.cz, x - rb.cx) / (2 * Math.PI)) % 1) + 1) % 1 * AB);
          laneCov[ai * RB + ri] = 1;
        }
      }
    }
  }
  const covAt = (ai: number, r: number): boolean => {
    const ri = Math.floor((r - R0) / RS);
    const a = ((ai % AB) + AB) % AB;
    for (let d = -1; d <= 1; d++) {
      const q = ri + d;
      if (q >= 0 && q < RB && laneCov[a * RB + q]) return true;
    }
    return false;
  };
  /** 1 away from the runner's lanes at radius r, fading to 0 within ~6 m of them (arc length). */
  const concentricWeight = (a: number, r: number): number => {
    const ai = Math.floor((((a / (2 * Math.PI)) % 1) + 1) % 1 * AB);
    const maxK = Math.ceil((8 / (2 * Math.PI * Math.max(1, r))) * AB);
    for (let k = 0; k <= maxK; k++) {
      if (covAt(ai + k, r) || covAt(ai - k, r)) return Math.max(0, Math.min(1, ((k * 2 * Math.PI * r) / AB - 0.5) / 6));
    }
    return 1;
  };
  const crossWeight = (a: number): number => concentricWeight(a, rb.rOuter - 0.12);
  void covered;
  void crossing;
  const offC = new THREE.Color(PAL.roadOff);
  for (let k = 0; k < N; k++) {
    const a0 = (k / N) * Math.PI * 2;
    const a1 = ((k + 1) / N) * Math.PI * 2;
    // lanes the runner is never offered: the "off" tint (they do not look like lanes)
    for (let j = 0; j < lanes; j++) if (!runBand[j] && concentricWeight((a0 + a1) / 2, rb.rInner + (j + 0.5) * lw) > 0.5) sector(paint, a0, a1, rb.rInner + j * lw, rb.rInner + (j + 1) * lw, 0.008, offC);
    // edge lines: the outer one never across the runner's lanes where the route enters / leaves
    const wi = concentricWeight((a0 + a1) / 2, rb.rInner + 0.12);
    if (wi > 0.15 && !islandGap((a0 + a1) / 2, 0.02)) sector(paint, a0, a1, rb.rInner + 0.12 - 0.07 * wi, rb.rInner + 0.12 + 0.07 * wi, 0.01, white);
    const wo = crossWeight((a0 + a1) / 2);
    if (!inOpening((a0 + a1) / 2) && wo > 0.15) sector(paint, a0, a1, rb.rOuter - 0.12 - 0.07 * wo, rb.rOuter - 0.12 + 0.07 * wo, 0.01, white);
  }
  for (let j = 1; j < lanes; j++) {
    const r = rb.rInner + j * lw;
    const solid = runBand[j - 1] !== runBand[j];
    const n = solid ? N : Math.max(12, Math.round((2 * Math.PI * r) / 6));
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = solid ? ((k + 1) / n) * Math.PI * 2 : a0 + 3 / r;
      const wgt = concentricWeight((a0 + a1) / 2, r);
      if (wgt < 0.15) continue;
      sector(paint, a0, a1, r - 0.06 * wgt, r + 0.06 * wgt, 0.011, white);
    }
  }
  for (let j = 0; j < lanes; j++) {
    if (!runBand[j]) continue;
    const r = rb.rInner + (j + 0.5) * lw;
    const n = Math.max(3, Math.round((2 * Math.PI * r) / 20));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + j * 0.3;
      if (inOpening(a, 0.05) || islandGap(a, 0.12) || concentricWeight(a, r) < 1 || concentricWeight(a + (dir * 3.6) / r, r) < 1) continue;
      const a1 = a + (dir * 2.2) / r;
      sector(paint, Math.min(a, a1), Math.max(a, a1), r - 0.08, r + 0.08, 0.012, white);
      const h1 = a1 + (dir * 1.4) / r;
      tri(paint, P(a1, r - 0.45, 0.012), P(a1, r + 0.45, 0.012), P(h1, r, 0.012), white);
      const am = a + (dir * 1.8) / r;
      reportArrow({ x: rb.cx + Math.cos(am) * r, z: rb.cz + Math.sin(am) * r, ux: -Math.sin(am) * dir, uz: Math.cos(am) * dir, what: "ring" });
    }
  }
  // the runner's own ring lanes: dashed edges between them and arrows, along the engine's lanes
  if (onRing.length > 1) {
    const f0 = newFrame();
    const f1 = newFrame();
    const first = onRing[0]!;
    const last = onRing[onRing.length - 1]!;
    const L = ctx.track.lapLength;
    const fromStart = (s: number): number => ((s - first) % L + L) % L;
    const toEnd = (s: number): number => ((last - s) % L + L) % L;
    // the runner's lanes that flow through the ring: road lanes and the median lane that becomes the
    // ring's inner lane (one continuous strip, different ids on each side)
    const ringLanes = (s: number): { k: number; o: number; w: number }[] => {
      const lay = ctx.track.layoutAt(s);
      return lay.offsets.map((_, k) => k).filter((k) => lay.kinds[k] === "road" || lay.kinds[k] === "median").map((k) => ({ k, o: laneOffsetAt(ctx.track, k, s), w: laneWidthAt(ctx.track, k, s) })).sort((p1, p2) => p1.o - p2.o);
    };
    const edgesAt = (s: number): number[] => {
      const ls = ringLanes(s);
      const out: number[] = [];
      for (let i = 0; i + 1 < ls.length; i++) {
        const gap = ls[i + 1]!.o - ls[i + 1]!.w / 2 - (ls[i]!.o + ls[i]!.w / 2);
        // no line between two lanes that are merging (they overlap): it would run inside a lane
        if (ls[i + 1]!.o - ls[i]!.o > (ls[i]!.w + ls[i + 1]!.w) / 2 - 0.5 && gap < 1.0) out.push((ls[i]!.o + ls[i]!.w / 2 + ls[i + 1]!.o - ls[i + 1]!.w / 2) / 2);
      }
      return out;
    };
    const W3 = (f: ReturnType<typeof newFrame>, l: number, dy: number): THREE.Vector3 => {
      const x = f.x + f.nx * l;
      const z = f.z + f.nz * l;
      return new THREE.Vector3(x, yAt(x, z) + dy, z);
    };
    for (const s of onRing) {
      const s1 = (s + 1) % L;
      if (fromStart(s1) > fromStart(last)) continue;
      const wgt = 1;
      ctx.track.frameAt(s, f0);
      ctx.track.frameAt(s1, f1);
      // the same dashes as road.ts (4 m paint / 6 m gap aligned to s): the approach's lines run on
      if (((s % 10) + 10) % 10 < 4) {
        const e0 = edgesAt(s);
        const e1 = edgesAt(s1);
        for (let i = 0; i < Math.min(e0.length, e1.length); i++) {
          const hw = 0.06;
          up(paint, W3(f0, e0[i]! - hw, 0.011), W3(f0, e0[i]! + hw, 0.011), W3(f1, e1[i]! + hw, 0.011), W3(f1, e1[i]! - hw, 0.011), white);
        }
      }
      // arrows every 20 m in each lane, pointing the way its traffic drives (the ring lanes' flow:
      // at the runner, who goes round against the ring traffic)
      if (Math.floor(s) % 20 === 10 && wgt >= 1 && toEnd(s) > 10 && fromStart(s) > 4) {
        const lay = ctx.track.layoutAt(s);
        for (const { k, o: c0 } of ringLanes(s)) {
          const flow = lay.flow[k] ?? 0;
          if (flow === 0) continue;
          // tail, head base and tip along s (the arrow spans s .. s + 3.6 either way)
          const tail = flow > 0 ? s : s + 3.6;
          const fa = newFrame();
          const fb = newFrame();
          const fc = newFrame();
          ctx.track.frameAt(((tail % L) + L) % L, fa);
          ctx.track.frameAt((((tail + flow * 2.2) % L) + L) % L, fb);
          ctx.track.frameAt((((tail + flow * 3.6) % L) + L) % L, fc);
          up(paint, W3(fa, c0 - 0.08, 0.012), W3(fa, c0 + 0.08, 0.012), W3(fb, c0 + 0.08, 0.012), W3(fb, c0 - 0.08, 0.012), white);
          tri(paint, W3(fb, c0 - 0.45, 0.012), W3(fb, c0 + 0.45, 0.012), W3(fc, c0, 0.012), white);
          const fm = newFrame();
          ctx.track.frameAt((s + 1.8) % L, fm);
          reportArrow({ x: fm.x + fm.nx * c0, z: fm.z + fm.nz * c0, ux: fm.tx * flow, uz: fm.tz * flow, what: "ring-lane" });
        }
      }
    }
  }

  // --- 2. the island's contents ---------------------------------------------------------------
  const yIsland = (x: number, z: number): number => yAt(x, z) + SURF_DY[SURF.ISLAND]!;
  const tagged = (k: string, v?: RegExp): CityRoundabout["island"] => rb.island.filter((i) => i.tags[k] !== undefined && (!v || v.test(i.tags[k]!)));
  const monuments = [...tagged("historic"), ...tagged("tourism", /artwork/)];
  // a mapped pond in the island: a low basin (stone rim, water a little below its top), not a flat strip
  const ponds = islandPonds(ctx, rb);
  for (const pond of ponds) {
    // the mapped outline is ragged (bites, a missing wedge): a clean round basin of the same area
    // and centre, kept 2 m inside the island's kerb
    const n = pond.length / 2;
    let area = 0, px = 0, pz = 0;
    for (let i = 0; i < n; i++) {
      const x0 = pond[i * 2]!, z0 = pond[i * 2 + 1]!, x1 = pond[((i + 1) % n) * 2]!, z1 = pond[((i + 1) % n) * 2 + 1]!;
      const c = x0 * z1 - x1 * z0;
      area += c;
      px += (x0 + x1) * c;
      pz += (z0 + z1) * c;
    }
    if (Math.abs(area) < 1) continue;
    px /= 3 * area;
    pz /= 3 * area;
    const off = Math.hypot(px - rb.cx, pz - rb.cz);
    const r = Math.min(Math.sqrt(Math.abs(area) / 2 / Math.PI), rb.rInner - 2 - off);
    if (r < 1.5 || !onIsland(px, pz)) continue;
    // (the island follows the ring's height round it: the water lies above its highest point)
    let yb = yIsland(px, pz);
    for (let k = 0; k < 32; k++) for (const f of [0.5, 1]) yb = Math.max(yb, yIsland(px + Math.cos((k / 32) * Math.PI * 2) * r * f, pz + Math.sin((k / 32) * Math.PI * 2) * r * f));
    const water = new THREE.Color(PAL.water);
    const K = Math.max(24, Math.ceil((2 * Math.PI * r) / 1.5));
    const C = new THREE.Vector3(px, yb + 0.2, pz);
    for (let k = 0; k < K; k++) {
      const a0 = (k / K) * Math.PI * 2, a1 = ((k + 1) / K) * Math.PI * 2;
      tri(flat, C, new THREE.Vector3(px + Math.cos(a0) * r, yb + 0.2, pz + Math.sin(a0) * r), new THREE.Vector3(px + Math.cos(a1) * r, yb + 0.2, pz + Math.sin(a1) * r), water);
      p.beam([px + Math.cos(a0) * (r + 0.15), yb + 0.15, pz + Math.sin(a0) * (r + 0.15)], [px + Math.cos(a1) * (r + 0.15), yb + 0.15, pz + Math.sin(a1) * (r + 0.15)], 0.35, 0xe2dccf, m);
    }
  }
  const fountainTag = [...tagged("amenity", /fountain/), ...tagged("natural", /water/)].length > 0;
  if (ponds.length === 0 && onIsland(rb.cx, rb.cz) && (fountainTag || (monuments.length === 0 && rb.rInner > 12 && tagged("natural", /tree/).length === 0))) {
    const R = Math.min(rb.rInner * 0.3, 6);
    p.cyl(rb.cx, y + KERB, rb.cz, R, 0.6, 0xe2dccf, 20, m);
    p.cyl(rb.cx, y + KERB + 0.55, rb.cz, R - 0.3, 0.08, PAL.water, 20, m);
    p.cyl(rb.cx, y + KERB + 0.6, rb.cz, 0.5, 1.4, 0xe2dccf, 10, m);
    p.cone(rb.cx, y + KERB + 2.0, rb.cz, 0.35, 2.2, 0xdfeef5, 10, m);
  }
  for (const mo of monuments.slice(0, 1)) {
    const x = Math.hypot(mo.x - rb.cx, mo.z - rb.cz) < rb.rInner - 2 ? mo.x : rb.cx;
    const z = x === mo.x ? mo.z : rb.cz;
    if (!onIsland(x, z)) continue;
    p.box(x, y + KERB + 0.6, z, 2.4, 1.2, 2.4, 0xd8cdb8, m);
    p.box(x, y + KERB + 2.2, z, 1.0, 2.0, 1.0, 0xcfc3ab, m);
    p.box(x, y + KERB + 4.0, z, 0.6, 1.8, 0.6, 0x8a8f94, m);
  }

  // signs on the island facing every entry, placed from the world geometry (always inside rInner)
  const chevUv = signSlot(`chevron-${dir > 0 ? "left" : "right"}`, chevronDraw(dir > 0 ? "left" : "right"));
  const signed = new Set<CityRoundaboutArm>();
  for (const wy of part.ways) {
    if (!wy.entry || signed.has(wy.arm)) continue;
    const M = atRadius(wy.pts, rb.cx, rb.cz, rb.rOuter);
    if (!M) continue;
    signed.add(wy.arm);
    const ang = Math.atan2(M.z - rb.cz, M.x - rb.cx);
    const q = P(ang, rb.rInner - 1.2, SURF_DY[SURF.ISLAND]!);
    if (!onIsland(q.x, q.z)) continue;
    const ry = Math.atan2(Math.cos(ang), Math.sin(ang)); // local +Z points out at the arm
    p.push(new THREE.Matrix4().makeRotationY(ry).setPosition(q.x, q.y, q.z));
    p.cyl(0, 0, 0, 0.05, 2.2, 0x8a9096, 6, m);
    p.add(new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2), new THREE.Matrix4().makeScale(0.36, 0.36, 0.04).setPosition(0, 2.2, 0.06), 0x1f5fbf, m);
    p.box(0, 2.2, 0.09, 0.42, 0.07, 0.02, 0xffffff, m);
    for (const x of [-0.8, 0.8]) p.box(x, 0.45, 0, 0.07, 0.9, 0.07, PAL.darkGrey, m);
    p.box(0, 1.15, -0.03, 1.9, 0.55, 0.05, 0xa7adb3, m);
    p.quad(new THREE.Matrix4().makeScale(1.8, 0.5, 1).setPosition(0, 1.15, 0), 0xffffff, signMaterial(true), chevUv);
    p.pop();
  }

  // the through carriageways across the island: dashed lines between their lanes (4 m / 6 m)
  for (const th of rb.through) {
    if (th.lanes < 2) continue;
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i + 1 < th.line.length; i += 2) pts.push({ x: th.line[i]!, z: th.line[i + 1]! });
    for (let i = 0; i + 1 < pts.length; i++) {
      const A = pts[i]!, B = pts[i + 1]!;
      const len = Math.hypot(B.x - A.x, B.z - A.z);
      if (len < 0.5) continue;
      const ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
      for (let li = 1; li < th.lanes; li++) {
        const off = -th.width / 2 + (th.width * li) / th.lanes;
        for (let d = 1; d + 0.5 < len; d += 10) {
          const d1 = Math.min(len, d + 4);
          const x0 = A.x + ux * d - uz * off, z0 = A.z + uz * d + ux * off;
          const x1 = A.x + ux * d1 - uz * off, z1 = A.z + uz * d1 + ux * off;
          // (only on the cut through the island: the ring's own paint covers its carriageway)
          if (Math.hypot((x0 + x1) / 2 - rb.cx, (z0 + z1) / 2 - rb.cz) > rb.rInner - 0.5) continue;
          if (part.label(x0, z0) !== SURF.ROAD || part.label(x1, z1) !== SURF.ROAD) continue;
          up(paint, V(x0 + uz * 0.06, z0 - ux * 0.06, 0.011), V(x0 - uz * 0.06, z0 + ux * 0.06, 0.011), V(x1 - uz * 0.06, z1 + ux * 0.06, 0.011), V(x1 + uz * 0.06, z1 - ux * 0.06, 0.011), white);
        }
      }
    }
  }

  // --- 3. arms: give-way lines, zebras, barriers on the arms the route does not take ------------
  /** On one of the runner's lanes (nothing but the give-way line crosses them). */
  const onRunnerLane = (x: number, z: number): boolean => {
    const pr = ctx.track.project(x, z, rb.passFromS);
    if (Math.abs(pr.lateral) >= 40) return false;
    const lay = ctx.track.layoutAt(pr.s);
    return lay.offsets.some((o, k) => Math.abs(pr.lateral - o) < (lay.widths[k] ?? 0) / 2 + 0.3);
  };
  const across = (wy: (typeof part.ways)[number], d: number, f0: number, f1: number, depth: number, col: THREE.Color): void => {
    const q = atRadius(wy.pts, rb.cx, rb.cz, d);
    if (!q) return;
    const nx = -q.uz, nz = q.ux;
    const ax = q.x + nx * f0, az = q.z + nz * f0;
    const bx = q.x + nx * f1, bz = q.z + nz * f1;
    const cxm = (ax + bx) / 2 + q.ux * depth / 2, czm = (az + bz) / 2 + q.uz * depth / 2;
    // only on this junction's road surface, never across the runner's lanes
    if (part.label(cxm, czm) !== SURF.ROAD || part.label(ax + q.ux * depth / 2, az + q.uz * depth / 2) !== SURF.ROAD || part.label(bx + q.ux * depth / 2, bz + q.uz * depth / 2) !== SURF.ROAD) return;
    if (onRunnerLane(cxm, czm)) return;
    up(paint, V(ax, az, 0.01), V(bx, bz, 0.01), V(bx + q.ux * depth, bz + q.uz * depth, 0.01), V(ax + q.ux * depth, az + q.uz * depth, 0.01), col);
  };
  const barrier = (ax: number, az: number, bx: number, bz: number): void => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 1.3));
    const ry = Math.atan2(bx - ax, bz - az) + Math.PI / 2;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      if (part.label(x, z) !== SURF.ROAD || onRunnerLane(x, z)) continue; // never on a runnable lane
      p.box(x, yAt(x, z) + 0.45, z, (len / n) * 0.96, 0.9, 0.35, k % 2 ? PAL.white : PAL.danger, m, ry);
      if (k % 2) p.box(x, yAt(x, z) + 0.5, z, (len / n) * 0.97, 0.22, 0.37, PAL.danger, m, ry);
    }
  };
  for (const wy of part.ways) {
    const hw = wy.w / 2;
    if (wy.entry) {
      // the give-way line at the ring's edge, or as close to it as the runner's lanes allow (they
      // sweep across the mouths they use; nothing but their own give-way line is painted on them)
      const clear = (d: number): number => {
        const q = atRadius(wy.pts, rb.cx, rb.cz, d);
        if (!q) return 0;
        let n = 0;
        for (let l = -hw + 0.3; l + 0.5 < hw - 0.2; l += 1) {
          const x = q.x - q.uz * (l + 0.25) + q.ux * 0.2, z = q.z + q.ux * (l + 0.25) + q.uz * 0.2;
          if (part.label(x, z) === SURF.ROAD && !onRunnerLane(x, z)) n++;
        }
        return n;
      };
      const want = Math.max(1, Math.floor(hw * 2 - 0.5));
      for (let dG = rb.rOuter + 0.4; dG <= rb.rOuter + 8; dG += 0.5) {
        if (clear(dG) < want * 0.75) continue;
        for (let l = -hw + 0.3; l + 0.5 < hw - 0.2; l += 1) across(wy, dG, l, l + 0.5, 0.4, white);
        break;
      }
    }
    if (wy.arm.onRoute !== null) continue;
    const zebraD = rb.rOuter + KERB_RETURN + 1;
    for (let l = -hw + 0.3; l + 0.5 <= hw - 0.2; l += 1) across(wy, zebraD, l, l + 0.5, 3, white);
    const bq = atRadius(wy.pts, rb.cx, rb.cz, zebraD + 4.5);
    if (bq) {
      const nx = -bq.uz, nz = bq.ux;
      const h = hw + 0.4;
      barrier(bq.x - nx * h, bq.z - nz * h, bq.x + nx * h, bq.z + nz * h);
    }
  }

  // --- 3b. where the runner's flush path crosses a carriageway (a pedestrian approach cutting
  // across the ring or an arm's mouth): a zebra over the paved crossing, so it reads as an
  // intentional pedestrian crossing that cars cross, not as paving that cuts the road off ---------
  {
    const L = ctx.track.lapLength;
    const lenP = (((rb.passToS - rb.passFromS) % L) + L) % L;
    const fz = newFrame();
    const fz1 = newFrame();
    for (let d = 0; d + 0.5 <= lenP; d += 1) {
      const s = (rb.passFromS + d) % L;
      ctx.track.frameAt(s, fz);
      ctx.track.frameAt((s + 0.5) % L, fz1);
      const lay = ctx.track.layoutAt(s);
      const band = lay.offsets.flatMap((o, k) => (lay.kinds[k] === "road" ? [] : [[o - (lay.widths[k] ?? 0) / 2, o + (lay.widths[k] ?? 0) / 2] as const]));
      if (band.length === 0) continue;
      const lo = Math.min(...band.map((b) => b[0])), hi = Math.max(...band.map((b) => b[1]));
      const at = (l: number): number => part.label(fz.x + fz.nx * l, fz.z + fz.nz * l);
      // carriageway on both sides of the path, the path itself paved and flush
      if (at(lo - 1) !== SURF.ROAD || at(hi + 1) !== SURF.ROAD || at((lo + hi) / 2) !== SURF.RUN) continue;
      if (Math.floor(d) % 2 !== 0) continue;
      const W = (fr: ReturnType<typeof newFrame>, l: number): THREE.Vector3 => {
        const x = fr.x + fr.nx * l, z = fr.z + fr.nz * l;
        return new THREE.Vector3(x, yAt(x, z) + SURF_DY[SURF.RUN]! + 0.06, z); // (over the runnable tint)
      };
      up(paint, W(fz, lo + 0.3), W(fz, hi - 0.3), W(fz1, hi - 0.3), W(fz1, lo + 0.3), white);
    }
  }

  // --- 4. medians up to their noses: hedges on the planted ones, a keep-right sign on every nose ---
  const ts = ctx.track;
  const f = newFrame();
  const keepRight = (x: number, z: number, h: number): void => {
    p.cyl(x, h, z, 0.04, 1.6, 0x8a9096, 6, m);
    p.cyl(x, h + 1.75, z, 0.28, 0.04, 0x1f5fbf, 14, m);
  };
  for (const md of part.medians) {
    const lay = ts.layoutAt(md.sEnd - md.dir);
    const runnable = lay.offsets.some((o, k) => lay.kinds[k] !== "road" && Math.abs(o - md.mid) < md.hw);
    const w = Math.min(0.9, md.hw * 2 - 0.5);
    if (md.green && !runnable && w >= 0.3) {
      // from the domain circle (where road.ts's hedge stops) to just short of the nose's centre
      const to = md.sEnd - md.dir * 0.4;
      const from = md.sFar;
      const step = 2;
      const n = Math.max(1, Math.ceil(Math.abs(to - from) / step));
      for (let k = 0; k < n; k++) {
        const s0 = from + ((to - from) * k) / n;
        const s1 = from + ((to - from) * (k + 1)) / n;
        ts.frameAt(s0, f);
        let ax = f.x + f.nx * md.mid, az = f.z + f.nz * md.mid;
        ts.frameAt(s1, f);
        let bx = f.x + f.nx * md.mid, bz = f.z + f.nz * md.mid;
        const da = Math.hypot(ax - rb.cx, az - rb.cz), db = Math.hypot(bx - rb.cx, bz - rb.cz);
        if (da >= R - 0.5 && db >= R - 0.5) continue;
        if (da >= R - 0.5 || db >= R - 0.5) {
          // the piece the domain circle cuts: from the circle on (road.ts's hedge ends there)
          const t = (R - 0.5 - da) / (db - da);
          const qx = ax + (bx - ax) * t, qz = az + (bz - az) * t;
          if (da >= R - 0.5) { ax = qx; az = qz; } else { bx = qx; bz = qz; }
        }
        if (part.label(ax, az) !== SURF.GREEN || part.label(bx, bz) !== SURF.GREEN) continue;
        const ya = yAt(ax, az) + SURF_DY[SURF.GREEN]!, yb = yAt(bx, bz) + SURF_DY[SURF.GREEN]!;
        p.beam([ax, ya + 0.27, az], [bx, yb + 0.27, bz], w, PAL.trees[2], m);
      }
    }
    // the keep-right sign on the nose
    ts.frameAt(md.sEnd + md.dir * md.hw * 0.45, f);
    const kx = f.x + f.nx * md.mid, kz = f.z + f.nz * md.mid;
    const lab = part.label(kx, kz);
    if (lab === SURF.GREEN || lab === SURF.HARD) keepRight(kx, kz, yAt(kx, kz) + SURF_DY[lab]!);
  }
  for (const sn of part.splitterNoses) {
    const x = sn.x + sn.ux * 1.6, z = sn.z + sn.uz * 1.6;
    if (part.label(x, z) === SURF.HARD) keepRight(x, z, yAt(x, z) + SURF_DY[SURF.HARD]!);
  }
}

/** Mapped ponds whose centre lies in a ring's island (flat x, z rings): the ring draws them as basins. */
export function islandPonds(ctx: CityCtx, rb: CityRoundabout): (readonly number[])[] {
  const out: (readonly number[])[] = [];
  for (const wa of ctx.city.water) {
    let sx = 0, sz = 0, n = 0;
    for (let i = 0; i + 1 < wa.ring.length; i += 2) { sx += wa.ring[i]!; sz += wa.ring[i + 1]!; n++; }
    if (n < 3 || Math.hypot(sx / n - rb.cx, sz / n - rb.cz) >= rb.rInner) continue;
    let inside = true;
    for (let i = 0; i + 1 < wa.ring.length; i += 2) if (Math.hypot(wa.ring[i]! - rb.cx, wa.ring[i + 1]! - rb.cz) > rb.rInner - 1) inside = false;
    if (inside) out.push(wa.ring);
  }
  return out;
}

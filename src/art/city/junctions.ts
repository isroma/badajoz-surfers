/**
 * The ground of every roundabout junction as ONE planar partition (issue #44).
 *
 * Inside a junction's domain (a disk of radius rOuter + ARM_LEN round the ring's centre) every
 * point belongs to exactly one surface: carriageway, runnable flush pavement, pedestrian floor,
 * raised pavement, planted or hard median / splitter island, or the central island (or nothing:
 * the terrain beyond the pavements). The route's own strips (road.ts) and the street network stop
 * at the domain circle; the junction owns everything inside it.
 *
 * How it is built (no hand-written clip rules):
 * 1. Each shape is a signed distance field (negative inside) on a 0.25 m grid: the ring and island
 *    (analytic), the route's carriageways, sidewalks, runner's lanes, pavement span and pedestrian
 *    floors (in track space: |lateral − interval|, capped at stretch ends), medians ending in a
 *    rounded nose before the ring, the off-route arms (tapered capsules along their OSM lines) and
 *    their splitter islands.
 * 2. The carriageway is the morphological CLOSING (radius KERB_RETURN) of ring ∪ arms ∪ route
 *    carriageways: concave corners become kerb returns and every gap narrower than 2 × KERB_RETURN
 *    (the wedges and slivers of the old piecewise build) becomes road. Pavements are the closed
 *    carriageway dilated by WALK plus the route's own span.
 * 3. A priority function turns the fields into one label per point. The label field is meshed with
 *    multi-label marching triangles (4 m cells where nothing changes, 1 m cells split in four round
 *    their centre elsewhere, boundary points found by bisection), so faces never overlap and leave
 *    no gaps; the boundaries between faces of different kinds are the kerbs.
 */
import type { CityRoundabout, CityRoundaboutArm } from "../../city/data";
import type { CityCtx } from "./context";
import { newFrame, type LaneLayout } from "./track";
import { laneOffsetAt, laneWidthAt } from "../../game/lanes";
import { widthOf } from "./network";
import { pavementOuter } from "./road";
import { RING_CIRCULATION } from "./arrows";
import { inWorks, worksZones } from "./works";

/** Arms belong to the junction this far beyond the ring's outer kerb; the street network takes over from there. */
export const ARM_LEN = 14;
/** Radius of the kerb returns (closing radius of the carriageway). */
export const KERB_RETURN = 6;
/** Pavement width round every carriageway of the junction. */
export const WALK = 2.4; // (= the street network's pavement: they meet at the circle)
/** A median's rounded nose stops this far (m) short of the ring's outer kerb. */
export const NOSE_GAP = 2.0;
/** Radius of the corners of an island cut by a through carriageway (m). */
const ISLAND_CORNER = 2.5;
/** Splitter islands of the arms the route does not take start this far beyond the outer kerb. */
const SPLIT_GAP = 2.6;
/** A splitter island smaller than this (m², after the runner's lanes are cut out of it) is left out. */
const SPLIT_MIN_AREA = 14;

/** Surface kinds of the partition. */
export const SURF = { NONE: 0, ROAD: 1, RUN: 2, PED: 3, PAVE: 4, GREEN: 5, HARD: 6, ISLAND: 7 } as const;
export type Surface = (typeof SURF)[keyof typeof SURF];
export const SURF_NAME = ["none", "road", "run", "ped", "pave", "green", "hard", "island"] as const;
/** Height of each surface above the road (m): kerbs are where neighbouring heights differ. */
export const SURF_DY: readonly number[] = [0, 0, 0.035, 0, 0.13, 0.16, 0.17, 0.16];
export const isRaised = (k: number): boolean => k === SURF.PAVE || k === SURF.GREEN || k === SURF.HARD || k === SURF.ISLAND;

/** The domain radius of a ring's junction. */
export const junctionRadius = (rb: { rOuter: number }): number => rb.rOuter + ARM_LEN;

// --- rings ------------------------------------------------------------------------------------

export interface Ring {
  rb: CityRoundabout;
  /** Height of the ring surface (the route's height round it). */
  y: number;
  /** +1: traffic goes round with increasing angle atan2(z − cz, x − cx); −1 the other way. */
  dir: 1 | -1;
  /** (angle, route height) where the route runs over the ring's footprint. */
  samples: [number, number][];
}

const ringCache = new WeakMap<CityCtx, Ring[]>();

/** The rings with their surface height and turning direction (from the route going round them). */
export function ringsOf(ctx: CityCtx): Ring[] {
  const hit = ringCache.get(ctx);
  if (hit) return hit;
  const tr = ctx.track;
  const f = newFrame();
  const out: Ring[] = [];
  for (const rb of ctx.city.roundabouts ?? []) {
    let h = 0;
    let n = 0;
    const samples: [number, number][] = [];
    const L = tr.lapLength;
    const len = (((rb.passToS - rb.passFromS) % L) + L) % L;
    for (let d = 0; d <= len; d += 2) {
      tr.frameAt((rb.passFromS + d) % L, f);
      const rx = f.x - rb.cx;
      const rz = f.z - rb.cz;
      if (Math.hypot(rx, rz) > rb.rOuter + 1) continue;
      h += f.h;
      n++;
      samples.push([Math.atan2(rz, rx), f.h]);
    }
    // the ring's real circulation (anticlockwise on the map, arrows.ts), whichever way the route
    // goes round (it goes against it, issue #40: tested in arrows.test.ts)
    out.push({ rb, y: n ? h / n : rb.h, dir: RING_CIRCULATION, samples });
  }
  ringCache.set(ctx, out);
  return out;
}

const heightCache = new WeakMap<Ring, (a: number) => number>();

/** Ring surface height by angle: the route's own height where it runs on the ring, eased between. */
export function ringHeight(ring: Ring): (a: number) => number {
  const hit = heightCache.get(ring);
  if (hit) return hit;
  const B = 72;
  const h: (number | null)[] = new Array<number | null>(B).fill(null);
  for (const [a, y] of ring.samples) {
    const k = Math.floor((((a / (2 * Math.PI)) % 1) + 1) % 1 * B);
    h[k] = h[k] === null ? y : (h[k]! + y) / 2;
  }
  const known = h.map((v, k) => (v === null ? -1 : k)).filter((k) => k >= 0);
  const out = h.map((v, k) => {
    if (v !== null) return v;
    if (!known.length) return ring.y;
    let lo = k;
    let hi = k;
    let dl = 0;
    let dh = 0;
    while (h[lo] === null) { lo = (lo - 1 + B) % B; dl++; }
    while (h[hi] === null) { hi = (hi + 1) % B; dh++; }
    return (h[lo]! * dh + h[hi]! * dl) / (dl + dh);
  });
  const fn = (a: number): number => {
    const f = (((a / (2 * Math.PI)) % 1) + 1) % 1 * B;
    const k0 = Math.floor(f) % B;
    const k1 = (k0 + 1) % B;
    const t = f - Math.floor(f);
    return out[k0]! * (1 - t) + out[k1]! * t;
  };
  heightCache.set(ring, fn);
  return fn;
}

/** The ring whose junction domain contains (x, z) (+ margin), or null. Cheap: no partition is built. */
export function junctionRingAt(ctx: CityCtx, x: number, z: number, margin = 0): Ring | null {
  for (const r of ringsOf(ctx)) if (Math.hypot(x - r.rb.cx, z - r.rb.cz) < junctionRadius(r.rb) + margin) return r;
  return null;
}

// --- fields -------------------------------------------------------------------------------------

/** Values on a regular grid, bilinear in between; `fill` outside. */
class Field {
  readonly v: Float32Array;
  constructor(readonly x0: number, readonly z0: number, readonly h: number, readonly nx: number, readonly nz: number, readonly fill: number) {
    this.v = new Float32Array(nx * nz).fill(fill);
  }
  at(x: number, z: number): number {
    const fx = (x - this.x0) / this.h;
    const fz = (z - this.z0) / this.h;
    if (fx < 0 || fz < 0 || fx > this.nx - 1 || fz > this.nz - 1) return this.fill;
    const ix = Math.min(this.nx - 2, Math.floor(fx));
    const iz = Math.min(this.nz - 2, Math.floor(fz));
    const ax = fx - ix;
    const az = fz - iz;
    const i = iz * this.nx + ix;
    const v = this.v;
    return (v[i]! * (1 - ax) + v[i + 1]! * ax) * (1 - az) + (v[i + this.nx]! * (1 - ax) + v[i + this.nx + 1]! * ax) * az;
  }
}

/** A segment with a half width at each end (a tapered capsule); 0 for plain boundary segments. */
interface Seg { ax: number; az: number; bx: number; bz: number; ha: number; hb: number }

/** f = min(f, distance to the segment − its half width) within `band` of each segment. */
function sweep(f: Field, segs: readonly Seg[], band: number): void {
  for (const g of segs) {
    const r = band + Math.max(g.ha, g.hb);
    const ix0 = Math.max(0, Math.floor((Math.min(g.ax, g.bx) - r - f.x0) / f.h));
    const ix1 = Math.min(f.nx - 1, Math.ceil((Math.max(g.ax, g.bx) + r - f.x0) / f.h));
    const iz0 = Math.max(0, Math.floor((Math.min(g.az, g.bz) - r - f.z0) / f.h));
    const iz1 = Math.min(f.nz - 1, Math.ceil((Math.max(g.az, g.bz) + r - f.z0) / f.h));
    const dx = g.bx - g.ax;
    const dz = g.bz - g.az;
    const l2 = dx * dx + dz * dz;
    for (let iz = iz0; iz <= iz1; iz++) {
      const z = f.z0 + iz * f.h;
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = f.x0 + ix * f.h;
        let t = l2 > 0 ? ((x - g.ax) * dx + (z - g.az) * dz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(x - g.ax - dx * t, z - g.az - dz * t) - (g.ha + (g.hb - g.ha) * t);
        const k = iz * f.nx + ix;
        if (d < f.v[k]!) f.v[k] = d;
      }
    }
  }
}

/** Even-odd fill of a closed polygon (flat x, z) into a node mask. */
function fillPoly(mask: Uint8Array, f: Field, poly: readonly number[]): void {
  const n = poly.length / 2;
  let zmin = Infinity;
  let zmax = -Infinity;
  for (let i = 0; i < n; i++) {
    zmin = Math.min(zmin, poly[i * 2 + 1]!);
    zmax = Math.max(zmax, poly[i * 2 + 1]!);
  }
  const iz0 = Math.max(0, Math.ceil((zmin - f.z0) / f.h));
  const iz1 = Math.min(f.nz - 1, Math.floor((zmax - f.z0) / f.h));
  const xs: number[] = [];
  for (let iz = iz0; iz <= iz1; iz++) {
    const z = f.z0 + iz * f.h;
    xs.length = 0;
    for (let i = 0; i < n; i++) {
      const ax = poly[i * 2]!, az = poly[i * 2 + 1]!;
      const bx = poly[((i + 1) % n) * 2]!, bz = poly[((i + 1) % n) * 2 + 1]!;
      if ((az <= z) !== (bz <= z)) xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k]! - f.x0) / f.h));
      const i1 = Math.min(f.nx - 1, Math.floor((xs[k + 1]! - f.x0) / f.h));
      for (let ix = i0; ix <= i1; ix++) mask[iz * f.nx + ix] = 1;
    }
  }
}

/** Signed field of a union of polygons: distance to their edges, negative inside. */
function polyField(f: Field, polys: readonly (readonly number[])[], band: number): void {
  const mask = new Uint8Array(f.nx * f.nz);
  const segs: Seg[] = [];
  for (const p of polys) {
    fillPoly(mask, f, p);
    const n = p.length / 2;
    for (let i = 0; i < n; i++) segs.push({ ax: p[i * 2]!, az: p[i * 2 + 1]!, bx: p[((i + 1) % n) * 2]!, bz: p[((i + 1) % n) * 2 + 1]!, ha: 0, hb: 0 });
  }
  sweep(f, segs, band);
  for (let k = 0; k < f.v.length; k++) if (mask[k]) f.v[k] = -f.v[k]!;
}

/** Marching squares: the segments where a field crosses `level`. */
function contour(f: Field, level: number): Seg[] {
  const out: Seg[] = [];
  const v = f.v;
  const P = (ix: number, iz: number, jx: number, jz: number): [number, number] => {
    const a = v[iz * f.nx + ix]! - level;
    const b = v[jz * f.nx + jx]! - level;
    const t = a / (a - b);
    return [f.x0 + (ix + (jx - ix) * t) * f.h, f.z0 + (iz + (jz - iz) * t) * f.h];
  };
  for (let iz = 0; iz + 1 < f.nz; iz++) {
    for (let ix = 0; ix + 1 < f.nx; ix++) {
      const c0 = v[iz * f.nx + ix]! < level, c1 = v[iz * f.nx + ix + 1]! < level;
      const c2 = v[(iz + 1) * f.nx + ix + 1]! < level, c3 = v[(iz + 1) * f.nx + ix]! < level;
      if (c0 === c1 && c1 === c2 && c2 === c3) continue;
      const pts: [number, number][] = [];
      if (c0 !== c1) pts.push(P(ix, iz, ix + 1, iz));
      if (c1 !== c2) pts.push(P(ix + 1, iz, ix + 1, iz + 1));
      if (c2 !== c3) pts.push(P(ix + 1, iz + 1, ix, iz + 1));
      if (c3 !== c0) pts.push(P(ix, iz + 1, ix, iz));
      for (let k = 0; k + 1 < pts.length; k += 2) out.push({ ax: pts[k]![0], az: pts[k]![1], bx: pts[k + 1]![0], bz: pts[k + 1]![1], ha: 0, hb: 0 });
    }
  }
  return out;
}

const smax = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
};

// --- the partition ------------------------------------------------------------------------------

/** One way of an arm (entry or exit), as the paint and the props need it. */
export interface ArmWay {
  arm: CityRoundaboutArm;
  /** Polyline from the ring outwards (x, z). */
  pts: { x: number; z: number }[];
  entry: boolean;
  /** Carriageway width at the ring and where the street network takes over. */
  w: number;
  wNet: number;
}

/** A median of the route that ends in a nose before the ring. */
export interface MedianEnd {
  /** s of the nose's centre (the strip is full width up to here) and the direction to the ring. */
  sEnd: number;
  dir: 1 | -1;
  /** s of the strip's far end (where the stretch ends or the junction's domain does). */
  sFar: number;
  mid: number;
  hw: number;
  green: boolean;
}

export interface Partition {
  ring: Ring;
  /** Domain radius (the junction owns everything closer to the centre). */
  R: number;
  /** Triangles of each surface (x, z per corner, 3 corners per triangle), indexed by Surface. */
  tris: Float32Array[];
  /** Boundaries between surfaces: ax, az, bx, bz, left surface, right surface (left of a→b). */
  segs: Float32Array;
  /** The surface at (x, z) (0.25 m raster), NONE outside the domain. */
  label(x: number, z: number): Surface;
  /** Base height of the ground at (x, z) (surface heights add SURF_DY). */
  height(x: number, z: number): number;
  medians: MedianEnd[];
  /** Noses of the splitter islands of the arms the route does not take (x, z, outward unit). */
  splitterNoses: { x: number; z: number; ux: number; uz: number }[];
  ways: ArmWay[];
  /** Field values at a point (debugging). */
  fieldsAt(x: number, z: number): Record<string, number>;
  /** Time to build (ms). */
  ms: number;
}

const partCache = new WeakMap<CityCtx, Map<Ring, Partition>>();

/** The partition of a ring's junction (built once per context). */
export function partitionOf(ctx: CityCtx, ring: Ring): Partition {
  let m = partCache.get(ctx);
  if (!m) partCache.set(ctx, (m = new Map()));
  let p = m.get(ring);
  if (!p) m.set(ring, (p = buildPartition(ctx, ring)));
  return p;
}

/** The surface of the junction ground at (x, z), or null outside every junction's domain. */
export function junctionSurfaceAt(ctx: CityCtx, x: number, z: number): Surface | null {
  const r = junctionRingAt(ctx, x, z);
  return r ? partitionOf(ctx, r).label(x, z) : null;
}

/** Point (x, z) and unit direction outwards where a polyline reaches distance d from (cx, cz). */
export function atRadius(pts: readonly { x: number; z: number }[], cx: number, cz: number, d: number): { x: number; z: number; ux: number; uz: number } | null {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const da = Math.hypot(a.x - cx, a.z - cz);
    const db = Math.hypot(b.x - cx, b.z - cz);
    if ((da - d) * (db - d) > 0 && !(i === 0 && da > d)) continue;
    const t = da === db ? 0 : Math.max(0, Math.min(1, (d - da) / (db - da)));
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const s = db < da ? -1 : 1;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, ux: ((b.x - a.x) / l) * s, uz: ((b.z - a.z) / l) * s };
  }
  return null;
}

/** The arm ways of a ring with their entry flag and widths (as the old ring object had them). */
function armWays(ctx: CityCtx, rb: CityRoundabout): ArmWay[] {
  const out: ArmWay[] = [];
  for (const arm of rb.arms) {
    const lines = arm.lines.map((flat) => {
      const pts: { x: number; z: number }[] = [];
      for (let i = 0; i + 1 < flat.length; i += 2) pts.push({ x: flat[i]!, z: flat[i + 1]! });
      return pts;
    });
    const split = arm.splitter && lines.length >= 2;
    lines.forEach((pts, li) => {
      const at = atRadius(pts, rb.cx, rb.cz, rb.rOuter);
      if (!at) return;
      // the inbound way of a split arm is the one on the right of traffic driving in (right-hand traffic)
      const other = split ? lines.find((o) => o !== pts) : undefined;
      const ao = other ? atRadius(other, rb.cx, rb.cz, rb.rOuter) : null;
      const inboundRightX = at.uz, inboundRightZ = -at.ux;
      const entry = arm.flow === "entry" || (arm.flow === "both" && (!split || !ao || (ao.x - at.x) * inboundRightX + (ao.z - at.z) * inboundRightZ < 0));
      const w = Math.max(3.2, split ? (entry ? arm.widthIn : arm.widthOut) || 3.5 : arm.widthIn + arm.widthOut || 6.5);
      const st = ctx.city.streets.find((s) => s.osmWay === (arm.osmWays[li] ?? arm.osmWays[0]));
      const wn = st ? widthOf(st) : { road: w };
      out.push({ arm, pts, entry, w, wNet: Math.max(3, wn.road) });
    });
  }
  return out;
}

const smooth01 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Half width of an arm way at distance d from the ring centre (flaring to the street network's width). */
export function armHalfWidth(rb: CityRoundabout, w: ArmWay, d: number): number {
  return w.w / 2 + (w.wNet / 2 - w.w / 2) * smooth01((d - rb.rOuter - 4) / (ARM_LEN - 4));
}

interface Sample {
  s: number;
  si: number;
  h: number;
  k: number;
  lo: number;
  hi: number;
  cw: [number, number][];
  runRoad: [number, number][];
  run: [number, number][];
  span: [number, number] | null;
  ped: [number, number] | null;
}

function buildPartition(ctx: CityCtx, ring: Ring): Partition {
  const t0 = performance.now();
  const tr = ctx.track;
  const rb = ring.rb;
  const zones = worksZones(ctx);
  const worksHere = (x: number, z: number): boolean => zones.length > 0 && inWorks(ctx, tr.project(x, z, rb.passFromS).s);
  const cx = rb.cx;
  const cz = rb.cz;
  const R = junctionRadius(rb);
  const L = tr.lapLength;
  const hRing = ringHeight(ring);

  // ---- the route through the junction, sampled every DS m of s ----
  const DS = 0.25;
  const len = (((rb.passToS - rb.passFromS) % L) + L) % L;
  const sA = rb.passFromS - 40;
  const sB = rb.passFromS + len + 40;
  const sMid = rb.passFromS + len / 2;
  const f = newFrame();
  const S: Sample[] = [];
  // on the ring itself the pavement is the ring's own (round the closed carriageway), not the
  // route's span carried round the curve (that left stray slabs beyond the runner's sidewalk)
  const ringStretches = new Set(tr.roundabouts.filter((q) => q.id === rb.id).flatMap((q) => q.stretchIndices));
  for (let s = sA; s <= sB + 1e-6; s += DS) {
    const w = ((s % L) + L) % L;
    tr.frameAt(w, f);
    const si = tr.stretchIndexAt(w);
    const lay: LaneLayout = tr.layoutAt(w);
    let lo = lay.left;
    let hi = lay.right;
    for (const c of lay.carriageways) { lo = Math.min(lo, c.from); hi = Math.max(hi, c.to); }
    for (const sw of lay.sidewalks) { lo = Math.min(lo, sw.from); hi = Math.max(hi, sw.to); }
    const runRoad: [number, number][] = [];
    const run: [number, number][] = [];
    lay.offsets.forEach((_, k) => {
      const o = laneOffsetAt(tr, k, w);
      const hw = laneWidthAt(tr, k, w) / 2;
      (lay.kinds[k] === "road" ? runRoad : run).push([o - hw, o + hw]);
    });
    // runnable sidewalks are flush lanes over their whole strip
    for (const sw of lay.sidewalks) if (lay.offsets.some((o, k) => lay.kinds[k] !== "road" && o > sw.from - 0.1 && o < sw.to + 0.1)) run.push([sw.from, sw.to]);
    const ped = lay.carriageways.length === 0;
    const sp = ctx.routeSpan(w);
    S.push({
      s, si, h: f.h, k: f.curvature, lo, hi,
      cw: lay.carriageways.map((c) => [c.from, c.to]),
      runRoad, run,
      span: ped || ringStretches.has(si) ? null : [-pavementOuter(ctx, w, -1), pavementOuter(ctx, w, 1)],
      ped: ped ? [Math.max(sp.lo, lo - 14), Math.min(sp.hi, hi + 14)] : null,
    });
  }
  const nS = S.length;
  // runs of samples on the same stretch (strips are capped at their ends, see `strip`)
  const runOf = new Int32Array(nS);
  const runs: { i0: number; i1: number; s0: number; s1: number }[] = [];
  for (let i = 0; i < nS; i++) {
    if (i === 0 || S[i]!.si !== S[i - 1]!.si) runs.push({ i0: i, i1: i, s0: 0, s1: 0 });
    runs[runs.length - 1]!.i1 = i;
    runOf[i] = runs.length - 1;
  }
  // the exact stretch boundaries (unwrapped like the samples)
  for (const r of runs) {
    const st = tr.stretches[S[r.i0]!.si]!;
    const a = S[r.i0]!.s, b = S[r.i1]!.s;
    const wa = ((a % L) + L) % L, wb = ((b % L) + L) % L;
    r.s0 = a - (((wa - st.fromS) % L) + L) % L;
    r.s1 = b + (((st.toS - wb) % L) + L) % L;
  }

  // ---- track coordinates of the domain on a 1 m grid (projection near the pass) ----
  // (the fields reach MARGIN beyond the domain: the closing must see the shapes continue past its circle)
  const MARGIN = KERB_RETURN + 3;
  const TG = 1;
  const tx0 = Math.floor(cx - R - MARGIN - 2);
  const tz0 = Math.floor(cz - R - MARGIN - 2);
  const tn = Math.ceil(2 * (R + MARGIN + 2)) + 1;
  const TS = new Float64Array(tn * tn);
  const TL = new Float64Array(tn * tn);
  const TH = new Float64Array(tn * tn);
  for (let iz = 0; iz < tn; iz++) for (let ix = 0; ix < tn; ix++) {
    const x = tx0 + ix * TG;
    const z = tz0 + iz * TG;
    const k = iz * tn + ix;
    const d = Math.hypot(x - cx, z - cz);
    if (d > R + MARGIN + 1) {
      TS[k] = NaN;
      TH[k] = hRing(Math.atan2(z - cz, x - cx));
      continue;
    }
    const pr = tr.project(x, z, sMid);
    TS[k] = pr.s;
    TL[k] = pr.lateral;
    // the route's own height across everything it draws (+4 m), easing to the ring's over 6 m
    const hr = hRing(Math.atan2(z - cz, x - cx));
    const i = Math.round((pr.s - sA) / DS);
    if (Math.abs(pr.lateral) > 40 || i < 0 || i >= nS) {
      TH[k] = hr;
      continue;
    }
    const sm = S[i]!;
    const out = Math.max(sm.lo - 4 - pr.lateral, pr.lateral - sm.hi - 4, 0);
    const t = Math.min(1, out / 6);
    TH[k] = sm.h * (1 - t) + hr * t;
  }
  const tAt = (A: Float64Array, x: number, z: number): number => {
    const fx = Math.max(0, Math.min(tn - 1.0001, (x - tx0) / TG));
    const fz = Math.max(0, Math.min(tn - 1.0001, (z - tz0) / TG));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const ax = fx - ix;
    const az = fz - iz;
    const k = iz * tn + ix;
    return (A[k]! * (1 - ax) + A[k + 1]! * ax) * (1 - az) + (A[k + tn]! * (1 - ax) + A[k + tn + 1]! * ax) * az;
  };
  const height = (x: number, z: number): number => tAt(TH, x, z);

  // ---- fields on a 0.25 m grid ----
  const H = 0.25;
  const gx0 = cx - R - MARGIN;
  const gz0 = cz - R - MARGIN;
  const gn = Math.ceil((2 * (R + MARGIN)) / H) + 1;
  const BAND = 10;
  const mk = (): Field => new Field(gx0, gz0, H, gn, gn, BAND);
  const fRunRoad = mk(), fRun = mk(), fGreen = mk(), fHard = mk(), fSplit = mk(), fPed = mk(), fCw = mk(), fSpan = mk();

  // medians of the stretches next to the ring: full width up to a rounded nose before the ring
  const medians: MedianEnd[] = [];
  {
    const ringSt = new Set<number>();
    for (const st of tr.roundabouts) if (st.id === rb.id) for (const i of st.stretchIndices) ringSt.add(i);
    const ringRuns = runs.map((r, ri) => ({ r, ri })).filter(({ r }) => ringSt.has(S[r.i0]!.si));
    const firstRing = ringRuns[0]?.ri ?? -1;
    const lastRing = ringRuns[ringRuns.length - 1]?.ri ?? -1;
    const sides: { ri: number; dir: 1 | -1 }[] = [];
    if (firstRing > 0) sides.push({ ri: firstRing - 1, dir: 1 });
    if (lastRing >= 0 && lastRing + 1 < runs.length) sides.push({ ri: lastRing + 1, dir: -1 });
    for (const { ri, dir } of sides) {
      const run = runs[ri]!;
      const st = tr.stretches[S[run.i0]!.si]!;
      const sec = st.section;
      for (const m of st.layout.median) {
        const hw = (m.to - m.from) / 2;
        const mid = (m.from + m.to) / 2;
        if (hw < 0.4) continue;
        // a median someone runs on stays a lane (the runnable lanes own it)
        const mk2 = sec.medianKind;
        const green = hw * 2 >= 2.2 && sec.bridge === null && (mk2 === null || mk2 === "planting" || mk2 === "promenade" || mk2 === "unmapped");
        // from the stretch's end next to the ring, walk away until the nose clears the ring and the runner's lanes
        const iNear = dir > 0 ? run.i1 : run.i0;
        const iFar = dir > 0 ? run.i0 : run.i1;
        let iEnd = -1;
        for (let i = iNear; dir > 0 ? i >= iFar : i <= iFar; i -= dir) {
          let ok = true;
          for (let a = 0; a <= 8 && ok; a++) {
            const ang = (a / 8) * Math.PI;
            const ds = Math.sin(ang) * hw * dir;
            const dl = -Math.cos(ang) * hw;
            const j = Math.max(0, Math.min(nS - 1, i + Math.round(ds / DS)));
            tr.frameAt(S[j]!.s, f);
            const x = f.x + f.nx * (mid + dl);
            const z = f.z + f.nz * (mid + dl);
            if (Math.hypot(x - cx, z - cz) < rb.rOuter + NOSE_GAP) ok = false;
            // (the median's sides may touch a lane; its nose may not cut into one)
            for (const [l0, l1] of [...S[j]!.runRoad, ...S[j]!.run]) if (mid + dl > l0 + 0.1 && mid + dl < l1 - 0.1) ok = false;
          }
          if (ok) {
            iEnd = i;
            break;
          }
        }
        if (iEnd < 0) continue;
        medians.push({ sEnd: S[iEnd]!.s, dir, sFar: S[iFar]!.s, mid, hw, green });
      }
    }
  }

  const medianAt = (green: boolean, s: number, l: number): number => {
    let best = BAND;
    for (const m of medians) {
      if (m.green !== green) continue;
      const i = Math.max(0, Math.min(nS - 1, Math.round((s - sA) / DS)));
      const scale = Math.max(0.3, 1 - S[i]!.k * l);
      const past = (s - m.sEnd) * m.dir; // > 0 towards the ring
      const v = past > 0 ? Math.hypot(past * scale, l - m.mid) - m.hw : Math.abs(l - m.mid) - m.hw;
      const far = ((m.sFar - s) * m.dir - DS / 2) * scale; // beyond the far end of the stretch
      best = Math.min(best, Math.max(v, far));
    }
    return best;
  };
  for (let iz = 0; iz < gn; iz++) {
    const z = gz0 + iz * H;
    for (let ix = 0; ix < gn; ix++) {
      const x = gx0 + ix * H;
      if (Math.hypot(x - cx, z - cz) > R + MARGIN) continue;
      const s = tAt(TS, x, z);
      if (!Number.isFinite(s)) continue;
      const l = tAt(TL, x, z);
      if (Math.abs(l) > 40) continue;
      const k = iz * gn + ix;
      // the strips (intervals across the route at each sample) as fields: min over the neighbouring
      // stretch runs of max(lateral distance, distance past the run's ends: a sample's overlap for
      // the surfaces, exactly at the boundary for the runner's lanes), metric along s at lateral l
      const i = Math.round((s - sA) / DS);
      if (i >= 0 && i < nS) {
        const r0 = runOf[i]!;
        let vRoad = BAND, vRun = BAND, vCw = BAND, vSpan = BAND, vPed = BAND;
        for (let ri = Math.max(0, r0 - 2); ri <= Math.min(runs.length - 1, r0 + 2); ri++) {
          const run = runs[ri]!;
          const sm = S[Math.max(run.i0, Math.min(run.i1, i))]!;
          const scale = Math.max(0.3, 1 - sm.k * l);
          // (the runner's lanes change kind exactly at the stretch boundary, as the engine's do)
          const cap0 = Math.max(run.s0 - s, s - run.s1) * scale;
          if (cap0 > BAND) continue;
          const capO = Math.max(run.s0 - DS - s, s - run.s1 - DS) * scale;
          const lat = (ivs: readonly (readonly [number, number])[]): number => {
            let v = BAND;
            for (const [a, b] of ivs) v = Math.min(v, Math.max(a - l, l - b));
            return v;
          };
          vRoad = Math.min(vRoad, Math.max(lat(sm.runRoad), cap0));
          vRun = Math.min(vRun, Math.max(lat(sm.run), cap0));
          vCw = Math.min(vCw, Math.max(lat(sm.cw), capO));
          if (sm.span) vSpan = Math.min(vSpan, Math.max(sm.span[0] - l, l - sm.span[1], capO));
          if (sm.ped) vPed = Math.min(vPed, Math.max(sm.ped[0] - l, l - sm.ped[1], capO));
        }
        fRunRoad.v[k] = vRoad;
        fRun.v[k] = vRun;
        fCw.v[k] = vCw;
        fSpan.v[k] = vSpan;
        fPed.v[k] = vPed;
      }
      fGreen.v[k] = medianAt(true, s, l);
      fHard.v[k] = medianAt(false, s, l);
    }
  }

  // ---- the arms the route does not take: tapered capsules, and splitters between their ways ----
  const ways = armWays(ctx, rb);
  const armSegs: Seg[] = [];
  const armOf = (w: ArmWay): boolean => w.arm.onRoute === null;
  for (const w of ways) {
    if (!armOf(w)) continue;
    let prev: { x: number; z: number; h: number } | null = null;
    let last: { x: number; z: number; ux: number; uz: number } | null = null;
    for (let d = Math.max(1, rb.r - 2); d <= R + MARGIN; d += 1) {
      let q = atRadius(w.pts, cx, cz, d);
      if (!q) {
        // a short OSM way: the street goes on (the network draws it beyond the domain), straight on
        if (!last) break;
        q = { x: last.x + last.ux, z: last.z + last.uz, ux: last.ux, uz: last.uz };
        if (Math.hypot(q.x - cx, q.z - cz) <= Math.hypot(last.x - cx, last.z - cz)) break;
      }
      last = q;
      const cur = { x: q.x, z: q.z, h: armHalfWidth(rb, w, d) };
      if (prev) armSegs.push({ ax: prev.x, az: prev.z, bx: cur.x, bz: cur.z, ha: prev.h, hb: cur.h });
      prev = cur;
    }
  }
  const fArm = mk();
  sweep(fArm, armSegs, KERB_RETURN + 2); // (the closing reads it up to KERB_RETURN)
  // carriageways straight across the island (a through-about): road through the middle, the
  // island split into kerbed pieces either side
  const through = rb.through ?? [];
  const fThrough = mk();
  {
    const segs: Seg[] = [];
    for (const t of through) {
      const hw = Math.max(1.6, t.width / 2);
      for (let i = 0; i + 3 < t.line.length; i += 2) segs.push({ ax: t.line[i]!, az: t.line[i + 1]!, bx: t.line[i + 2]!, bz: t.line[i + 3]!, ha: hw, hb: hw });
    }
    sweep(fThrough, segs, KERB_RETURN + 2);
  }
  const splitterNoses: Partition["splitterNoses"] = [];
  {
    const polys: number[][] = [];
    for (const arm of rb.arms) {
      if (!arm.splitter || arm.onRoute !== null) continue;
      const ws = ways.filter((w) => w.arm === arm);
      if (ws.length < 2) continue;
      const [wa, wb] = [ws[0]!, ws[1]!];
      const A0 = atRadius(wa.pts, cx, cz, rb.rOuter + SPLIT_GAP);
      const B0 = atRadius(wb.pts, cx, cz, rb.rOuter + SPLIT_GAP);
      if (!A0 || !B0) continue;
      if (Math.hypot(A0.x - B0.x, A0.z - B0.z) - wa.w / 2 - wb.w / 2 < 1.2) continue;
      const pa: number[] = [];
      const pb: number[] = [];
      for (let d = rb.rOuter + SPLIT_GAP; d <= R + MARGIN; d += 1) {
        const qa = atRadius(wa.pts, cx, cz, d);
        const qb = atRadius(wb.pts, cx, cz, d);
        if (!qa || !qb) break;
        pa.push(qa.x, qa.z);
        pb.push(qb.x, qb.z);
      }
      if (pa.length < 4) continue;
      const poly = [...pa];
      for (let i = pb.length - 2; i >= 0; i -= 2) poly.push(pb[i]!, pb[i + 1]!);
      polys.push(poly);
      const ux = (A0.ux + B0.ux) / 2, uz = (A0.uz + B0.uz) / 2;
      const ul = Math.hypot(ux, uz) || 1;
      splitterNoses.push({ x: (A0.x + B0.x) / 2, z: (A0.z + B0.z) / 2, ux: ux / ul, uz: uz / ul });
    }
    if (polys.length) {
      const between = mk();
      polyField(between, polys, 3);
      // between the two ways, clear of their carriageways by 0.3 m, from SPLIT_GAP beyond the kerb, rounded noses
      for (let iz = 0; iz < gn; iz++) for (let ix = 0; ix < gn; ix++) {
        const k = iz * gn + ix;
        const x = gx0 + ix * H, z = gz0 + iz * H;
        const d = Math.hypot(x - cx, z - cz);
        // (out to the circle: beyond it the network's two streets keep the gap between them)
        fSplit.v[k] = smax(smax(between.v[k]!, 0.3 - fArm.v[k]!, 0.8), rb.rOuter + SPLIT_GAP - d, 1.2);
      }
    }
  }

  // ---- carriageway: closing of ring ∪ arms ∪ route carriageways (kerb returns, no slivers) ----
  const fA = mk();
  for (let iz = 0; iz < gn; iz++) for (let ix = 0; ix < gn; ix++) {
    const k = iz * gn + ix;
    const d = Math.hypot(gx0 + ix * H - cx, gz0 + iz * H - cz);
    fA.v[k] = Math.min(d - rb.rOuter, fArm.v[k]!, fCw.v[k]!, fThrough.v[k]!);
  }
  /** Distance to where E crosses `level`, found on a grid twice as coarse (the contours of these
   *  smooth fields need no more) and sampled back onto the fine grid. */
  const distToLevel = (E: Field, level: number, band: number): Field => {
    const cn = Math.ceil((gn - 1) / 2) + 1;
    const c = new Field(gx0, gz0, H * 2, cn, cn, BAND);
    for (let iz = 0; iz < cn; iz++) for (let ix = 0; ix < cn; ix++) c.v[iz * cn + ix] = E.at(gx0 + ix * H * 2, gz0 + iz * H * 2);
    const D = new Field(gx0, gz0, H * 2, cn, cn, BAND);
    sweep(D, contour(c, level), band);
    const out = mk();
    for (let iz = 0; iz < gn; iz++) for (let ix = 0; ix < gn; ix++) out.v[iz * gn + ix] = D.at(gx0 + ix * H, gz0 + iz * H);
    return out;
  };
  const fC = distToLevel(fA, KERB_RETURN, KERB_RETURN + 1.5);
  for (let k = 0; k < fC.v.length; k++) fC.v[k] = fA.v[k]! < KERB_RETURN ? KERB_RETURN - fC.v[k]! : fA.v[k]!;
  // pavement: round every carriageway, and the route's own span
  const fPave = mk();
  for (let k = 0; k < fPave.v.length; k++) fPave.v[k] = Math.min(fSpan.v[k]!, fC.v[k]! - WALK);

  // ---- raised surfaces: what is left of each after the surfaces above it, opened (no slivers) ----
  /** Morphological opening of the region {E ≤ 0} with radius r: parts thinner than 2r disappear. */
  const opened = (E: Field, r: number): Field => {
    const D = distToLevel(E, -r, r + 1.5);
    for (let k = 0; k < D.v.length; k++) D.v[k] = E.v[k]! < -r ? E.v[k]! : D.v[k]! - r;
    return D;
  };
  // the central island: the disk inside the inner kerb less the through carriageways, its corners
  // rounded and its slivers (a thin strip between two through carriageways) left as road
  const eIsland = mk();
  for (let iz = 0; iz < gn; iz++) for (let ix = 0; ix < gn; ix++) {
    const k = iz * gn + ix;
    eIsland.v[k] = Math.max(Math.hypot(gx0 + ix * H - cx, gz0 + iz * H - cz) - rb.rInner, -fThrough.v[k]!);
  }
  const oIsland = through.length ? opened(eIsland, ISLAND_CORNER) : eIsland;
  // A splitter the runner's lanes leave only a scrap of (a disc of kerb in the middle of the road,
  // playtest of 4 December 2026) is not built at all.
  {
    const seen = new Uint8Array(gn * gn);
    for (let k0 = 0; k0 < gn * gn; k0++) {
      if (seen[k0] || fSplit.v[k0]! > 0) continue;
      const comp: number[] = [k0];
      seen[k0] = 1;
      let kept = 0;
      for (let q = 0; q < comp.length; q++) {
        const k = comp[q]!;
        if (Math.max(1 - fRun.v[k]!, 1 - fRunRoad.v[k]!, -fGreen.v[k]!, -fHard.v[k]!) <= 0) kept++;
        const ix = k % gn;
        for (const nk of [ix > 0 ? k - 1 : -1, ix < gn - 1 ? k + 1 : -1, k - gn, k + gn]) {
          if (nk < 0 || nk >= gn * gn || seen[nk] || fSplit.v[nk]! > 0) continue;
          seen[nk] = 1;
          comp.push(nk);
        }
      }
      if (kept * H * H < SPLIT_MIN_AREA) for (const k of comp) fSplit.v[k] = 1;
    }
  }
  const eGreen = mk(), eHard = mk(), eSplit = mk(), ePave = mk();
  for (let iz = 0; iz < gn; iz++) for (let ix = 0; ix < gn; ix++) {
    const k = iz * gn + ix;
    const d = Math.hypot(gx0 + ix * H - cx, gz0 + iz * H - cz);
    const above = Math.max(-fRunRoad.v[k]!, -oIsland.v[k]!, -fRun.v[k]!);
    eGreen.v[k] = Math.max(fGreen.v[k]!, above);
    eHard.v[k] = Math.max(fHard.v[k]!, above, -fGreen.v[k]!);
    // a splitter keeps 1 m of road between itself and the runner's lanes (no strip of road thinner
    // than the mesh can draw between a kerb and a runnable lane)
    eSplit.v[k] = Math.max(fSplit.v[k]!, above, -fGreen.v[k]!, -fHard.v[k]!, 1 - fRun.v[k]!, 1 - fRunRoad.v[k]!);
    ePave.v[k] = Math.max(fPave.v[k]!, above, -fGreen.v[k]!, -fHard.v[k]!, -fSplit.v[k]!, rb.rOuter - d, -fPed.v[k]!, -fC.v[k]!);
  }
  const oGreen = opened(eGreen, 0.4);
  const oHard0 = opened(eHard, 0.4);
  // splitter tips are rounded off at 0.9 m: no needle points
  const oSplit = opened(eSplit, 0.9);
  const oHard = mk();
  for (let k = 0; k < oHard.v.length; k++) oHard.v[k] = Math.min(oHard0.v[k]!, oSplit.v[k]!);
  const oPave = opened(ePave, 0.6);

  // ---- labels ----
  const fields = [fRunRoad, fRun, oGreen, oHard, fPed, fC, fPave, oPave];
  const labelField = (x: number, z: number): Surface => {
    const d = Math.hypot(x - cx, z - cz);
    // (beyond the domain circle too: the mesh is clipped to the circle exactly afterwards)
    if (fRunRoad.at(x, z) <= 0) return SURF.ROAD;
    if (d < rb.rInner) return oIsland.at(x, z) <= 0 ? SURF.ISLAND : SURF.ROAD;
    // the ground under a path lane is what it really is: a carriageway stays asphalt where a
    // pavement lane blends across it (issue #47; the borders carry "runnable" there)
    if ((fC.at(x, z) <= 0 || d < rb.rOuter) && oGreen.at(x, z) > 0 && oHard.at(x, z) > 0) return SURF.ROAD;
    // (a works zone: the corridor runs along a street there, on its asphalt: works.ts)
    if (fRun.at(x, z) <= 0 && worksHere(x, z)) return SURF.ROAD;
    if (fRun.at(x, z) <= 0) return SURF.RUN;
    if (oGreen.at(x, z) <= 0) return SURF.GREEN;
    if (oHard.at(x, z) <= 0) return SURF.HARD;
    if (d < rb.rOuter) return SURF.ROAD;
    if (fPed.at(x, z) <= 0) return SURF.PED;
    if (fC.at(x, z) <= 0) return SURF.ROAD;
    if (oPave.at(x, z) <= 0) return SURF.PAVE;
    // a sliver of a raised surface removed by an opening: the carriageway it borders, else nothing
    const island = fGreen.at(x, z) <= 0 || fHard.at(x, z) <= 0 || fSplit.at(x, z) <= 0;
    // (a pavement sliver beside a runnable lane joins the lane's flush paving)
    if (!island && fPave.at(x, z) <= 0 && fRun.at(x, z) < 1) return SURF.RUN;
    if ((island || fPave.at(x, z) <= 0) && fC.at(x, z) < WALK) return SURF.ROAD;
    // (the inside of an island cut back from a runnable lane, away from any carriageway: paved)
    if (island) return SURF.HARD;
    return SURF.NONE;
  };
  /** No boundary of any field within r of (x, z) (the fields are distance bounds). */
  const uniform = (x: number, z: number, r: number): boolean => {
    const d = Math.hypot(x - cx, z - cz);
    if (Math.abs(d - R) < r || Math.abs(d - rb.rInner) < r || Math.abs(d - rb.rOuter) < r) return false;
    if (through.length && d < rb.rInner + r && Math.abs(oIsland.at(x, z)) < r * 1.6) return false;
    for (const fl of fields) if (Math.abs(fl.at(x, z)) < r * 1.6) return false;
    if (Math.abs(fRun.at(x, z) - 1) < r * 1.6 || Math.abs(fC.at(x, z) - WALK) < r * 1.6 || Math.abs(fGreen.at(x, z)) < r * 1.6 || Math.abs(fHard.at(x, z)) < r * 1.6 || Math.abs(fSplit.at(x, z)) < r * 1.6) return false;
    return true;
  };

  // ---- last guard against slivers: raised pieces under 1.5 m² become the surface round them ----
  const raster = new Uint8Array(gn * gn);
  for (let iz = 0; iz < gn; iz++) for (let ix = 0; ix < gn; ix++) {
    const x = gx0 + ix * H, z = gz0 + iz * H;
    // (only the domain: the raster is read inside it)
    if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < (R + 1) * (R + 1)) raster[iz * gn + ix] = labelField(x, z);
  }
  const override = new Uint8Array(gn * gn).fill(255);
  {
    const seen = new Uint8Array(gn * gn);
    for (let k0 = 0; k0 < gn * gn; k0++) {
      const L0 = raster[k0]!;
      if (seen[k0] || !isRaised(L0) || L0 === SURF.ISLAND) continue;
      const cells: number[] = [];
      const stack = [k0];
      seen[k0] = 1;
      const around = new Map<number, number>();
      while (stack.length) {
        const k = stack.pop()!;
        cells.push(k);
        const i = k % gn, j = (k / gn) | 0;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a >= gn || b >= gn) continue;
          const kk = b * gn + a;
          if (raster[kk] !== L0) {
            around.set(raster[kk]!, (around.get(raster[kk]!) ?? 0) + 1);
            continue;
          }
          if (seen[kk]) continue;
          seen[kk] = 1;
          stack.push(kk);
        }
      }
      if (cells.length * H * H >= 1.5) continue;
      let to = SURF.ROAD as number;
      let best = -1;
      for (const [l, c] of around) if (c > best && l !== SURF.NONE) { best = c; to = l; }
      for (const k of cells) {
        const i = k % gn, j = (k / gn) | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const a = i + di, b = j + dj;
          if (a >= 0 && b >= 0 && a < gn && b < gn) override[b * gn + a] = to;
        }
      }
    }
  }
  const labelAt = (x: number, z: number): Surface => {
    const l = labelField(x, z);
    if (!isRaised(l)) return l;
    const o = override[Math.round((z - gz0) / H) * gn + Math.round((x - gx0) / H)];
    return o !== undefined && o !== 255 ? (o as Surface) : l;
  };
  /** A 4 m cell with an overridden piece in it is never uniform. */
  const overridden = (x: number, z: number, r: number): boolean => {
    for (let iz = Math.max(0, Math.floor((z - r - gz0) / H)); iz <= Math.min(gn - 1, Math.ceil((z + r - gz0) / H)); iz++)
      for (let ix = Math.max(0, Math.floor((x - r - gx0) / H)); ix <= Math.min(gn - 1, Math.ceil((x + r - gx0) / H)); ix++) if (override[iz * gn + ix] !== 255) return true;
    return false;
  };

  // ---- mesh: multi-label marching triangles ----
  const out: number[][] = Array.from({ length: 8 }, () => []);
  const segs: number[] = [];
  const MAC = 4;
  const MIC = 1;
  const SUB = MAC / MIC;
  const mx0 = Math.floor((cx - R) / MAC) * MAC;
  const mz0 = Math.floor((cz - R) / MAC) * MAC;
  const mn = Math.ceil((cx + R - mx0) / MAC) + 1;
  // macro cells: -2 outside, -1 subdivided, else the uniform label
  const macro = new Int8Array(mn * mn).fill(-2);
  for (let j = 0; j < mn; j++) for (let i = 0; i < mn; i++) {
    const x = mx0 + (i + 0.5) * MAC;
    const z = mz0 + (j + 0.5) * MAC;
    if (Math.hypot(x - cx, z - cz) - MAC * 0.75 > R) continue; // (cells the circle cuts are subdivided: uniform() checks it)
    macro[j * mn + i] = uniform(x, z, MAC * 0.72) && !overridden(x, z, MAC * 0.6) ? labelAt(x, z) : -1;
  }
  const isSub = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < mn && j < mn && macro[j * mn + i] === -1;
  /** Where segment a→b crosses the domain circle (a inside, b outside). */
  const onCircle = (ax: number, az: number, bx: number, bz: number): [number, number] => {
    const dx = bx - ax, dz = bz - az;
    const fx = ax - cx, fz = az - cz;
    const A = dx * dx + dz * dz, B = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - R * R;
    const t = Math.max(0, Math.min(1, (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A)));
    return [ax + dx * t, az + dz * t];
  };
  const inR = (x: number, z: number): boolean => (x - cx) * (x - cx) + (z - cz) * (z - cz) <= R * R;
  const tri = (lab: number, ax: number, az: number, bx: number, bz: number, qx: number, qz: number): void => {
    if (lab === SURF.NONE) return;
    const ia = inR(ax, az), ib = inR(bx, bz), iq = inR(qx, qz);
    if (!(ia && ib && iq)) {
      if (!ia && !ib && !iq) return;
      // clip to the domain circle (exact crossings on each edge: neighbours share them)
      const v: [number, number, boolean][] = [[ax, az, ia], [bx, bz, ib], [qx, qz, iq]];
      const pts: number[] = [];
      for (let k = 0; k < 3; k++) {
        const [px, pz, pin] = v[k]!;
        const [nx, nz, nin] = v[(k + 1) % 3]!;
        if (pin) pts.push(px, pz);
        if (pin !== nin) {
          const c = pin ? onCircle(px, pz, nx, nz) : onCircle(nx, nz, px, pz);
          pts.push(c[0], c[1]);
        }
      }
      for (let k = 1; k + 1 < pts.length / 2; k++) emit(lab, pts[0]!, pts[1]!, pts[k * 2]!, pts[k * 2 + 1]!, pts[k * 2 + 2]!, pts[k * 2 + 3]!);
      return;
    }
    emit(lab, ax, az, bx, bz, qx, qz);
  };
  const emit = (lab: number, ax: number, az: number, bx: number, bz: number, qx: number, qz: number): void => {
    // counter-clockwise seen from above (+y): (b − a) × (c − a) has y > 0
    const cyv = (bz - az) * (qx - ax) - (bx - ax) * (qz - az);
    if (Math.abs(cyv) < 2e-4) return; // (degenerate: a crossing on a lattice corner)
    if (cyv > 0) out[lab]!.push(ax, az, bx, bz, qx, qz);
    else out[lab]!.push(ax, az, qx, qz, bx, bz);
  };
  const poly = (lab: number, pts: number[]): void => {
    for (let k = 1; k + 1 < pts.length / 2; k++) tri(lab, pts[0]!, pts[1]!, pts[k * 2]!, pts[k * 2 + 1]!, pts[k * 2 + 2]!, pts[k * 2 + 3]!);
  };
  // labels of the micro lattice (corners every 1 m, centres in between): a cache on a 0.5 m lattice
  const ln = mn * SUB * 2 + 1;
  const latCache = new Int8Array(ln * ln).fill(-1);
  const lat = (qi: number, qj: number): number => {
    const k = qj * ln + qi;
    let v = latCache[k]!;
    if (v < 0) {
      v = labelAt(mx0 + qi * (MIC / 2), mz0 + qj * (MIC / 2));
      latCache[k] = v;
    }
    return v;
  };
  // crossing points on lattice edges, shared by both sides (bisection from the canonical end)
  const cross = new Map<number, [number, number]>();
  const crossAt = (ai: number, aj: number, bi: number, bj: number): [number, number] => {
    const ka = aj * ln + ai;
    const kb = bj * ln + bi;
    const key = ka < kb ? ka * ln * ln + kb : kb * ln * ln + ka;
    const hit = cross.get(key);
    if (hit) return hit;
    const [pi, pj, qi, qj] = ka < kb ? [ai, aj, bi, bj] : [bi, bj, ai, aj];
    const px = mx0 + pi * (MIC / 2), pz = mz0 + pj * (MIC / 2);
    const qx = mx0 + qi * (MIC / 2), qz = mz0 + qj * (MIC / 2);
    const la = lat(pi, pj);
    let lo = 0;
    let hi = 1;
    for (let it = 0; it < 12; it++) {
      const m = (lo + hi) / 2;
      if (labelAt(px + (qx - px) * m, pz + (qz - pz) * m) === la) lo = m;
      else hi = m;
    }
    const t = (lo + hi) / 2;
    const p: [number, number] = [px + (qx - px) * t, pz + (qz - pz) * t];
    cross.set(key, p);
    return p;
  };
  const seg = (a: [number, number], b: [number, number], lLeftRef: number, refX: number, refZ: number, lOther: number): void => {
    // which side of a→b is the reference point (carrying label lLeftRef)?
    const side = (b[0] - a[0]) * (refZ - a[1]) - (b[1] - a[1]) * (refX - a[0]);
    // left of a→b in x/z with y up: cross > 0 is to the right when looking from above with z down;
    // store consistently as "the label on the side where the cross product is positive" first
    // (only the part inside the domain circle)
    const ia = inR(a[0], a[1]), ib = inR(b[0], b[1]);
    if (!ia && !ib) return;
    if (!ia) a = onCircle(b[0], b[1], a[0], a[1]);
    if (!ib) b = onCircle(a[0], a[1], b[0], b[1]);
    if (side > 0) segs.push(a[0], a[1], b[0], b[1], lLeftRef, lOther);
    else segs.push(a[0], a[1], b[0], b[1], lOther, lLeftRef);
  };
  const P = (qi: number, qj: number): [number, number] => [mx0 + qi * (MIC / 2), mz0 + qj * (MIC / 2)];
  /** One triangle of the lattice (vertex lattice coordinates), split by its labels. */
  const march = (v: [number, number][]): void => {
    const l = v.map(([i, j]) => lat(i, j));
    const [l0, l1, l2] = l as [number, number, number];
    const p = v.map(([i, j]) => P(i, j));
    if (l0 === l1 && l1 === l2) {
      tri(l0, p[0]![0], p[0]![1], p[1]![0], p[1]![1], p[2]![0], p[2]![1]);
      return;
    }
    if (l0 !== l1 && l1 !== l2 && l0 !== l2) {
      const c01 = crossAt(v[0]![0], v[0]![1], v[1]![0], v[1]![1]);
      const c12 = crossAt(v[1]![0], v[1]![1], v[2]![0], v[2]![1]);
      const c20 = crossAt(v[2]![0], v[2]![1], v[0]![0], v[0]![1]);
      const m: [number, number] = [(p[0]![0] + p[1]![0] + p[2]![0]) / 3, (p[0]![1] + p[1]![1] + p[2]![1]) / 3];
      poly(l0, [p[0]![0], p[0]![1], c01[0], c01[1], m[0], m[1], c20[0], c20[1]]);
      poly(l1, [p[1]![0], p[1]![1], c12[0], c12[1], m[0], m[1], c01[0], c01[1]]);
      poly(l2, [p[2]![0], p[2]![1], c20[0], c20[1], m[0], m[1], c12[0], c12[1]]);
      seg(c01, m, l0, p[0]![0], p[0]![1], l1);
      seg(c12, m, l1, p[1]![0], p[1]![1], l2);
      seg(c20, m, l2, p[2]![0], p[2]![1], l0);
      return;
    }
    // two labels: the odd vertex o and the pair a, b
    const o = l0 !== l1 && l0 !== l2 ? 0 : l1 !== l0 && l1 !== l2 ? 1 : 2;
    const a = (o + 1) % 3;
    const b = (o + 2) % 3;
    const ca = crossAt(v[o]![0], v[o]![1], v[a]![0], v[a]![1]);
    const cb = crossAt(v[o]![0], v[o]![1], v[b]![0], v[b]![1]);
    poly(l[o]!, [p[o]![0], p[o]![1], ca[0], ca[1], cb[0], cb[1]]);
    poly(l[a]!, [ca[0], ca[1], p[a]![0], p[a]![1], p[b]![0], p[b]![1], cb[0], cb[1]]);
    seg(ca, cb, l[o]!, p[o]![0], p[o]![1], l[a]!);
  };
  for (let j = 0; j < mn; j++) for (let i = 0; i < mn; i++) {
    const m = macro[j * mn + i]!;
    if (m === -2) continue;
    const bi = i * SUB * 2;
    const bj = j * SUB * 2;
    if (m >= 0) {
      if (m === SURF.NONE) continue;
      // a uniform cell: its corners, plus the 1 m points on edges shared with subdivided cells (no T-junctions)
      const ring: number[] = [];
      const edge = (si: number, sj: number, di: number, dj: number, nb: boolean): void => {
        for (let k = 0; k < (nb ? SUB : 1); k++) {
          const [x, z] = P(si + di * k * 2, sj + dj * k * 2);
          ring.push(x, z);
        }
      };
      const E = SUB * 2;
      edge(bi, bj, 1, 0, isSub(i, j - 1));
      edge(bi + E, bj, 0, 1, isSub(i + 1, j));
      edge(bi + E, bj + E, -1, 0, isSub(i, j + 1));
      edge(bi, bj + E, 0, -1, isSub(i - 1, j));
      if (ring.length === 8) poly(m, ring);
      else {
        const [mxc, mzc] = P(bi + SUB, bj + SUB);
        const n = ring.length / 2;
        for (let k = 0; k < n; k++) tri(m, mxc, mzc, ring[k * 2]!, ring[k * 2 + 1]!, ring[((k + 1) % n) * 2]!, ring[((k + 1) % n) * 2 + 1]!);
      }
      continue;
    }
    for (let v = 0; v < SUB; v++) for (let u = 0; u < SUB; u++) {
      const qi = bi + u * 2;
      const qj = bj + v * 2;
      const c: [number, number][] = [[qi, qj], [qi + 2, qj], [qi + 2, qj + 2], [qi, qj + 2]];
      const ce: [number, number] = [qi + 1, qj + 1];
      const lc = lat(ce[0], ce[1]);
      if (c.every(([a, b]) => lat(a, b) === lc)) {
        if (lc === SURF.NONE) continue;
        const pts = c.flatMap(([a, b]) => P(a, b));
        poly(lc, pts);
        continue;
      }
      for (let e = 0; e < 4; e++) march([c[e]!, c[(e + 1) % 4]!, ce]);
    }
  }

  // ---- the label raster kept for queries (props, tests) ----
  const RN = gn;
  for (let k = 0; k < raster.length; k++) if (override[k] !== 255 && isRaised(raster[k]!)) raster[k] = override[k]!;
  const label = (x: number, z: number): Surface => {
    if (Math.hypot(x - cx, z - cz) >= R) return SURF.NONE;
    const ix = Math.round((x - gx0) / H);
    const iz = Math.round((z - gz0) / H);
    if (ix < 0 || iz < 0 || ix >= RN || iz >= RN) return SURF.NONE;
    return raster[iz * RN + ix] as Surface;
  };
  void fields;
  return {
    ring, R,
    tris: out.map((a) => new Float32Array(a)),
    segs: new Float32Array(segs),
    label, height, medians, splitterNoses, ways,
    fieldsAt: (x: number, z: number) => ({ runRoad: fRunRoad.at(x, z), run: fRun.at(x, z), green: fGreen.at(x, z), oGreen: oGreen.at(x, z), hard: fHard.at(x, z), split: fSplit.at(x, z), oHard: oHard.at(x, z), ped: fPed.at(x, z), C: fC.at(x, z), pave: fPave.at(x, z), oPave: oPave.at(x, z), exact: labelAt(x, z), field: labelField(x, z) }),
    ms: performance.now() - t0,
  };
}

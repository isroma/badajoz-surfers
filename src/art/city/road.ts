/**
 * The route's road surface for one chunk, drawn from the lane layouts: carriageways (asphalt,
 * setts or pavers per the section's surface), granite kerbs, hydraulic-tile pavements out to the
 * facades, medians (planted, or a runnable promenade), pedestrian streets, roundabout islands,
 * and Spanish road markings (lane lines, give-way at roundabout entries, zebras at the real
 * crossings, stop lines at signals, bus-stop zigzags, arrows), manholes and kerb drains.
 */
import * as THREE from "three";
import type { CitySection } from "../../city/data";
import { Bag, TS, samples } from "./bag";
import { SURFACE_COLOUR, flatMaterial, groundMaterial, paintMaterial, solidGroundMaterial } from "./cmats";
import type { CityCtx } from "./context";
import { hash01 } from "./shared";
import { laneOffsetAt, laneWidthAt } from "../../game/lanes";
import { clipOutsideJunctions, inRingFootprint } from "./roundabouts";
import { junctionRadius, junctionRingAt } from "./junctions";
import { inMouth, inThrough, mouthKeep, mouthsOf } from "./mouths";
import { GROUND_SCALE, type GroundName } from "./textures";
import { ART, PAL } from "../palette";
import type { LaneLayout, TrackStretch } from "./track";
import { reportArrow } from "./arrows";
import { inWorks } from "./works";
import { pointInFlat } from "./geo";

export const KERB = 0.13;
/** Lane and kerb geometry eases over this length after a stretch boundary (src/city TRANSITION_LENGTH). */
const TRANSITION = 12;

const WHITE = new THREE.Color(0xf2f0ea);
const YELLOW = new THREE.Color(0xffffff); // bus-stop zigzags in white: sun yellow is reserved for guidance
const C1 = new THREE.Color(1, 1, 1);
/** Height of a runnable sidewalk: flush with the road (just above it). */
const FLUSH = 0.035;
/** Top of a deck's edge beam over the road (m): level with the fascia's top in landmarks.ts. */
const DECK_EDGE = 0.25;
/** Tint of pavements that are not runnable: lighter than the pavement colour, so they recede. */
const WALK_OFF = new THREE.Color(1.03, 1.045, 1.07);

/** Per-sample pavement extents, kept for the furniture (lamps at the kerb, terraces). */
export interface EdgeSample {
  s: number;
  /** Outer pavement limits (lateral), left (< 0) and right (> 0). */
  outerL: number;
  outerR: number;
  /** Kerb lines of the outermost carriageways (or the paved strip of pedestrian streets). */
  kerbL: number;
  kerbR: number;
  bridge: boolean;
  pedestrian: boolean;
  layout: LaneLayout;
}

function surfaceOf(sec: CitySection, zone: string): GroundName {
  // the flat style: carriageways are road colour whatever their paving; pedestrian ways are the runnable path colour
  void zone;
  return sec.pedestrian ? "slabs" : "asphalt";
}

class RoadPainter {
  constructor(readonly bag: Bag, readonly ts: TS, readonly wide: (s: number) => LaneLayout = (s) => ts.track.layoutAt(s)) {}
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly d = new THREE.Vector3();

  /** Horizontal strip between laterals l0 < l1 (per sample functions allowed) at height y. */
  /** The accumulator for a surface: road-side surfaces all go to the road atlas (one draw call). */
  private accFor(mat: THREE.Material): { acc: ReturnType<Bag["acc"]>; tint: THREE.Color } {
    // every road-side surface goes into the one flat material, its palette colour in the vertices
    const surf = mat.userData["surface"] as GroundName | undefined;
    if (!surf) return { acc: this.bag.acc(mat), tint: C1 };
    return { acc: this.bag.acc(flatMaterial()), tint: new THREE.Color(SURFACE_COLOUR[surf]) };
  }

  strip(mat: THREE.Material, ss: number[], l0: number | ((s: number) => number), l1: number | ((s: number) => number), yIn: number | ((s: number) => number), scale: number, col = C1, colOuter?: THREE.Color): void {
    const Y = typeof yIn === "number" ? () => yIn : yIn;
    const { acc, tint } = this.accFor(mat);
    col = col.clone().multiply(tint);
    if (colOuter) colOuter = colOuter.clone().multiply(tint);
    const L0 = typeof l0 === "number" ? () => l0 : l0;
    const L1 = typeof l1 === "number" ? () => l1 : l1;
    for (let i = 0; i + 1 < ss.length; i++) {
      const s0 = ss[i]!;
      const s1 = ss[i + 1]!;
      const p0 = this.ts.p(s0, L0(s0), Y(s0), this.a);
      const p1 = this.ts.p(s0, L1(s0), Y(s0), this.b);
      const p2 = this.ts.p(s1, L1(s1), Y(s1), this.c);
      const p3 = this.ts.p(s1, L0(s1), Y(s1), this.d);
      if (L1(s0) - L0(s0) < 0.01 && L1(s1) - L0(s1) < 0.01) continue;
      if (this.hole !== null && this.hole((s0 + s1) / 2, (L0((s0 + s1) / 2) + L1((s0 + s1) / 2)) / 2, Y((s0 + s1) / 2) >= 0.1)) continue;
      const uv = (p: THREE.Vector3): [number, number] => [p.x / scale, p.z / scale];
      const cxq = (p0.x + p1.x + p2.x + p3.x) / 4;
      const czq = (p0.z + p1.z + p2.z + p3.z) / 4;
      if (this.exclude !== null && this.exclude(cxq, czq, 10)) {
        // near a junction: cut the strip across into ≤ 1.5 m pieces so it stops exactly at the
        // junction's domain circle (a wide piece dropped whole left bare ground at the mouths)
        const w = Math.max(L1(s0) - L0(s0), L1(s1) - L0(s1));
        const k = Math.max(1, Math.ceil(w / 1.5));
        for (let j = 0; j < k; j++) {
          const la = (t: number, s: number): number => L0(s) + (L1(s) - L0(s)) * t;
          const q0 = this.ts.p(s0, la(j / k, s0), Y(s0));
          const q1 = this.ts.p(s0, la((j + 1) / k, s0), Y(s0));
          const q2 = this.ts.p(s1, la((j + 1) / k, s1), Y(s1));
          const q3 = this.ts.p(s1, la(j / k, s1), Y(s1));
          const cOut = j === 0 ? colOuter ?? col : col;
          if (!this.offRoad && this.exclude !== null) {
            // stop exactly at the junction's domain circle (no sliver of bare ground, no overlap)
            const poly = clipOutsideJunctions(this.ctxRef!, [q0, q1, q2, q3]);
            if (poly !== null) {
              for (let t = 1; t + 1 < poly.length; t++) {
                const A = poly[0]!, B = poly[t]!, C = poly[t + 1]!;
                const nn = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
                if (nn.y > 0) acc.tri(A, B, C, uv(A), uv(B), uv(C), cOut, UP);
                else acc.tri(A, C, B, uv(A), uv(C), uv(B), cOut, UP);
              }
              continue;
            }
          }
          acc.quad(q0, q1, q2, q3, uv(q0), uv(q1), uv(q2), uv(q3), cOut, col, col, cOut, UP);
        }
        continue;
      }
      if (this.owned(cxq, czq, p0, p1, p2, p3)) continue;
      acc.quad(p0, p1, p2, p3, uv(p0), uv(p1), uv(p2), uv(p3), colOuter ?? col, col, col, colOuter ?? col, UP);
    }
  }

  /** Vertical face at lateral l from y0 to y1, facing +n (dir 1) or -n (dir -1). */
  face(mat: THREE.Material, ss: number[], l: number | ((s: number) => number), y0: number, y1: number, dir: 1 | -1, col = C1): void {
    const { acc, tint } = this.accFor(mat);
    col = col.clone().multiply(tint);
    const Lf = typeof l === "number" ? () => l : l;
    for (let i = 0; i + 1 < ss.length; i++) {
      const s0 = ss[i]!;
      const s1 = ss[i + 1]!;
      if (this.hole !== null && this.hole((s0 + s1) / 2, Lf((s0 + s1) / 2), y1 >= 0.1)) continue;
      const a = this.ts.p(s0, Lf(s0), y0, this.a);
      const b = this.ts.p(s1, Lf(s1), y0, this.b);
      const c = this.ts.p(s1, Lf(s1), y1, this.c);
      const d = this.ts.p(s0, Lf(s0), y1, this.d);
      let u0 = s0 / 2;
      let u1 = s1 / 2;
      if (this.ctxRef) {
        // stop exactly at a junction's domain circle (the junction draws its own kerbs inside)
        const ja = junctionRingAt(this.ctxRef, a.x, a.z);
        const jb = junctionRingAt(this.ctxRef, b.x, b.z);
        if (ja && jb) continue;
        const jr = ja ?? jb;
        if (jr) {
          const R = junctionRadius(jr.rb);
          const da = Math.hypot(a.x - jr.rb.cx, a.z - jr.rb.cz);
          const db = Math.hypot(b.x - jr.rb.cx, b.z - jr.rb.cz);
          const t = Math.max(0, Math.min(1, (R - da) / (db - da || 1)));
          if (ja) {
            a.lerp(b, t);
            d.lerp(c, t);
            u0 += (u1 - u0) * t;
          } else {
            b.lerpVectors(a, b, t);
            c.lerpVectors(d, c, t);
            u1 = u0 + (u1 - u0) * t;
          }
        }
      }
      if (dir > 0) acc.quad(a, b, c, d, [u0, y0], [u1, y0], [u1, y1], [u0, y1], col);
      else acc.quad(b, a, d, c, [u1, y0], [u0, y0], [u0, y1], [u1, y1], col);
    }
  }

  /** Granite kerb: top strip + face down to the road. `dir` = which way the face looks. */
  kerb(ss: number[], l: number | ((s: number) => number), dir: 1 | -1, low = 0, high = KERB): void {
    const g = solidGroundMaterial("granite");
    const Lf = typeof l === "number" ? () => l : l;
    const w = 0.22;
    this.face(g, ss, Lf, low, high, dir, new THREE.Color(0.82, 0.8, 0.77));
    this.strip(g, ss, (s) => (dir > 0 ? Lf(s) - w : Lf(s)), (s) => (dir > 0 ? Lf(s) : Lf(s) + w), high + 0.012, 1.2, new THREE.Color(0.92, 0.9, 0.86));
  }

  /** Raised ground the route leaves out (side-street mouths: mouths.ts), by (s, lateral, raised). */
  hole: ((s: number, l: number, raised: boolean) => boolean) | null = null;

  /** A vertical face across the route at s from lateral l0 to l1, looking along +s (dirS 1) or −s. */
  crossFace(mat: THREE.Material, s: number, l0: number, l1: number, y0: number, y1: number, dirS: 1 | -1, col = C1): void {
    const { acc, tint } = this.accFor(mat);
    const c = col.clone().multiply(tint);
    const f = this.ts.f(s);
    const A = this.ts.p(s, l0, y0), B = this.ts.p(s, l1, y0), C = this.ts.p(s, l1, y1), D = this.ts.p(s, l0, y1);
    // (a junction draws its own kerbs inside its domain)
    if (this.exclude !== null && (this.exclude(A.x, A.z, 0.3) || this.exclude(B.x, B.z, 0.3))) return;
    // (b − a) × (d − a) is the quad's normal: flip the winding when it does not look along dirS
    const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(D, A));
    if ((n.x * f.tx + n.z * f.tz) * dirS > 0) acc.quad(A, B, C, D, [l0, y0], [l1, y0], [l1, y1], [l0, y1], c);
    else acc.quad(B, A, D, C, [l1, y0], [l0, y0], [l0, y1], [l1, y1], c);
  }

  /** Ground the junctions own (inside a junction's domain the route draws no ground: junctions.ts). */
  exclude: ((x: number, z: number, margin: number) => boolean) | null = null;
  /** Paint stops at a ring's footprint (the ring object paints its own lanes inside). */
  paintExclude: ((x: number, z: number, margin: number) => boolean) | null = null;
  /** Paint also stops at the junction domains (paint tied to the straight kerbs): "clip" exactly at the
   *  domain circle (thin lines), "square" at the last whole piece outside it (tints end square across). */
  stopAtJunction: false | "clip" | "square" = false;
  ctxRef: CityCtx | null = null;
  /** Centroid inside the junction domain, or any corner well inside it. */
  private owned(x: number, z: number, ...corners: THREE.Vector3[]): boolean {
    if (this.exclude === null) return false;
    return this.exclude(x, z, -1) || corners.some((c) => this.exclude!(c.x, c.z, -3.2));
  }
  /** Paint: inside a ring's footprint (or, while stopAtJunction, any corner inside a junction's domain). */
  private paintOwned(x: number, z: number, ...corners: THREE.Vector3[]): boolean {
    if (this.stopAtJunction && this.exclude !== null && (this.exclude(x, z, 0) || corners.some((c) => this.exclude!(c.x, c.z, 0)))) return true;
    if (this.paintExclude === null) return false;
    return this.paintExclude(x, z, -1) || corners.some((c) => this.paintExclude!(c.x, c.z, -3.2));
  }
  /** The part of segment a-b outside every junction's domain (props along the route stop at its circle), or null. */
  outsideJunctions(a: THREE.Vector3, b: THREE.Vector3, margin = 0.5): [THREE.Vector3, THREE.Vector3] | null {
    if (!this.ctxRef) return [a, b];
    const ja = junctionRingAt(this.ctxRef, a.x, a.z, margin);
    const jb = junctionRingAt(this.ctxRef, b.x, b.z, margin);
    if (ja && jb) return null;
    const jr = ja ?? jb;
    if (!jr) return [a, b];
    // (props have a width: they stop `margin` short of the circle)
    const R = junctionRadius(jr.rb) + margin;
    const da = Math.hypot(a.x - jr.rb.cx, a.z - jr.rb.cz);
    const db = Math.hypot(b.x - jr.rb.cx, b.z - jr.rb.cz);
    const t = Math.max(0, Math.min(1, (R - da) / (db - da || 1)));
    const m = a.clone().lerp(b, t);
    return ja ? [m, b] : [a, m];
  }
  /** Inside a junction's domain at (s, l). */
  inJunction(s: number, l = 0): boolean {
    const q = this.ts.p(s, l, 0);
    return this.exclude !== null && this.exclude(q.x, q.z, 0);
  }

  /** While true, paint is clipped to the carriageways actually laid at each s (road markings never on paving). */
  roadOnly = false;
  /** While true, paint avoids every carriageway actually laid at each s (path colour never on a road). */
  offRoad = false;

  /** The carriageways as drawn at s (drawnCarriageways, set per stretch piece), else the layout's. */
  cws: ((s: number) => readonly { from: number; to: number }[]) | null = null;
  private cwsAt(s: number): readonly { from: number; to: number }[] {
    return this.cws ? this.cws(s) : this.ts.track.layoutAt(s).carriageways;
  }

  private cwAt(s: number, l: number): { from: number; to: number } | null {
    return this.cwsAt(s).find((c) => l >= c.from - 0.01 && l <= c.to + 0.01) ?? null;
  }

  /** Paint between laterals l0 < l1 (numbers, or functions of s: lanes blending at a boundary). */
  paint(s0: number, s1: number, l0In: number | ((s: number) => number), l1In: number | ((s: number) => number), col = WHITE, yIn: number | ((s: number) => number) = 0.006): void {
    const Yp = typeof yIn === "number" ? () => yIn : yIn;
    const L0 = typeof l0In === "number" ? () => l0In : l0In;
    const L1 = typeof l1In === "number" ? () => l1In : l1In;
    const varying = typeof l0In !== "number" || typeof l1In !== "number";
    const acc = this.bag.acc(paintMaterial());
    const ss = samples(s0, s1, varying ? 1 : 2);
    for (let i = 0; i + 1 < ss.length; i++) {
      const sm = (ss[i]! + ss[i + 1]!) / 2;
      let l0 = L0(sm);
      let l1 = L1(sm);
      if (this.roadOnly) {
        const mid = (l0 + l1) / 2;
        const c0 = this.cwAt(ss[i]!, mid);
        const c1 = this.cwAt(ss[i + 1]!, mid);
        if (!c0 || !c1) continue;
        l0 = Math.max(l0, c0.from, c1.from);
        l1 = Math.min(l1, c0.to, c1.to);
        if (l1 - l0 < 0.05) continue;
      }
      if (this.offRoad) {
        // nor over a side street's carriageway running across (mouths.ts: the lane crosses it on a zebra)
        if (this.hole !== null && this.hole(sm, (l0 + l1) / 2, false)) continue;
        // path paint never over a carriageway actually laid at either end of the piece
        const cws = [...this.cwsAt(ss[i]!), ...this.cwsAt(ss[i + 1]!)];
        let pieces: [number, number][] = [[l0, l1]];
        for (const c of cws) pieces = pieces.flatMap(([p0, p1]) => (c.to <= p0 || c.from >= p1 ? [[p0, p1]] : ([[p0, c.from], [c.to, p1]] as [number, number][]).filter(([q0, q1]) => q1 - q0 > 0.05)));
        if (pieces.length !== 1 || pieces[0]![0] !== l0 || pieces[0]![1] !== l1) {
          for (const [q0, q1] of pieces) this.paint(ss[i]!, ss[i + 1]!, q0, q1, col, yIn);
          continue;
        }
      }
      // (laterals that vary along s: each end at its own value, unless clipped above)
      const whole = varying && l0 === L0(sm) && l1 === L1(sm);
      const a = this.ts.p(ss[i]!, whole ? L0(ss[i]!) : l0, Yp(ss[i]!), this.a);
      const b = this.ts.p(ss[i]!, whole ? L1(ss[i]!) : l1, Yp(ss[i]!), this.b);
      const c = this.ts.p(ss[i + 1]!, whole ? L1(ss[i + 1]!) : l1, Yp(ss[i + 1]!), this.c);
      const d = this.ts.p(ss[i + 1]!, whole ? L0(ss[i + 1]!) : l0, Yp(ss[i + 1]!), this.d);
      if (this.stopAtJunction === "square" && this.exclude !== null && [a, b, c, d].some((q) => this.exclude!(q.x, q.z, 0))) continue;
      if (this.stopAtJunction === "clip" && this.ctxRef && this.exclude !== null && [a, b, c, d].some((q) => this.exclude!(q.x, q.z, 0.5))) {
        // stop exactly at the junction's domain circle
        const poly = clipOutsideJunctions(this.ctxRef, [a.clone(), b.clone(), c.clone(), d.clone()]);
        if (poly === null) {
          acc.quad(a, b, c, d, [a.x / 2, a.z / 2], [b.x / 2, b.z / 2], [c.x / 2, c.z / 2], [d.x / 2, d.z / 2], col, col, col, col, UP);
          continue;
        }
        for (let t = 1; t + 1 < poly.length; t++) {
          const A = poly[0]!, B = poly[t]!, C = poly[t + 1]!;
          const nn = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
          if (nn.y > 0) acc.tri(A, B, C, [A.x / 2, A.z / 2], [B.x / 2, B.z / 2], [C.x / 2, C.z / 2], col, UP);
          else acc.tri(A, C, B, [A.x / 2, A.z / 2], [C.x / 2, C.z / 2], [B.x / 2, B.z / 2], col, UP);
        }
        continue;
      }
      if (this.paintOwned((a.x + b.x + c.x + d.x) / 4, (a.z + b.z + c.z + d.z) / 4, a, b, c, d)) continue;
      acc.quad(a, b, c, d, [a.x / 2, a.z / 2], [b.x / 2, b.z / 2], [c.x / 2, c.z / 2], [d.x / 2, d.z / 2], col, col, col, col, UP);
    }
  }

  /** Paint triangle (track space). */
  paintTri(p: [number, number][], col = WHITE): void {
    if (this.roadOnly && p.some(([s, l]) => !this.cwAt(s, l))) return;
    const acc = this.bag.acc(paintMaterial());
    const v = p.map(([s, l]) => this.ts.p(s, l, 0.006));
    const [a, b, c] = v;
    if (!a || !b || !c) return;
    if (this.paintOwned((a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3, a, b, c)) return;
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const [q, r] = n.y > 0 ? [b, c] : [c, b];
    acc.tri(a, q, r, [a.x / 2, a.z / 2], [q.x / 2, q.z / 2], [r.x / 2, r.z / 2], col, UP);
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** Stretches overlapping [s0, s1). */
function piecesOf(ctx: CityCtx, s0: number, s1: number): { a: number; b: number; st: TrackStretch }[] {
  const out: { a: number; b: number; st: TrackStretch }[] = [];
  // (pieces also end where a deck begins or ends: a piece is drawn as a bridge only when all of it
  // is on the deck, so one spanning the deck's end would draw its first metres as a street)
  const cuts = ctx.city.meta.bridges.flatMap((bq) => [bq.fromS - 1, bq.toS + 1]);
  for (const st of ctx.track.stretches) {
    const a = Math.max(s0, st.fromS);
    const b = Math.min(s1, st.toS);
    if (b - a <= 0.01) continue;
    const at = [a, ...cuts.filter((c) => c > a + 0.5 && c < b - 0.5).sort((p, q) => p - q), b];
    for (let i = 0; i + 1 < at.length; i++) out.push({ a: at[i]!, b: at[i + 1]!, st });
  }
  return out;
}

export interface RoadResult {
  edges: EdgeSample[];
}

/** Lateral limits of the paved/runnable stuff, without the outer pavement. */
/** Half-length of the kerb taper where the lanes' make-up changes (m either side of the boundary). */
const TAPER = 10;
const smoothstep = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/**
 * The carriageways as drawn at s on stretch `st` (laterals): the layout's kerbs eased across the
 * stretch boundary (when the neighbour has the same strips), then made to follow the runner's
 * lanes as they blend (issue #47, "composition changes"): a carriageway reaches under every car
 * lane and never under a pavement lane at its ends, so where a car lane becomes pavement (or the
 * lanes shift) the kerb line moves with the lanes and the surfaces change along their edges.
 */
export function drawnCarriageways(track: TS["track"], st: TrackStretch, s: number): { from: number; to: number }[] {
  const lay = st.layout;
  if (lay.carriageways.length === 0) return [];
  /** The carriageways of layout `l` at s: its kerbs, then under every car lane and never under a pavement lane at its ends. */
  const shaped = (l: LaneLayout): { from: number; to: number }[] => {
    const lanes = l.kinds.map((k, i) => {
      const o = laneOffsetAt(track, i, s);
      const h = laneWidthAt(track, i, s) / 2;
      return { road: k === "road", from: o - h, to: o + h };
    });
    const gap = (c: { from: number; to: number }, x: number): number => (x < c.from ? c.from - x : x > c.to ? x - c.to : 0);
    return l.carriageways.map((c) => {
      let from = c.from;
      let to = c.to;
      const mid = (c.from + c.to) / 2;
      // under every car lane that belongs to it (the nearest carriageway's)
      for (const ln of lanes) {
        const x = (ln.from + ln.to) / 2;
        if (!ln.road || l.carriageways.some((o) => gap(o, x) < gap(c, x))) continue;
        from = Math.min(from, ln.from);
        to = Math.max(to, ln.to);
      }
      // never under a pavement lane at either end (it is pavement there; the lane crosses side streets on zebras)
      for (const ln of lanes) {
        if (ln.road || ln.to <= from || ln.from >= to) continue;
        if ((ln.from + ln.to) / 2 < mid) from = Math.max(from, ln.to);
        else to = Math.min(to, ln.from);
      }
      return { from, to: Math.max(from, to) };
    });
  };
  const own = shaped(lay);
  // Towards a neighbouring stretch with the same number of carriageways, the kerbs run in a taper
  // from one stretch's shape to the other's over TAPER m either side of the boundary: where a car
  // lane becomes pavement (or the reverse) the kerb comes across the lane like a real build-out,
  // instead of the surface changing along a square edge (playtest of 4 December 2026).
  const blend = (other: LaneLayout, w: number): { from: number; to: number }[] => {
    if (other === lay || other.carriageways.length !== lay.carriageways.length || w <= 0) return own;
    const oth = shaped(other);
    return own.map((c, i) => {
      const o = oth[i]!;
      const from = c.from + (o.from - c.from) * w;
      const to = c.to + (o.to - c.to) * w;
      return { from, to: Math.max(from, to) };
    });
  };
  if (s > st.toS - TAPER) return blend(track.layoutAt(st.toS + 0.5), 0.5 * smoothstep((s - (st.toS - TAPER)) / TAPER));
  if (s < st.fromS + TAPER) return blend(track.layoutAt(st.fromS - 0.5), 0.5 * smoothstep((st.fromS + TAPER - s) / TAPER));
  return own;
}

function innerExtents(lay: LaneLayout): [number, number] {
  let lo = lay.left;
  let hi = lay.right;
  for (const c of lay.carriageways) {
    lo = Math.min(lo, c.from);
    hi = Math.max(hi, c.to);
  }
  for (const w of lay.sidewalks) {
    lo = Math.min(lo, w.from);
    hi = Math.max(hi, w.to);
  }
  return [lo, hi];
}

/**
 * Lateral extent (m, positive) of the route's outer pavement on one side at s, before smoothing:
 * out to the real wall when one is close by, else a few metres beyond the layout. The junctions
 * (junctions.ts) pave the same span inside their domain.
 */
export function pavementOuter(ctx: CityCtx, sIn: number, side: 1 | -1): number {
  const tr = ctx.track;
  const s = ctx.wrapS(sIn);
  const st = tr.stretches[tr.stretchIndexAt(s)]!;
  const lay = st.layout;
  const sec = st.section;
  const ped = lay.carriageways.length === 0;
  const [lo, hi] = innerExtents(lay);
  const zone = tr.zoneAt(s).id;
  const edge = side > 0 ? hi : -lo;
  if (sec.bridge !== null && ctx.city.meta.bridges.some((bq) => bq.name === sec.bridge && s >= bq.fromS - 1 && s <= bq.toS + 1)) return edge + 0.35;
  // out to the real wall (track.walls) when there is one close by: one surface wall to wall
  const wi = Math.min(tr.walls.left.length - 1, Math.max(0, Math.floor(s)));
  const f = side > 0 ? tr.walls.right[wi]! : tr.walls.left[wi]!;
  let w: number;
  // a far façade beside a road is not reached by one huge pavement: past 6 m the ground (with its
  // dressing) takes over; streets without carriageway still pave wall to wall
  if (Math.abs(f) > edge - 0.05 && Math.abs(f) < 16 && (ped || Math.abs(f) < edge + 6)) w = Math.max(edge, Math.abs(f)) + 0.3;
  else if (!ped && Math.abs(f) >= edge + 6 && Math.abs(f) < 16) w = edge + 3.5;
  else w = edge + (ped ? 1.5 : zone === "puente-real" || zone === "margen-derecha" ? 2.5 : 3.5);
  // keep the inner edge of a tight curve from folding over itself
  const k = tr.frameAt(s).curvature;
  if (k * side > 0.002) return Math.min(w, 0.85 / Math.abs(k));
  return w;
}

export function buildRoadChunk(ctx: CityCtx, bag: Bag, ts: TS, s0: number, s1: number): RoadResult {
  const P = new RoadPainter(bag, ts, (s) => ctx.wideLayout(s));
  P.exclude = (x, z, margin) => junctionRingAt(ctx, x, z, margin) !== null;
  P.paintExclude = (x, z, margin) => inRingFootprint(ctx, x, z, margin) !== null;
  P.ctxRef = ctx;
  // side-street mouths: the raised pavement and kerbs stop, the side street's carriageway runs on
  P.hole = (s, l) => inMouth(ctx, s, l);
  const mouths = mouthsOf(ctx).filter((m) => m.to > s0 - 1 && m.from < s1 + 1);
  const edges: EdgeSample[] = [];
  const hyd = groundMaterial("hydraulic");
  for (const { a, b, st } of piecesOf(ctx, s0, s1)) {
    const lay = st.layout;
    const sec = st.section;
    const zone = ctx.track.zoneAt(a).id;
    // 4 m samples on straights, 2 m on curves (fewer triangles, same shape)
    let kmax = 0;
    for (let q = a; q <= b; q += 4) kmax = Math.max(kmax, Math.abs(ts.f(q).curvature));
    const ss0 = samples(a, b, kmax < 0.012 ? 4 : 2);
    // (samples at every mouth's ends: the pavement stops exactly there)
    const ss = [...new Set([...ss0, ...mouths.flatMap((m) => [m.from, m.to]).filter((q) => q > a + 0.05 && q < b - 0.05)])].sort((p, q) => p - q);
    // a bridge only where its deck really is (the section's flag runs on past the deck's ends)
    const deckAt = (q: number): boolean => sec.bridge !== null && ctx.city.meta.bridges.some((bq) => bq.name === sec.bridge && q >= bq.fromS - 1 && q <= bq.toS + 1);
    const bridge = sec.bridge !== null && ss.every((q) => deckAt(q));
    const ped = lay.carriageways.length === 0;
    const surf = surfaceOf(sec, zone);
    const surfMat = groundMaterial(surf);
    // the carriageways as drawn (following the lanes as they blend), memoised per s
    const cwMemo = new Map<number, { from: number; to: number }[]>();
    const cwq = (q: number): { from: number; to: number }[] => {
      let v = cwMemo.get(q);
      if (!v) cwMemo.set(q, (v = drawnCarriageways(ctx.track, st, q)));
      return v;
    };
    P.cws = cwq;
    const [lo, hi] = innerExtents(lay);
    // ease strip edges over TRANSITION m after a stretch boundary when the previous layout has the
    // same strips (eased instead of steps); E(get) turns a layout edge into a function of s
    // stretch boundaries blend like the engine's lanes (laneOffsetAt): a smoothstep over
    // TRANSITION m centred on the boundary, when the neighbouring layout has the same strips
    const prev = ctx.track.layoutAt(st.fromS - 0.5);
    const next = ctx.track.layoutAt(st.toS + 0.5);
    const same = (o: LaneLayout): boolean => o !== lay && o.carriageways.length === lay.carriageways.length && o.sidewalks.length === lay.sidewalks.length && o.median.length === lay.median.length;
    const samePrev = same(prev);
    const sameNext = same(next);
    const sm = (t: number): number => {
      const k = Math.min(1, Math.max(0, t));
      return k * k * (3 - 2 * k);
    };
    const E = (get: (l: LaneLayout) => number | undefined): number | ((s: number) => number) => {
      const v1 = get(lay) ?? 0;
      const v0 = samePrev ? get(prev) ?? v1 : v1;
      const v2 = sameNext ? get(next) ?? v1 : v1;
      if (Math.abs(v0 - v1) < 0.02 && Math.abs(v2 - v1) < 0.02) return v1;
      return (s: number) => {
        if (s < st.fromS + TRANSITION / 2) return v0 + (v1 - v0) * sm((s - st.fromS + TRANSITION / 2) / TRANSITION);
        if (s > st.toS - TRANSITION / 2) return v1 + (v2 - v1) * sm((s - st.toS + TRANSITION / 2) / TRANSITION);
        return v1;
      };
    };
    // --- pavement out to the facades ---------------------------------------------------------
    const outer = (s: number, side: 1 | -1): number => pavementOuter(ctx, s, side);
    const smooth = (side: 1 | -1): number[] => {
      const raw = ss.map((s) => outer(s, side));
      // median of 5, then limit how fast the pavement edge may move (no jagged, stepped edges)
      const med = raw.map((_, i) => {
        const w = raw.slice(Math.max(0, i - 2), i + 3).sort((p, q) => p - q);
        return w[Math.floor(w.length / 2)] ?? raw[i]!;
      });
      // the median above used to wash out a one-sample curvature spike at a sharp corner, so the
      // inner pavement folded over the carriageway: re-apply the limit with the window's worst curve
      for (let i = 0; i < med.length; i++) {
        let k = 0;
        for (let d = -8; d <= 8; d += 1) {
          const c = ts.f(ss[i]! + d).curvature * side;
          if (c > k) k = c;
        }
        if (k > 0.002) med[i] = Math.min(med[i]!, 0.85 / k);
      }
      for (let i = 1; i < med.length; i++) med[i] = Math.min(med[i]!, med[i - 1]! + 0.5);
      for (let i = med.length - 2; i >= 0; i--) med[i] = Math.min(med[i]!, med[i + 1]! + 0.5);
      // at a junction's circle the edge is the unsmoothed one: the junction paves the same span
      // inside its domain (junctions.ts), so the two meet without a gap or a cliff
      for (let i = 0; i < med.length; i++) {
        const q = ts.p(ss[i]!, side * raw[i]!, 0);
        if (junctionRingAt(ctx, q.x, q.z, 6)) med[i] = raw[i]!;
      }
      return med;
    };
    const oR = smooth(1);
    const oL = smooth(-1);
    const idx = (s: number): number => Math.max(0, Math.min(ss.length - 1, ss.findIndex((v) => Math.abs(v - s) < 1e-6)));
    const outerR = (s: number): number => oR[idx(s)] ?? hi + 2;
    const outerL = (s: number): number => -(oL[idx(s)] ?? -lo + 2);
    // An open pedestrian floor (issue #47, Plaza Alta): on a mapped square, or where the paving
    // reaches well beyond the lanes on a side. It is paved like the square around it (pavement
    // colour), not as a strip of path colour laid over the plaza; the bands mark the way.
    // (a plaza, e.g. the one round Puerta de Palmas, is paved even where a park reaches it)
    const gardenPiece = ped && (() => {
      const mf = ts.f((a + b) / 2);
      return ctx.greenAt(mf.x, mf.z) && !onSquare(ctx, (a + b) / 2);
    })();
    const open0 = ss.map((q, i) => ped && !bridge && !gardenPiece && (onSquare(ctx, q) || (oR[i] ?? 0) - lay.right > OPEN_FLOOR || (oL[i] ?? 0) + lay.left > OPEN_FLOOR));
    // (no flicker: the majority over five samples)
    const open = open0.map((_, i) => open0.slice(Math.max(0, i - 2), i + 3).filter(Boolean).length * 2 > Math.min(ss.length, i + 3) - Math.max(0, i - 2));
    /** The samples in runs of the same openness (each run shares its end sample with the next). */
    // (a works zone, works.ts: the street the corridor runs along, its asphalt wall to wall)
    const works = ss.map((q, i) => ped && !bridge && (inWorks(ctx, q) || (i + 1 < ss.length && inWorks(ctx, (q + ss[i + 1]!) / 2))));
    const floorRuns: { ss: number[]; open: boolean; works: boolean }[] = [];
    for (let i = 0; i < ss.length; i++) {
      const last = floorRuns[floorRuns.length - 1];
      if (last && last.open === open[i] && last.works === works[i]) last.ss.push(ss[i]!);
      else {
        if (last) last.ss.push(ss[i]!);
        floorRuns.push({ ss: i > 0 ? [ss[i - 1]!, ss[i]!] : [ss[i]!], open: open[i]!, works: works[i]! });
      }
    }
    const openAt = (q: number): boolean => (open[ss.reduce((bi, v, i) => (Math.abs(v - q) < Math.abs(ss[bi]! - q) ? i : bi), 0)] ?? false) || (ped && inWorks(ctx, q));
    const yWalk = ped ? 0 : KERB;
    const shade = new THREE.Color(0.8, 0.79, 0.77);
    if (!bridge) {
      // pedestrian streets: one flat surface wall to wall, in the path colour; garden paths are
      // bordered by lawn and low hedges
      const mid = ts.f((a + b) / 2);
      const garden = ped && ctx.greenAt(mid.x, mid.z) && !onSquare(ctx, (a + b) / 2);
      const outerMat = garden ? groundMaterial("grass") : ped ? groundMaterial("slabs") : hyd;
      const sh = C1; // one pavement tone (no shaded band beside the runnable sidewalk)
      void shade;
      if (garden) {
        for (const side of [1, -1] as const) {
          const lat = side > 0 ? lay.right + 0.35 : lay.left - 0.35;
          for (let k = 0; k + 1 < ss.length; k++) {
            const sk = (ss[k]! + ss[k + 1]!) / 2;
            if (inThrough(ctx, sk) || inWorks(ctx, sk)) continue; // (a road crosses here, a works zone)
            // (never inside the corridor where the lanes blend wider than this layout)
            const tr = ctx.track;
            if (side > 0 ? lat < laneOffsetAt(tr, 2, sk) + laneWidthAt(tr, 2, sk) / 2 + 0.3 : lat > laneOffsetAt(tr, 0, sk) - laneWidthAt(tr, 0, sk) / 2 - 0.3) continue;
            const A = ts.p(ss[k]!, lat, 0);
            const B = ts.p(ss[k + 1]!, lat, 0);
            bag.props.beam([A.x, A.y + 0.3, A.z], [B.x, B.y + 0.3, B.z], 0.5, PAL.trees[2], flatMaterial());
          }
        }
      }
      for (const r of floorRuns) {
        if (r.ss.length < 2) continue;
        const mat = r.works ? groundMaterial("asphalt") : r.open ? hyd : outerMat;
        P.strip(mat, r.ss, E((l) => innerExtents(l)[1]), outerR, yWalk, GROUND_SCALE.hydraulic, C1, sh);
        P.strip(mat, r.ss, outerL, E((l) => innerExtents(l)[0]), yWalk, GROUND_SCALE.hydraulic, sh.clone(), C1);
      }
      // narrow old-town streets: a darker strip where the floor meets the walls, so the street floor reads
      const narrow = (oR[Math.floor(oR.length / 2)] ?? 99) + (oL[Math.floor(oL.length / 2)] ?? 99) < 16;
      if (!garden && narrow) {
        const dk = new THREE.Color(0.8, 0.77, 0.72);
        for (const r of floorRuns) {
          if (r.ss.length < 2 || r.open || r.works) continue;
          P.strip(outerMat, r.ss, (s) => outerR(s) - 0.45, outerR, yWalk + 0.008, GROUND_SCALE.hydraulic, dk, dk);
          P.strip(outerMat, r.ss, outerL, (s) => outerL(s) + 0.45, yWalk + 0.008, GROUND_SCALE.hydraulic, dk, dk);
        }
      }
      // skirts so no gap shows where the terrain falls away
      P.face(groundMaterial("granite"), ss, outerR, yWalk - 4.5, yWalk, 1, new THREE.Color(0.6, 0.58, 0.55));
      P.face(groundMaterial("granite"), ss, outerL, yWalk - 4.5, yWalk, -1, new THREE.Color(0.6, 0.58, 0.55));
    } else if (sec.bridge !== "Puente de Palmas") {
      // on a deck (Palmas has its own parapets): the edge beam from the last strip out to the fascia (landmarks.ts hangs the
      // fascia and the railing at the layout's extents + 0.35 m), its top level with the fascia's
      // and a face down to the deck on its inner side; without it the river showed through a
      // 0.35 m seam between the footpath and the fascia
      const cap = new THREE.Color(0.86, 0.85, 0.82);
      P.strip(groundMaterial("granite"), ss, E((l) => innerExtents(l)[1]), outerR, DECK_EDGE, 2, cap, cap);
      P.strip(groundMaterial("granite"), ss, outerL, E((l) => innerExtents(l)[0]), DECK_EDGE, 2, cap, cap);
      P.face(solidGroundMaterial("granite"), ss, E((l) => innerExtents(l)[1]), 0, DECK_EDGE, -1, cap);
      P.face(solidGroundMaterial("granite"), ss, E((l) => innerExtents(l)[0]), 0, DECK_EDGE, 1, cap);
    }

    // --- a main road crossing a pedestrian stretch: its asphalt right across the floor (mouths.ts) ---
    if (!bridge && ped) {
      for (const m of mouths) {
        if (m.through !== true) continue;
        const ssm = ss.filter((q) => q >= Math.max(a, m.from) - 1e-6 && q <= Math.min(b, m.to) + 1e-6);
        if (ssm.length < 2) continue;
        P.hole = null;
        P.strip(groundMaterial("asphalt"), ssm, outerL, outerR, 0, GROUND_SCALE.asphalt);
        P.hole = (s, l) => inMouth(ctx, s, l);
      }
    }

    // --- side-street mouths: asphalt from what the route keeps out to the pavement's edge, the
    // pavement's kerb faces across at both ends ----------------------------------------------------
    if (!bridge && !ped) {
      for (const m of mouths) {
        const m0 = Math.max(a, m.from);
        const m1 = Math.min(b, m.to);
        if (m1 - m0 < 0.05) continue;
        const ssm = ss.filter((q) => q >= m0 - 1e-6 && q <= m1 + 1e-6);
        if (ssm.length < 2) continue;
        if (m.median) {
          // the median's gap: asphalt between the two carriageways, the median's kerbs across its ends
          P.hole = null;
          lay.median.forEach((_, mi) => P.strip(groundMaterial("asphalt"), ssm, E((l) => l.median[mi]?.from), E((l) => l.median[mi]?.to), 0, GROUND_SCALE.asphalt));
          P.hole = (s, l) => inMouth(ctx, s, l);
          for (const md of lay.median) {
            if (m.from >= a && m.from <= b) P.crossFace(solidGroundMaterial("granite"), m.from, md.from, md.to, 0, KERB + 0.04, 1, new THREE.Color(0.82, 0.8, 0.77));
            if (m.to >= a && m.to <= b) P.crossFace(solidGroundMaterial("granite"), m.to, md.from, md.to, 0, KERB + 0.04, -1, new THREE.Color(0.82, 0.8, 0.77));
          }
          continue;
        }
        const keep = (q: number): number => mouthKeep(ctx.track.layoutAt(q), m.side);
        const out = (q: number): number => (m.side > 0 ? outerR(q) : outerL(q));
        P.hole = null;
        if (m.side > 0) P.strip(groundMaterial("asphalt"), ssm, keep, out, 0, GROUND_SCALE.asphalt);
        else P.strip(groundMaterial("asphalt"), ssm, out, keep, 0, GROUND_SCALE.asphalt);
        P.hole = (s, l) => inMouth(ctx, s, l);
        const granite = solidGroundMaterial("granite");
        const kc = new THREE.Color(0.82, 0.8, 0.77);
        // the pavement's end faces across the mouth: as high as the pavement there (a runnable
        // pavement lane is flush, the raised pavement beyond it kerb high)
        const endFace = (q: number, dirS: 1 | -1): void => {
          const k = keep(q), o = out(q);
          const lq = ctx.track.layoutAt(q);
          const flush = lq.sidewalks.find((w) => (m.side > 0 ? Math.abs(w.from - k) < 0.05 : Math.abs(w.to - k) < 0.05) && lq.offsets.some((oo, i) => lq.kinds[i] !== "road" && oo > w.from - 0.1 && oo < w.to + 0.1));
          const f = flush ? (m.side > 0 ? Math.min(flush.to, o) : Math.max(flush.from, o)) : k;
          if (flush) P.crossFace(granite, q, Math.min(k, f), Math.max(k, f), 0, FLUSH, dirS, kc);
          if (Math.abs(o - f) > 0.05) P.crossFace(granite, q, Math.min(f, o), Math.max(f, o), 0, yWalk, dirS, kc);
        };
        if (m.from >= a && m.from <= b) endFace(m.from, 1);
        if (m.to >= a && m.to <= b) endFace(m.to, -1);
      }
    }

    // --- carriageways -------------------------------------------------------------------------
    lay.carriageways.forEach((_, ci) => {
      P.strip(surfMat, ss, (q) => cwq(q)[ci]!.from, (q) => cwq(q)[ci]!.to, 0, GROUND_SCALE[surf]);
    });
    // --- sidewalks (layout strips) ------------------------------------------------------------
    const ringApron = sec.roundabout !== null;
    lay.sidewalks.forEach((w, wi) => {
      const inner = ringApron && w.to <= lay.carriageways[0]!.from + 0.01;
      // (the edge it shares with a carriageway is that carriageway's drawn kerb)
      const ciL = lay.carriageways.findIndex((c) => Math.abs(c.to - w.from) < 0.05);
      const ciR = lay.carriageways.findIndex((c) => Math.abs(c.from - w.to) < 0.05);
      const wf = ciL >= 0 ? (q: number): number => cwq(q)[ciL]!.to : E((l) => l.sidewalks[wi]?.from);
      const wt = ciR >= 0 ? (q: number): number => cwq(q)[ciR]!.from : E((l) => l.sidewalks[wi]?.to);
      if (ped) {
        // a street without carriageway (pedestrian or shared street) is paved, even where the
        // section is tagged asphalt: one floor, wall to wall (asphalt here left dark bands beside
        // the lanes' runnable paint)
        for (const r of floorRuns) {
          if (r.ss.length < 2) continue;
          if (r.works) P.strip(groundMaterial("asphalt"), r.ss, wf, wt, 0, GROUND_SCALE.asphalt);
          else if (r.open) P.strip(hyd, r.ss, wf, wt, 0, GROUND_SCALE.hydraulic);
          else if (surf === "asphalt") P.strip(groundMaterial("slabs"), r.ss, wf, wt, 0, GROUND_SCALE.hydraulic);
          else P.strip(surfMat, r.ss, wf, wt, 0, GROUND_SCALE[surf]);
        }
        return;
      }
      if (inner) {
        // roundabout apron: setts, mountable
        P.strip(groundMaterial("sett"), ss, wf, wt, 0.05, GROUND_SCALE.sett);
        P.kerb(ss, wt, 1, 0, 0.05);
        return;
      }
      // pavements nobody runs on recede: a lighter paving (the runnable ones carry the warmer
      // runnable colour and its edge lines on top, see legibility)
      const runnable = lay.offsets.some((o, k) => lay.kinds[k] !== "road" && o > w.from - 0.1 && o < w.to + 0.1);
      if (runnable) {
        // a runnable sidewalk is a lane: flush with the road (a painted edge, no step), and one clear
        // kerb where it meets the raised pavement beyond it
        P.strip(hyd, ss, wf, wt, FLUSH, GROUND_SCALE.hydraulic, C1);
        const outerSide = w.from >= 0 ? 1 : -1;
        P.face(solidGroundMaterial("granite"), ss, outerSide > 0 ? wt : wf, FLUSH, KERB, outerSide > 0 ? -1 : 1, new THREE.Color(0.82, 0.8, 0.77));
      } else P.strip(hyd, ss, wf, wt, KERB, GROUND_SCALE.hydraulic, WALK_OFF);
    });
    // kerbs at every carriageway edge that meets something raised
    if (!ped) {
      lay.carriageways.forEach((c, ci) => {
        const touchesL = lay.sidewalks.some((w) => Math.abs(w.to - c.from) < 0.05) || lay.median.some((m) => Math.abs(m.to - c.from) < 0.05);
        // no raised kerb against a runnable sidewalk (it is flush: stepping onto it is a lane change)
        const runnableAt = (edge: number): boolean => lay.sidewalks.some((w) => (Math.abs(w.to - edge) < 0.05 || Math.abs(w.from - edge) < 0.05) && lay.offsets.some((o, k) => lay.kinds[k] !== "road" && o > w.from - 0.1 && o < w.to + 0.1));
        if (!(ringApron && touchesL && lay.sidewalks.some((w) => Math.abs(w.to - c.from) < 0.05)) && !runnableAt(c.from)) P.kerb(ss, (q) => cwq(q)[ci]!.from, 1);
        if (!runnableAt(c.to)) P.kerb(ss, (q) => cwq(q)[ci]!.to, -1);
      });
    }
    // --- medians ------------------------------------------------------------------------------
    for (const m of lay.median) {
      const w = m.to - m.from;
      const lane = lay.kinds.findIndex((k, i) => (k as string) === "median" && lay.offsets[i]! > m.from && lay.offsets[i]! < m.to);
      const mk = sec.medianKind;
      if (bridge || w < 2.2 || (mk !== null && mk !== "planting" && mk !== "promenade" && mk !== "unmapped")) {
        // hard median (it runs on into a junction's domain, where the junction ends it in a nose)
        if (m.to - m.from < 0.8) {
          // too narrow for a kerbed island: a painted hatched gore between the carriageways
          P.stopAtJunction = "clip";
          for (let q = ss[0]!; q < ss[ss.length - 1]! - 1e-6; q += 3) {
            P.paint(q, Math.min(q + 3, ss[ss.length - 1]!), m.from, m.from + 0.12);
            P.paint(q, Math.min(q + 3, ss[ss.length - 1]!), m.to - 0.12, m.to);
            if (!P.inJunction(q + 1.5, (m.from + m.to) / 2)) P.paintTri([[q, m.from], [q + 0.6, m.from], [q + 1.5, m.to]]);
          }
          P.stopAtJunction = false;
          continue;
        }
        P.strip(groundMaterial("granite"), ss, m.from, m.to, KERB + 0.04, 2, new THREE.Color(0.86, 0.85, 0.82));
        P.face(solidGroundMaterial("granite"), ss, m.from, 0, KERB + 0.04, -1);
        P.face(solidGroundMaterial("granite"), ss, m.to, 0, KERB + 0.04, 1);
      } else if (lane >= 0) {
        // runnable boulevard: albero promenade in the lane width, planting either side
        const lc = lay.offsets[lane]!;
        const lw = lay.widths[lane]! / 2;
        const p0 = Math.max(m.from + 0.3, lc - lw);
        const p1 = Math.min(m.to - 0.3, lc + lw);
        P.strip(groundMaterial("albero"), ss, p0, p1, KERB, GROUND_SCALE.albero);
        P.strip(groundMaterial("grass"), ss, m.from + 0.22, p0, KERB + 0.02, GROUND_SCALE.grass);
        P.strip(groundMaterial("grass"), ss, p1, m.to - 0.22, KERB + 0.02, GROUND_SCALE.grass);
        P.kerb(ss, m.from + 0.22, -1, 0, KERB + 0.05);
        P.kerb(ss, m.to, 1, 0, KERB + 0.05);
      } else {
        // a real median: lawn between kerbs (inside a junction's domain the junction ends it in a
        // rounded, kerbed nose before the ring: junctions.ts)
        P.strip(groundMaterial("grass"), ss, m.from + 0.22, m.to - 0.22, KERB + 0.03, GROUND_SCALE.grass);
        P.kerb(ss, m.from + 0.22, -1, 0, KERB + 0.05);
        P.kerb(ss, m.to, 1, 0, KERB + 0.05);
      }
    }

    // --- markings (after the tints: drawn later and higher in the same paint mesh, they win the
    // depth test over the tint they lie on) ------------------------------------------------------
    legibility(P, lay, a, b, ped, ss, !bridge && (sec.medianKind === "planting" || sec.medianKind === "unmapped" || sec.medianKind === null), bridge, openAt);
    if (!ped && surf === "asphalt") {
      P.roadOnly = true;
      markings(ctx, P, lay, sec, a, b, st);
      P.roadOnly = false;
    }

    for (const s of ss) {
      edges.push({ s, outerL: outerL(s), outerR: outerR(s), kerbL: lay.carriageways[0]?.from ?? lo, kerbR: lay.carriageways[lay.carriageways.length - 1]?.to ?? hi, bridge, pedestrian: ped, layout: ctx.wideLayout(s) });
    }
  }
  return { edges };
}

const DASH = 10;

function markings(ctx: CityCtx, P: RoadPainter, lay: LaneLayout, sec: CitySection, a: number, b: number, st: TrackStretch): void {
  const roadLanes: number[] = [];
  lay.kinds.forEach((k, i) => {
    if (k === "road") roadLanes.push(i);
  });
  const big = sec.dual || sec.highway === "trunk" || sec.highway === "primary" || sec.highway === "secondary" || sec.bridge !== null;
  const zebras = zebrasOf(ctx);
  // lane dividers
  for (let k = 0; ART === "actual" && k + 1 < roadLanes.length; k++) {
    const i = roadLanes[k]!;
    const j = roadLanes[k + 1]!;
    if (j !== i + 1) continue;
    const x = (lay.offsets[i]! + lay.widths[i]! / 2 + lay.offsets[j]! - lay.widths[j]! / 2) / 2;
    const inCw = lay.carriageways.some((c) => x > c.from + 0.3 && x < c.to - 0.3);
    if (!inCw) continue;
    // a divider never runs inside a lane: the lanes' own edges (the engine's laneOffsetAt)
    // decide where it is
    const span = (p0: number, p1: number, l0: number, l1: number): void => {
      for (let q = p0; q < p1 - 1e-6; q += 1) {
        const q1 = Math.min(p1, q + 1);
        const m = (q + q1) / 2;
        const oi = laneOffsetAt(ctx.track, i, m);
        const oj = laneOffsetAt(ctx.track, j, m);
        // overlapping lanes (a blend squeezing them): skip; a small overlap where widths change
        // keeps the line continuous
        const overlap = (lay.widths[i]! + lay.widths[j]!) / 2 - Math.abs(oj - oi);
        if (overlap > 0.3) continue;
        const dx = (oi + lay.widths[i]! / 2 + oj - lay.widths[j]! / 2) / 2 - x;
        // nor where the line would fall inside a third lane (lanes re-ordering at a stretch boundary)
        const lc = (l0 + l1) / 2 + dx;
        if (lay.offsets.some((_, k) => k !== i && k !== j && Math.abs(lc - laneOffsetAt(ctx.track, k, m)) < laneWidthAt(ctx.track, k, m) / 2 - 0.2)) continue;
        // nor across a zebra: lane paint stops half a metre either side of the crossing
        if (zebras.some((z) => q < z.s + ZEBRA_HALF + 0.5 && q1 > z.s - ZEBRA_HALF - 0.5 && lc > z.from && lc < z.to)) continue;
        P.paint(q, q1, l0 + dx, l1 + dx);
      }
    };
    if (lay.flow[i] === lay.flow[j]) {
      // dashed: 4 m paint, 6 m gap, aligned to the lap's s
      for (let d = Math.floor(a / DASH) * DASH; d < b; d += DASH) {
        const p0 = Math.max(a, d);
        const p1 = Math.min(b, d + 4);
        if (p1 > p0) span(p0, p1, x - 0.06, x + 0.06);
      }
    } else {
      span(a, b, x - 0.2, x - 0.08);
      span(a, b, x + 0.08, x + 0.2);
    }
  }
  // edge lines on avenues and bridges
  if (big && ART === "actual") {
    for (const c of lay.carriageways) {
      // at the very kerb: an edge line never lies inside the outer lanes
      // (they follow the straight kerbs: they stop at a junction's domain, whose kerbs curve)
      P.stopAtJunction = "clip";
      for (let q = a; q < b - 1e-6; q += 2) {
        const q1 = Math.min(b, q + 2);
        P.paint(q, q1, c.from + 0.05, c.from + 0.2);
        P.paint(q, q1, c.to - 0.2, c.to - 0.05);
      }
      P.stopAtJunction = false;
    }
  }
  // The carriageways the runner does not use are roads too: dashed dividers between their lanes
  // (playtest of 4 December 2026: the far side of the bridge read as an unfinished slab).
  for (const c of lay.carriageways) {
    if (lay.offsets.some((o, k) => lay.kinds[k] === "road" && o > c.from && o < c.to)) continue;
    const n = Math.round((c.to - c.from) / 3.2);
    if (n < 2) continue;
    P.stopAtJunction = "clip";
    for (let k = 1; k < n; k++) {
      const x = c.from + ((c.to - c.from) * k) / n;
      for (let d = Math.floor(a / DASH) * DASH; d < b; d += DASH) {
        const p0 = Math.max(a, d);
        const p1 = Math.min(b, d + 4);
        if (p1 <= p0) continue;
        if (zebras.some((z) => p0 < z.s + ZEBRA_HALF + 0.5 && p1 > z.s - ZEBRA_HALF - 0.5 && x > z.from && x < z.to)) continue;
        P.paint(p0, p1, x - 0.06, x + 0.06);
      }
    }
    P.stopAtJunction = false;
  }
  const ourCw = lay.carriageways.find((c) => c.from <= 0.01 && c.to >= -0.01) ?? lay.carriageways[0];
  // Give way where the traffic enters a roundabout, and straight arrows on its approach, in the
  // traffic's direction. The runner runs against the traffic: its own lanes carry the traffic
  // INTO the ring after the ring (s > exit, arrows pointing back at the runner); lanes the lap
  // follows with the traffic enter it before (s < entry).
  if (ourCw) {
    const L = ctx.track.lapLength;
    const wrap = (x: number): number => ((x % L) + L) % L;
    for (const other of ctx.track.stretches) {
      if (!other.section.roundabout) continue;
      for (const end of [-1, 1] as const) {
        // end −1: the approach before the ring (traffic +1 enters); +1: the street after it (traffic −1 enters)
        const edge = end < 0 ? other.fromS : other.toS;
        const near = ctx.track.layoutAt(edge + end);
        if (near === other.layout) continue;
        const flow = end < 0 ? 1 : -1;
        const lanes = near.kinds.flatMap((k, i) => (k === "road" && near.flow[i] === flow ? [i] : []));
        if (lanes.length === 0) continue;
        const lo = Math.min(...lanes.map((i) => near.offsets[i]! - near.widths[i]! / 2));
        const hi = Math.max(...lanes.map((i) => near.offsets[i]! + near.widths[i]! / 2));
        const lineS = wrap(edge + end * 1.5);
        if (lineS >= a && lineS < b) {
          for (let l = lo + 0.3; l < hi - 0.3; l += 1.0) P.paint(lineS - 0.2, lineS + 0.2, l, Math.min(l + 0.5, hi - 0.3));
        }
        for (const i of lanes) {
          // (no "ceda" triangle in the runner's lanes: only the give-way line crosses them)
          // (5 m long, towards the ring; behind a zebra it would cross, away from the ring)
          let as = wrap(edge + end * 28);
          const zb = zebras.find((z) => Math.abs(z.s - (as - end * 2.5)) < ZEBRA_HALF + 3.5 && near.offsets[i]! > z.from && near.offsets[i]! < z.to);
          if (zb) as = wrap(zb.s + end * (ZEBRA_HALF + 6));
          if (end < 0 ? as >= a && as + 5 < b : as - 5 >= a && as < b) arrow(P, as, near.offsets[i]!, -end as 1 | -1);
        }
      }
    }
  }
  // zebra crossings at the real crossings and at traffic signals, with the signal's stop line
  for (const z of zebras) {
    if (z.s < a || z.s >= b) continue;
    zebra(P, z.s, z.from, z.to);
    if (z.signal) P.paint(z.s - 4.4, z.s - 4.0, z.from + 0.3, z.to - 0.3);
  }
  // bus stops: a kerb line along our carriageway's kerb, on the runner's left (it runs against the traffic)
  for (const f of ctx.city.furniture) {
    if (f.type !== "bus_stop" || f.s < a || f.s >= b || f.lateral > 0 || f.lateral < -12 || !ourCw) continue;
    // a kerb line only: no zig-zag inside the runner's lane
    if (!P.inJunction(f.s - 9, ourCw.from) && !P.inJunction(f.s + 9, ourCw.from)) P.paint(f.s - 9, f.s + 9, ourCw.from + 0.05, ourCw.from + 0.2, YELLOW);
  }
  // manholes and kerb drains
  const grey = new THREE.Color(0.32, 0.31, 0.3);
  const iron = new THREE.Color(0.22, 0.21, 0.2);
  for (let s = Math.ceil(a / 17) * 17; s < b; s += 17) {
    const h = hash01(Math.round(s), 31);
    const c = lay.carriageways[Math.floor(h * lay.carriageways.length)];
    if (!c) continue;
    // (no manholes on a bridge deck: there is no sewer under it; its gullies stay, they drain the deck)
    const onDeck = sec.bridge !== null && ctx.city.meta.bridges.some((bq) => bq.name === sec.bridge && s >= bq.fromS - 1 && s <= bq.toS + 1);
    if (h < 0.6 && !onDeck) {
      const l = c.from + (c.to - c.from) * (0.25 + 0.5 * hash01(Math.round(s), 7));
      P.paint(s - 0.35, s + 0.35, l - 0.35, l + 0.35, iron);
    }
    // gully grate by the kerb on the traffic's right (the runner's left on a carriageway coming towards it)
    if (c.flow === -1) P.paint(s + 3, s + 3.9, c.from + 0.22, c.from + 0.62, grey);
    else P.paint(s + 3, s + 3.9, c.to - 0.62, c.to - 0.22, grey);
  }
  void st;
}

/** Half the depth of a zebra along the route. */
const ZEBRA_HALF = 2;

interface Zebra {
  s: number;
  /** The carriageway it crosses (laterals). */
  from: number;
  to: number;
  /** At a traffic signal (it has a stop line before it). */
  signal: boolean;
}

const zebraCache = new WeakMap<CityCtx, Zebra[]>();

/**
 * Every zebra on the route, for the whole lap (lane paint in any chunk must know where they are):
 * one at each mapped crossing and at each traffic signal, across the carriageway it lies on. OSM
 * often maps one crossing as two nodes a metre apart: a carriageway gets one zebra per place.
 */
function zebrasOf(ctx: CityCtx): Zebra[] {
  const hit = zebraCache.get(ctx);
  if (hit) return hit;
  const out: Zebra[] = [];
  const fs = ctx.city.furniture.filter((f) => f.type === "crossing" || f.type === "traffic_signals").sort((p, q) => p.s - q.s);
  for (const f of fs) {
    const lay = ctx.track.layoutAt(f.s);
    const signal = f.type === "traffic_signals";
    const reach = signal ? 3 : 1.5;
    const cw = lay.carriageways.find((c) => f.lateral > c.from - reach && f.lateral < c.to + reach) ?? (signal ? lay.carriageways.find((c) => c.from <= 0.01 && c.to >= -0.01) ?? lay.carriageways[0] : undefined);
    if (!cw) continue;
    const twin = out.find((z) => Math.abs(z.s - f.s) < 2 * ZEBRA_HALF + 1 && z.from < cw.to && z.to > cw.from);
    if (twin) {
      twin.signal ||= signal;
      continue;
    }
    out.push({ s: f.s, from: cw.from, to: cw.to, signal });
  }
  zebraCache.set(ctx, out);
  return out;
}

function zebra(P: RoadPainter, s: number, from: number, to: number): void {
  for (let l = from + 0.5; l + 0.5 <= to - 0.3; l += 1.0) P.paint(s - ZEBRA_HALF, s + ZEBRA_HALF, l, l + 0.5);
}

/** A straight arrow in the lane centred on l: from s, pointing +s (dir 1, the runner's way) or −s (dir −1, at the runner). */
function arrow(P: RoadPainter, s: number, l: number, dir: 1 | -1 = 1): void {
  const tip = s + dir * 5;
  const base = s + dir * 3.2;
  P.paint(Math.min(s, base), Math.max(s, base), l - 0.08, l + 0.08);
  P.paintTri(dir > 0 ? [[base, l - 0.4], [base, l + 0.4], [tip, l]] : [[base, l + 0.4], [base, l - 0.4], [tip, l]]);
  const f = P.ts.f(s + dir * 2.5);
  const m = P.ts.p(s + dir * 2.5, l, 0);
  reportArrow({ x: m.x, z: m.z, ux: f.tx * dir, uz: f.tz * dir, what: "approach" });
}

const RUN = new THREE.Color(PAL.runnable);
/** A pedestrian floor reaching this far (m) beyond the lanes on a side is open ground (a plaza). */
const OPEN_FLOOR = 3;

/** The route at s runs on a mapped square's floor (plaza). */
export function onSquare(ctx: CityCtx, s: number): boolean {
  const L = ctx.track.lapLength;
  const f = ctx.track.frameAt(((s % L) + L) % L);
  // (the centre or a lane's width either side: a route along a plaza's edge runs on its floor too)
  return [-3, 0, 3].some((l) => ctx.city.squares.some((q) => pointInFlat(f.x + f.nx * l, f.z + f.nz * l, q.ring)));
}
const OFF = new THREE.Color(PAL.roadOff);
/** The off-road tint lies under the markings (they are drawn at 6 mm). */
const TINT_Y = 0.003;
const HEDGE = PAL.trees[2];

/**
 * Make the runnable surface unmistakable (docs/design.md): runnable sidewalk / median /
 * pedestrian lanes in the path colour (where the engine's lanes really are, blending across
 * boundaries); carriageway not covered by any lane in the "off" road tint; hedges on medians the
 * runner cannot use. The edges of the runnable area and the lines between path lanes are the
 * borders module's (borders.ts).
 */
function legibility(P: RoadPainter, lay: LaneLayout, a: number, b: number, ped: boolean, ss: number[], planted: boolean, bridge: boolean, square: (s: number) => boolean): void {
  const lanes = lay.offsets.map((o, i) => ({ from: o - lay.widths[i]! / 2, to: o + lay.widths[i]! / 2, kind: lay.kinds[i] as string, flow: lay.flow[i]! }));
  // runnable path lanes in the runnable colour on every surface, pedestrian streets included (the
  // rest of the floor to the walls stays in pavement colour)
  P.offRoad = true;
  const yRun = ped ? 0.045 : FLUSH + 0.045;
  const tr = P.ts.track;
  // (across a mapped square the lanes keep the square's own floor: only the bands and the lines
  // between the lanes mark the way, as a route marked across a real plaza would be)
  const runs: [number, number][] = [];
  for (let q = a; q < b - 1e-6; q = Math.min(b, q + 1)) {
    const q1 = Math.min(b, q + 1);
    if (square((q + q1) / 2)) continue;
    const last = runs[runs.length - 1];
    if (last && Math.abs(last[1] - q) < 1e-6) last[1] = q1;
    else runs.push([q, q1]);
  }
  lay.kinds.forEach((kind, k) => {
    if (kind === "road") return;
    for (const [r0, r1] of runs) P.paint(r0, r1, (s) => laneOffsetAt(tr, k, s) - laneWidthAt(tr, k, s) / 2, (s) => laneOffsetAt(tr, k, s) + laneWidthAt(tr, k, s) / 2, RUN, yRun);
  });
  P.offRoad = false;
  // carriageway the runner cannot use (the tint follows the straight kerbs: it stops square before a junction)
  P.stopAtJunction = "square";
  for (const c of lay.carriageways) {
    const cover = lanes.filter((l) => l.kind === "road" && l.to > c.from && l.from < c.to);
    const lo = Math.min(...cover.map((l) => l.from), c.to);
    const hi = Math.max(...cover.map((l) => l.to), c.from);
    if (cover.length === 0) P.paint(a, b, c.from, c.to, OFF, TINT_Y);
    else {
      if (lo - c.from > 0.4) P.paint(a, b, c.from, lo, OFF, TINT_Y);
      if (c.to - hi > 0.4) P.paint(a, b, hi, c.to, OFF, TINT_Y);
    }
  }
  P.stopAtJunction = false;
  const p = P.bag.props;
  const m = flatMaterial();
  // carriageways nobody runs on (the far side of an avenue): a hedge along their edge facing the route
  // (not on a bridge deck: Puente Real's median is its cable plane, nothing grows there)
  for (const c of bridge ? [] : lay.carriageways) {
    if (lanes.some((l) => l.kind === "road" && l.to > c.from && l.from < c.to)) continue;
    // on the median side of that carriageway's kerb (a hedge never stands on the road itself)
    const at = c.to <= lay.left + 0.6 ? c.to + 0.45 : c.from >= lay.right - 0.6 ? c.from - 0.45 : null;
    if (at !== null && !lay.median.some((md) => at > md.from + 0.2 && at < md.to - 0.2)) continue;
    if (at === null) continue;
    for (let k = 0; k + 1 < ss.length; k++) {
      // not where a neighbouring stretch makes this carriageway runnable (boundary blends)
      const wl = P.wide(ss[k]!);
      if (at > wl.left - 0.5 && at < wl.right + 0.5 && !lay.median.some((md) => at > md.from && at < md.to)) continue;
      if (P.hole !== null && P.hole((ss[k]! + ss[k + 1]!) / 2, at, true)) continue; // a street crosses here
      const AB = P.outsideJunctions(P.ts.p(ss[k]!, at, KERB), P.ts.p(ss[k + 1]!, at, KERB));
      if (!AB) continue; // inside a junction the junction plants its medians
      const [A, B] = AB;
      p.beam([A.x, A.y + 0.4, A.z], [B.x, B.y + 0.4, B.z], 0.7, HEDGE, m);
    }
  }
  // hedges along planted medians the runner cannot use (concrete reservations stay bare)
  if (planted) for (const md of lay.median) {
    const runnable = lanes.some((l) => l.kind !== "road" && l.from >= md.from - 0.1 && l.to <= md.to + 0.1);
    if (runnable) continue;
    const mid = (md.from + md.to) / 2;
    const w = Math.min(0.9, (md.to - md.from) - 0.5);
    if (w < 0.3) continue;
    for (let k = 0; k + 1 < ss.length; k++) {
      const wl = P.wide(ss[k]!);
      if (wl.offsets.some((o, j) => Math.abs(mid - o) < (wl.widths[j] ?? 0) / 2 + w / 2 + 0.2)) continue;
      if (P.hole !== null && P.hole((ss[k]! + ss[k + 1]!) / 2, mid, true)) continue; // a street crosses here
      const AB = P.outsideJunctions(P.ts.p(ss[k]!, mid, KERB), P.ts.p(ss[k + 1]!, mid, KERB));
      if (!AB) continue; // inside a junction the junction plants the median up to its nose
      const [A, B] = AB;
      p.beam([A.x, A.y + 0.4, A.z], [B.x, B.y + 0.4, B.z], w, HEDGE, m);
    }
  }
  void b;
}

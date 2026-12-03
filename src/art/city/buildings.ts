/**
 * Buildings in the toon style (docs/design.md): every real footprint extruded to its LiDAR
 * height, a flat wall colour from the building palette (varied per building), a regular grid of
 * flat windows (the tiny shared window texture: u = bays / 4, v = floors / 4), a ground-floor
 * band, a darker band at the base (baked), one accent per typology, a simple roof (flat with a
 * parapet, or terracotta hips in the old town). Typology comes from the data's tags first.
 * Permanent layer, grouped in spatial tiles: two draw calls per tile (flat + windows).
 */
import * as THREE from "three";
import { PAL } from "../palette";
import { Acc } from "./acc";
import { flatMaterial, windowsMaterial } from "./cmats";
import { CLEARANCE, wallFeet, type CityCtx, type PreparedBuilding, type Typology } from "./context";
import { centroid, obb, pointInRing, signedArea, type P2 } from "./geo";
import { hash01 } from "./shared";
import { SHADOW_REACH, ShadowProxies } from "./shadows";

const GROUND_FLOOR = 3.8;
const FLOOR_H = 3.0;
const BAY = 3.2;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

export interface BuildingStyle {
  wall: THREE.Color;
  /** Ground-floor band colour (shops, plinth). */
  ground: THREE.Color;
  accent: THREE.Color;
  accentKind: "brick" | "albero" | "balconies" | "awnings" | "glass" | "none";
  roof: THREE.Color;
  floors: number;
  Gf: number;
  flat: boolean;
  parapet: number;
  windows: boolean;
}

const c = (hex: number): THREE.Color => new THREE.Color(hex);

/** Per-building style (deterministic): shared by the extrusion and the near-route relief. */
export function styleOf(pb: PreparedBuilding): BuildingStyle {
  const r = pb.seed;
  const wall = c(PAL.buildings[Math.floor(hash01(pb.index, 9) * PAL.buildings.length)] ?? PAL.buildings[0]);
  // neighbours never quite match: a little lighter or darker plaster per building
  const jitter = 0.95 + 0.08 * hash01(pb.index, 13);
  const t: Typology = pb.typ;
  let accentKind: BuildingStyle["accentKind"] = "none";
  let accent = c(PAL.brick);
  let ground = wall.clone().multiplyScalar(0.93);
  let roof = c(PAL.flatRoof);
  let windows = true;
  switch (t) {
    case "brick":
      // Valdepasillas blocks: brick facades (a little varied per block), a pale rendered plinth
      accentKind = "brick";
      wall.copy(c(PAL.brick)).lerp(c(PAL.buildings[2]), 0.08 + 0.14 * hash01(pb.index, 11));
      accent = c(PAL.brick).multiplyScalar(0.86);
      ground = c(PAL.buildings[1]);
      break;
    case "render":
      accentKind = r < 0.5 ? "balconies" : "awnings";
      break;
    case "casco":
      // mostly whitewash, with the old town's cream, ochre and peach houses among them
      if (hash01(pb.index, 17) < 0.6) wall.setHex(PAL.whitewash);
      accentKind = "albero";
      accent = c(PAL.albero);
      // a soft albero ground floor (full albero turns to mud in the night light)
      ground = c(PAL.albero).lerp(c(PAL.whitewash), 0.4);
      roof = c(PAL.terracotta);
      break;
    case "plazaAlta":
      // the almagra red and white painted houses over the arcades
      wall.setHex(PAL.whitewash);
      accentKind = "brick";
      accent = c(PAL.almagra);
      ground = c(PAL.whitewash);
      roof = c(PAL.terracotta);
      break;
    case "modern":
      accentKind = "glass";
      accent = c(PAL.glass);
      break;
    case "shed":
    case "retail":
      wall.setHex(PAL.buildings[0]);
      ground = c(PAL.kerb);
      accentKind = "none";
      windows = t === "retail";
      break;
    case "school":
      wall.setHex(PAL.buildings[1]);
      accentKind = "brick";
      accent = c(PAL.brick);
      ground = c(PAL.brick);
      break;
    case "church":
    case "stone":
      wall.setHex(PAL.stone);
      ground = c(PAL.stone).multiplyScalar(0.94);
      windows = false;
      roof = c(PAL.terracotta);
      break;
    case "hospital":
      wall.setHex(PAL.whitewash);
      accentKind = "glass";
      accent = c(PAL.glass);
      break;
    case "theatre":
    case "public":
      wall.setHex(PAL.buildings[0]);
      ground = c(PAL.stone);
      accentKind = "none";
      break;
    case "hotel":
      accentKind = "glass";
      accent = c(PAL.glass);
      break;
  }
  if (t !== "brick" && t !== "church" && t !== "stone") wall.multiplyScalar(jitter);
  const tall = pb.top - pb.G;
  let Gf = pb.G + GROUND_FLOOR;
  let floors = Math.max(0, Math.round((pb.top - Gf) / FLOOR_H));
  if (tall < 5.2) {
    Gf = pb.top;
    floors = 0;
  }
  const flat = !pb.pitched;
  return { wall, ground, accent, accentKind, roof, floors, Gf, flat, parapet: flat ? (t === "casco" ? 0.5 : 0.9) : 0, windows };
}

export interface FacadeAccs {
  flat: Acc;
  win: Acc;
}

export function newFacadeAccs(): FacadeAccs {
  return { flat: new Acc(), win: new Acc() };
}

/**
 * Walls of one ring: ground band (+ baked dark base), window band, parapet. The foot of each wall
 * is the drawn surface in front of it (feet: one per vertex, ctx.surfaceAt), or yFrom when given.
 */
function walls(accs: FacadeAccs, ctx: CityCtx, pb: PreparedBuilding, st: BuildingStyle, ring: P2[], feet: readonly number[], yFrom: number | null, yTo: number, parapet: number, own: ReadonlySet<number> = new Set()): void {
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const C = new THREE.Vector3();
  const D = new THREE.Vector3();
  const n = new THREE.Vector3();
  const dark = st.ground.clone().multiplyScalar(0.88); // a soft, low-contrast base band
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const d = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(d.x - a.x, d.z - a.z);
    if (len < 0.05) continue;
    n.set(-(d.z - a.z) / len, 0, (d.x - a.x) / len);
    const party = ctx.isParty(pb.index, a.x, a.z, d.x, d.z);
    const ga = yFrom ?? feet[i]!;
    const gd = yFrom ?? feet[(i + 1) % ring.length]!;
    // a quad on the stretch t0..t1 of the wall (fractions of its length)
    const q = (acc: Acc, y0a: number, y0d: number, y1a: number, y1d: number, c0: THREE.Color, c1: THREE.Color, uv?: [number, number, number, number], t0 = 0, t1 = 1): void => {
      if (y1a <= y0a && y1d <= y0d) return;
      const ax = a.x + (d.x - a.x) * t0;
      const az = a.z + (d.z - a.z) * t0;
      const dx = a.x + (d.x - a.x) * t1;
      const dz = a.z + (d.z - a.z) * t1;
      A.set(ax, y0a, az);
      B.set(dx, y0d, dz);
      C.set(dx, y1d, dz);
      D.set(ax, y1a, az);
      const [u0, v0, u1, v1] = uv ?? [0, 0, 0, 0];
      acc.quad(A, B, C, D, [u0, v0], [u1, v0], [u1, v1], [u0, v1], c0, c0, c1, c1, n);
    };
    const gTop = Math.min(st.Gf, yTo);
    const simple = pb.src.dist > 12;
    // (a face the caller draws itself, such as one pierced by an arch, keeps only its parapet)
    if (own.has(i)) {
      if (parapet > 0) {
        const pc = st.accentKind === "albero" ? st.accent : st.wall.clone().multiplyScalar(0.97);
        q(accs.flat, yTo, yTo, yTo + parapet, yTo + parapet, pc, pc);
      }
      continue;
    }
    // far from the route (only seen across the skyline): one quad for the base and no parapet
    const far = pb.src.dist > 60;
    // below the street (hides slopes) and the ground floor with its darker base band; along a
    // sloping street the ground floor steps house by house (groundSteps)
    const steps = yFrom === null && !far ? groundSteps(pb, st, len, ga, gd, yTo) : [{ t0: 0, t1: 1, top: gTop, floors: st.floors }];
    // one dark quad from below the street up to 0.6 m above the foot (hides slopes, the base band),
    // the whole length of the wall (every step's top is above it)
    const base = (t: number): number => Math.min(steps[t > 0.5 ? steps.length - 1 : 0]!.top, ga + (gd - ga) * t + 0.6);
    if (yFrom === null && !far) q(accs.flat, ga - 3, gd - 3, base(0), base(1), dark, dark);
    for (const sp of steps) {
      const { t0, t1, top } = sp;
      const fa = ga + (gd - ga) * t0;
      const fd = ga + (gd - ga) * t1;
      if (yFrom === null && far) q(accs.flat, fa - 3, fd - 3, top, top, dark, st.ground, undefined, t0, t1);
      else if (yFrom === null) q(accs.flat, Math.min(top, fa + 0.6), Math.min(top, fd + 0.6), top, top, st.ground, st.ground, undefined, t0, t1);
      else q(accs.flat, fa, fd, top, top, st.ground, st.ground, undefined, t0, t1);
      // upper floors: windows (not on party walls or windowless typologies)
      if (st.floors > 0 && yTo > top) {
        const bays = Math.max(1, Math.round((len * (t1 - t0)) / BAY));
        if (party || !st.windows) q(accs.flat, top, top, yTo, yTo, st.wall, st.wall, undefined, t0, t1);
        else {
          const accentBand = st.accentKind === "brick" ? Math.min(yTo, top + FLOOR_H * Math.min(2, sp.floors)) : top;
          if (accentBand > top) q(accs.win, top, top, accentBand, accentBand, st.accent, st.accent, [0, 0, bays / 4, (accentBand - top) / FLOOR_H / 4], t0, t1);
          q(accs.win, accentBand, accentBand, yTo, yTo, st.wall, st.wall, [0, ((accentBand - top) / FLOOR_H) / 4, bays / 4, sp.floors / 4], t0, t1);
        }
      }
    }
    if (parapet > 0 && far) {
      // the roof edge alone reads from that far
    } else if (parapet > 0 && simple) {
      const pc = st.accentKind === "albero" ? st.accent : st.wall.clone().multiplyScalar(0.97);
      q(accs.flat, yTo, yTo, yTo + parapet, yTo + parapet, pc, pc);
    } else if (parapet > 0) {
      const pc = st.accentKind === "albero" ? st.accent : st.wall.clone().multiplyScalar(0.97);
      q(accs.flat, yTo, yTo, yTo + parapet, yTo + parapet, pc, pc);
      // inside face
      A.set(d.x, yTo, d.z);
      B.set(a.x, yTo, a.z);
      C.set(a.x, yTo + parapet, a.z);
      D.set(d.x, yTo + parapet, d.z);
      accs.flat.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], pc, pc, pc, pc, n.clone().negate());
    }
  }
}

function roofFlat(acc: Acc, ring: P2[], y: number, color: THREE.Color, down = false): void {
  const contour = ring.map((p) => new THREE.Vector2(p.x, p.z));
  let tris: number[][];
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch {
    return;
  }
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const cc = new THREE.Vector3();
  for (const t of tris) {
    const p0 = ring[t[0]!]!;
    const p1 = ring[t[1]!]!;
    const p2 = ring[t[2]!]!;
    a.set(p0.x, y, p0.z);
    b.set(p1.x, y, p1.z);
    cc.set(p2.x, y, p2.z);
    const cy = (b.z - a.z) * (cc.x - a.x) - (b.x - a.x) * (cc.z - a.z);
    const flip = down ? cy > 0 : cy < 0;
    const [q1, q2] = flip ? [cc, b] : [b, cc];
    acc.tri(a, q1, q2, [0, 0], [0, 0], [0, 0], color, down ? DOWN : UP);
  }
}

/** Hip roof over the footprint's oriented box, eave at y. */
function hipRoof(acc: Acc, ring: P2[], y: number, col: THREE.Color): boolean {
  const o = obb(ring);
  const area = -signedArea(ring);
  if (ring.length > 10 || area / (4 * o.hl * o.hw) < 0.82 || o.hw < 1.5) return false;
  const hl = o.hl + 0.3;
  const hw = o.hw + 0.3;
  const rise = Math.min(2.4, o.hw * 0.5);
  const ux = o.ux;
  const uz = o.uz;
  const vx = -uz;
  const vz = ux;
  const P = (u: number, v: number, h: number): THREE.Vector3 => new THREE.Vector3(o.cx + ux * u + vx * v, y + h, o.cz + uz * u + vz * v);
  const r = Math.max(0, hl - hw);
  const e = [P(-hl, -hw, 0), P(hl, -hw, 0), P(hl, hw, 0), P(-hl, hw, 0)];
  const r0 = P(-r, 0, rise);
  const r1 = P(r, 0, rise);
  const faces: THREE.Vector3[][] = [[e[0]!, e[1]!, r1, r0], [e[2]!, e[3]!, r0, r1], [e[1]!, e[2]!, r1], [e[3]!, e[0]!, r0]];
  faces.forEach((pts, k) => {
    const nrm = new THREE.Vector3().subVectors(pts[1]!, pts[0]!).cross(new THREE.Vector3().subVectors(pts[2]!, pts[0]!));
    const list = nrm.y < 0 ? [...pts].reverse() : pts;
    const cc = col.clone().multiplyScalar(k % 2 ? 0.92 : 1);
    if (list.length === 4) acc.quad(list[0]!, list[1]!, list[2]!, list[3]!, [0, 0], [0, 0], [0, 0], [0, 0], cc);
    else acc.tri(list[0]!, list[1]!, list[2]!, [0, 0], [0, 0], [0, 0], cc);
  });
  return true;
}

/** Church towers / bell gables and the like: simple flat volumes. */
function extras(acc: Acc, pb: PreparedBuilding, st: BuildingStyle, ring: P2[]): void {
  if (pb.typ !== "church" || pb.src.id === "r9755446") return;
  const o = obb(ring);
  const tall = pb.top - pb.G;
  // tower at the end of the long axis (or a bell gable on small chapels)
  const ex = o.cx + o.ux * (o.hl - 2.5);
  const ez = o.cz + o.uz * (o.hl - 2.5);
  const w = Math.min(5, o.hw * 1.2);
  const h = Math.max(tall + 7, (pb.src.peak ?? 0) || 0);
  const box = (x: number, z: number, hw: number, y0: number, y1: number, col: THREE.Color): void => {
    const cs: P2[] = [
      { x: x - o.ux * hw - o.uz * hw, z: z - o.uz * hw + o.ux * hw },
      { x: x + o.ux * hw - o.uz * hw, z: z + o.uz * hw + o.ux * hw },
      { x: x + o.ux * hw + o.uz * hw, z: z + o.uz * hw - o.ux * hw },
      { x: x - o.ux * hw + o.uz * hw, z: z - o.uz * hw - o.ux * hw },
    ];
    const r = signedArea(cs) > 0 ? cs.reverse() : cs;
    for (let i = 0; i < 4; i++) {
      const a = r[i]!;
      const b = r[(i + 1) % 4]!;
      acc.quad(new THREE.Vector3(a.x, y0, a.z), new THREE.Vector3(b.x, y0, b.z), new THREE.Vector3(b.x, y1, b.z), new THREE.Vector3(a.x, y1, a.z), [0, 0], [0, 0], [0, 0], [0, 0], col);
    }
    roofFlat(acc, r, y1, col.clone().multiplyScalar(0.95));
  };
  if (o.hl > 9 && tall > 6) {
    box(ex, ez, w / 2, pb.G, pb.G + h, st.wall);
    // belfry: dark openings band and a little pyramid cap
    box(ex, ez, w / 2 + 0.05, pb.G + h - 3.2, pb.G + h - 1.2, c(0x6b5d4e));
    box(ex, ez, w / 2 + 0.2, pb.G + h, pb.G + h + 0.4, st.wall.clone().multiplyScalar(0.95));
  } else {
    // espadaña: a flat bell gable on the front
    const gx = o.cx + o.ux * o.hl;
    const gz = o.cz + o.uz * o.hl;
    box(gx, gz, 1.2, pb.top - 0.5, pb.top + 3, st.wall);
  }
}

/** Narrowest step of a sloping wall's ground floor: one house's frontage (m). */
const HOUSE = 6.4;
/** A sloping wall steps once per this much drop of its foot (m). */
const STEP_DROP = 0.8;
/** Buildings this close to the route (m) step their ground floors; farther ones keep one step per wall. */
const STEP_REACH = 25;

/** One house-wide step of a wall's ground floor: t0..t1 along the wall, the band's top, the floors above. */
export interface GroundStep {
  t0: number;
  t1: number;
  top: number;
  floors: number;
}

/**
 * The ground floor of a wall of length len with feet fa and fd at its ends, in steps: each step's
 * band is level, GROUND_FLOOR above its own higher foot (never above the building's ground-floor
 * line). On a sloping street a long wall is a row of houses: it steps once per STEP_DROP of drop, no
 * step narrower than a HOUSE, so the band's top steps down with the street instead of the band
 * growing taller along the whole block. Upper-floor windows start at each step's top.
 */
export function groundSteps(pb: PreparedBuilding, st: BuildingStyle, len: number, fa: number, fd: number, yTo: number): GroundStep[] {
  const top = Math.min(st.Gf, yTo);
  if (st.floors === 0) return [{ t0: 0, t1: 1, top, floors: 0 }];
  const n = pb.src.dist <= STEP_REACH ? Math.max(1, Math.min(Math.floor(len / HOUSE), Math.ceil(Math.abs(fd - fa) / STEP_DROP))) : 1;
  return Array.from({ length: n }, (_, k) => {
    const t0 = k / n;
    const t1 = (k + 1) / n;
    const tk = Math.min(top, Math.max(fa + (fd - fa) * t0, fa + (fd - fa) * t1) + GROUND_FLOOR);
    return { t0, t1, top: tk, floors: tk === top ? st.floors : Math.max(1, Math.round((yTo - tk) / FLOOR_H)) };
  });
}

/** Where a face of an arch's upper footprint is open: the stretch of edge `edge` (metres t0..t1
 *  along it) that no pier stands under. */
interface Opening {
  edge: number;
  t0: number;
  t1: number;
}

function passageOpenings(upper: P2[], piers: P2[][]): Opening[] {
  const out: Opening[] = [];
  for (let i = 0; i < upper.length; i++) {
    const a = upper[i]!;
    const d = upper[(i + 1) % upper.length]!;
    const len = Math.hypot(d.x - a.x, d.z - a.z);
    if (len < 2) continue;
    const ux = (d.x - a.x) / len;
    const uz = (d.z - a.z) / len;
    // the stretch of this edge each pier stands on (its vertices on the edge's line)
    const spans: [number, number][] = [];
    for (const r of piers) {
      const on = r.filter((p) => Math.abs((p.x - a.x) * uz - (p.z - a.z) * ux) < 0.4).map((p) => (p.x - a.x) * ux + (p.z - a.z) * uz);
      if (on.length >= 2) spans.push([Math.max(0, Math.min(...on)), Math.min(len, Math.max(...on))]);
    }
    if (spans.length < 2) continue;
    spans.sort((p, q) => p[0] - q[0]);
    let best: Opening | null = null;
    for (let k = 0; k + 1 < spans.length; k++) {
      const t0 = spans[k]![1];
      const t1 = spans[k + 1]![0];
      if (t1 - t0 > 1.5 && (!best || t1 - t0 > best.t1 - best.t0)) best = { edge: i, t0, t1 };
    }
    if (best) out.push(best);
  }
  return out;
}

/**
 * The arch of a passage: both open faces with a round arch cut out of them and a granite rim, the
 * vault joining them (whitewash in shade), and a granite impost round the top of every pier.
 */
function passageArch(acc: Acc, upper: P2[], piers: P2[][], openings: Opening[], spring: number, yTo: number, st: BuildingStyle): void {
  const N = 8;
  const granite = c(PAL.granite);
  const impost = granite.clone().multiplyScalar(0.86);
  const vault = c(PAL.whitewash).multiplyScalar(0.72);
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  /** Points of the arch of opening o at k = 0..N (from t0 to t1), `grow` m outside the intrados. */
  const curve = (o: Opening, grow: number, out = 0): THREE.Vector3[] => {
    const a = upper[o.edge]!;
    const d = upper[(o.edge + 1) % upper.length]!;
    const len = Math.hypot(d.x - a.x, d.z - a.z);
    const ux = (d.x - a.x) / len;
    const uz = (d.z - a.z) / len;
    const half = (o.t1 - o.t0) / 2;
    const mid = (o.t0 + o.t1) / 2;
    // a semicircle where the building is tall enough, else a lower (elliptical) arch
    const rise = Math.min(half, yTo - spring - 0.9);
    return Array.from({ length: N + 1 }, (_, k) => {
      const th = Math.PI * (1 - k / N);
      const along = mid + Math.cos(th) * (half + grow);
      const y = spring + Math.sin(th) * (rise + grow);
      return V(a.x + ux * along - uz * out, y, a.z + uz * along + ux * out);
    });
  };
  for (const o of openings) {
    const a = upper[o.edge]!;
    const d = upper[(o.edge + 1) % upper.length]!;
    const len = Math.hypot(d.x - a.x, d.z - a.z);
    const ux = (d.x - a.x) / len;
    const uz = (d.z - a.z) / len;
    const P = (t: number, y: number): THREE.Vector3 => V(a.x + ux * t, y, a.z + uz * t);
    // the face round the arch (outward = (-uz, ux), the order the walls use)
    const face = (t0: number, t1: number, y0a: number, y0b: number): void => acc.quad(P(t0, y0a), P(t1, y0b), P(t1, yTo), P(t0, yTo), [0, 0], [0, 0], [0, 0], [0, 0], st.wall, st.wall, st.wall, st.wall);
    face(0, o.t0, spring, spring);
    face(o.t1, len, spring, spring);
    const intra = curve(o, 0);
    const rim = curve(o, 0.45, 0.03);
    const intraOut = curve(o, 0, 0.03);
    for (let k = 0; k < N; k++) {
      const p = intra[k]!;
      const q = intra[k + 1]!;
      acc.quad(p, q, V(q.x, yTo, q.z), V(p.x, yTo, p.z), [0, 0], [0, 0], [0, 0], [0, 0], st.wall, st.wall, st.wall, st.wall);
      // the granite rim (voussoirs), a little proud of the face
      acc.quad(intraOut[k]!, intraOut[k + 1]!, rim[k + 1]!, rim[k]!, [0, 0], [0, 0], [0, 0], [0, 0], granite, granite, granite, granite);
    }
  }
  // the vault between the two faces: pair each opening with the facing one (nearest ends together)
  if (openings.length === 2) {
    const A = curve(openings[0]!, 0);
    let B = curve(openings[1]!, 0);
    if (A[0]!.distanceTo(B[0]!) > A[0]!.distanceTo(B[N]!)) B = [...B].reverse();
    const axis = A[0]!.clone().add(A[N]!).add(B[0]!).add(B[N]!).multiplyScalar(0.25);
    for (let k = 0; k < N; k++) {
      const p0 = A[k]!;
      const p1 = A[k + 1]!;
      const q0 = B[k]!;
      const q1 = B[k + 1]!;
      // facing the passage's axis (the walk under it)
      const n = new THREE.Vector3().subVectors(p1, p0).cross(new THREE.Vector3().subVectors(q0, p0));
      const toAxis = new THREE.Vector3(axis.x - p0.x, axis.y - p0.y, axis.z - p0.z);
      if (n.dot(toAxis) > 0) acc.quad(p0, p1, q1, q0, [0, 0], [0, 0], [0, 0], [0, 0], vault);
      else acc.quad(p0, q0, q1, p1, [0, 0], [0, 0], [0, 0], [0, 0], vault);
    }
  }
  // the impost: a granite band round the top of every pier, a little proud
  for (const r of piers) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!;
      const d = r[(i + 1) % r.length]!;
      const len = Math.hypot(d.x - a.x, d.z - a.z);
      if (len < 0.2) continue;
      const nx = (-(d.z - a.z) / len) * 0.06;
      const nz = ((d.x - a.x) / len) * 0.06;
      acc.quad(V(a.x + nx, spring - 0.35, a.z + nz), V(d.x + nx, spring - 0.35, d.z + nz), V(d.x + nx, spring, d.z + nz), V(a.x + nx, spring, a.z + nz), [0, 0], [0, 0], [0, 0], [0, 0], impost);
    }
  }
}

/** Extrude one prepared building into the accumulators. */
export function emitBuilding(accs: FacadeAccs, ctx: CityCtx, pb: PreparedBuilding): void {
  const st = styleOf(pb);
  const roofY = pb.top;
  const rings = [pb.ring, ...pb.extra];
  if (pb.upperRing) {
    // an arch over the street (the Arco del Peso out of Plaza Alta): granite piers up to the
    // springing at the clearance, a round arch with a granite rim in both faces, a whitewashed
    // vault between them, and the building above
    const arch = Math.min(roofY - 1.5, pb.G + CLEARANCE);
    for (const r of rings) walls(accs, ctx, pb, { ...st, floors: 0, Gf: arch, ground: c(PAL.granite) }, r, wallFeet(ctx, r), null, arch, 0);
    const openings = passageOpenings(pb.upperRing, rings);
    walls(accs, ctx, pb, { ...st, Gf: arch }, pb.upperRing, [], arch, roofY, st.parapet, new Set(openings.map((o) => o.edge)));
    passageArch(accs.flat, pb.upperRing, rings, openings, arch, roofY, st);
    roofFlat(accs.flat, pb.upperRing, roofY, st.roof);
    return;
  }
  for (const r of rings) {
    const pitched = pb.pitched && hipRoof(accs.flat, r, roofY - 0.6, st.roof);
    walls(accs, ctx, pb, st, r, wallFeet(ctx, r), null, pitched ? roofY - 0.6 : roofY, pitched ? 0 : st.parapet);
    if (!pitched) roofFlat(accs.flat, r, roofY, st.roof);
    extras(accs.flat, pb, st, r);
    // lift overrun on apartment blocks
    const tall = roofY - pb.G;
    if (st.flat && tall > 11 && -signedArea(r) > 120 && pb.typ !== "shed") {
      const cc = centroid(r);
      const w = 2.2 + pb.seed * 1.5;
      const box: P2[] = [
        { x: cc.x - w, z: cc.z - w * 0.7 }, { x: cc.x - w, z: cc.z + w * 0.7 }, { x: cc.x + w, z: cc.z + w * 0.7 }, { x: cc.x + w, z: cc.z - w * 0.7 },
      ];
      if (box.every((p) => pointInRing(p.x, p.z, r))) {
        walls(accs, ctx, pb, { ...st, floors: 0, Gf: roofY + 3, ground: st.wall, windows: false }, box, [], roofY, roofY + 2.6, 0);
        roofFlat(accs.flat, box, roofY + 2.6, st.roof);
      }
    }
  }
}

/** Build the whole permanent building layer: big tiles, two draw calls each. */
export function buildAllBuildings(ctx: CityCtx): THREE.Group {
  const g = new THREE.Group();
  g.name = "buildings";
  const tiles = new Map<string, FacadeAccs>();
  for (const pb of ctx.buildings) {
    const T = 360;
    const key = `${Math.floor((pb.ring[0]?.x ?? 0) / T)},${Math.floor((pb.ring[0]?.z ?? 0) / T)}`;
    let a = tiles.get(key);
    if (!a) tiles.set(key, (a = newFacadeAccs()));
    emitBuilding(a, ctx, pb);
  }
  for (const [key, a] of tiles) {
    const f = a.flat.mesh(flatMaterial(), `walls-${key}`);
    const w = a.win.mesh(windowsMaterial(), `windows-${key}`);
    for (const m of [f, w]) {
      if (!m) continue;
      // the big tiles cast nothing: the blocks near the route cast through their proxies
      m.castShadow = false;
      g.add(m);
    }
  }
  const proxies = new ShadowProxies();
  for (const pb of ctx.buildings) {
    if (pb.src.dist > SHADOW_REACH) continue;
    const y0 = pb.G - 1;
    if (pb.upperRing) {
      const arch = Math.min(pb.top - 1.5, pb.G + CLEARANCE);
      for (const r of [pb.ring, ...pb.extra]) proxies.prism(r, y0, arch);
      proxies.prism(pb.upperRing, arch, pb.top);
    } else for (const r of [pb.ring, ...pb.extra]) proxies.prism(r, y0, pb.top);
  }
  g.add(proxies.build("building-shadows"));
  return g;
}

export function typDefColour(t: Typology): number {
  return t === "casco" ? PAL.albero : PAL.brick;
}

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
import { flatMaterial, shopGlassUv, windowsMaterial } from "./cmats";
import { CLEARANCE, wallFeet, type CityCtx, type PreparedBuilding, type Typology } from "./context";
import { centroid, obb, pointInFlat, pointInRing, ringPoints, signedArea, type P2 } from "./geo";
import { patUv, patV, setPlazaAltaPaving, type PatKind } from "./paving";
import { hash01 } from "./shared";
import { SHADOW_REACH, ShadowProxies } from "./shadows";

const GROUND_FLOOR = 3.8;
export const FLOOR_H = 3.0;
export const BAY = 3.2;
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
  /** Painted wall pattern on the facades that face Plaza Alta (paving.ts), else null. */
  pat: PatKind | null;
  /** Plaza Alta's look for this house, else null. */
  plaza: PlazaLook | null;
  /** Bare stone (towers, walls, churches): the masonry pattern of every flat face, else null. */
  masonry: PatKind | null;
  /** The low band at the foot of every wall. */
  plinth: THREE.Color;
}

/**
 * Plaza Alta's houses (#47): the Casas Coloradas' almagra-and-white blocks along the north row
 * and the east end, white with grey lozenges by the Torre de los Caballeros (as in the photos of
 * the square), and the south row whitewashed over its arcade with albero trim.
 */
export type PlazaLook = "colorada" | "mudejar" | "white";
const PLAZA_LOOK = new WeakMap<PreparedBuilding, PlazaLook>();

/** Decide every Plaza Alta house's look (from the square's footprint and the tower in its row). */
function assignPlazaLooks(ctx: CityCtx): void {
  const fp = ctx.landmark("plaza-alta")?.footprint?.[0];
  if (!fp) return;
  const o = obb(ringPoints(fp));
  setPlazaAltaPaving(o.cx, o.cz, o.ux, o.uz, o.hl, o.hw);
  const tower = ctx.buildings.find((b) => b.src.tags?.["name"] === "Torre de los Caballeros");
  const side = (p: P2): number => Math.sign((p.x - o.cx) * o.uz * -1 + (p.z - o.cz) * o.ux);
  const tc = tower ? centroid(tower.ring) : null;
  const towerSide = tc ? side(tc) : 0;
  for (const pb of ctx.buildings) {
    if (pb.typ !== "plazaAlta") continue;
    const cc = centroid(pb.ring);
    let look: PlazaLook = "colorada";
    if (tc && side(cc) !== towerSide) look = "white";
    else if (tc && Math.hypot(cc.x - tc.x, cc.z - tc.z) < 9) look = "mudejar";
    PLAZA_LOOK.set(pb, look);
  }
}

const c = (hex: number): THREE.Color => new THREE.Color(hex);

/** Rendered blocks' plasters: the bright part of the palette and a rose. */
const RENDER_WALLS = [PAL.buildings[0], PAL.buildings[1], PAL.buildings[3], PAL.buildings[5], PAL.buildings[7], PAL.rose];
/** Newer blocks: white and cream. */
const MODERN_WALLS = [PAL.whitewash, PAL.buildings[0], PAL.buildings[6]];

/** Per-building style (deterministic): shared by the extrusion and the near-route relief. */
export function styleOf(pb: PreparedBuilding): BuildingStyle {
  const r = pb.seed;
  const wall = c(PAL.buildings[Math.floor(hash01(pb.index, 9) * PAL.buildings.length)] ?? PAL.buildings[0]);
  // neighbours never quite match: a little lighter or darker plaster per building
  const jitter = 0.95 + 0.08 * hash01(pb.index, 13);
  const t: Typology = pb.typ;
  let accentKind: BuildingStyle["accentKind"] = "none";
  let plinth: THREE.Color | null = null;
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
      // the sunlit palette only (#47: the sand and ochre plasters turned whole modern blocks in
      // the Margen derecha and San Francisco muddy beige in the shade): white, cream,
      // peach and rose, over a stone plinth
      wall.setHex(RENDER_WALLS[Math.floor(hash01(pb.index, 9) * RENDER_WALLS.length)] ?? PAL.whitewash);
      ground = wall.clone().multiplyScalar(0.96);
      plinth = c(PAL.granite);
      break;
    case "casco":
      // mostly whitewash, with the old town's cream, ochre and peach houses among them
      if (hash01(pb.index, 17) < 0.6) wall.setHex(PAL.whitewash);
      accentKind = "albero";
      accent = c(PAL.albero);
      // the ground floor in the house's own plaster over an albero plinth (#47: a soft albero band
      // over the whole ground floor read as a muddy stripe in the shade of the narrow streets)
      ground = wall.clone().multiplyScalar(0.97);
      plinth = c(PAL.albero).multiplyScalar(0.94);
      roof = c(PAL.terracotta);
      break;
    case "plazaAlta":
      // painted houses over the arcades: the pattern is drawn on the walls facing the square
      // (arcadeEdges); the backs are whitewash
      wall.setHex(PAL.whitewash);
      accentKind = PLAZA_LOOK.get(pb) === "white" ? "albero" : "none";
      accent = c(PAL.albero);
      ground = c(PAL.whitewash);
      roof = c(PAL.terracotta);
      break;
    case "modern":
      accentKind = "glass";
      accent = c(PAL.glass);
      // white and cream, as Badajoz's newer blocks are
      wall.setHex(MODERN_WALLS[Math.floor(hash01(pb.index, 9) * MODERN_WALLS.length)] ?? PAL.whitewash);
      ground = wall.clone().multiplyScalar(0.96);
      plinth = c(PAL.granite);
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
  const plaza = t === "plazaAlta" ? PLAZA_LOOK.get(pb) ?? "colorada" : null;
  const pat: PatKind | null = plaza === "colorada" || plaza === "mudejar" ? plaza : null;
  return { wall, ground, accent, accentKind, roof, floors, Gf, flat, parapet: flat ? (t === "casco" || t === "plazaAlta" ? 0.5 : 0.9) : 0, windows, pat, plaza, masonry: t === "stone" ? "rubble" : t === "church" ? "ashlar" : null, plinth: plinth ?? ground.clone().multiplyScalar(0.88) };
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
function walls(accs: FacadeAccs, ctx: CityCtx, pb: PreparedBuilding, st: BuildingStyle, ring: P2[], feet: readonly number[], yFrom: number | null, yTo: number, parapet: number, own: ReadonlySet<number> = new Set(), arcs: ReadonlySet<number> = new Set()): void {
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const C = new THREE.Vector3();
  const D = new THREE.Vector3();
  const n = new THREE.Vector3();
  const dark = st.plinth; // the base band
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
      // (bare stone buildings: every flat face is masonry)
      const [u0, v0, u1, v1] = uv ?? (st.masonry && acc === accs.flat ? [patUv(st.masonry)[0], 0, patUv(st.masonry)[0], 0] : [0, 0, 0, 0]);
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
    // (an arcaded face: the arcade draws the ground floor, the floors above take the painted pattern)
    const arc = arcs.has(i);
    // (Plaza Alta's painted houses are painted on every street face, round the corners too)
    const pv = st.pat && !party ? patV(st.pat) : 0;
    if (yFrom === null && !far && !arc) q(accs.flat, ga - 3, gd - 3, base(0), base(1), dark, dark);
    for (const sp of steps) {
      const { t0, t1, top } = sp;
      const fa = ga + (gd - ga) * t0;
      const fd = ga + (gd - ga) * t1;
      if (arc) {
        // the arcade below
      } else if (yFrom === null && far) q(accs.flat, fa - 3, fd - 3, top, top, st.ground.clone().multiplyScalar(0.88), st.ground, undefined, t0, t1);
      else if (yFrom === null) q(accs.flat, Math.min(top, fa + 0.6), Math.min(top, fd + 0.6), top, top, st.ground, st.ground, undefined, t0, t1);
      else q(accs.flat, fa, fd, top, top, st.ground, st.ground, undefined, t0, t1);
      // upper floors: windows (not on party walls or windowless typologies)
      if (st.floors > 0 && yTo > top) {
        const bays = Math.max(1, Math.round((len * (t1 - t0)) / BAY));
        if (party || !st.windows) q(accs.flat, top, top, yTo, yTo, st.wall, st.wall, undefined, t0, t1);
        else {
          const accentBand = st.accentKind === "brick" ? Math.min(yTo, top + FLOOR_H * Math.min(2, sp.floors)) : top;
          if (accentBand > top) q(accs.win, top, top, accentBand, accentBand, st.accent, st.accent, [0, 0, bays / 4, (accentBand - top) / FLOOR_H / 4], t0, t1);
          q(accs.win, accentBand, accentBand, yTo, yTo, st.wall, st.wall, [0, ((accentBand - top) / FLOOR_H) / 4 + pv, bays / 4, sp.floors / 4 + pv], t0, t1);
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
      // a cornice under the parapet on the street faces near the route: a band that stands out
      // of the wall and its underside in shade (#47: facades read as boxes without one)
      if (!party && pb.src.dist <= CORNICE_REACH && len > 2) {
        const out = 0.26;
        const cc = st.wall.clone().multiplyScalar(1.02);
        const under = st.wall.clone().multiplyScalar(0.82);
        A.set(a.x + n.x * out, yTo - 0.26, a.z + n.z * out);
        B.set(d.x + n.x * out, yTo - 0.26, d.z + n.z * out);
        C.set(d.x + n.x * out, yTo + 0.06, d.z + n.z * out);
        D.set(a.x + n.x * out, yTo + 0.06, a.z + n.z * out);
        accs.flat.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], cc, cc, cc, cc, n);
        C.set(d.x, yTo - 0.26, d.z);
        D.set(a.x, yTo - 0.26, a.z);
        accs.flat.quad(D, C, B, A, [0, 0], [0, 0], [0, 0], [0, 0], under, under, under, under, DOWN);
        C.set(d.x + n.x * out, yTo + 0.06, d.z + n.z * out);
        D.set(a.x + n.x * out, yTo + 0.06, a.z + n.z * out);
        A.set(a.x, yTo + 0.06, a.z);
        B.set(d.x, yTo + 0.06, d.z);
        accs.flat.quad(A, D, C, B, [0, 0], [0, 0], [0, 0], [0, 0], cc, cc, cc, cc, UP);
      }
    }
  }
}

/** Buildings this close to the route (m) get cornices and eaves with a depth. */
const CORNICE_REACH = 32;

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
function hipFits(ring: P2[]): boolean {
  const o = obb(ring);
  const area = -signedArea(ring);
  return !(ring.length > 10 || area / (4 * o.hl * o.hw) < 0.82 || o.hw < 1.5);
}

/** Top of a ring's walls as drawn: the eave under a hip roof, else the roof line. */
export function wallTop(pb: PreparedBuilding, ring: P2[]): number {
  return pb.pitched && hipFits(ring) ? pb.top - 0.6 : pb.top;
}

function hipRoof(acc: Acc, ring: P2[], y: number, col: THREE.Color, eaves = false): boolean {
  const o = obb(ring);
  if (!hipFits(ring)) return false;
  if (eaves) {
    // near the route: the tiles' thick edge along the eaves and the whitewashed soffit under them
    const E = (u: number, v: number, h: number): THREE.Vector3 => new THREE.Vector3(o.cx + o.ux * u - o.uz * v, y + h, o.cz + o.uz * u + o.ux * v);
    const edge = col.clone().multiplyScalar(0.72);
    const soffit = c(PAL.whitewash).multiplyScalar(0.8);
    const L = o.hl + 0.3;
    const W = o.hw + 0.3;
    const corners: [number, number][] = [[-L, -W], [L, -W], [L, W], [-L, W]];
    for (let k = 0; k < 4; k++) {
      const [u0, v0] = corners[k]!;
      const [u1, v1] = corners[(k + 1) % 4]!;
      const mid = E((u0 + u1) / 2, (v0 + v1) / 2, 0);
      const outDir = { x: mid.x - o.cx, y: 0, z: mid.z - o.cz };
      quadTo(acc, E(u0, v0, -0.16), E(u1, v1, -0.16), E(u1, v1, 0.02), E(u0, v0, 0.02), outDir, edge);
      // (the soffit runs in from the eave to the walls' box, 0.32 m)
      const inU = (L - 0.32) / L;
      const inV = (W - 0.32) / W;
      quadTo(acc, E(u0, v0, -0.16), E(u1, v1, -0.16), E(u1 * inU, v1 * inV, -0.16), E(u0 * inU, v0 * inV, -0.16), { x: 0, y: -1, z: 0 }, soffit);
    }
  }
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
    // terracotta tiles in rows down the slope (paving.ts)
    const t = patUv("tiles");
    if (list.length === 4) acc.quad(list[0]!, list[1]!, list[2]!, list[3]!, t, t, t, t, cc);
    else acc.tri(list[0]!, list[1]!, list[2]!, t, t, t, cc);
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

/** An arcade's depth behind the facade line (m) and the wall thickness its arches cut through. */
const ARCADE_DEPTH = 3.2;
const ARCADE_WALL = 0.5;
/** Height of the arches' springing (the columns' capitals) above the walk (m). */
const ARCADE_SPRING = 2.1;
const ARCADES = new WeakMap<PreparedBuilding, Map<number, number>>();

/**
 * The faces of a Plaza Alta house that carry the arcade (edge index → arcade depth): every wall
 * of 3 m or more that is not a party wall and looks onto the square (a point 3 m out lies in the
 * square's footprint), deep enough for a walk inside the footprint.
 */
export function arcadeEdges(ctx: CityCtx, pb: PreparedBuilding): Map<number, number> {
  let m = ARCADES.get(pb);
  if (m) return m;
  m = new Map();
  ARCADES.set(pb, m);
  const fp = ctx.landmark("plaza-alta")?.footprint?.[0];
  if (pb.typ !== "plazaAlta" || !fp || pb.upperRing) return m;
  const ring = pb.ring;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const d = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(d.x - a.x, d.z - a.z);
    if (len < 3 || ctx.isParty(pb.index, a.x, a.z, d.x, d.z)) continue;
    const nx = -(d.z - a.z) / len;
    const nz = (d.x - a.x) / len;
    const mx = (a.x + d.x) / 2;
    const mz = (a.z + d.z) / 2;
    if (!pointInFlat(mx + nx * 3, mz + nz * 3, fp)) continue;
    // as deep as the footprint allows along the whole face (never less than a 1.8 m walk)
    let depth = ARCADE_DEPTH;
    const inside = (dp: number): boolean => [0.08, 0.5, 0.92].every((t) => pointInRing(a.x + (d.x - a.x) * t - nx * dp, a.z + (d.z - a.z) * t - nz * dp, ring));
    while (depth >= 1.8 && !inside(depth + 0.2)) depth -= 0.4;
    if (depth >= 1.8) m.set(i, depth);
  }
  return m;
}

/** Put the four corners in the order whose face normal points along `dir` (Lambert is one-sided). */
function quadTo(acc: Acc, a: THREE.Vector3, b: THREE.Vector3, cc: THREE.Vector3, d: THREE.Vector3, dir: THREE.Vector3Like, col: THREE.Color, uv: [number, number] = [0, 0]): void {
  const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a));
  if (n.x * dir.x + n.y * dir.y + n.z * dir.z >= 0) acc.quad(a, b, cc, d, uv, uv, uv, uv, col);
  else acc.quad(a, d, cc, b, uv, uv, uv, uv, col);
}

/**
 * The arcade of a Plaza Alta house along face i (#47, after the photos of the square): round
 * arches cut through the facade wall (their soffits in the wall's thickness, a voussoir ring painted
 * in the house's colours), on granite columns with a capital and a base, the walk behind (paved
 * floor, a ceiling, a whitewashed back wall on a granite plinth with a shop or a door in each bay,
 * the shop glass lit at night) and the walk's ends closed where the face turns.
 */
function arcade(accs: FacadeAccs, pb: PreparedBuilding, st: BuildingStyle, ring: P2[], i: number, depth: number, feet: readonly number[], yTo: number, arcs: ReadonlyMap<number, number>): void {
  const a = ring[i]!;
  const d = ring[(i + 1) % ring.length]!;
  const len = Math.hypot(d.x - a.x, d.z - a.z);
  const ux = (d.x - a.x) / len;
  const uz = (d.z - a.z) / len;
  const nx = -uz;
  const nz = ux;
  const out = new THREE.Vector3(nx, 0, nz);
  const fa = feet[i]!;
  const fd = feet[(i + 1) % ring.length]!;
  const P = (t: number, y: number, off: number): THREE.Vector3 => new THREE.Vector3(a.x + ux * t + nx * off, y, a.z + uz * t + nz * off);
  const flat = accs.flat;
  const white = c(PAL.whitewash);
  const front = st.wall.clone();
  const frontUv: [number, number] = st.pat ? patUv(st.pat) : [0, 0];
  // the walk is in shade all day: its faces are a little darker than the sunlit whitewash
  const soffit = white.clone().multiplyScalar(0.82);
  const granite = c(PAL.granite);
  const capital = granite.clone().multiplyScalar(0.9);
  const ring2 = st.plaza === "colorada" ? [c(PAL.almagra), white] : st.plaza === "mudejar" ? [c(0x77737c), white] : [granite, granite.clone().multiplyScalar(0.88)];
  const backWall = white.clone().multiplyScalar(0.74);
  const ceiling = white.clone().multiplyScalar(0.7);
  const shopFrame = c(0x5a3a2a);
  const door = c(0x4a3426);
  const floorC = c(PAL.pavement);
  const glassAcc = accs.win;
  const [gu0, gv0, gu1, gv1] = shopGlassUv();
  const N = 6;
  const T = ARCADE_WALL;
  const colR = 0.19;
  for (const sp of groundSteps(pb, st, len, fa, fd, yTo)) {
    const s0 = sp.t0 * len;
    const s1 = sp.t1 * len;
    const top = sp.top;
    const bays = Math.max(1, Math.round((s1 - s0) / 3.0));
    const bw = (s1 - s0) / bays;
    const footAt = (t: number): number => fa + (fd - fa) * (t / len);
    const low = Math.min(footAt(s0), footAt(s1));
    // the walk: paved floor (sloping with the street), ceiling, back wall with its granite plinth
    quadTo(flat, P(s0, footAt(s0) + 0.02, 0), P(s1, footAt(s1) + 0.02, 0), P(s1, footAt(s1) + 0.02, -depth), P(s0, footAt(s0) + 0.02, -depth), { x: 0, y: 1, z: 0 }, floorC);
    quadTo(flat, P(s0, top - 0.02, -T), P(s1, top - 0.02, -T), P(s1, top - 0.02, -depth), P(s0, top - 0.02, -depth), { x: 0, y: -1, z: 0 }, ceiling);
    quadTo(flat, P(s0, footAt(s0) + 1.0, -depth), P(s1, footAt(s1) + 1.0, -depth), P(s1, top, -depth), P(s0, top, -depth), out, backWall);
    quadTo(flat, P(s0, low - 0.6, -depth), P(s1, low - 0.6, -depth), P(s1, footAt(s1) + 1.0, -depth), P(s0, footAt(s0) + 1.0, -depth), out, granite, patUv("ashlar"));
    for (let k = 0; k < bays; k++) {
      const cx = s0 + (k + 0.5) * bw;
      const g = footAt(cx);
      const half = bw / 2 - colR;
      const spring = g + ARCADE_SPRING;
      const rise = Math.min(half, top - 0.25 - spring);
      if (rise < 0.4) continue;
      // the front face round the arch: two strips beside it and the spandrel over it
      quadTo(flat, P(cx - bw / 2, spring, 0), P(cx - half, spring, 0), P(cx - half, top, 0), P(cx - bw / 2, top, 0), out, front, frontUv);
      quadTo(flat, P(cx + half, spring, 0), P(cx + bw / 2, spring, 0), P(cx + bw / 2, top, 0), P(cx + half, top, 0), out, front, frontUv);
      const curve = (grow: number, off: number): THREE.Vector3[] => Array.from({ length: N + 1 }, (_, j) => {
        const th = Math.PI * (1 - j / N);
        return P(cx + Math.cos(th) * (half + grow), spring + Math.sin(th) * (rise + grow), off);
      });
      const intra = curve(0, 0);
      const back = curve(0, -T);
      const rim = curve(0.3, 0.025);
      const inner = curve(0, 0.025);
      const centre = P(cx, spring, -T / 2);
      for (let j = 0; j < N; j++) {
        const p0 = intra[j]!;
        const p1 = intra[j + 1]!;
        quadTo(flat, p0, p1, new THREE.Vector3(p1.x, top, p1.z), new THREE.Vector3(p0.x, top, p0.z), out, front, frontUv);
        // the soffit through the wall's thickness, facing the opening
        const dir = centre.clone().sub(p0.clone().add(p1).multiplyScalar(0.5));
        quadTo(flat, p0, p1, back[j + 1]!, back[j]!, dir, soffit);
        // the voussoir ring, painted in the house's colours, a little proud of the face
        quadTo(flat, inner[j]!, inner[j + 1]!, rim[j + 1]!, rim[j]!, out, ring2[j % 2]!);
      }
      // the back of the bay: a shop window (lit at night) or a door, in a dark frame
      const sw = Math.min(half - 0.35, 1.0);
      if (sw > 0.4) {
        const yb = g + 0.25;
        const yt = Math.min(top - 0.5, g + 2.5);
        quadTo(flat, P(cx - sw - 0.08, yb - 0.1, -depth + 0.03), P(cx + sw + 0.08, yb - 0.1, -depth + 0.03), P(cx + sw + 0.08, yt + 0.08, -depth + 0.03), P(cx - sw - 0.08, yt + 0.08, -depth + 0.03), out, shopFrame);
        if (hash01(pb.index * 41 + k, 23) < 0.3) quadTo(flat, P(cx - sw * 0.55, yb - 0.1, -depth + 0.05), P(cx + sw * 0.55, yb - 0.1, -depth + 0.05), P(cx + sw * 0.55, yt - 0.2, -depth + 0.05), P(cx - sw * 0.55, yt - 0.2, -depth + 0.05), out, door);
        else {
          const A = P(cx - sw, yb + 0.5, -depth + 0.05);
          const B = P(cx + sw, yb + 0.5, -depth + 0.05);
          const C = P(cx + sw, yt - 0.1, -depth + 0.05);
          const D = P(cx - sw, yt - 0.1, -depth + 0.05);
          const w1 = new THREE.Color(1, 1, 1);
          glassAcc.quad(A, B, C, D, [gu0, gv0], [gu1, gv0], [gu1, gv1], [gu0, gv1], w1, w1, w1, w1, out);
        }
      }
    }
    // granite columns at every bay line (a six-sided shaft, a square capital and base)
    for (let k = 0; k <= bays; k++) {
      const t = s0 + k * bw;
      // the end columns stand inside the face, clear of the corners
      const tc = Math.min(s1 - colR - 0.05, Math.max(s0 + colR + 0.05, t));
      const g = footAt(tc);
      const spring = g + ARCADE_SPRING;
      const cxz = P(tc, 0, -T / 2);
      const pts = Array.from({ length: 6 }, (_, j) => {
        const an = (j / 6) * Math.PI * 2;
        return { x: cxz.x + Math.cos(an) * colR, z: cxz.z + Math.sin(an) * colR, ox: Math.cos(an), oz: Math.sin(an) };
      });
      for (let j = 0; j < 6; j++) {
        const p = pts[j]!;
        const q = pts[(j + 1) % 6]!;
        quadTo(flat, new THREE.Vector3(p.x, g + 0.3, p.z), new THREE.Vector3(q.x, g + 0.3, q.z), new THREE.Vector3(q.x, spring - 0.3, q.z), new THREE.Vector3(p.x, spring - 0.3, p.z), { x: p.ox + q.ox, y: 0, z: p.oz + q.oz }, granite);
      }
      const block = (y0: number, y1: number, r: number, col: THREE.Color): void => {
        const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sn]) => ({ x: cxz.x + ux * su! * r + nx * sn! * r, z: cxz.z + uz * su! * r + nz * sn! * r }));
        for (let j = 0; j < 4; j++) {
          const p = cs[j]!;
          const q = cs[(j + 1) % 4]!;
          quadTo(flat, new THREE.Vector3(p.x, y0, p.z), new THREE.Vector3(q.x, y0, q.z), new THREE.Vector3(q.x, y1, q.z), new THREE.Vector3(p.x, y1, p.z), { x: (p.x + q.x) / 2 - cxz.x, y: 0, z: (p.z + q.z) / 2 - cxz.z }, col);
        }
      };
      block(spring - 0.32, spring, colR + 0.12, capital);
      block(g - 0.2, g + 0.3, colR + 0.08, capital);
    }
  }
  // close the walk where the face turns (not where it runs on into the next arcade)
  for (const [t, nb] of [[0, (i + ring.length - 1) % ring.length], [len, (i + 1) % ring.length]] as const) {
    if (arcs.has(nb)) continue;
    const g = fa + (fd - fa) * (t / len);
    const top = Math.min(st.Gf, yTo);
    quadTo(flat, P(t, g - 0.5, 0), P(t, g - 0.5, -depth), P(t, top, -depth), P(t, top, 0), { x: t === 0 ? ux : -ux, y: 0, z: t === 0 ? uz : -uz }, backWall);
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
    const pitched = pb.pitched && hipRoof(accs.flat, r, roofY - 0.6, st.roof, pb.src.dist <= CORNICE_REACH);
    const feet = wallFeet(ctx, r);
    const yTo = pitched ? roofY - 0.6 : roofY;
    const arcs = r === pb.ring ? arcadeEdges(ctx, pb) : new Map<number, number>();
    walls(accs, ctx, pb, st, r, feet, null, yTo, pitched ? 0 : st.parapet, new Set(), new Set(arcs.keys()));
    for (const [i, depth] of arcs) arcade(accs, pb, st, r, i, depth, feet, yTo, arcs);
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
  assignPlazaLooks(ctx);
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

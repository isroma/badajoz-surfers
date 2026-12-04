/**
 * Landmarks at their real positions, scales and orientations (permanent layer, part of the
 * skyline): Puente Real (deck structure, the central pylon and its stays, white railings), the
 * route's other elevated spans, the Edificio Siglo XXI, the Cathedral and the Ayuntamiento on
 * Plaza de España, the Alcazaba walls (real lines and heights) with merlons and towers, the Torre
 * de Espantaperros, the Puerta de Palmas, the Puente de Palmas (granite arches, cutwaters), the
 * Universidad and Autonomía bridges, the templete of Paseo de San Francisco, storks' nests.
 */
import { buildRoundabout, onAnyCarriageway, ringsOf, type Ring } from "./roundabouts";
import { model } from "../models";
import { arcadeEdges } from "./buildings";
import { hash01 } from "./shared";
import { footSolid, pool as lightPool } from "./dressing";
import { KERB, pavementOuter } from "./road";
import * as THREE from "three";
import type { CityLandmark } from "../../city/data";
import { Acc } from "./acc";
import { Bag, TS, samples } from "./bag";
import { drawLabel, flatMaterial, signMaterial, signSlot, glassMaterial, glowMaterial, metalMaterial, paintMaterial, propMaterial, shopGlassUv, windowsMaterial } from "./cmats";
import { PAL } from "../palette";
import { CURTAIN, type CityCtx } from "./context";
import { centroid, distToSeg, obb, pointInFlat, ringPoints, signedArea, type P2 } from "./geo";
import type { GroundLayer } from "./ground";
import { T, xf, type Builder } from "../geom";
import { patRect, patUv, type PatKind } from "./paving";
import { merlons } from "../landmarks/casco";
import { tableSeats } from "../pedestrians";
/** Flat wall colours of the landmark surfaces (the old atlas tile names). */
const FT = { stone: PAL.stone, stonePlain: PAL.stone, tapial: 0xd8a466, renderWindows: 0xfcf8f1, glassShop: 0xfcf8f1 } as const;

const CONCRETE = 0xeeece6;
const CONCRETE_SHADE = 0xd6d3cb;
/** Granite ashlar of the gate and the bridge, warm in the sun (the brief's ochre stone). */
const GRANITE = 0xd8c8a6;
const GRANITE_DARK = 0xbcab8a;
const TAPIAL_COL = 0xd2a26c;

/** Textured wall quad a→b between y0 and y1 (atlas tile `tile`, all bands), normal to the left of a→b... */
function texWall(acc: Acc, ax: number, az: number, ay0: number, ay1: number, bx: number, bz: number, by0: number, by1: number, tile: number, tintIn: THREE.Color, bay = 3.2): void {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.05) return;
  const tint = tintIn.clone().multiply(new THREE.Color(tile));
  acc.set("aTile", tile, tile, tile, 1e4);
  acc.set("aSeed", 0, 2);
  const n = new THREE.Vector3(-(bz - az) / len, 0, (bx - ax) / len);
  void bay;
  // stone faces are drawn as masonry (paving.ts): granite and ochre stone in ashlar, the
  // Alcazaba's rammed earth as chunky rubble
  const pat = tile === FT.stone ? patUv("ashlar") : tile === FT.tapial ? patUv("rubble") : ([0, 0] as [number, number]);
  acc.quad(new THREE.Vector3(ax, ay0, az), new THREE.Vector3(bx, by0, bz), new THREE.Vector3(bx, by1, bz), new THREE.Vector3(ax, ay1, az), pat, pat, pat, pat, tint, tint, tint, tint, n);
}

/** A box drawn as masonry of kind `k` (paving.ts): the Builder's box with the pattern flag. */
function stoneBox(p: Builder, x: number, y: number, z: number, w: number, h: number, d: number, color: number, m: THREE.Material, ry = 0, k: PatKind = "ashlar"): void {
  p.add(T.box, xf(x, y, z, w, h, d, 0, ry, 0), color, m, patRect(k));
}

/** Extrude a footprint ring (signed area < 0) with a facade tile, flat top. */
function extrude(acc: Acc, top: Acc, ring: P2[], y0: number, y1: number, tile: number, tint: THREE.Color, roofCol = new THREE.Color(0xcfc6b5)): void {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    texWall(acc, a.x, a.z, y0, y1, b.x, b.z, y0, y1, tile, tint);
  }
  const contour = ring.map((p) => new THREE.Vector2(p.x, p.z));
  let tris: number[][] = [];
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch {
    return;
  }
  for (const t of tris) {
    const p0 = ring[t[0]!]!;
    let p1 = ring[t[1]!]!;
    let p2 = ring[t[2]!]!;
    const cy = (p1.z - p0.z) * (p2.x - p0.x) - (p1.x - p0.x) * (p2.z - p0.z);
    if (cy < 0) [p1, p2] = [p2, p1];
    top.tri(new THREE.Vector3(p0.x, y1, p0.z), new THREE.Vector3(p1.x, y1, p1.z), new THREE.Vector3(p2.x, y1, p2.z), [p0.x / 6, p0.z / 6], [p1.x / 6, p1.z / 6], [p2.x / 6, p2.z / 6], roofCol, new THREE.Vector3(0, 1, 0));
  }
}

function cwRing(flat: number[]): P2[] {
  const r = ringPoints(flat);
  return signedArea(r) > 0 ? r.reverse() : r;
}

export function buildLandmarks(ctx: CityCtx, ground: GroundLayer): THREE.Group {
  const g = new THREE.Group();
  g.name = "landmarks";
  const ts = new TS(ctx.track);
  const L = (id: string): CityLandmark | undefined => ctx.landmark(id);
  /** Each landmark is its own group (frustum culling, distance hiding). */
  const part = (name: string, fn: (bag: Bag, fac: Acc, top: Acc) => void): void => {
    const bag = new Bag();
    const fac = bag.acc(flatMaterial());
    const top = bag.acc(propMaterial(true));
    fn(bag, fac, top);
    const grp = new THREE.Group();
    grp.name = name;
    bag.build(grp);
    for (const c of grp.children) {
      c.matrixAutoUpdate = false;
      c.name = c.name || name;
    }
    g.add(grp);
  };
  // grouped by 600 m tiles: few draw calls, still culled by distance
  const tileOf = (s: number): string => {
    const f = ts.f(s);
    return `${Math.floor(f.x / 600)},${Math.floor(f.z / 600)}`;
  };
  const vGroups = new Map<string, [number, number][]>();
  for (const run of viaductRuns(ctx, ts, ground)) {
    const k = tileOf((run[0] + run[1]) / 2);
    vGroups.set(k, [...(vGroups.get(k) ?? []), run]);
  }
  for (const [k, runs] of vGroups) part(`viaducts-${k}`, (bag) => {
    for (const run of runs) elevatedSpans(ctx, bag, ts, ground, run);
  });
  part("puente-real", (bag) => puenteReal(ctx, bag, ts));
  const siglo = L("torre-siglo-xxi");
  if (siglo?.footprint?.[0]) part("siglo-xxi", (bag) => sigloXXI(bag, cwRing(siglo.footprint![0]!), ctx.terrainAt(siglo.x ?? 0, siglo.z ?? 0), 80));
  const cat = L("catedral");
  if (cat?.footprint?.[0]) part("catedral", (bag, fac, top) => catedral(bag, fac, top, cwRing(cat.footprint![0]!), cat.ground ?? 15.9, cat.heightMax ?? 36.5));
  const ayu = L("ayuntamiento");
  if (ayu?.footprint?.[0]) part("ayuntamiento", (bag, fac, top) => ayuntamiento(bag, fac, top, cwRing(ayu.footprint![0]!), ayu.ground ?? 16.5, L("plaza-espana")));
  const pe = L("plaza-espana");
  if (pe?.footprint?.[0]) part("plaza-espana", (bag) => plazaEspana(ctx, bag, pe.footprint![0]!));
  part("plaza-alta", (bag) => plazaAltaDressing(ctx, bag));
  part("murallas", (bag, fac, top) => murallas(ctx, bag, fac, top, false));
  // merlons and towers per wall, so each is culled on its own
  // merlons and towers per 250 m tile (culled by distance at 420 m)
  const wGroups = new Map<string, number[]>();
  (ctx.landmark("murallas")?.walls ?? []).forEach((w, i) => {
    if (w.dist >= 80) return;
    const k = `${Math.floor((w.line[0] ?? 0) / 250)},${Math.floor((w.line[1] ?? 0) / 250)}`;
    wGroups.set(k, [...(wGroups.get(k) ?? []), i]);
  });
  for (const [k, list] of wGroups) part(`murallas-${k}-detail`, (bag, fac, top) => {
    for (const i of list) murallas(ctx, bag, fac, top, true, i);
  });
  const esp = L("torre-espantaperros");
  if (esp?.x !== undefined && esp.z !== undefined) {
    const ex = esp.x;
    const ez = esp.z;
    part("espantaperros", (bag) => {
      const base = esp.ground ?? ctx.terrainAt(ex, ez);
      bag.props.push(xf(ex, base, ez));
      espantaperros(bag.props, propMaterial(true));
      bag.props.pop();
      storkNest(bag, ex, base + 28.4, ez);
    });
  }
  const pp = L("puerta-palmas");
  const pal = L("puente-palmas");
  if (pp?.footprint?.[0] && pal?.footprint?.[0]) part("puerta-palmas", (bag) => puertaPalmas(bag, cwRing(pp.footprint![0]!), pp.ground ?? 0, cwRing(pal.footprint![0]!), ctx));
  part("puente-palmas", (bag, fac) => puentePalmas(ctx, bag, fac, ts));
  for (const id of ["puente-universidad", "puente-autonomia"]) {
    const l = L(id);
    if (l?.footprint?.[0]) part(id, (bag) => simpleBridge(bag, ctx, cwRing(l.footprint![0]!), id === "puente-universidad" ? 1.3 : Math.max(-1.9, ctx.waterLevel + 8)));
  }
  // roundabouts: each ring one coherent object from city.roundabouts (roundabouts.ts), per tile
  const rGroups = new Map<string, Ring[]>();
  for (const r of ringsOf(ctx)) {
    const k = `${Math.floor(r.rb.cx / 600)},${Math.floor(r.rb.cz / 600)}`;
    rGroups.set(k, [...(rGroups.get(k) ?? []), r]);
  }
  for (const [k, list] of rGroups) part(`roundabouts-${k}`, (bag) => {
    for (const r of list) buildRoundabout(ctx, bag, r);
  });
  part("bar-el-puente", (bag, fac, top) => {
    barElPuente(ctx, bag, fac, top, ts);
    // (no name board at the start: a sign on two posts beside the bridge read as made up)
  });
  const tem = L("templete-san-francisco");
  if (tem?.x !== undefined && tem.z !== undefined) {
    const tx = tem.x;
    const tz = tem.z;
    // the bandstand stands beside the runnable surface (moved out of it if the lanes reach it)
    const [px, pz] = keepClear(ctx, tx, tz, 5.3, tem.s);
    part("templete", (bag) => templete(bag, px, ctx.streetLevel(px, pz, tem.s ?? 4150) - 0.13, pz));
  }
  return g;
}

// ---------------------------------------------------------------------------------------------
// Elevated spans (viaducts / decks) and Puente Real
// ---------------------------------------------------------------------------------------------

function extentsAt(ctx: CityCtx, s: number): [number, number] {
  const lay = ctx.track.layoutAt(s);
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
  return [lo - 0.35, hi + 0.35];
}

/** Deck girders, fascia, piers and railings wherever the route runs > 2 m above the ground. */
function viaductRuns(ctx: CityCtx, ts: TS, ground: GroundLayer): [number, number][] {
  const L = ctx.track.lapLength;
  const step = 2;
  let runStart = -1;
  const runs: [number, number][] = [];
  for (let s = 0; s <= L; s += step) {
    const f = ts.f(s);
    const gap = f.h - ground.heightAt(f.x, f.z);
    const palmas = ctx.track.sectionAt(s).bridge === "Puente de Palmas";
    const up = (gap > 4.5 || (gap > 2.2 && ctx.track.sectionAt(s).bridge !== null)) && !palmas;
    if (up && runStart < 0) runStart = s;
    if (!up && runStart >= 0) {
      if (s - runStart > 8) runs.push([runStart - 4, s + 4]);
      runStart = -1;
    }
  }
  // split long runs so each part is culled on its own
  const out: [number, number][] = [];
  for (const [a, b] of runs) for (let x = a; x < b; x += 160) out.push([x, Math.min(b, x + 160)]);
  return out;
}

function elevatedSpans(ctx: CityCtx, bag: Bag, ts: TS, ground: GroundLayer, run: [number, number]): void {
  const p = bag.props;
  const m = propMaterial(true);
  const runs = [run];
  const pylonS = ctx.landmark("puente-real")?.pylon?.s ?? ctx.track.marks.pylon;
  for (const [a, b] of runs) {
    const ss = samples(a, b, 3);
    const deck = bag.acc(m);
    const col = new THREE.Color(CONCRETE);
    const shade = new THREE.Color(CONCRETE_SHADE).multiplyScalar(0.8);
    for (let i = 0; i + 1 < ss.length; i++) {
      const s0 = ss[i]!;
      const s1 = ss[i + 1]!;
      const [lo0, hi0] = extentsAt(ctx, s0);
      const [lo1, hi1] = extentsAt(ctx, s1);
      // fascia (outer faces) from the deck down 1.1 m, underside, and the box girder below
      const P = (s: number, l: number, y: number): THREE.Vector3 => ts.p(s, l, y);
      const face = (l0: number, l1: number, y0: number, y1: number, dir: 1 | -1, c: THREE.Color): void => {
        const A = P(s0, l0, y0), B = P(s1, l1, y0), C = P(s1, l1, y1), D = P(s0, l0, y1);
        if (dir > 0) deck.quad(A, B, C, D, [0, 0], [1, 0], [1, 1], [0, 1], c);
        else deck.quad(B, A, D, C, [0, 0], [1, 0], [1, 1], [0, 1], c);
      };
      face(hi0, hi1, -1.1, 0.25, 1, col);
      face(lo0, lo1, -1.1, 0.25, -1, col);
      // cornice lip
      face(hi0 + 0.15, hi1 + 0.15, -0.35, 0.3, 1, col);
      face(lo0 - 0.15, lo1 - 0.15, -0.35, 0.3, -1, col);
      // underside
      {
        const A = P(s0, lo0, -1.1), B = P(s0, hi0, -1.1), C = P(s1, hi1, -1.1), D = P(s1, lo1, -1.1);
        deck.quad(A, D, C, B, [0, 0], [0, 1], [1, 1], [1, 0], shade);
      }
      // box girder under the middle (sloped webs)
      const g0 = lo0 + 2.2, g1 = hi0 - 2.2, h0 = lo1 + 2.2, h1 = hi1 - 2.2;
      face(g1, h1, -2.6, -1.1, 1, shade);
      face(g0, h0, -2.6, -1.1, -1, shade);
      {
        const A = P(s0, g0, -2.6), B = P(s0, g1, -2.6), C = P(s1, h1, -2.6), D = P(s1, h0, -2.6);
        deck.quad(A, D, C, B, [0, 0], [0, 1], [1, 1], [1, 0], shade);
      }
    }
    // piers
    const nearPylon = (s: number): boolean => Math.abs(s - pylonS) < 150 && ctx.track.sectionAt(s).name === "Puente Real" && s > ctx.track.marks.bridgeDeckStart && s < ctx.track.marks.bridgeDeckEnd;
    for (let s = Math.ceil((a + 10) / 36) * 36; s < b - 8; s += 36) {
      if (nearPylon(s)) continue;
      const f = ts.f(s);
      const [lo, hi] = extentsAt(ctx, s);
      const bed = Math.min(ground.heightAt(f.x, f.z), ctx.waterLevel) - 2;
      const yTop = f.h - 2.6;
      if (yTop - bed < 1) continue;
      const lay = ctx.track.layoutAt(s);
      const cols = lay.carriageways.length > 1 ? lay.carriageways.map((c) => (c.from + c.to) / 2) : [(lo + hi) / 2];
      const heading = Math.atan2(f.tx, f.tz);
      for (const c of cols) {
        const q = ts.p(s, c, 0);
        p.push(xf(q.x, bed, q.z, 1, 1, 1, 0, heading, 0));
        p.box(0, (yTop - bed) / 2, 0, 3.2, yTop - bed, 1.8, CONCRETE_SHADE, m);
        // cutwater ends
        p.add(T.cyl(10), xf(0, (yTop - bed) / 2, 0, 1.0, yTop - bed, 1.6), CONCRETE_SHADE, m);
        p.pop();
      }
      // pier cap across the deck
      const q0 = ts.p(s, (lo + hi) / 2, -2.6);
      p.push(xf(q0.x, q0.y, q0.z, 1, 1, 1, 0, heading + Math.PI / 2, 0));
      p.box(0, -0.5, 0, hi - lo - 3, 1.0, 2.2, CONCRETE, m);
      p.pop();
    }
    // white steel railings on both outer edges
    railings(bag, ctx, ts, a + 2, b - 2);
  }
}

function railings(bag: Bag, ctx: CityCtx, ts: TS, a: number, b: number): void {
  const p = bag.props;
  const m = metalMaterial();
  const white = 0xf2f2ee;
  for (const side of [1, -1] as const) {
    const ss = samples(a, b, 6);
    for (let i = 0; i + 1 < ss.length; i++) {
      const s0 = ss[i]!;
      const s1 = ss[i + 1]!;
      const l0 = extentsAt(ctx, s0)[side > 0 ? 1 : 0] - side * 0.15;
      const l1 = extentsAt(ctx, s1)[side > 0 ? 1 : 0] - side * 0.15;
      const A = ts.p(s0, l0, 0.15);
      const B = ts.p(s1, l1, 0.15);
      p.beam([A.x, A.y + 1.05, A.z], [B.x, B.y + 1.05, B.z], 0.08, white, m);
      p.beam([A.x, A.y + 0.55, A.z], [B.x, B.y + 0.55, B.z], 0.04, white, m);
      for (let k = 0; k < 3; k++) {
        const t = k / 3;
        const x = A.x + (B.x - A.x) * t;
        const y = A.y + (B.y - A.y) * t;
        const z = A.z + (B.z - A.z) * t;
        p.beam([x, y, z], [x, y + 1.08, z], 0.06, white, m);
      }
    }
  }
}

/** The central pylon of Puente Real and its harp of stays in the median plane. */
function puenteReal(ctx: CityCtx, bag: Bag, ts: TS): void {
  const lm = ctx.landmark("puente-real");
  const py = lm?.pylon;
  if (!py) return;
  const s = py.s;
  const lay = ctx.track.layoutAt(s);
  const med = lay.median[0];
  const mid = med ? (med.from + med.to) / 2 : py.lateral;
  const halfW = med ? Math.max(0.45, (med.to - med.from) / 2 - 0.12) : 0.9;
  const f = ts.f(s);
  const base = ts.p(s, mid, 0);
  const H = py.aboveDeck;
  const heading = Math.atan2(f.tx, f.tz);
  const p = bag.props;
  const m = propMaterial(true);
  // the shaft: narrow across the deck (fits the median), long along it, tapering, down to the river
  const water = ctx.waterLevel;
  p.push(xf(base.x, 0, base.z, 1, 1, 1, 0, heading, 0));
  // a slender leg inside the median up to 6 m (nothing solid in a lane below 5.5 m), then the mast
  // flares to a heavy white concrete body (≈ 5 m across, 3.5 m along at 8 m) tapering to ≈ 2.5 m at
  // the top, under a capital / anchor block where the stays attach
  const LEG = 6;
  p.box(0, base.y + LEG / 2, 0, halfW * 2, LEG + 0.02, 3.5, CONCRETE, m);
  const segs = 14;
  for (let k = 0; k < segs; k++) {
    const y0 = base.y + LEG + ((H - LEG) * k) / segs;
    const y1 = base.y + LEG + ((H - LEG) * (k + 1)) / segs;
    const ym = (y0 + y1) / 2 - base.y;
    // flare 6 → 8 m, then a gentle taper to the top
    const flare = Math.min(1, (ym - LEG) / 2);
    const taper = Math.max(0, (ym - 8) / Math.max(1, H - 8));
    const across = halfW * 2 + (5 - halfW * 2) * flare - (5 - 2.5) * taper;
    const along = 3.5 - 0.8 * taper;
    p.box(0, (y0 + y1) / 2, 0, across, y1 - y0 + 0.02, along, k % 2 ? CONCRETE : 0xf4f2ec, m);
  }
  // the flare's underside (shade) so the body reads as one heavy form above the lanes
  p.box(0, base.y + LEG + 0.3, 0, halfW * 2 + (5 - halfW * 2) * 0.15, 0.6, 3.55, CONCRETE_SHADE, m);
  // capital / anchor block, beacon
  p.box(0, base.y + H + 1.6, 0, 3.0, 3.2, 3.8, 0xe9e6df, m);
  p.box(0, base.y + H + 3.3, 0, 3.3, 0.3, 4.1, CONCRETE_SHADE, m);
  p.box(0, base.y + H + 3.8, 0, 0.5, 0.5, 0.5, 0xff3b30, glowMaterial());
  // below the deck: the pier down to the river bed, wider
  p.box(0, (water - 3 + base.y - 2.6) / 2, 0, 6, base.y - 2.6 - water + 3, 7, CONCRETE_SHADE, m);
  p.pop();
  // stays: a harp/fan in the median plane, anchored along the median both sides
  const top0 = base.y + H - 22;
  const top1 = base.y + H - 1;
  const n = 14;
  for (const dir of [1, -1]) {
    for (let k = 0; k < n; k++) {
      const d = 18 + k * 9.5;
      const sa = s + dir * d;
      if (sa < ctx.track.marks.bridgeDeckStart - 6 || sa > ctx.track.marks.bridgeDeckEnd + 2) continue;
      const ml = ctx.track.layoutAt(sa).median[0];
      if (!ml) continue;
      const anchor = ts.p(sa, (ml.from + ml.to) / 2, 0.15);
      const yTop = top0 + ((top1 - top0) * k) / (n - 1);
      const ax = base.x + f.tx * dir * 1.6;
      const az = base.z + f.tz * dir * 1.6;
      // a cable never passes lower than 5 m over a runnable lane
      let clear = true;
      for (let t = 0; t <= 1 && clear; t += 0.02) {
        const x = anchor.x + (ax - anchor.x) * t;
        const y = anchor.y + (yTop - anchor.y) * t;
        const z = anchor.z + (az - anchor.z) * t;
        const pr = ctx.track.project(x, z, sa);
        if (y - ctx.track.frameAt(pr.s).h >= 5.5) break;
        const lw = ctx.wideLayout(pr.s);
        if (lw.offsets.some((o, j) => Math.abs(pr.lateral - o) < (lw.widths[j] ?? 0) / 2 + 0.3)) clear = false;
      }
      if (!clear) continue;
      // a plain ≈ 10 cm pale cable straight into the median (the toon outline carries the fan from
      // afar): the runner's lane is beside the median, so each stay sweeps past ≈ 3.7 m from the
      // chase lens, and anything thicker, a second line or an anchor block reads as a beam or a
      // stray block there
      p.beam([anchor.x, anchor.y, anchor.z], [ax, yTop, az], 0.05, 0xf8f8f4, m, 4);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Buildings with their own models
// ---------------------------------------------------------------------------------------------

/** Edificio Siglo XXI: glass tower on its real footprint, white floor bands and a crown. */
function sigloXXI(bag: Bag, ring: P2[], y0: number, H: number): void {
  const glass = bag.acc(glassMaterial());
  const m = propMaterial(true);
  const top = y0 + H;
  const c = new THREE.Color(PAL.glass);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    glass.quad(new THREE.Vector3(a.x, y0 + 6, a.z), new THREE.Vector3(b.x, y0 + 6, b.z), new THREE.Vector3(b.x, top, b.z), new THREE.Vector3(a.x, top, a.z), [0, 0], [1, 0], [1, 1], [0, 1], c);
  }
  const ctr = centroid(ring);
  const p = bag.props;
  // floor bands slightly proud of the glass, and mullions
  for (let y = y0 + 6; y < top; y += 3.4) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const ox = (a.x + b.x) / 2 - ctr.x;
      const oz = (a.z + b.z) / 2 - ctr.z;
      const ol = Math.hypot(ox, oz) || 1;
      const push = 0.12;
      p.beam([a.x + (ox / ol) * push, y, a.z + (oz / ol) * push], [b.x + (ox / ol) * push, y, b.z + (oz / ol) * push], 0.3, 0xeef0f0, m);
    }
  }
  // podium and crown
  extrudeProps(bag, ring, y0, y0 + 6, 0xd9d6cf, 0.6);
  extrudeProps(bag, ring, top, top + 3, 0xf2f2ee, 0.3);
  p.cyl(ctr.x, top + 3, ctr.z, 0.35, 9, 0xdddddd, 6, m);
  p.box(ctr.x, top + 12.4, ctr.z, 0.5, 0.5, 0.5, 0xff3b30, glowMaterial());
}

/** Plain extruded prism (props material), ring outset by `grow`. */
function extrudeProps(bag: Bag, ring: P2[], y0: number, y1: number, color: number, grow = 0): void {
  const acc = bag.acc(propMaterial(true));
  const c = new THREE.Color(color);
  const ctr = centroid(ring);
  const g = ring.map((p) => {
    const dx = p.x - ctr.x;
    const dz = p.z - ctr.z;
    const l = Math.hypot(dx, dz) || 1;
    return { x: p.x + (dx / l) * grow, z: p.z + (dz / l) * grow };
  });
  for (let i = 0; i < g.length; i++) {
    const a = g[i]!;
    const b = g[(i + 1) % g.length]!;
    acc.quad(new THREE.Vector3(a.x, y0, a.z), new THREE.Vector3(b.x, y0, b.z), new THREE.Vector3(b.x, y1, b.z), new THREE.Vector3(a.x, y1, a.z), [0, 0], [1, 0], [1, 1], [0, 1], c);
  }
  const contour = g.map((p) => new THREE.Vector2(p.x, p.z));
  let tris: number[][] = [];
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch {
    return;
  }
  for (const t of tris) {
    const p0 = g[t[0]!]!;
    let p1 = g[t[1]!]!;
    let p2 = g[t[2]!]!;
    const cy = (p1.z - p0.z) * (p2.x - p0.x) - (p1.x - p0.x) * (p2.z - p0.z);
    if (cy < 0) [p1, p2] = [p2, p1];
    acc.tri(new THREE.Vector3(p0.x, y1, p0.z), new THREE.Vector3(p1.x, y1, p1.z), new THREE.Vector3(p2.x, y1, p2.z), [0, 0], [0, 0], [0, 0], c, new THREE.Vector3(0, 1, 0));
  }
}

/**
 * Catedral de San Juan Bautista: fortress-like stone nave on the real footprint with merlons and
 * buttresses, and the square tower (36.5 m) at the west end by Plaza de España.
 */
function catedral(bag: Bag, fac: Acc, top: Acc, ring: P2[], g0: number, peak: number): void {
  const tint = new THREE.Color(0xf6eadc);
  const naveTop = g0 + 15.5;
  extrude(fac, top, ring, g0 - 2, naveTop, FT.stone, tint, new THREE.Color(0xc8b79a));
  const p = bag.props;
  const m = propMaterial(true);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    merlons(p, a.x, a.z, b.x, b.z, naveTop, 0.8, 0xc9b590, 0.6);
  }
  // sober stone buttresses and high slit windows, so the long walls do not read as blank boxes
  {
    const cen0 = centroid(ring);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 4) continue;
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      let nx = -uz;
      let nz = ux;
      if ((cen0.x - (a.x + b.x) / 2) * nx + (cen0.z - (a.z + b.z) / 2) * nz > 0) {
        nx = -nx;
        nz = -nz;
      }
      const rot = Math.atan2(nx, nz);
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      // a projecting stone plinth and a string course on every wall
      stoneBox(p, mx + nx * 0.15, g0 + 0.4, mz + nz * 0.15, len, 2.2, 0.3, 0xc9b590, m, rot);
      p.box(mx + nx * 0.12, g0 + 8.2, mz + nz * 0.12, len, 0.45, 0.25, 0xe6d7b6, m, rot);
      // buttresses every ~9 m, a high slit window and a small one below in every bay
      const n = Math.max(1, Math.round(len / 9));
      for (let k = 0; k < n; k++) {
        const t = ((k + 0.5) * len) / n;
        const wx = a.x + ux * t;
        const wz = a.z + uz * t;
        p.box(wx + nx * 0.04, naveTop - 5.5, wz + nz * 0.04, 0.9, 3.2, 0.08, 0x3a2e25, m, rot);
        p.box(wx + nx * 0.04, g0 + 4.8, wz + nz * 0.04, 0.6, 1.6, 0.08, 0x3a2e25, m, rot);
        if (k === 0) continue;
        const x = a.x + ux * ((k * len) / n);
        const z = a.z + uz * ((k * len) / n);
        stoneBox(p, x + nx * 0.6, g0 + (naveTop - 2 - g0) / 2 - 1, z + nz * 0.6, 1.3, naveTop - 2 - g0 + 2, 1.2, 0xd8c6a2, m, rot);
      }
    }
  }
  // tower at the west end (the corner nearest Plaza de España), aligned with the nave
  const o = obb(ring);
  const w = 11.5;
  // the tower stands at the north-west corner, beside the main (west) facade on the plaza
  let corner = ring[0]!;
  for (const q of ring) if (q.x + q.z < corner.x + corner.z) corner = q;
  const cen = centroid(ring);
  const dl = Math.hypot(cen.x - corner.x, cen.z - corner.z) || 1;
  const tx = corner.x + ((cen.x - corner.x) / dl) * w * 0.75;
  const tz = corner.z + ((cen.z - corner.z) / dl) * w * 0.75;
  const ry = Math.atan2(o.ux, o.uz);
  p.push(xf(tx, g0, tz, 1, 1, 1, 0, ry, 0));
  const H = peak - 7;
  stoneBox(p, 0, H / 2 - 1, 0, w, H + 2, w, 0xd8c6a2, m);
  p.box(0, 1.5, 0, w + 0.8, 3, w + 0.8, 0xbfae8b, m);
  for (const y of [11, 18, 24]) for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    p.push(xf(0, 0, 0, 1, 1, 1, 0, r, 0));
    p.box(0, y, w / 2 + 0.02, 0.8, 2.4, 0.1, 0x3a2e25, m);
    p.pop();
  }
  // string course, clock, belfry with arches, merlons and pinnacles
  p.box(0, H - 3, 0, w + 0.6, 0.6, w + 0.6, 0xe6d7b6, m);
  p.box(0, H + 2.6, 0, w - 1.6, 5.2, w - 1.6, 0xe3d1ab, m);
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    p.push(xf(0, 0, 0, 1, 1, 1, 0, r, 0));
    for (const d of [-2.2, 2.2]) p.box(d, H + 2.8, (w - 1.6) / 2 + 0.02, 1.5, 3.2, 0.1, 0x2a221c, m);
    p.sign("clock", 0, H - 6, w / 2 + 0.06, 2.8);
    p.pop();
  }
  for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    p.box((cx * w) / 2, H + 1.4, (cz * w) / 2, 1.3, 2.8, 1.3, 0xd8c6a2, m);
    p.cone((cx * w) / 2, H + 2.8, (cz * w) / 2, 0.8, 1.5, 0xe6d7b6, 4, m);
  }
  merlons(p, -w / 2, w / 2, w / 2, w / 2, H, 0.8, 0xe6d7b6);
  merlons(p, w / 2, w / 2, w / 2, -w / 2, H, 0.8, 0xe6d7b6);
  merlons(p, w / 2, -w / 2, -w / 2, -w / 2, H, 0.8, 0xe6d7b6);
  merlons(p, -w / 2, -w / 2, -w / 2, w / 2, H, 0.8, 0xe6d7b6);
  p.cone(0, H + 5.2, 0, 3.6, 1.8, 0xb99d72, 4, m);
  p.cyl(0, H + 7, 0, 0.07, 2.2, 0x333333, 4, m);
  p.box(0, H + 8.4, 0, 1.2, 0.12, 0.12, 0x333333, m);
  p.pop();
  storkNest(bag, tx + 4, g0 + H + 0.6, tz + 4);
  // the main portal on the west facade: projecting stone frontispiece with columns and a pediment
  let wi = 0;
  let best = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / len;
    if (len > 8 && -nx * len > best) {
      best = -nx * len;
      wi = i;
    }
  }
  const a = ring[wi]!;
  const b = ring[(wi + 1) % ring.length]!;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const pry = Math.atan2(-(b.z - a.z) / len, (b.x - a.x) / len);
  p.push(xf((a.x + b.x) / 2, g0, (a.z + b.z) / 2, 1, 1, 1, 0, pry, 0));
  p.box(0, 6, 0.6, 7, 12, 1.2, 0xe3d2ae, m);
  p.box(0, 2.6, 1.22, 2.6, 5.2, 0.06, 0x4a3426, m);
  for (const dx of [-2.6, -1.8, 1.8, 2.6]) p.cyl(dx, 0, 1.4, 0.28, 7.5, 0xe9dcbf, 10, m);
  p.box(0, 7.8, 1.4, 7.2, 0.6, 0.6, 0xd9c7a2, m);
  p.hexa([[-3.6, 8.1, 1.7], [3.6, 8.1, 1.7], [3.6, 8.1, 0.6], [-3.6, 8.1, 0.6], [-0.2, 10.2, 1.7], [0.2, 10.2, 1.7], [0.2, 10.2, 0.6], [-0.2, 10.2, 0.6]], 0xe3d2ae, m);
  p.sign("escudo", 0, 9.0, 1.75, 1.3);
  p.pop();
}

/** Plaza de España: orange trees and benches round the open square (kept out of the runnable lanes). */
export function plazaEspana(ctx: CityCtx, bag: Bag, flat: number[]): void {
  const ring = cwRing(flat);
  const c = centroid(ring);
  const p = bag.props;
  const m = propMaterial(true);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    for (let d = 4; d < len - 3; d += 9) {
      const t = d / len;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const dl = Math.hypot(c.x - x, c.z - z) || 1;
      const px = x + ((c.x - x) / dl) * 3;
      const pz = z + ((c.z - z) / dl) * 3;
      if (!pointInFlat(px, pz, flat)) continue;
      if (["catedral", "ayuntamiento"].some((id) => ctx.landmark(id)?.footprint?.some((f) => pointInFlat(px, pz, f)) ?? false)) continue;
      const pr = ctx.track.project(px, pz);
      const lay = ctx.track.layoutAt(pr.s);
      if (pr.lateral > lay.left - 1.5 && pr.lateral < lay.right + 1.5) continue;
      const y = ctx.streetLevel(px, pz, pr.s) - 0.13;
      // round tree pit and an orange tree; a bench every other one
      p.cyl(px, y, pz, 0.8, 0.05, 0x8a7a62, 12, m);
      p.cyl(px, y, pz, 0.12, 1.3, 0x6a5a48, 6, m);
      p.add(T.ico1, xf(px, y + 2.0, pz, 1.3, 1.1, 1.3), 0x3d5a2e, m);
      for (let k = 0; k < 5; k++) p.sphere(px + Math.cos(k * 1.3) * 1.1, y + 1.9 + (k % 2) * 0.4, pz + Math.sin(k * 1.3) * 1.1, 0.1, 0.1, 0.1, 0xe8862a, m, 5, 3);
      if ((i + Math.round(d)) % 2 === 0) {
        const bx = px + ((c.x - x) / dl) * 1.6;
        const bz = pz + ((c.z - z) / dl) * 1.6;
        p.box(bx, y + 0.45, bz, 1.8, 0.08, 0.5, 0xbfb6a2, m, Math.atan2(c.x - x, c.z - z) + Math.PI / 2);
        p.box(bx, y + 0.22, bz, 1.5, 0.44, 0.3, 0xb3a994, m, Math.atan2(c.x - x, c.z - z) + Math.PI / 2);
      }
    }
  }
}

/**
 * Plaza Alta's furniture (#47): iron lanterns on posts along the arcades every ~12 m and café
 * terraces in front of a few of them (tables and parasols), the square itself left open as it is.
 * Nothing within 1.5 m of the runnable surface or on a carriageway; on the drawn ground.
 */
function plazaAltaDressing(ctx: CityCtx, bag: Bag): void {
  const p = bag.props;
  const m = propMaterial(true);
  const iron = 0x1d2022;
  const clear = (x: number, z: number): boolean => {
    const pr = ctx.track.project(x, z);
    const wl = ctx.wideLayout(pr.s);
    return !(pr.lateral > wl.left - 1.5 && pr.lateral < wl.right + 1.5) && !onAnyCarriageway(ctx, x, z, 0.5);
  };
  let terraces = 0;
  for (const pb of ctx.buildings) {
    if (pb.typ !== "plazaAlta") continue;
    for (const [i] of arcadeEdges(ctx, pb)) {
      const a = pb.ring[i]!;
      const d = pb.ring[(i + 1) % pb.ring.length]!;
      const len = Math.hypot(d.x - a.x, d.z - a.z);
      const ux = (d.x - a.x) / len;
      const uz = (d.z - a.z) / len;
      const nx = -uz;
      const nz = ux;
      for (let t = 2.5; t < len - 1.5; t += 12) {
        const x = a.x + ux * t + nx * 1.3;
        const z = a.z + uz * t + nz * 1.3;
        if (!clear(x, z)) continue;
        const y = ctx.surfaceAt(x, z);
        p.cyl(x, y, z, 0.16, 0.6, iron, 8, m, 0.1);
        p.cyl(x, y + 0.6, z, 0.06, 2.9, iron, 6, m, 0.045);
        p.cyl(x, y + 3.5, z, 0.2, 0.08, iron, 6, m);
        p.cyl(x, y + 3.58, z, 0.18, 0.55, 0xffffff, 6, glowMaterial(), 0.25);
        p.cone(x, y + 4.12, z, 0.32, 0.3, iron, 6, m);
        lightPool(bag, x, y + 0.02, z, 4.5);
      }
      // a terrace in front of every third arcade face long enough for one
      if (len < 9 || hash01(pb.index, 61) > 0.45 || terraces >= 4) continue;
      terraces++;
      for (let k = 0; k < 3; k++) {
        const t = len / 2 + (k - 1) * 2.8;
        const x = a.x + ux * t + nx * 3.4;
        const z = a.z + uz * t + nz * 3.4;
        if (![0, 1, 2, 3, 4, 5].every((j) => clear(x + Math.cos(j * 1.05) * 1.4, z + Math.sin(j * 1.05) * 1.4))) continue;
        const y = ctx.surfaceAt(x, z);
        p.cyl(x, y, z, 0.04, 0.72, PAL.darkGrey, 5, m);
        p.cyl(x, y + 0.72, z, 0.38, 0.04, 0xfcf8f1, 8, m);
        p.cyl(x, y + 0.76, z, 0.03, 1.6, 0xfcf8f1, 4, m);
        p.cone(x, y + 2.2, z, 1.3, 0.45, k === 1 ? PAL.almagra : 0xfcf8f1, 6, m);
        for (const s of [-1, 1]) p.box(x + ux * s * 0.6, y + 0.45, z + uz * s * 0.6, 0.42, 0.05, 0.42, 0x9aa0a6, m);
        // customers on those chairs (#47), 30-70 % of them by terrace
        bag.seats.push(...tableSeats(x, y, z, ux, uz, nx, nz, 0.6, 0.3 + 0.4 * hash01(pb.index * 3 + i, 87), false));
      }
    }
  }
}

/** Ayuntamiento: white neoclassical facade on its footprint, portico, flags and clock gable. */
function ayuntamiento(bag: Bag, fac: Acc, top: Acc, ring: P2[], g0: number, plaza: CityLandmark | undefined): void {
  const H = 15;
  extrude(fac, top, ring, g0 - 2, g0 + H, FT.renderWindows, new THREE.Color(0xfffcf4));
  // every façade gets its windows (the buildings' window sheet on the two upper floors, tall
  // ground-floor windows lit at night, a plinth and a cornice), so no side reads as a blank wall
  {
    const win = bag.acc(windowsMaterial());
    const [gu0, gv0, gu1, gv1] = shopGlassUv();
    const white = new THREE.Color(1, 1, 1);
    const wall = new THREE.Color(0xfffcf4);
    const plinth = new THREE.Color(0xe9dfc8);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 2.5) continue;
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      const n = new THREE.Vector3(-uz, 0, ux);
      const V = (t: number, y: number, off: number): THREE.Vector3 => new THREE.Vector3(a.x + ux * t + n.x * off, g0 + y, a.z + uz * t + n.z * off);
      const bays = Math.max(1, Math.round(len / 3.4));
      win.quad(V(0, 5.2, 0.03), V(len, 5.2, 0.03), V(len, 13.6, 0.03), V(0, 13.6, 0.03), [0, 0], [bays / 4, 0], [bays / 4, 3 / 4], [0, 3 / 4], wall, wall, wall, wall, n);
      fac.quad(V(0, -0.5, 0.12), V(len, -0.5, 0.12), V(len, 0.9, 0.12), V(0, 0.9, 0.12), [0, 0], [0, 0], [0, 0], [0, 0], plinth, plinth, plinth, plinth, n);
      fac.quad(V(0, 4.6, 0.12), V(len, 4.6, 0.12), V(len, 5.0, 0.12), V(0, 5.0, 0.12), [0, 0], [0, 0], [0, 0], [0, 0], plinth, plinth, plinth, plinth, n);
      for (let k = 0; k < bays; k++) {
        const c = ((k + 0.5) * len) / bays;
        win.quad(V(c - 0.6, 1.3, 0.04), V(c + 0.6, 1.3, 0.04), V(c + 0.6, 3.9, 0.04), V(c - 0.6, 3.9, 0.04), [gu0, gv0], [gu1, gv0], [gu1, gv1], [gu0, gv1], white, white, white, white, n);
      }
    }
  }
  // the edge facing the plaza gets the portico
  const pc = plaza?.footprint?.[0] ? centroid(ringPoints(plaza.footprint[0])) : { x: 2390, z: 420 };
  let best = 0;
  let bi = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len;
    const score = len * Math.max(0, ((pc.x - mx) * nx + (pc.z - mz) * nz) / Math.hypot(pc.x - mx, pc.z - mz));
    if (score > best) {
      best = score;
      bi = i;
    }
  }
  const a = ring[bi]!;
  const b = ring[(bi + 1) % ring.length]!;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const ry = Math.atan2(-(b.z - a.z) / len, (b.x - a.x) / len);
  const p = bag.props;
  const m = propMaterial(true);
  p.push(xf((a.x + b.x) / 2, g0, (a.z + b.z) / 2, 1, 1, 1, 0, ry, 0));
  p.box(0, 0.3, 1.2, 11, 0.6, 2.4, 0xe9dfc8, m);
  for (const dx of [-3.6, -1.2, 1.2, 3.6]) p.cyl(dx, 0.6, 1.9, 0.4, 9.4, 0xfbf8f0, 10, m);
  p.box(0, 10.9, 1.2, 11, 1.4, 2.6, 0xfbf8f0, m);
  p.hexa([[-5.5, 11.6, 2.5], [5.5, 11.6, 2.5], [5.5, 11.6, 0], [-5.5, 11.6, 0], [-0.2, 14.4, 2.5], [0.2, 14.4, 2.5], [0.2, 14.4, 0], [-0.2, 14.4, 0]], 0xfbf8f0, m);
  p.sign("escudo", 0, 12.6, 2.56, 1.6);
  p.sign("ayuntamiento", 0, 10.9, 2.52, 0.75);
  p.box(0, H + 2, -1, 4, 4, 1, 0xfbf8f0, m);
  p.sign("clock", 0, H + 2.2, -0.45, 2.4);
  const flags: [number, number, number][] = [[0xc60b1e, 0xffc400, 0xc60b1e], [0x007a33, 0xffffff, 0x111111], [0x003399, 0x003399, 0x003399]];
  flags.forEach((cols, k) => {
    const fx = -1.6 + k * 1.6;
    p.beam([fx, 6, 0.3], [fx, 8.6, 2.0], 0.05, 0x888888, m);
    cols.forEach((c, j) => p.box(fx, 8.35 - j * 0.28, 2.3, 1.1, 0.28, 0.05, c, m));
  });
  p.pop();
}

// ---------------------------------------------------------------------------------------------
// Alcazaba: walls, towers
// ---------------------------------------------------------------------------------------------

/**
 * The 17th-century bastioned front (masonry, a cordon, no merlons) or the medieval tapial curtain
 * (merlons, square towers) that every other wall keeps. One rule: a wall is bastioned when its OSM
 * name says it is one of the 17th-century works (baluarte, hornabeque, fuerte, revellín, the Puerta
 * de Trinidad) or when all of it lies within 50 m of one (their unnamed pieces). The OSM ways carry
 * no other tag that tells the two apart.
 */
const BASTIONED = /baluarte|hornabeque|fuerte|revell[ií]n|trinidad/i;
function bastionedWall(walls: NonNullable<CityLandmark["walls"]>, wi: number): boolean {
  const w = walls[wi]!;
  if (BASTIONED.test(w.name ?? "")) return true;
  const named = walls.filter((q) => BASTIONED.test(q.name ?? ""));
  const near = (x: number, z: number): boolean => named.some((r) => {
    for (let i = 0; i + 3 < r.line.length; i += 2) if (distToSeg(x, z, r.line[i]!, r.line[i + 1]!, r.line[i + 2]!, r.line[i + 3]!) < 50) return true;
    return false;
  });
  for (let i = 0; i + 1 < w.line.length; i += 2) if (!near(w.line[i]!, w.line[i + 1]!)) return false;
  return w.line.length >= 4;
}

function murallas(ctx: CityCtx, bag: Bag, fac: Acc, top: Acc, detail: boolean, only = -1): void {
  const lm = ctx.landmark("murallas");
  if (!lm?.walls) return;
  const p = bag.props;
  const m = propMaterial(true);
  const tint = new THREE.Color(0xffffff);
  for (const [wi, w] of lm.walls.entries()) {
    if (only >= 0 && wi !== only) continue;
    const pts = ringPoints(w.line).map((q, i) => ({ ...q, g: w.ground[i] ?? 0, h: Math.max(4, w.height[i] ?? 6) }));
    // ringPoints drops a closing duplicate; walls are polylines, so keep all vertices
    const all: { x: number; z: number; g: number; h: number }[] = [];
    for (let i = 0; i + 1 < w.line.length; i += 2) all.push({ x: w.line[i]!, z: w.line[i + 1]!, g: w.ground[i / 2] ?? 0, h: Math.max(4, w.height[i / 2] ?? 6) });
    // the mapped lines zigzag every metre or two: keep a vertex every ≥ 5 m so the wall reads as one curtain
    const raw = all.slice(0, 1);
    if (all.length > 2) {
      for (let i = 1; i < all.length - 1; i++) {
        const l = raw[raw.length - 1]!;
        if (Math.hypot(all[i]!.x - l.x, all[i]!.z - l.z) >= 5) raw.push(all[i]!);
      }
      const last = all[all.length - 1]!;
      const l = raw[raw.length - 1]!;
      if (raw.length > 1 && Math.hypot(last.x - l.x, last.z - l.z) < 2.5) raw.pop();
      raw.push(last);
    } else raw.push(...all.slice(1));
    void pts;
    const near = w.dist < 120;
    const thick = CURTAIN;
    if (detail && !near) continue;
    const medieval = !bastionedWall(lm.walls, wi);
    // which pieces stand (a wall the route passes through, as at the Puente de Palmas bridgehead,
    // leaves a gap)
    const keep = raw.slice(0, -1).map((a, i) => {
      const b = raw[i + 1]!;
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.3) return false;
      return ![0, 0.5, 1].some((t) => {
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        const pr = ctx.track.project(x, z);
        const wl = ctx.wideLayout(pr.s);
        return pr.lateral > wl.left - 2.5 && pr.lateral < wl.right + 2.5;
      });
    });
    // the two faces meet at every bend (mitred offsets), so the curtain reads as one wall, not as
    // loose slabs standing at angles
    const off = raw.map((q, i) => {
      const nrm = (u: { x: number; z: number }, v: { x: number; z: number }): [number, number] => {
        const l = Math.hypot(v.x - u.x, v.z - u.z) || 1;
        return [-(v.z - u.z) / l, (v.x - u.x) / l];
      };
      const n0 = i > 0 ? nrm(raw[i - 1]!, q) : null;
      const n1 = i + 1 < raw.length ? nrm(q, raw[i + 1]!) : null;
      const [ax, az] = n0 && n1 ? [n0[0] + n1[0], n0[1] + n1[1]] : (n0 ?? n1 ?? [1, 0]);
      const l = Math.hypot(ax, az) || 1;
      const cos = n0 && n1 ? Math.max(0.5, (ax / l) * n1[0] + (az / l) * n1[1]) : 1;
      return { x: ((ax / l) * thick) / 2 / cos, z: ((az / l) * thick) / 2 / cos };
    });
    const face = medieval ? FT.tapial : FT.stone;
    const topCol = new THREE.Color(medieval ? TAPIAL_COL : GRANITE).multiplyScalar(0.9);
    for (let i = 0; i + 1 < raw.length; i++) {
      if (!keep[i]) continue;
      const a = raw[i]!;
      const b = raw[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const oa = off[i]!;
      const ob = off[i + 1]!;
      const ta = a.g + a.h;
      const tb = b.g + b.h;
      if (!detail) {
        // both faces, the top, and an end where the wall stops (route gap or its last vertex)
        texWall(fac, a.x + oa.x, a.z + oa.z, a.g - 3, ta, b.x + ob.x, b.z + ob.z, b.g - 3, tb, face, tint, 3.2);
        texWall(fac, b.x - ob.x, b.z - ob.z, b.g - 3, tb, a.x - oa.x, a.z - oa.z, a.g - 3, ta, face, tint, 3.2);
        top.quad(new THREE.Vector3(a.x - oa.x, ta, a.z - oa.z), new THREE.Vector3(b.x - ob.x, tb, b.z - ob.z), new THREE.Vector3(b.x + ob.x, tb, b.z + ob.z), new THREE.Vector3(a.x + oa.x, ta, a.z + oa.z), [0, 0], [1, 0], [1, 1], [0, 1], topCol, topCol, topCol, topCol, new THREE.Vector3(0, 1, 0));
        if (!keep[i - 1]) texWall(fac, a.x - oa.x, a.z - oa.z, a.g - 3, ta, a.x + oa.x, a.z + oa.z, a.g - 3, ta, face, tint, 3.2);
        if (!keep[i + 1]) texWall(fac, b.x + ob.x, b.z + ob.z, b.g - 3, tb, b.x - ob.x, b.z - ob.z, b.g - 3, tb, face, tint, 3.2);
        continue;
      }
      if (!near) continue;
      const ry = Math.atan2(b.x - a.x, b.z - a.z);
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      if (medieval) {
        // almohad tapial: merlons along the outer edge, following the wall top up the hill, and the
        // horizontal joints of the rammed-earth lifts (a darker line every second lift, ~1.8 m)
        const n = Math.max(1, Math.floor(len / 2.6));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          p.box(a.x + oa.x * 0.7 + (b.x - a.x) * t, ta + (tb - ta) * t + 0.6, a.z + oa.z * 0.7 + (b.z - a.z) * t, 0.8, 1.2, 1.3, 0xc4945e, m, ry);
        }
        for (let y = 1.8; y < Math.min(a.h, b.h) - 0.6; y += 1.8) {
          p.box(mx, Math.min(a.g, b.g) + y, mz, thick + 0.08, 0.12, len, 0xb88a55, m, ry);
        }
      } else {
        // 17th-century bastioned front: masonry with a round cordon under a plain parapet, no merlons
        p.box(mx, Math.min(ta, tb) - 1.1, mz, thick + 0.5, 0.4, len, GRANITE_DARK, m, ry);
      }
    }
    // square towers at the corners of the near Alcazaba walls (the bastions have none)
    if (!near || !detail || !medieval) continue;
    const towers: { x: number; z: number }[] = [];
    for (let i = 1; i + 1 < raw.length; i++) {
      const a = raw[i - 1]!;
      const b = raw[i]!;
      const c = raw[i + 1]!;
      const a1 = Math.atan2(b.z - a.z, b.x - a.x);
      const a2 = Math.atan2(c.z - b.z, c.x - b.x);
      let d = Math.abs(a2 - a1);
      if (d > Math.PI) d = 2 * Math.PI - d;
      if (d < 0.6) continue;
      // a tower only at a real corner between long curtains, and never crowded together
      if (Math.hypot(b.x - a.x, b.z - a.z) < 12 || Math.hypot(c.x - b.x, c.z - b.z) < 12) continue;
      if (towers.some((t) => Math.hypot(t.x - b.x, t.z - b.z) < 30)) continue;
      towers.push(b);
      const tw = 6.5;
      {
        const pr = ctx.track.project(b.x, b.z);
        const wl = ctx.wideLayout(pr.s);
        if (pr.lateral > wl.left - tw && pr.lateral < wl.right + tw) continue;
      }
      const th = b.h + 3;
      p.push(xf(b.x, b.g - 3, b.z, 1, 1, 1, 0, -a1, 0));
      stoneBox(p, 0, (th + 3) / 2, 0, tw, th + 3, tw, TAPIAL_COL, m, 0, "rubble");
      merlons(p, -tw / 2, tw / 2 - 0.3, tw / 2, tw / 2 - 0.3, th + 3, 2.0, 0xc4945e, 1.0);
      merlons(p, -tw / 2, -tw / 2 + 0.3, tw / 2, -tw / 2 + 0.3, th + 3, 2.0, 0xc4945e, 1.0);
      merlons(p, tw / 2 - 0.3, -tw / 2, tw / 2 - 0.3, tw / 2, th + 3, 2.0, 0xc4945e, 1.0);
      merlons(p, -tw / 2 + 0.3, -tw / 2, -tw / 2 + 0.3, tw / 2, th + 3, 2.0, 0xc4945e, 1.0);
      p.pop();
    }
  }
}

/**
 * Torre de Espantaperros (#47): the octagonal Almohad albarrana tower in the Alcazaba's ochre
 * rubble masonry on a battered foot, pointed windows, a corbelled crenellated parapet, and the
 * small square brick Mudéjar lantern with arched openings under a tiled pyramid roof. About 30 m
 * to the vane; at the local origin (the tower's foot).
 */
function espantaperros(p: Builder, m: THREE.Material): void {
  const R = 5.2;
  const H = 21.5;
  const stone = 0xcf9e66;
  const dark = 0xb08254;
  const rub = patRect("rubble");
  p.add(T.frustum(0.86, 8), xf(0, 2, 0, R + 0.9, 10, R + 0.9, 0, Math.PI / 8, 0), dark, m, rub);
  p.add(T.cyl(8), xf(0, 7 + (H - 7) / 2, 0, R, H - 7, R, 0, Math.PI / 8, 0), stone, m, rub);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const r = R * Math.cos(Math.PI / 8) + 0.03;
    // pointed-arch windows on every other face, two levels
    if (k % 2 === 0) for (const y of [H - 5.5, H - 12]) {
      p.box(Math.sin(a) * r, y, Math.cos(a) * r, 0.9, 2.0, 0.12, 0x3a2a1c, m, a);
      p.add(T.cone(4), xf(Math.sin(a) * r, y + 1.0 + 0.35, Math.cos(a) * r, 0.45, 0.7, 0.06, 0, a, 0), 0x3a2a1c, m);
    }
  }
  // corbels, the parapet ring and its merlons
  p.add(T.frustum(1.12, 8), xf(0, H - 0.4, 0, R, 0.8, R, 0, Math.PI / 8, 0), dark, m);
  p.add(T.cyl(8), xf(0, H + 0.5, 0, R + 0.6, 1.0, R + 0.6, 0, Math.PI / 8, 0), stone, m, rub);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + Math.PI / 16;
    p.box(Math.sin(a) * (R + 0.3), H + 1.65, Math.cos(a) * (R + 0.3), 1.1, 1.3, 0.6, stone, m, a);
  }
  // the brick lantern: arched openings on every side, a cornice and a tiled pyramid roof
  const ly = H + 1;
  const brick = 0xc06a42;
  p.box(0, ly + 2.2, 0, 3.8, 4.4, 3.8, brick, m);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    p.box(Math.sin(a) * 1.92, ly + 2.2, Math.cos(a) * 1.92, 1.3, 2.4, 0.1, 0x3a2418, m, a);
    p.add(T.cone(6), xf(Math.sin(a) * 1.92, ly + 3.4 + 0.3, Math.cos(a) * 1.92, 0.65, 0.6, 0.05, 0, a, 0), 0x3a2418, m);
  }
  p.box(0, ly + 4.6, 0, 4.4, 0.4, 4.4, 0xd89a6a, m);
  p.add(T.cone(4), xf(0, ly + 4.8 + 1.2, 0, 3.0, 2.4, 3.0, 0, Math.PI / 4, 0), PAL.terracotta, m, patRect("tiles"));
  p.cyl(0, ly + 7.2, 0, 0.06, 1.4, 0x333333, 4, m);
  p.sphere(0, ly + 8.7, 0, 0.18, 0.18, 0.18, 0xd9b44a, m, 5, 3);
}

// ---------------------------------------------------------------------------------------------
// Puerta de Palmas and Puente de Palmas
// ---------------------------------------------------------------------------------------------

/** The gate's two round crenellated towers and the renaissance arch, aligned with the bridge. */
/** The opening the Blender model of Puerta de Palmas was made for (its --half and --spring). */
const PALMAS_MODEL = { half: 3.81, spring: 5.01 };

function puertaPalmas(bag: Bag, ring: P2[], g0In: number, bridge: P2[], ctx: CityCtx): void {
  const gate = palmasGate(ctx, ring, g0In, bridge);
  const c = gate.c;
  const ry = gate.ry;
  const g0 = gate.g0;
  const half = gate.half;
  const p = bag.props;
  const m = propMaterial(true);
  const spring = gate.spring;
  const depth = 6;
  const topY = Math.max(11.5, spring + half + 2.2);
  const tr = 3.3;
  const tx = half + 3.5;
  // The gate as modelled in Blender (tools/blender/puerta_palmas.py, made for an opening of
  // PALMAS_MODEL), stretched across if the lanes here need a wider one.
  const made = model("puerta-palmas");
  if (made) {
    const acc = bag.acc(flatMaterial());
    const m4 = xf(c.x, g0, c.z, Math.max(1, half / PALMAS_MODEL.half), Math.max(1, spring / PALMAS_MODEL.spring), 1, 0, ry, 0);
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    const col = new THREE.Color();
    const P = made.positions;
    for (let i = 0, t = 0; i + 8 < P.length; i += 9, t += 3) {
      A.set(P[i]!, P[i + 1]!, P[i + 2]!).applyMatrix4(m4);
      B.set(P[i + 3]!, P[i + 4]!, P[i + 5]!).applyMatrix4(m4);
      C.set(P[i + 6]!, P[i + 7]!, P[i + 8]!).applyMatrix4(m4);
      acc.tri(A, B, C, [0, 0], [0, 0], [0, 0], col.setRGB(made.colours[t]!, made.colours[t + 1]!, made.colours[t + 2]!));
    }
    storkNest(bag, c.x + Math.cos(ry) * (PALMAS_MODEL.half + 4.3), g0 + PALMAS_MODEL.spring + PALMAS_MODEL.half + 3.2 + 1.5, c.z - Math.sin(ry) * (PALMAS_MODEL.half + 4.3));
    return;
  }
  p.push(xf(c.x, g0, c.z, 1, 1, 1, 0, ry, 0));
  for (const sx of [-1, 1]) {
    stoneBox(p, sx * (half + (tx - half) / 2), topY / 2, 0, tx - half, topY, depth, GRANITE, m);
    p.add(T.cyl(16), xf(sx * tx, (topY + 1) / 2, 0, tr, topY + 1, tr), GRANITE, m, patRect("ashlar"));
    p.add(T.frustum(0.85, 16), xf(sx * tx, 0.7, 0, tr + 0.5, 1.4, tr + 0.5), GRANITE_DARK, m);
    p.add(T.cyl(16), xf(sx * tx, topY + 1.1, 0, tr + 0.4, 1.0, tr + 0.4), GRANITE_DARK, m);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      p.box(sx * tx + Math.sin(a) * (tr + 0.1), topY + 2.2, Math.cos(a) * (tr + 0.1), 0.8, 1.1, 0.55, GRANITE, m, a);
    }
  }
  const n = 12;
  const rOut = half + 1.0;
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI;
    const a1 = ((k + 1) / n) * Math.PI;
    const am = (a0 + a1) / 2;
    const xm = (Math.cos(am) * (half + rOut)) / 2;
    const ym = spring + (Math.sin(am) * (half + rOut)) / 2;
    p.add(T.box, xf(xm, ym, 0, 2 * rOut * Math.sin((a1 - a0) / 2) + 0.05, rOut - half, depth + 0.3, 0, 0, am - Math.PI / 2), k % 2 ? GRANITE_DARK : 0xe6dbc4, m);
    const xa = Math.cos(a1) * rOut;
    const xb = Math.cos(a0) * rOut;
    const yLow = spring + Math.min(Math.sin(a0), Math.sin(a1)) * rOut;
    stoneBox(p, (xa + xb) / 2, (yLow + topY) / 2, 0, Math.abs(xa - xb), topY - yLow, depth, GRANITE, m);
  }
  for (const zf of [depth / 2, -depth / 2]) {
    p.sign("escudo", 0, topY - 1.2, zf + Math.sign(zf) * 0.06, 1.8, zf > 0 ? 0 : Math.PI);
    merlons(p, -half - 1, zf - Math.sign(zf) * 0.4, half + 1, zf - Math.sign(zf) * 0.4, topY, 0.85, GRANITE_DARK, 0.6);
  }
  p.pop();
  storkNest(bag, c.x + Math.sin(ry) * 0 + Math.cos(ry) * tx, g0 + topY + 2.8, c.z - Math.sin(ry) * tx);
}

/** Puente de Palmas: granite parapets on the route's deck, arches and cutwater piers below. */
function puentePalmas(ctx: CityCtx, bag: Bag, fac: Acc, ts: TS): void {
  const bridges = ctx.city.meta.bridges.find((b) => b.name === "Puente de Palmas");
  if (!bridges) return;
  const a = bridges.fromS;
  const b = bridges.toS;
  const half = 3.6;
  const p = bag.props;
  const m = propMaterial(true);
  const tint = new THREE.Color(0xfff6ea);
  const water = ctx.waterLevel;
  const ss = samples(a, b, 6);
  // spandrel faces + parapets along both sides
  for (const side of [1, -1] as const) {
    const lat = side * half;
    for (let i = 0; i + 1 < ss.length; i++) {
      const s0 = ss[i]!;
      const s1 = ss[i + 1]!;
      const A = ts.p(s0, lat, 0);
      const B = ts.p(s1, lat, 0);
      // parapet (outer face, inner face, coping)
      const A2 = ts.p(s0, lat + side * 0.45, 0);
      const B2 = ts.p(s1, lat + side * 0.45, 0);
      if (side > 0) {
        texWall(fac, A2.x, A2.z, A2.y - 1.2, A2.y + 1.0, B2.x, B2.z, B2.y - 1.2, B2.y + 1.0, FT.stonePlain, tint);
        texWall(fac, B.x, B.z, B.y, B.y + 1.0, A.x, A.z, A.y, A.y + 1.0, FT.stonePlain, tint);
      } else {
        texWall(fac, B2.x, B2.z, B2.y - 1.2, B2.y + 1.0, A2.x, A2.z, A2.y - 1.2, A2.y + 1.0, FT.stonePlain, tint);
        texWall(fac, A.x, A.z, A.y, A.y + 1.0, B.x, B.z, B.y, B.y + 1.0, FT.stonePlain, tint);
      }
      // a darker granite coping on the parapet
      p.beam([(A.x + A2.x) / 2, A.y + 1.08, (A.z + A2.z) / 2], [(B.x + B2.x) / 2, B.y + 1.08, (B.z + B2.z) / 2], 0.2, 0xb3a68c, m);
    }
  }
  // arches: piers every SPAN m
  const SPAN = 16.5;
  const pierW = 3.4;
  for (let s = a + SPAN / 2; s < b - 2; s += SPAN) {
    const f = ts.f(s);
    const heading = Math.atan2(f.tx, f.tz);
    const deck = f.h;
    const bed = water - 3;
    const spring = water + 1.5;
    const r = (SPAN - pierW) / 2;
    const crown = Math.min(spring + r, deck - 1.0);
    const rise = crown - spring;
    // pier with cutwaters (pointed both ends across the flow)
    const q = ts.p(s, 0, 0);
    p.push(xf(q.x, 0, q.z, 1, 1, 1, 0, heading, 0));
    stoneBox(p, 0, (bed + deck - 0.4) / 2, 0, half * 2 + 0.9, deck - 0.4 - bed, pierW, GRANITE, m);
    for (const sx of [-1, 1]) {
      p.add(T.cyl(4), xf(sx * (half + 0.45), (bed + spring + 2.5) / 2, 0, pierW / Math.SQRT2, spring + 2.5 - bed, pierW / Math.SQRT2, 0, Math.PI / 4, 0), GRANITE_DARK, m, patRect("ashlar"));
      p.add(T.cone(4), xf(sx * (half + 0.45), spring + 2.5 + 0.9, 0, pierW / Math.SQRT2, 1.8, pierW / Math.SQRT2, 0, Math.PI / 4, 0), GRANITE, m);
    }
    p.pop();
    // the span to the next pier: spandrels with an arched opening, and the barrel vault
    const sNext = s + SPAN;
    if (sNext > b - 2) break;
    const segs = 6;
    for (const side of [1, -1] as const) {
      const lat = side * (half + 0.45);
      for (let k = 0; k < segs; k++) {
        const t0 = k / segs;
        const t1 = (k + 1) / segs;
        const u0 = s + pierW / 2 + (SPAN - pierW) * t0;
        const u1 = s + pierW / 2 + (SPAN - pierW) * t1;
        const y0 = spring + rise * Math.sin(Math.PI * t0);
        const y1 = spring + rise * Math.sin(Math.PI * t1);
        const A = ts.p(u0, lat, 0);
        const B = ts.p(u1, lat, 0);
        if (side > 0) texWall(fac, A.x, A.z, y0, A.y - 0.2, B.x, B.z, y1, B.y - 0.2, FT.stone, tint);
        else texWall(fac, B.x, B.z, y1, B.y - 0.2, A.x, A.z, y0, A.y - 0.2, FT.stone, tint);
        // intrados
        const C = ts.p(u0, -half - 0.45, 0);
        const D = ts.p(u1, -half - 0.45, 0);
        if (side > 0) {
          const acc = bag.acc(m);
          const col = new THREE.Color(GRANITE_DARK).multiplyScalar(0.75);
          acc.quad(new THREE.Vector3(A.x, y0, A.z), new THREE.Vector3(C.x, y0, C.z), new THREE.Vector3(D.x, y1, D.z), new THREE.Vector3(B.x, y1, B.z), [0, 0], [1, 0], [1, 1], [0, 1], col);
        }
      }
    }
  }
  // the deck's paving: granite slab joints across it every 1.5 m (painted, flat), a darker band
  // along each parapet foot
  {
    const joints = bag.acc(paintMaterial());
    const jc = new THREE.Color(0xcdbd9f);
    const up = new THREE.Vector3(0, 1, 0);
    for (let s = a + 1; s < b - 1; s += 1.5) {
      const A = ts.p(s, -half + 0.05, 0.012), B = ts.p(s, half - 0.05, 0.012);
      const C = ts.p(s + 0.07, half - 0.05, 0.012), D = ts.p(s + 0.07, -half + 0.05, 0.012);
      const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(D, A));
      if (n.y > 0) joints.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], jc, jc, jc, jc, up);
      else joints.quad(A, D, C, B, [0, 0], [0, 0], [0, 0], [0, 0], jc, jc, jc, jc, up);
    }
    for (const side of [1, -1] as const) {
      for (let i = 0; i + 1 < ss.length; i++) {
        const l0 = side * (half - 0.35), l1 = side * half;
        const A = ts.p(ss[i]!, l0, 0.013), B = ts.p(ss[i]!, l1, 0.013), C = ts.p(ss[i + 1]!, l1, 0.013), D = ts.p(ss[i + 1]!, l0, 0.013);
        const n = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(D, A));
        if (n.y > 0) joints.quad(A, B, C, D, [0, 0], [0, 0], [0, 0], [0, 0], jc, jc, jc, jc, up);
        else joints.quad(A, D, C, B, [0, 0], [0, 0], [0, 0], [0, 0], jc, jc, jc, jc, up);
      }
    }
  }
  // refuge bays over the piers, outside the parapet line, every second pier, each with its lamp
  for (let s = a + SPAN / 2, k = 0; s < b - 2; s += SPAN, k++) {
    if (k % 2) continue;
    for (const side of [1, -1] as const) {
      const f = ts.f(s);
      const heading = Math.atan2(f.tx, f.tz);
      const q = ts.p(s, side * (half + 0.45 + 1.1), 0);
      p.push(xf(q.x, 0, q.z, 1, 1, 1, 0, heading, 0));
      // the half-round bay: a platform on a corbel and its own parapet, in the bridge's granite
      p.add(T.cyl(10), xf(0, q.y - 1.6, 0, 1.0, 1.6, 1.5), GRANITE, m);
      p.add(T.cyl(10), xf(0, q.y + 0.5, 0, 1.0, 1.0, 1.5), 0xe6dbc4, m);
      p.add(T.cyl(10), xf(0, q.y + 1.06, 0, 1.05, 0.14, 1.55), 0xb3a68c, m);
      p.pop();
      const lq = ts.p(s, side * (half + 0.45 + 1.4), 1.05);
      p.cyl(lq.x, lq.y, lq.z, 0.14, 0.5, 0x1d2022, 8, m);
      p.cyl(lq.x, lq.y + 0.5, lq.z, 0.07, 3.0, 0x1d2022, 6, m);
      p.cyl(lq.x, lq.y + 3.5, lq.z, 0.2, 0.6, 0xffffff, 6, glowMaterial(), 0.24);
      p.cone(lq.x, lq.y + 4.1, lq.z, 0.34, 0.3, 0x1d2022, 6, m);
      const d = ts.p(s, side * (half - 1.6), 0.03);
      lightPool(bag, d.x, d.y, d.z, 3.4);
    }
  }
  // classic iron lamps on the parapets between the refuges
  for (let s = a + 10; s < b - 14; s += 24) {
    for (const side of [1, -1]) {
      // a refuge lamp is here (refuges every second pier: the distance to the nearest one, either way)
      const r = (((s + (side > 0 ? 0 : 12) - a - SPAN / 2) % (2 * SPAN)) + 2 * SPAN) % (2 * SPAN);
      if (Math.min(r, 2 * SPAN - r) < 6) continue;
      const q = ts.p(s + (side > 0 ? 0 : 12), side * (half + 0.2), 1.05);
      p.cyl(q.x, q.y, q.z, 0.12, 0.5, 0x1d2022, 8, m);
      p.cyl(q.x, q.y + 0.5, q.z, 0.06, 2.8, 0x1d2022, 6, m);
      p.cyl(q.x, q.y + 3.3, q.z, 0.17, 0.55, 0xffffff, 6, glowMaterial(), 0.24);
      p.cone(q.x, q.y + 3.85, q.z, 0.3, 0.28, 0x1d2022, 6, m);
      // the warm light pool on the deck at night (like the street lamps)
      const d = ts.p(s + (side > 0 ? 0 : 12), side * (half - 1.6), 0.03);
      lightPool(bag, d.x, d.y, d.z, 3.2);
    }
  }
}

/** A plain girder bridge across the river on its OSM outline (skyline). */
function simpleBridge(bag: Bag, ctx: CityCtx, ring: P2[], deckY: number): void {
  const o = obb(ring);
  const p = bag.props;
  const m = propMaterial(true);
  const ry = Math.atan2(o.ux, o.uz);
  p.push(xf(o.cx, 0, o.cz, 1, 1, 1, 0, ry, 0));
  const w = o.hw * 2;
  const len = o.hl * 2;
  p.box(0, deckY - 0.8, 0, w, 1.6, len, CONCRETE, m);
  p.box(0, deckY - 2.2, 0, w - 3, 1.4, len, CONCRETE_SHADE, m);
  for (const sx of [-1, 1]) p.box((sx * w) / 2, deckY + 0.55, 0, 0.12, 1.1, len, 0xe8e8e2, metalMaterial());
  for (let z = -len / 2 + 20; z < len / 2 - 10; z += 42) {
    for (const sx of [-1, 1]) p.box((sx * w) / 4, (deckY - 2.9 + ctx.waterLevel - 3) / 2, z, 1.8, deckY - 2.9 - ctx.waterLevel + 3, 1.8, CONCRETE_SHADE, m);
  }
  for (let z = -len / 2 + 10; z < len / 2; z += 30) {
    for (const sx of [-1, 1]) {
      p.cyl((sx * w) / 2 - sx * 0.3, deckY, z, 0.1, 9, 0x8a9096, 6, m);
      p.box((sx * w) / 2 - sx * 1.4, deckY + 9, z, 2.2, 0.15, 0.4, 0x8a9096, m);
    }
  }
  p.pop();
}

/** The templete (music bandstand) of Paseo de San Francisco. */
function templete(bag: Bag, x: number, y: number, z: number): void {
  const p = bag.props;
  const m = propMaterial(true);
  const r = 4.6;
  p.cyl(x, y, z, r + 0.4, 1.4, 0xe2d6bf, 12, m);
  p.cyl(x, y + 1.4, z, r + 0.5, 0.15, 0xc9bca2, 12, m);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    p.cyl(x + Math.cos(a) * r, y + 1.55, z + Math.sin(a) * r, 0.13, 4.2, 0x2d4a3a, 8, m);
    p.box(x + Math.cos(a) * r, y + 2.0, z + Math.sin(a) * r, 0.05, 0.9, 3.4, 0x2d4a3a, m, -a);
  }
  p.cyl(x, y + 5.7, z, r + 0.4, 0.35, 0xe9e2d2, 12, m);
  p.add(T.dome(14, 5), xf(x, y + 6.05, z, r + 0.2, 2.2, r + 0.2), 0x6b8a8a, m);
  p.cyl(x, y + 8.2, z, 0.25, 1.2, 0x2d4a3a, 6, m);
}

/** A stork's nest (twigs) with a stork pair silhouette, on towers and bell gables. */
function storkNest(bag: Bag, x: number, y: number, z: number): void {
  const p = bag.props;
  const m = propMaterial(true);
  p.cyl(x, y, z, 0.95, 0.55, 0x6b5a3e, 10, m, 1.15);
  p.cyl(x, y + 0.5, z, 0.85, 0.08, 0x4e4130, 10, m);
  for (const [dx, dz, ry] of [[-0.25, 0.1, 0.4], [0.3, -0.15, 2.3]] as const) {
    p.push(xf(x + dx, y + 0.55, z + dz, 1, 1, 1, 0, ry, 0));
    p.box(0, 0.42, 0, 0.26, 0.34, 0.55, 0xf4f2ec, m);
    p.box(0, 0.42, -0.25, 0.24, 0.2, 0.22, 0x1d1d1d, m);
    p.cyl(0, 0.55, 0.22, 0.05, 0.35, 0xf4f2ec, 5, m);
    p.box(0, 0.86, 0.3, 0.06, 0.05, 0.28, 0xd8541f, m);
    for (const sx of [-0.06, 0.06]) p.cyl(sx, 0, 0, 0.02, 0.28, 0xd8541f, 4, m);
    p.pop();
  }
}

/**
 * "Bar El Puente": the bar the runner flees from without paying, just before s = 0 on the side the
 * data puts it (the kerb side of the runner's carriageway: the left, since it runs against the
 * traffic), with its terrace and the abandoned table.
 */
function barElPuente(ctx: CityCtx, bag: Bag, fac: Acc, top: Acc, tsIn: TS): void {
  // at the bar's site from the data (just behind the start, on land). Laterals below are measured
  // outwards from the route on the bar's side; `ts` is wrapped so they land on that side.
  const site = ctx.track.marks.barSite;
  const L = ctx.track.lapLength;
  const sc = ((site.sLap % L) + L) % L;
  const s0 = sc - 7;
  const s1 = Math.min(L - 0.5, sc + 7);
  const lay = ctx.track.layoutAt(sc);
  const sd = site.lateral < 0 ? -1 : 1;
  const out = (l: number): number => sd * l;
  let edge = out(sd > 0 ? lay.right : lay.left);
  for (const w of lay.sidewalks) edge = Math.max(edge, out(sd > 0 ? w.to : w.from));
  for (const c of lay.carriageways) edge = Math.max(edge, out(sd > 0 ? c.to : c.from));
  const tsBar = { p: (s: number, l: number, y: number) => tsIn.p(s, sd * l, y), f: (s: number) => tsIn.f(s) };
  const ts = tsBar;
  const t0 = edge + 0.4;
  const b0 = Math.max(edge + 5, Math.abs(site.lateral) - 3.5);
  const t1 = b0 - 0.6;
  const b1 = b0 + 7;
  const p = bag.props;
  const m = propMaterial(true);
  // paved patio from the pavement to the bar
  const patio = bag.acc(propMaterial(false));
  const pc = new THREE.Color(0xcfc6b6);
  for (let s = s0 - 2; s < s1 + 2; s += 2) {
    const A = ts.p(s, edge, 0.135);
    const B = ts.p(s, b1, 0.135);
    const C = ts.p(s + 2, b1, 0.135);
    const D = ts.p(s + 2, edge, 0.135);
    // (mirrored on the left: keep the winding facing up)
    if (sd > 0) patio.quad(A, B, C, D, [0, 0], [1, 0], [1, 1], [0, 1], pc, pc, pc, pc, new THREE.Vector3(0, 1, 0));
    else patio.quad(A, D, C, B, [0, 0], [0, 1], [1, 1], [1, 0], pc, pc, pc, pc, new THREE.Vector3(0, 1, 0));
  }
  // the terrace sits on a stone platform whose retaining walls go down to the real ground on the
  // three sides away from the pavement (the ground drops there: no floating slab)
  {
    const wall = new THREE.Color(0xc2b59c);
    const face = (sa: number, la: number, sb: number, lb: number): void => {
      const a = ts.p(sa, la, 0.135);
      const b = ts.p(sb, lb, 0.135);
      const ga = Math.min(ctx.terrainAt(a.x, a.z), a.y - 0.3) - 0.6;
      const gb = Math.min(ctx.terrainAt(b.x, b.z), b.y - 0.3) - 0.6;
      const A0 = new THREE.Vector3(a.x, ga, a.z);
      const B0 = new THREE.Vector3(b.x, gb, b.z);
      patio.quad(A0, B0, b, a, [0, 0], [1, 0], [1, 1], [0, 1], wall);
      patio.quad(B0, A0, a, b, [0, 0], [1, 0], [1, 1], [0, 1], wall);
    };
    const back = b1 + 0.06; // just proud of the bar's back wall (no coplanar faces)
    for (let s = s0 - 2; s < s1 + 2; s += 2) face(s, back, s + 2, back);
    for (let l = edge; l < back; l += 1) {
      face(s0 - 2, Math.min(l + 1, back), s0 - 2, l);
      face(s1 + 2, l, s1 + 2, Math.min(l + 1, back));
    }
  }
  // the bar: a one-storey white pavilion with a glazed front, green awning and its sign
  const ring: P2[] = [];
  for (const [s, l] of [[s0, b0], [s0, b1], [s1, b1], [s1, b0]] as const) {
    const q = ts.p(s, l, 0);
    ring.push({ x: q.x, z: q.z });
  }
  const r = signedArea(ring) > 0 ? ring.reverse() : ring;
  const y0 = ts.p((s0 + s1) / 2, b0, 0).y + 0.13;
  extrude(fac, top, r, y0 - 2, y0 + 3.8, FT.glassShop, new THREE.Color(0xffffff));
  const f = ts.f((s0 + s1) / 2);
  const face = ts.p((s0 + s1) / 2, b0, 0);
  const ry = Math.atan2(-sd * f.nx, -sd * f.nz); // local +Z looks back at the road
  p.push(xf(face.x, y0, face.z, 1, 1, 1, 0, ry, 0));
  const w = s1 - s0;
  p.box(0, 3.55, 0.3, w + 0.4, 0.5, 0.6, 0xf4f1ea, m);
  // the front: a door, two windows, a tiled plinth
  p.box(-w / 4, 1.1, 0.04, 1.2, 2.2, 0.06, 0x6b4a2e, m);
  for (const x of [w / 8, w * 0.36]) {
    p.box(x, 1.7, 0.04, 2.2, 1.4, 0.06, PAL.glass, m);
    p.box(x, 1.0, 0.07, 2.4, 0.08, 0.1, PAL.white, m);
  }
  p.box(0, 0.3, 0.05, w, 0.6, 0.08, 0x3e7bd6, m);
  // the side walls (seen by the intro camera): tiled plinth and two windows each, on a stone base
  const dpt = b1 - b0;
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 + 0.03);
    p.box(x, 0.3, -dpt / 2, 0.08, 0.6, dpt, 0x3e7bd6, m);
    for (const zc of [-dpt * 0.28, -dpt * 0.72]) {
      p.box(x, 1.7, zc, 0.06, 1.4, 1.8, PAL.glass, m);
      p.box(x, 1.0, zc, 0.1, 0.08, 2.0, PAL.white, m);
    }
  }
  const uv = signSlot("bar-el-puente", drawLabel("Bar El Puente", "#1f2328", "#ffd98a", { serif: true }));
  p.quad(new THREE.Matrix4().makeScale(6.4, 1.2, 1).setPosition(0, 4.6, 0.08), 0xffffff, signMaterial(), uv);
  p.box(0, 4.6, 0.03, 6.6, 1.35, 0.06, PAL.ink, m);
  // awning over the terrace
  for (let k = 0; k < 8; k++) {
    const x0 = -w / 2 + (k * w) / 8;
    p.add(T.box, xf(x0 + w / 16, 3.05, 1.1, w / 8, 0.04, 2.3, -0.28, 0, 0), k % 2 ? PAL.red : PAL.white, m);
  }
  p.pop();
  // terrace: tables, chairs and parasols; the last one abandoned (plate, half beer, chair pushed back)
  for (let k = 0; k < 4; k++) {
    const s = s0 + 1.8 + k * 3.4;
    const q = ts.p(s, (t0 + t1) / 2, 0.135);
    const abandoned = k === 3;
    p.cyl(q.x, q.y, q.z, 0.04, 0.72, 0x9aa0a6, 6, m);
    p.cyl(q.x, q.y + 0.72, q.z, 0.45, 0.04, 0xd9dcde, 14, m);
    for (const a of [0, Math.PI]) {
      const off = abandoned && a === 0 ? 1.0 : 0.65;
      if (abandoned && a === 0) {
        // the knocked-over chair of the runner
        const cx = q.x + Math.cos(a + ry) * 1.2;
        const cz = q.z + Math.sin(a + ry) * 1.2;
        p.push(xf(cx, q.y + 0.22, cz, 1, 1, 1, Math.PI / 2, a + ry, 0));
        p.box(0, 0, 0, 0.42, 0.04, 0.42, PAL.red, m);
        p.box(0, 0.22, -0.2, 0.42, 0.45, 0.04, PAL.red, m);
        for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]] as const) p.box(dx, -0.22, dz, 0.035, 0.44, 0.035, 0x9aa0a6, m);
        p.pop();
        continue;
      }
      const cx = q.x + Math.cos(a + ry) * off;
      const cz = q.z + Math.sin(a + ry) * off;
      p.box(cx, q.y + 0.45, cz, 0.42, 0.04, 0.42, 0x9aa0a6, m, a + ry);
      for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]] as const) p.box(cx + dx, q.y + 0.22, cz + dz, 0.035, 0.44, 0.035, 0x9aa0a6, m);
    }
    // parasol
    p.cyl(q.x, q.y + 0.76, q.z, 0.03, 1.7, 0xdddddd, 6, m);
    p.cone(q.x, q.y + 2.3, q.z, 1.5, 0.5, k % 2 ? 0xc8102e : 0xefeadf, 8, m);
    if (abandoned) {
      p.cyl(q.x + 0.12, q.y + 0.76, q.z, 0.14, 0.02, 0xffffff, 12, m);
      p.cyl(q.x + 0.12, q.y + 0.78, q.z, 0.08, 0.03, 0xc47a2c, 8, m);
      p.cyl(q.x - 0.15, q.y + 0.76, q.z + 0.1, 0.04, 0.16, 0xe8b84a, 8, m);
      p.cyl(q.x - 0.15, q.y + 0.92, q.z + 0.1, 0.042, 0.03, 0xfaf6ea, 8, m);
      // the bill, left unpaid on its saucer
      p.cyl(q.x - 0.05, q.y + 0.76, q.z - 0.22, 0.09, 0.012, 0xffffff, 8, m);
      p.box(q.x - 0.05, q.y + 0.775, q.z - 0.22, 0.09, 0.006, 0.16, 0xfcf8f1, m, 0.4);
    } else {
      p.cyl(q.x - 0.1, q.y + 0.76, q.z, 0.035, 0.12, 0xe8b84a, 8, m);
      p.cyl(q.x + 0.15, q.y + 0.76, q.z + 0.1, 0.1, 0.02, 0xffffff, 10, m);
      // the other customers, on the two chairs (#47)
      bag.seats.push(...tableSeats(q.x, q.y, q.z, Math.cos(ry), Math.sin(ry), -Math.sin(ry), Math.cos(ry), 0.65, 0.6, false));
    }
  }
}

/** Width of the start sign's panel (m). */
const START_SIGN_W = 3.2;

/**
 * The blue "Puente Real" sign at the bridge head (just before the deck), on the kerb side (the
 * left: the other carriageway is on the right). Its two posts stand on the drawn pavement beyond
 * the runnable edge (footSolid: before the deck that pavement ends a few metres out, where the
 * embankment falls away to the bank); the panel runs outwards from the runnable edge, never over a
 * lane. Where the pavement has no room for both posts it moves back from the deck, else there is
 * no sign.
 */
export function startSign(ctx: CityCtx, bag: Bag, ts: TS): void {
  const deck = ctx.track.marks.bridgeDeckStart;
  for (let s = deck - 8; s >= deck - 40; s -= 2) {
    const lay = ctx.track.layoutAt(s);
    let edge = Math.min(lay.left, ctx.wideLayout(s).left);
    for (const w of lay.sidewalks) edge = Math.min(edge, w.from);
    const inner = edge - 0.3;
    const outer = -pavementOuter(ctx, s, -1) + 0.25;
    if (inner - outer < 0.8) continue;
    const posts = [inner - 0.2, Math.max(outer, inner - START_SIGN_W + 0.3)];
    const f = ts.f(s);
    const feet = posts.map((l) => ts.p(s, l, KERB));
    if (!feet.every((q) => footSolid(ctx, q.x, q.z, q.y))) continue;
    const ry = Math.atan2(-f.tx, -f.tz);
    const top = f.h + KERB + 3.9;
    const p = bag.props;
    for (const q of feet) {
      const y0 = Math.min(q.y, ctx.surfaceAt(q.x, q.z));
      p.box(q.x, (y0 + top - 0.5) / 2, q.z, 0.12, top - 0.5 - y0, 0.12, PAL.darkGrey, flatMaterial());
    }
    // the panel from the runnable edge outwards (local +x is towards the left of the route)
    const c = ts.p(s, inner - START_SIGN_W / 2, 0);
    const h = START_SIGN_W * (1.0 / 4.6);
    p.push(xf(c.x, top - 0.5, c.z, 1, 1, 1, 0, ry, 0));
    p.box(0, 0, 0, START_SIGN_W, h, 0.08, 0x1d4f9e, flatMaterial());
    const uv = signSlot("start-sign", drawLabel("Puente Real", "#1d4f9e", "#ffffff", { border: "#ffffff" }));
    p.quad(new THREE.Matrix4().makeScale(START_SIGN_W - 0.1, h * 0.85, 1).setPosition(0, 0, 0.05), 0xffffff, signMaterial(), uv);
    p.pop();
    return;
  }
}


/** Move a round object of radius r centred at (x, z) out of the runnable surface (+ margin). */
function keepClear(ctx: CityCtx, x: number, z: number, r: number, nearS?: number): [number, number] {
  const pr = ctx.track.project(x, z, nearS);
  const lay = ctx.track.layoutAt(pr.s);
  const lo = lay.left - r - 0.6;
  const hi = lay.right + r + 0.6;
  if (pr.lateral <= lo || pr.lateral >= hi) return [x, z];
  const lat = pr.lateral - lo < hi - pr.lateral ? lo : hi;
  const f = ctx.track.frameAt(pr.s);
  return [f.x + f.nx * lat, f.z + f.nz * lat];
}

/** Roundabout islands: granite kerb ring, setts apron, lawn and a flower ring, a fountain on the big ones, chevron signs. */


/**
 * Puerta de Palmas' opening: when the lap runs through the gate it is centred on the route, open
 * to the full runnable width (+0.6 m each side) and springs at ≥ 4.8 m. Pure (the clearance test
 * checks it).
 */
export function palmasGate(ctx: CityCtx, ring: P2[], g0In: number, bridge: P2[]): { c: P2; ry: number; g0: number; half: number; spring: number; onRoute: boolean; s: number } {
  let c = centroid(ring);
  const bo = obb(bridge);
  let ry = Math.atan2(bo.ux, bo.uz) + Math.PI / 2;
  let g0 = g0In;
  let half = 3.4;
  const pr = ctx.track.project(c.x, c.z);
  const onRoute = Math.abs(pr.lateral) < 6;
  if (onRoute) {
    // the widest layout over the gate's depth
    let lo = Infinity;
    let hi = -Infinity;
    for (let ds = -4; ds <= 4; ds += 1) {
      const lay = ctx.track.layoutAt(pr.s + ds);
      lo = Math.min(lo, lay.left);
      hi = Math.max(hi, lay.right);
    }
    const f = ctx.track.frameAt(pr.s);
    const mid = (lo + hi) / 2;
    c = { x: f.x + f.nx * mid, z: f.z + f.nz * mid };
    ry = Math.atan2(f.nx, f.nz) + Math.PI / 2;
    half = Math.max(half, (hi - lo) / 2 + 0.6);
    g0 = f.h;
  }
  return { c, ry, g0, half, spring: Math.max(4.8, half + 1.2), onRoute, s: pr.s };
}

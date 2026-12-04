/**
 * Side-street mouths along the route (issue #47, "areas that don't follow the map").
 *
 * Where a street with a carriageway meets the route outside a roundabout, its carriageway runs on
 * to the route's own: the route's raised pavement, its kerb and whatever stands on it stop at the
 * mouth, which is asphalt from the route's carriageway (a runner's pavement lane crosses it on a
 * zebra, crossings.ts) out to the pavement's outer edge, where the side street's own surface
 * begins. The mouth is the side street's width measured along the route (wider for a street that
 * meets at a slant) plus a corner allowance at each end.
 */
import type { CityStreet } from "../../city/data";
import type { CityCtx } from "./context";
import type { LaneLayout } from "./track";
import { junctionRingAt } from "./junctions";
import { widthOf } from "./network";
import { pointInFlat } from "./geo";

/** Corner allowance at each end of a mouth (m along the route): the kerb returns. */
export const MOUTH_CORNER = 1.5;
/** Streets meeting the route at less than this sine of their angle (30°) merge alongside it. */
const MIN_SIN = 0.5;
/** Streets whose carriageway meets the route's (footways, paths, plazas and shared streets meet its pavement at grade). */
export const CAR = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"]);

export interface Mouth {
  /** Along the route (s), the mouth's ends, corners included. */
  from: number;
  to: number;
  /** +1 the runner's right, −1 the left. */
  side: 1 | -1;
  name: string | null;
  osmWay: number;
  /** The junction's s. */
  s: number;
  /** A gap in the route's median where the street crosses it (side unused), not a mouth at a pavement. */
  median: boolean;
  /** A main street crossing a pedestrian stretch (side unused): its carriageway runs on right across
   *  the route's floor and the runner's lanes cross it on a zebra (crossings.ts). */
  through?: boolean;
}

/** Streets that run on across a pedestrian stretch (Avenida Entrepuentes by Puerta de Palmas):
 *  main roads, and any street with two or more lanes. Narrow old-town streets meet a pedestrian
 *  street at grade, on its paving. */
const MAIN = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"]);

const cache = new WeakMap<CityCtx, Mouth[]>();

/** A street's polyline from its vertex nearest (x, z) towards each of its ends, every 0.5 m. */
function densePts(flat: readonly number[], x: number, z: number): { x: number; z: number }[][] {
  const pts: { x: number; z: number }[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) pts.push({ x: flat[i]!, z: flat[i + 1]! });
  if (pts.length < 2) return [];
  // start from the vertex nearest the junction node, walk towards the far end that leaves it
  let k = 0;
  for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i]!.x - x, pts[i]!.z - z) < Math.hypot(pts[k]!.x - x, pts[k]!.z - z)) k = i;
  const fwd = pts.slice(k);
  const back = pts.slice(0, k + 1).reverse();
  return [fwd, back].filter((run) => run.length >= 2).map((run) => {
    const out: { x: number; z: number }[] = [];
    for (let i = 0; i + 1 < run.length; i++) {
      const a = run[i]!, b = run[i + 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
      for (let t = 0; t < n; t++) out.push({ x: a.x + ((b.x - a.x) * t) / n, z: a.z + ((b.z - a.z) * t) / n });
    }
    return out;
  });
}

/** Longest stretch of a street the lap may follow inside a pedestrian stretch for it to be drawn as a street (m). */
const ABSORBED_MAX = 30;
const absorbedCache = new WeakMap<CityCtx, Set<number>>();

/**
 * Streets the route follows for a few metres inside a pedestrian stretch (by Puerta de Palmas the
 * lap leaves Plaza de los Reyes Católicos along Avenida de Santiago Ramón y Cajal and Plaza de los
 * Reyes Católicos before taking the footway to the gate): the stretch is drawn as the footway, so
 * these carriageways are drawn as the streets they are (network.ts) and the runner's lanes cross
 * them on zebras. Car streets whose every route section lies in a pedestrian stretch.
 */
export function absorbedStreets(ctx: CityCtx): Set<number> {
  const hit = absorbedCache.get(ctx);
  if (hit) return hit;
  const tr = ctx.track;
  const out = new Set<number>();
  const ways = new Map<number, boolean>();
  const len = new Map<number, number>();
  for (const sec of ctx.city.sections) {
    if (sec.pedestrian || sec.roundabout || sec.bridge !== null) continue;
    // (a pedestrian stretch drawn as a footway or plaza: not a shared street built from the street itself)
    const ped = tr.stretches[tr.stretchIndexAt((sec.fromS + sec.toS) / 2)]!.section.pedestrian;
    for (const w of sec.osmWays) {
      ways.set(w, (ways.get(w) ?? true) && ped);
      len.set(w, (len.get(w) ?? 0) + sec.toS - sec.fromS);
    }
  }
  // (a few metres: a street the lap follows for longer is the stretch's own floor)
  for (const st of ctx.city.streets) if (st.onRoute && CAR.has(st.highway) && ways.get(st.osmWay) === true && (len.get(st.osmWay) ?? 0) <= ABSORBED_MAX) out.add(st.osmWay);
  absorbedCache.set(ctx, out);
  return out;
}

/** Every side-street mouth of the lap, from the data's junction list. */
export function mouthsOf(ctx: CityCtx): Mouth[] {
  const hit = cache.get(ctx);
  if (hit) return hit;
  const tr = ctx.track;
  const streets = new Map<number, CityStreet>();
  for (const st of ctx.city.streets) streets.set(st.osmWay, st);
  const out: Mouth[] = [];
  for (const j of ctx.city.junctions) {
    if (!CAR.has(j.highway)) continue;
    // the street the route itself turns into or comes from is no side street
    if (j.name !== null && [j.s - 30, j.s + 30].some((q) => tr.sectionAt(((q % tr.lapLength) + tr.lapLength) % tr.lapLength).name === j.name)) continue;
    // roundabouts draw their own arms
    if (junctionRingAt(ctx, j.x, j.z, 4)) continue;
    // (nothing meets a deck from the side)
    if (ctx.city.meta.bridges.some((b) => j.s > b.fromS - 3 && j.s < b.toS + 3)) continue;
    const lay = tr.layoutAt(j.s);
    const st = streets.get(j.osmWay);
    const w = st ? widthOf(st).road : Math.max(5.5, (j.lanes ?? (j.oneway ? 1 : 2)) * 3.2);
    if (lay.carriageways.length === 0 && tr.stretches[tr.stretchIndexAt(j.s)]!.section.pedestrian) {
      // a pedestrian stretch: a side street meets its floor, but a main road runs on across it
      if (!MAIN.has(j.highway) && (j.lanes ?? 0) < 2) continue;
      if (ctx.city.squares.some((q) => pointInFlat(j.x, j.z, q.ring))) continue; // (a plaza's own paving)
      const sinT = Math.max(MIN_SIN, Math.abs(Math.sin((j.relAngle * Math.PI) / 180)));
      const halfT = w / 2 / sinT + MOUTH_CORNER;
      const twin = out.find((m) => m.through === true && m.from < j.s + halfT && m.to > j.s - halfT);
      if (twin) {
        twin.from = Math.min(twin.from, j.s - halfT);
        twin.to = Math.max(twin.to, j.s + halfT);
      } else out.push({ from: j.s - halfT, to: j.s + halfT, side: 1, name: j.name, osmWay: j.osmWay, s: j.s, median: false, through: true });
      continue;
    }
    if (lay.carriageways.length === 0) continue; // a shared street: the street meets its floor
    // (a slip road merging at a shallow angle runs alongside the route first: not a mouth across its pavement)
    const sin = Math.abs(Math.sin((j.relAngle * Math.PI) / 180));
    if (sin < MIN_SIN) continue;
    const half = w / 2 / sin + MOUTH_CORNER;
    const sides: (1 | -1)[] = j.side === "both" ? [1, -1] : [j.side === "right" ? 1 : -1];
    for (const side of sides) {
      // centred where the street's axis crosses the middle of the pavement (a slanted street meets
      // the kerb off its junction node)
      let sc = j.s;
      if (st) {
        const mid = side * ((Math.abs(mouthKeep(lay, side, true)) + Math.abs(ctx.routeSpan(j.s)[side > 0 ? "hi" : "lo"])) / 2);
        search: for (const run of densePts(st.pts, j.x, j.z)) {
          let prev: { s: number; l: number } | null = null;
          for (const q of run) {
            const pr = tr.project(q.x, q.z, j.s);
            if (Math.abs(pr.s - j.s) > 40) break;
            const cur = { s: pr.s, l: pr.lateral };
            if (prev && (prev.l - mid) * (cur.l - mid) <= 0 && prev.l !== cur.l) {
              sc = prev.s + ((cur.s - prev.s) * (mid - prev.l)) / (cur.l - prev.l);
              break search;
            }
            prev = cur;
          }
        }
      }
      // (a street that ends at a plaza's paving meets the route across that paving, not as a carriageway)
      {
        const sp0 = ctx.routeSpan(sc);
        const fr = tr.frameAt(((sc % tr.lapLength) + tr.lapLength) % tr.lapLength);
        const lo = (side > 0 ? sp0.hi : sp0.lo) + side * 2;
        const ox = fr.x + fr.nx * lo, oz = fr.z + fr.nz * lo;
        if (ctx.city.squares.some((q) => pointInFlat(ox, oz, q.ring))) continue;
      }
      // (a mouth reaching into a roundabout's domain is one of its arms: the junction draws it)
      const sp = ctx.routeSpan(sc);
      const lm = side > 0 ? sp.hi : sp.lo;
      if ([sc - half, sc, sc + half].some((q) => {
        const fr = tr.frameAt(((q % tr.lapLength) + tr.lapLength) % tr.lapLength);
        return junctionRingAt(ctx, fr.x + fr.nx * lm, fr.z + fr.nz * lm, 2) !== null;
      })) continue;
      out.push({ from: sc - half, to: sc + half, side, name: j.name, osmWay: j.osmWay, s: sc, median: false });
    }
    // a street (or a link between the two carriageways) crossing the route's median: a gap in it
    if (st && lay.median.length) {
      let gs: number | null = null;
      for (const run of densePts(st.pts, j.x, j.z)) {
        for (const q of run) {
          const pr = tr.project(q.x, q.z, j.s);
          if (Math.abs(pr.s - j.s) > 25) break;
          if (tr.layoutAt(pr.s).median.some((md) => pr.lateral > md.from && pr.lateral < md.to)) {
            gs = pr.s;
            break;
          }
        }
        if (gs !== null) break;
      }
      if (gs !== null) {
        const fr = tr.frameAt(((gs % tr.lapLength) + tr.lapLength) % tr.lapLength);
        // (a median that carries one of the runner's lanes stays whole: lanes never break)
        const lg = tr.layoutAt(((gs % tr.lapLength) + tr.lapLength) % tr.lapLength);
        const laneOnMedian = lg.median.some((md) => lg.offsets.some((o) => o > md.from - 0.5 && o < md.to + 0.5));
        if (!laneOnMedian && !junctionRingAt(ctx, fr.x, fr.z, 14)) out.push({ from: gs - half, to: gs + half, side: 1, name: j.name, osmWay: j.osmWay, s: gs, median: true });
      }
    }
  }
  // the absorbed streets (absorbedStreets) run across the pedestrian floor where they meet it
  for (const st of ctx.city.streets) {
    if (!absorbedStreets(ctx).has(st.osmWay)) continue;
    const w = widthOf(st).road;
    const runs: number[][] = [];
    let prevIn = false;
    for (const run of densePts(st.pts, st.pts[0]!, st.pts[1]!)) {
      for (const q of run) {
        const pr = tr.project(q.x, q.z);
        const sp = ctx.routeSpan(pr.s);
        const inside = Math.abs(pr.lateral) < 40 && pr.lateral > sp.lo - w / 2 && pr.lateral < sp.hi + w / 2 && tr.layoutAt(pr.s).carriageways.length === 0 && !junctionRingAt(ctx, q.x, q.z);
        if (inside) {
          if (!prevIn) runs.push([]);
          runs[runs.length - 1]!.push(pr.s);
        }
        prevIn = inside;
      }
    }
    for (const r of runs) {
      const from = Math.min(...r) - MOUTH_CORNER, to = Math.max(...r) + MOUTH_CORNER;
      const twin = out.find((m) => m.through === true && m.from < to && m.to > from);
      if (twin) {
        twin.from = Math.min(twin.from, from);
        twin.to = Math.max(twin.to, to);
      } else out.push({ from, to, side: 1, name: st.name, osmWay: st.osmWay, s: (from + to) / 2, median: false, through: true });
    }
  }
  cache.set(ctx, out);
  return out;
}

/** The mouth on a side at s, or null. */
export function mouthAt(ctx: CityCtx, s: number, side: 1 | -1): Mouth | null {
  const L = ctx.track.lapLength;
  for (const m of mouthsOf(ctx)) {
    if (m.median || m.through === true || m.side !== side) continue;
    const d = (((s - m.from) % L) + L) % L;
    if (d < m.to - m.from) return m;
  }
  return null;
}

/**
 * The lateral up to which the route's own surfaces stay in a mouth on a side: the outer edge of
 * its carriageways there. The side street's carriageway runs on across a runnable pavement lane
 * (the lane crosses it on a zebra, crossings.ts); with `lanes`, the outer edge of such a lane
 * instead (where the pavement itself lies, for placing the mouth).
 */
export function mouthKeep(lay: LaneLayout, side: 1 | -1, lanes = false): number {
  let k = side > 0 ? -Infinity : Infinity;
  for (const c of lay.carriageways) k = side > 0 ? Math.max(k, c.to) : Math.min(k, c.from);
  if (!lanes) return k;
  for (const w of lay.sidewalks) {
    const runnable = lay.offsets.some((o, i) => lay.kinds[i] !== "road" && o > w.from - 0.1 && o < w.to + 0.1);
    if (!runnable) continue;
    if (side > 0 && w.from >= k - 0.05) k = Math.max(k, w.to);
    if (side < 0 && w.to <= k + 0.05) k = Math.min(k, w.from);
  }
  return k;
}

/** Inside a mouth: (s, lateral) on the side street's ground, beyond what the route keeps. */
export function inMouth(ctx: CityCtx, s: number, l: number): boolean {
  if (inMedianGap(ctx, s, l) || inThrough(ctx, s)) return true;
  const side: 1 | -1 = l > 0 ? 1 : -1;
  if (!mouthAt(ctx, s, side)) return false;
  const k = mouthKeep(ctx.track.layoutAt(s), side);
  return side > 0 ? l > k - 0.05 : l < k + 0.05;
}

/** Inside a gap of the route's median where a street crosses it. */
export function inMedianGap(ctx: CityCtx, s: number, l: number): boolean {
  const L = ctx.track.lapLength;
  if (!mouthsOf(ctx).some((m) => m.median && (((s - m.from) % L) + L) % L < m.to - m.from)) return false;
  return ctx.track.layoutAt(s).median.some((md) => l > md.from - 0.05 && l < md.to + 0.05);
}

/** Inside a main road crossing a pedestrian stretch (the whole floor is its carriageway there). */
export function inThrough(ctx: CityCtx, s: number): boolean {
  const L = ctx.track.lapLength;
  return mouthsOf(ctx).some((m) => m.through === true && (((s - m.from) % L) + L) % L < m.to - m.from);
}

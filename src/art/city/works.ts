/**
 * Works zones (issue #47, the owner's rule: "it gotta look real ... we can use construction
 * elements as if they were refurbishing"). Where the runner's corridor leaves the real paths — a
 * footway stretch whose lap runs a few metres along a street's carriageway (by Puerta de Palmas,
 * Avenida de Santiago Ramón y Cajal and Plaza de los Reyes Católicos: mouths.ts, absorbedStreets)
 * — the corridor is a temporary pedestrian diversion through a refurbishment site: the street's
 * asphalt under it (road.ts), temporary yellow paint between the lanes (borders.ts), plastic
 * New Jersey barriers in red and white along both sides behind the bands, cones and a yellow works
 * board at each end. Everything stands outside the lanes: props, never obstacles.
 */
import * as THREE from "three";
import type { Bag, TS } from "./bag";
import { flatMaterial, signMaterial, signSlot } from "./cmats";
import type { CityCtx } from "./context";
import { absorbedStreets } from "./mouths";
import { laneOffsetAt, laneWidthAt } from "../../game/lanes";
import { BAND_OUT } from "./borders";
import { PAL } from "../palette";

/** Temporary road markings in Spain (works): yellow. */
export const WORKS_YELLOW = new THREE.Color(0xf2c230);
/** A New Jersey block's length (m) and its gap behind the band's outer edge. */
const BLOCK = 1.2;
const GAP = 0.15;
/** The dressing reaches this far beyond each end of the zone (m): the site's entrance and exit. */
const LEAD = 3;

const cache = new WeakMap<CityCtx, [number, number][]>();

/** The works zones of the lap ([from, to] in s, merged). */
export function worksZones(ctx: CityCtx): [number, number][] {
  const hit = cache.get(ctx);
  if (hit) return hit;
  const tr = ctx.track;
  const absorbed = absorbedStreets(ctx);
  const out: [number, number][] = [];
  for (const sec of ctx.city.sections) {
    if (sec.pedestrian || sec.roundabout || !sec.osmWays.some((w) => absorbed.has(w))) continue;
    const st = tr.stretches[tr.stretchIndexAt((sec.fromS + sec.toS) / 2)]!;
    if (!st.section.pedestrian) continue;
    const last = out[out.length - 1];
    if (last && sec.fromS <= last[1] + 1) last[1] = Math.max(last[1], sec.toS);
    else out.push([sec.fromS, sec.toS]);
  }
  cache.set(ctx, out);
  return out;
}

/** Inside a works zone at s. */
export function inWorks(ctx: CityCtx, s: number): boolean {
  const L = ctx.track.lapLength;
  const w = ((s % L) + L) % L;
  return worksZones(ctx).some(([a, b]) => w >= a && w < b);
}

function boardDraw(ctx: CanvasRenderingContext2D, w: number, h: number, end = false): void {
  ctx.fillStyle = "#f2c230";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#1f2328";
  ctx.fillRect(8, 8, w - 16, 10);
  ctx.fillRect(8, h - 18, w - 16, 10);
  ctx.font = `bold ${Math.round(h * 0.42)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(end ? "FIN DE OBRAS" : "OBRAS", w / 2, h * 0.42);
  ctx.font = `bold ${Math.round(h * 0.16)}px sans-serif`;
  ctx.fillText(end ? "GRACIAS" : "PASO PEATONAL", w / 2, h * 0.74);
}

/** Barriers, cones and boards of the works zones in [s0, s1). */
export function buildWorks(ctx: CityCtx, bag: Bag, ts: TS, s0: number, s1: number): void {
  const tr = ctx.track;
  const b = bag.props;
  const m = flatMaterial();
  const edge = (s: number, side: 1 | -1): number => {
    const k = side > 0 ? 2 : 0;
    return laneOffsetAt(tr, k, s) + (side * laneWidthAt(tr, k, s)) / 2 + side * (BAND_OUT + GAP + 0.2);
  };
  for (const [za, zb] of worksZones(ctx)) {
    const a = za - LEAD, e = zb + LEAD;
    // plastic New Jersey blocks along both sides, red and white
    for (let s = Math.ceil(a / BLOCK) * BLOCK, i = 0; s < e; s += BLOCK, i++) {
      if (s < s0 || s >= s1) continue;
      const f = ts.f(s + BLOCK / 2);
      const ry = Math.atan2(f.tx, f.tz) + Math.PI / 2;
      for (const side of [1, -1] as const) {
        const p = ts.p(s + BLOCK / 2, edge(s + BLOCK / 2, side), 0);
        const white = (i + (side > 0 ? 1 : 0)) % 2 === 1;
        b.box(p.x, p.y + 0.4, p.z, BLOCK * 0.96, 0.8, 0.4, white ? PAL.white : PAL.danger, m, ry);
        b.box(p.x, p.y + 0.06, p.z, BLOCK * 0.96, 0.12, 0.55, white ? PAL.white : PAL.danger, m, ry);
      }
    }
    // cones and a works board at each end, beside the corridor, facing the runner coming in (who
    // always comes from −s: the end board says the works end)
    for (const [s, dir] of [[a, 1], [e, -1]] as const) {
      if (s < s0 || s >= s1) continue;
      const f = ts.f(s);
      for (const side of [1, -1] as const) {
        for (let k = 0; k < 3; k++) {
          const p = ts.p(s + dir * k * 0.9, edge(s, side) + side * 0.6, 0);
          b.cone(p.x, p.y + 0.02, p.z, 0.16, 0.5, 0xf0642d, 8, m);
          b.cyl(p.x, p.y + 0.27, p.z, 0.105, 0.07, PAL.white, 8, m);
        }
      }
      const p = ts.p(s, edge(s, 1) + 1.4, 0);
      const ry = Math.atan2(-f.tx, -f.tz);
      b.push(new THREE.Matrix4().makeRotationY(ry).setPosition(p.x, p.y, p.z));
      for (const x of [-0.45, 0.45]) b.box(x, 0.6, 0, 0.06, 1.2, 0.06, PAL.darkGrey, m);
      b.box(0, 1.45, -0.03, 1.15, 0.75, 0.04, 0xa7adb3, m);
      b.quad(new THREE.Matrix4().makeScale(1.1, 0.7, 1).setPosition(0, 1.45, 0), 0xffffff, signMaterial(true), dir > 0 ? signSlot("works-board", boardDraw) : signSlot("works-board-end", (c, w, h) => boardDraw(c, w, h, true)));
      b.pop();
    }
  }
}

/** Works board into the text atlas (prewarm). */
export function prewarmWorks(): void {
  signSlot("works-board", boardDraw);
  signSlot("works-board-end", (c, w, h) => boardDraw(c, w, h, true));
}

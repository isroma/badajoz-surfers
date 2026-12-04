/**
 * Near-route facade accents in the toon style: one per building typology (balcony slabs with a
 * railing band, ground-floor awnings), the real business names as flat signs on the facades
 * (pharmacy crosses, bank and bar fascias), bar terraces where the pavement is wider than the
 * runnable lanes, and a name sign on every named building (schools, churches, the theatre…).
 * Nothing reaches over the runnable surface below the clearance.
 */
import * as THREE from "three";
import type { CityPoi } from "../../city/data";
import { PAL } from "../palette";
import { T, xf } from "../geom";
import type { Bag } from "./bag";
import { arcadeEdges, BAY, FLOOR_H, groundSteps, styleOf, wallTop, type BuildingStyle } from "./buildings";
import { drawLabel, flatMaterial, glowMaterial, shopGlassUv, signMaterial, signSlot, windowCell, windowsMaterial } from "./cmats";
import type { P2 } from "./geo";
import { CLEARANCE, plausibleName, wallFeet, type CityCtx, type PreparedBuilding } from "./context";
import { hash01 } from "./shared";
import { onAnyCarriageway } from "./roundabouts";
import { tableSeats } from "../pedestrians";

/** Awning canvas: real shop colours (green, bottle green, almagra, albero, cream stripe). */
const AWNINGS = [0x2f7a4f, 0x1f5a45, PAL.almagra, PAL.albero, 0x3e6fa8];
/** Shop-front frames: painted wood and aluminium, dark and calm so the glass reads. */
const SHOP_FRAMES = [0x2f4a3a, PAL.darkGrey, 0x5a3a2a, 0x2c3a52, 0xe9e4da];
/** Typologies with shops on the ground floor. */
const SHOPS = new Set(["render", "brick", "modern", "hotel", "casco", "retail"]);
/** Façades this far from the route's centre line (m) get their ground floor, signs and accents:
 *  the far side of a dual carriageway is in view all the time. */
const REACH = 45;
/** Widest name board on a building (m). */
const NAME_BOARD = 7;

function poiLook(cat: string): { bg: string; fg: string; kind: "pharmacy" | "bank" | "bar" | "shop" } {
  if (cat === "amenity:pharmacy") return { bg: "#2f9e5b", fg: "#ffffff", kind: "pharmacy" };
  if (cat === "amenity:bank") return { bg: "#3e7bd6", fg: "#ffffff", kind: "bank" };
  if (["amenity:bar", "amenity:cafe", "amenity:restaurant", "amenity:pub", "amenity:fast_food"].includes(cat)) return { bg: "#1f2328", fg: "#ffd98a", kind: "bar" };
  return { bg: "#fcf8f1", fg: "#1f2328", kind: "shop" };
}

/** A text quad (from the text atlas) in a pushed frame: centred at (x, y, z), facing +Z. */
export function textQuad(bag: Bag, key: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, x: number, y: number, z: number, w: number, lit = false): void {
  const uv = signSlot(key, draw);
  bag.props.quad(new THREE.Matrix4().makeScale(w, w * (96 / 512), 1).setPosition(x, y, z), 0xffffff, signMaterial(lit), uv);
}

export function buildRelief(ctx: CityCtx, bag: Bag, chunk: number, s0: number, s1: number, part: 0 | 1 | null = null, blocked: (x: number, z: number) => boolean = () => false, tree: (x: number, z: number) => boolean = () => false): void {
  const over = (x: number, z: number, nearS: number): boolean => overRunnable(ctx, x, z, nearS);
  const p = bag.props;
  const m = flatMaterial();
  const facing = (pb: PreparedBuilding, a: { x: number; z: number }, d: { x: number; z: number }, minCos = 0.35): number => {
    const len = Math.hypot(d.x - a.x, d.z - a.z);
    return toRoute(ctx, (a.x + d.x) / 2, (a.z + d.z) / 2, -(d.z - a.z) / len, (d.x - a.x) / len, pb.src.s, minCos);
  };
  for (const pb of ctx.buildings) {
    if (pb.chunk !== chunk || pb.src.dist > REACH || pb.upperRing) continue;
    if (part !== null && pb.index % 2 !== part) continue;
    const st = styleOf(pb);
    const ring = pb.ring;
    // the foot of wall i at fraction t along it, exactly as the wall is drawn (buildings.ts)
    const feet = wallFeet(ctx, ring);
    const footAt = (i: number, t: number): number => feet[i]! + (feet[(i + 1) % ring.length]! - feet[i]!) * t;
    // the edge that best faces the route (for the name sign)
    let bestEdge = -1;
    let bestScore = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const d = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(d.x - a.x, d.z - a.z);
      if (len < 1.8 || ctx.isParty(pb.index, a.x, a.z, d.x, d.z)) continue;
      const toRoad = facing(pb, a, d);
      if (toRoad < 0 || toRoad > REACH) continue;
      // the name sign prefers a wall in the street line, square to the route (within ~25°), over a
      // wall at an angle to it (a building set at an angle keeps its name)
      const score = (len / (1 + toRoad * 0.1)) * (facing(pb, a, d, 0.9) >= 0 ? 1 : 0.3);
      if (len >= 2.5 && score > bestScore) {
        bestScore = score;
        bestEdge = i;
      }
      const ux = (d.x - a.x) / len;
      const uz = (d.z - a.z) / len;
      const nx = -uz;
      const nz = ux;
      const mx = (a.x + d.x) / 2;
      const mz = (a.z + d.z) / 2;
      const g = footAt(i, 0.5);
      const ry = Math.atan2(nx, nz);
      // (Plaza Alta's faces onto the square carry the arcade, drawn with the building: arcadeEdges)
      const arcaded = arcadeEdges(ctx, pb).has(i);
      const steps = groundSteps(pb, st, len, footAt(i, 0), footAt(i, 1), pb.top);
      // the ground floor of every façade facing the route: shop fronts on the blocks along the wider
      // streets, doors and barred windows everywhere else (narrow old-town streets, sheds, schools,
      // churches), so no wall beside the route reads as one blank plane, by day or at night
      const band = st.Gf - g;
      if (!arcaded && pb.typ !== "stone" && pb.top - g > 2.8) {
        const bays = Math.max(1, Math.round(len / 3.2));
        const bw = len / bays;
        const acc = bag.acc(m);
        // the glass comes from the window sheet: dark with a reflection by day, lit warm at night
        const glassAcc = bag.acc(windowsMaterial());
        const [gu0, gv0, gu1, gv1] = shopGlassUv();
        const white = new THREE.Color(1, 1, 1);
        const nn = new THREE.Vector3(nx, 0, nz);
        const shopTop = Math.min(band - 0.25, 3.3);
        const shop = SHOPS.has(pb.typ) && toRoad >= 9 && len > 3 && shopTop > 2.4;
        const frame = new THREE.Color(SHOP_FRAMES[Math.floor(hash01(pb.index, 21) * SHOP_FRAMES.length)] ?? PAL.darkGrey);
        const door = new THREE.Color(shop ? 0x4a3a30 : 0x5a3f2c);
        const win = new THREE.Color(0x46505a);
        const sill = new THREE.Color(PAL.white);
        // door and window surrounds: albero in the old town, stone elsewhere; granite steps; iron bars
        const surround = new THREE.Color(pb.typ === "casco" || pb.typ === "plazaAlta" ? PAL.albero : 0xe3d6bc);
        const step = new THREE.Color(PAL.granite);
        const bars = new THREE.Color(PAL.darkGrey);
        for (let k = 0; k < bays; k++) {
          const along = (k + 0.5) * bw;
          // each bay stands on the wall's own foot there
          const gk = footAt(i, along / len);
          // the ground floor's top over this bay, as the wall draws it (stepping on a sloping street)
          const band = (steps.find((q) => along / len < q.t1) ?? steps[steps.length - 1]!).top - gk;
          const shopTop = Math.min(band - 0.25, 3.3);
          const V = (du: number, y: number, off: number): THREE.Vector3 => new THREE.Vector3(a.x + ux * (along + du) + nx * off, gk + y, a.z + uz * (along + du) + nz * off);
          const q = (u0: number, u1: number, y0: number, y1: number, off: number, c: THREE.Color): void => acc.quad(V(u0, y0, off), V(u1, y0, off), V(u1, y1, off), V(u0, y1, off), [0, 0], [0, 0], [0, 0], [0, 0], c, c, c, c, nn);
          const glass = (u0: number, u1: number, y0: number, y1: number, off: number): void => glassAcc.quad(V(u0, y0, off), V(u1, y0, off), V(u1, y1, off), V(u0, y1, off), [gu0, gv0], [gu1, gv0], [gu1, gv1], [gu0, gv1], white, white, white, white, nn);
          if (shop) {
            // a framed shop window with dark glass and a reflection, a door here and there
            const hw = bw / 2 - 0.25;
            q(-hw, hw, 0.25, shopTop, 0.03, frame);
            if (hash01(pb.index * 29 + k, 13) < 0.3) q(-0.5, 0.5, 0.0, shopTop - 0.55, 0.05, door);
            else glass(-hw + 0.12, hw - 0.12, 0.45, shopTop - 0.55, 0.05);
          } else if (hash01(pb.index * 17 + k, 5) < 0.4) {
            // a door in a painted surround (albero in the old town) on a stone step
            q(-0.55, 0.55, 0.02, 2.4, 0.03, door);
            q(-0.78, -0.55, 0, 2.62, 0.035, surround);
            q(0.55, 0.78, 0, 2.62, 0.035, surround);
            q(-0.55, 0.55, 2.4, 2.62, 0.035, surround);
            acc.quad(V(-0.8, 0.12, 0.25), V(0.8, 0.12, 0.25), V(0.8, 0.12, 0), V(-0.8, 0.12, 0), [0, 0], [0, 0], [0, 0], [0, 0], step, step, step, step);
            q(-0.8, 0.8, 0, 0.12, 0.25, step);
          } else {
            // a barred window in its surround; one in three lit at night (the window sheet's warm cell)
            if (hash01(pb.index * 37 + k, 9) < 0.33) glass(-0.6, 0.6, 1.1, 2.3, 0.03);
            else q(-0.6, 0.6, 1.1, 2.3, 0.03, win);
            q(-0.7, 0.7, 1.0, 1.1, 0.04, sill);
            q(-0.8, -0.6, 1.0, 2.5, 0.035, surround);
            q(0.6, 0.8, 1.0, 2.5, 0.035, surround);
            q(-0.6, 0.6, 2.3, 2.5, 0.035, surround);
            // the reja: bars a hand in front of the glass
            for (let b = -0.45; b < 0.5; b += 0.225) q(b - 0.02, b + 0.02, 1.1, 2.3, 0.1, bars);
            q(-0.62, 0.62, 2.22, 2.28, 0.1, bars);
            q(-0.62, 0.62, 1.12, 1.18, 0.1, bars);
          }
          // a ground floor much taller than a storey (the low end of a street on a slope): a row of
          // mezzanine windows above, so the band is not one blank strip
          if (band > 5.2) {
            q(-0.55, 0.55, band - 2.0, band - 0.8, 0.03, win);
            q(-0.65, 0.65, band - 2.1, band - 2.0, 0.04, sill);
          }
        }
      }
      // depth on the windows of the facades close to the route, on the window sheet's own openings
      if (windowDetail && toRoad <= WINDOW_REACH && WINDOW_DEPTH.has(pb.typ)) windowDepth(bag, pb, st, ring, i, footAt(i, 0), footAt(i, 1), over);
      // balconies: one slab and a dark railing band per floor along the facade
      if (st.accentKind === "balconies" && st.floors > 0) {
        const parapet = st.wall.clone().lerp(new THREE.Color(PAL.whitewash), 0.5);
        // (per ground-floor step, so the slabs follow the window rows of each house on a slope)
        for (const sp of steps) {
          const sl = len * (sp.t1 - sp.t0);
          if (sl < 2) continue;
          const tm = (sp.t0 + sp.t1) / 2 - 0.5;
          for (let fl = 0; fl < Math.min(sp.floors, 8); fl++) {
            const y = sp.top + fl * ((pb.top - sp.top) / Math.max(1, sp.floors));
            if (y - g < CLEARANCE + 0.5 && [-0.5, -0.25, 0, 0.25, 0.5].some((t) => over(mx + ux * len * (tm + t * (sp.t1 - sp.t0)) + nx * 1.6, mz + uz * len * (tm + t * (sp.t1 - sp.t0)) + nz * 1.6, pb.src.s))) continue;
            p.push(new THREE.Matrix4().makeRotationY(ry).setPosition(mx + ux * len * tm, y, mz + uz * len * tm));
            p.box(0, 0.06, 0.45, sl - 1.2, 0.14, 0.9, 0xfcf8f1, m);
            // a solid parapet in the wall's own plaster with a thin iron rail on it (#47: the old
            // dark railing band made whole facades read as black stripes)
            p.box(0, 0.5, 0.86, sl - 1.2, 0.74, 0.08, parapet, m);
            p.box(0, 0.92, 0.86, sl - 1.2, 0.05, 0.1, PAL.darkGrey, m);
            p.pop();
          }
        }
      }
      // awnings over the ground floor (shops)
      if ((st.accentKind === "awnings" || pb.typ === "brick") && st.floors > 0 && !over(mx + nx * 1.5, mz + nz * 1.5, pb.src.s)) {
        const bays = Math.max(1, Math.round(len / 3.2));
        const bw = len / bays;
        const col = AWNINGS[Math.floor(hash01(pb.index, 3) * AWNINGS.length)]!;
        for (let k = 0; k < bays; k++) {
          if (hash01(pb.index * 31 + k, 17) > 0.45) continue;
          const t = (k + 0.5) * bw - len / 2;
          // every bay's awning (1.3 m deep) must clear the runnable surface, every street and every
          // tree (the terraces' trunk rule), not just the middle one
          if ([-0.5, 0, 0.5].some((e) => {
            const x = mx + ux * (t + e * bw) + nx * 1.3;
            const z = mz + uz * (t + e * bw) + nz * 1.3;
            return over(x, z, pb.src.s) || onAnyCarriageway(ctx, x, z, 0.3) || tree(x, z);
          })) continue;
          p.push(new THREE.Matrix4().makeRotationY(ry).setPosition(mx + ux * t, footAt(i, 0.5 + t / len), mz + uz * t));
          p.add(T.box, xf(0, 2.85, 0.6, bw - 0.4, 0.06, 1.3, 0.35, 0, 0), col, m);
          p.pop();
        }
      }
    }
    // the theatre's portico goes on the long façade closest to the route (on the Paseo San Francisco
    // garden): the side façades are hidden behind other blocks from every point of the run
    if (pb.typ === "theatre") {
      let best = Infinity;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const d = ring[(i + 1) % ring.length]!;
        if (Math.hypot(d.x - a.x, d.z - a.z) < 16) continue;
        const toRoad = facing(pb, a, d);
        if (toRoad > 0 && toRoad < best) {
          best = toRoad;
          bestEdge = i;
        }
      }
    }
    // the building's name on a flat sign (schools, churches, the theatre, hotels, offices…)
    if (pb.name && bestEdge >= 0) {
      const a = ring[bestEdge]!;
      const d = ring[(bestEdge + 1) % ring.length]!;
      const len = Math.hypot(d.x - a.x, d.z - a.z);
      const nx = -(d.z - a.z) / len;
      const nz = (d.x - a.x) / len;
      const mx = (a.x + d.x) / 2 + nx * 0.08;
      const mz = (a.z + d.z) / 2 + nz * 0.08;
      const g = footAt(bestEdge, 0.5);
      // high on the facade, clear of the shop signs at ~3.25 m
      const y0 = Math.max(Math.min(pb.top - 0.8, g + 4.6), Math.min(pb.top - 0.8, g + (st.floors > 0 ? st.Gf - g - 0.2 : 3.2)));
      // a school's name goes high under the roof line, above the street trees
      const y = pb.typ === "school" ? Math.max(y0, pb.top - 1.8) : y0;
      // a board of a real size (at most 7 × 1.3 m): a long name goes on two lines (drawLabel)
      const w = Math.min(len - 0.6, NAME_BOARD, Math.max(3, pb.name.length * (pb.typ === "school" ? 0.45 : 0.32)));
      const look = nameLook(pb, pb.name);
      p.push(new THREE.Matrix4().makeRotationY(Math.atan2(nx, nz)).setPosition(mx, 0, mz));
      if (pb.typ !== "theatre") textQuad(bag, `bname-${pb.typ}-${pb.name}`, look, 0, y, 0.02, w); // the theatre names itself on the frieze
      if (pb.typ === "school" && !over(mx + nx * 3, mz + nz * 3, pb.src.s) && ![-0.45, 0, 0.45].some((t) => onAnyCarriageway(ctx, mx + nx * 3 + (d.x - a.x) * t, mz + nz * 3 + (d.z - a.z) * t, 0.3))) {
        // the school yard wall with railings in front
        // (a low wall, then a railing of bars between a top and a bottom rail, posts every 2.5 m)
        p.box(0, g + 0.5, 3, len, 1.0, 0.3, PAL.buildings[2], m);
        p.box(0, g + 1.06, 3, len, 0.06, 0.06, PAL.darkGrey, m);
        p.box(0, g + 1.97, 3, len, 0.06, 0.06, PAL.darkGrey, m);
        for (let x = -len / 2 + 0.2; x < len / 2 - 0.1; x += 2.5) p.box(x, g + 1.5, 3, 0.07, 1.0, 0.07, PAL.darkGrey, m);
        for (let x = -len / 2 + 0.2; x < len / 2 - 0.1; x += 0.22) p.quad(new THREE.Matrix4().makeScale(0.035, 0.88, 1).setPosition(x, g + 1.5, 3.03), PAL.darkGrey, m);
      }
      if (pb.typ === "hospital") p.box(len / 2 - 1.2, y + 1.6, 0.08, 1.2, 0.35, 0.05, 0x2f9e5b, m);
      if (pb.typ === "theatre") {
        // classical portico (as deep as the pavement allows): columns, frieze with the name, pediment
        let dp = 2.8;
        while (dp > 0.6 && over(mx + nx * (dp + 0.3), mz + nz * (dp + 0.3), pb.src.s)) dp -= 0.4;
        const pw = Math.min(len - 1, 14);
        const H = Math.min(9, Math.max(6, pb.top - g - 2));
        // slide the portico along the façade to the part not hidden by the templete in front
        const tem = ctx.landmark("templete-san-francisco");
        let shift = 0;
        if (tem?.x !== undefined && tem.z !== undefined) {
          const ux = (d.x - a.x) / len;
          const uz = (d.z - a.z) / len;
          const tAlong = (tem.x - (a.x + d.x) / 2) * ux + (tem.z - (a.z + d.z) / 2) * uz;
          const room = Math.max(0, len / 2 - pw / 2 - 0.5);
          shift = tAlong > 0 ? -room : room;
        }
        p.push(xf(shift, 0, 0));
        const cr = Math.min(0.38, dp / 3);
        p.box(0, g + 0.15, dp / 2, pw + 0.6, 0.3, dp, PAL.stone, m);
        const n = 6;
        for (let k = 0; k < n; k++) p.cyl(-pw / 2 + 0.6 + (k * (pw - 1.2)) / (n - 1), g + 0.3, dp - cr - 0.1, cr, H - 0.3, 0xfcf8f1, 8, m);
        p.box(0, g + H + 0.6, dp / 2, pw + 0.6, 1.2, dp + 0.1, 0xfcf8f1, m);
        p.hexa([[-pw / 2 - 0.3, g + H + 1.2, dp + 0.05], [pw / 2 + 0.3, g + H + 1.2, dp + 0.05], [pw / 2 + 0.3, g + H + 1.2, 0], [-pw / 2 - 0.3, g + H + 1.2, 0], [-0.2, g + H + 3.6, dp + 0.05], [0.2, g + H + 3.6, dp + 0.05], [0.2, g + H + 3.6, 0], [-0.2, g + H + 3.6, 0]], PAL.stone, m);
        textQuad(bag, `frieze-${pb.name}`, drawLabel(pb.name.toUpperCase(), "#fcf8f1", "#1f2328", { serif: true }), 0, g + H + 0.6, dp + 0.07, Math.min(pw, 12));
        p.pop();
      }
      p.pop();
    }
  }

  if (part === 0) return; // the businesses go with the second half
  // the real businesses on the nearest facade facing the route; a sign never overlaps another one
  // already on the same façade (two businesses mapped at one door, or the same one mapped twice)
  const placed: { x: number; z: number; ry: number; w: number }[] = [];
  for (const poi of ctx.city.pois) {
    if (poi.s < s0 || poi.s >= s1 || poi.dist > REACH || !plausibleName(poi.name)) continue;
    const at = poiFacade(ctx, poi);
    // (a building that shows its own name, a church or a school, is not named again by its POI)
    if (!at || at.pb.name === poi.name) continue;
    const w = signWidth(poi);
    if (placed.some((q) => Math.abs(Math.sin(q.ry - at.ry)) < 0.2 && Math.cos(q.ry - at.ry) > 0 && Math.hypot(q.x - at.x, q.z - at.z) < (q.w + w) / 2 + 0.3)) continue;
    if (poiSign(ctx, bag, poi, at, blocked, tree)) placed.push({ x: at.x, z: at.z, ry: at.ry, w });
  }
}

/** Facades this close to the route's centre line (m) get sills, lintels and real balconies. */
const WINDOW_REACH = 26;
let windowDetail = true;
/** Quality: the windows' sills, lintels and balconies are left out at the lowest level (index.ts). */
export function setWindowDetail(on: boolean): void {
  windowDetail = on;
}
/** Typologies whose windows get that depth (glass blocks, sheds and stone have none). */
const WINDOW_DEPTH = new Set(["casco", "plazaAlta", "render", "brick", "hotel", "public", "school"]);

/**
 * Depth on a facade's windows (#47), placed on the window sheet's own openings (windowCell, the
 * mapping of buildings.ts walls()): every window gets a sill and a lintel that stand out of the
 * wall and catch the sun, the old town's a stone-coloured surround; every balcony door gets a real
 * balcony, a slab on the floor line and a forged railing of bars. Only floors that clear the
 * runnable surface, up to the fifth.
 */
function windowDepth(bag: Bag, pb: PreparedBuilding, st: BuildingStyle, ring: P2[], i: number, fa: number, fd: number, over: (x: number, z: number, nearS: number) => boolean): void {
  if (!st.windows || st.floors <= 0) return;
  const a = ring[i]!;
  const d = ring[(i + 1) % ring.length]!;
  const len = Math.hypot(d.x - a.x, d.z - a.z);
  if (len < 2.5) return;
  const ux = (d.x - a.x) / len;
  const uz = (d.z - a.z) / len;
  const nx = -uz;
  const nz = ux;
  const ry = Math.atan2(nx, nz);
  const p = bag.props;
  const m = flatMaterial();
  const old = pb.typ === "casco" || pb.typ === "plazaAlta";
  const sillC = pb.typ === "brick" ? 0xe9dfcc : old ? 0xf4ecdc : 0xfaf7f0;
  const surround = old ? (st.accentKind === "albero" ? PAL.albero : 0xe8dcc0) : sillC;
  const rail = PAL.darkGrey;
  const yTo = wallTop(pb, ring);
  for (const sp of groundSteps(pb, st, len, fa, fd, yTo)) {
    if (sp.floors <= 0 || yTo <= sp.top) continue;
    const bays = Math.max(1, Math.round((len * (sp.t1 - sp.t0)) / BAY));
    const accentBand = st.accentKind === "brick" ? Math.min(yTo, sp.top + FLOOR_H * Math.min(2, sp.floors)) : sp.top;
    const vA = (accentBand - sp.top) / FLOOR_H / 4;
    const vTop = sp.floors / 4;
    // height of the sheet's v on this step (as walls() maps it)
    const yOf = (v: number): number => (v <= vA ? sp.top + v * 4 * FLOOR_H : accentBand + ((v - vA) / Math.max(1e-3, vTop - vA)) * (yTo - accentBand));
    const nF = Math.min(5, sp.floors);
    for (let k = 0; k < bays; k++) {
      for (let f = 0; f < nF; f++) {
        const w = windowCell(k, f);
        const t0 = sp.t0 + ((sp.t1 - sp.t0) * (k + w.x0)) / bays;
        const t1 = sp.t0 + ((sp.t1 - sp.t0) * (k + w.x1)) / bays;
        const yb = yOf((f + w.y0) / 4);
        const yt = yOf((f + w.y1) / 4);
        const ow = (t1 - t0) * len;
        if (yt - yb < 0.6 || ow < 0.4) continue;
        const along = ((t0 + t1) / 2) * len;
        const cx = a.x + ux * along;
        const cz = a.z + uz * along;
        const g = fa + (fd - fa) * ((t0 + t1) / 2);
        const out = w.kind === 1 ? 0.62 : 0.2;
        // never over the runnable surface below the clearance
        if (yb - g < CLEARANCE + 0.3 && [-0.5, 0, 0.5].some((e) => over(cx + ux * e * ow + nx * out, cz + uz * e * ow + nz * out, pb.src.s))) continue;
        p.push(new THREE.Matrix4().makeRotationY(ry).setPosition(cx, 0, cz));
        // only the faces that can be seen from the street (front, top or underside): a few
        // triangles per window
        const front = (x: number, y: number, z: number, w0: number, h0: number, col: number): void => void p.quad(xf(x, y, z, w0, h0, 1), col, m);
        const top = (x: number, y: number, z: number, w0: number, d0: number, col: number): void => void p.quad(xf(x, y, z, w0, d0, 1, -Math.PI / 2, 0, 0), col, m);
        const under = (x: number, y: number, z: number, w0: number, d0: number, col: number): void => void p.quad(xf(x, y, z, w0, d0, 1, Math.PI / 2, 0, 0), col, m);
        if (w.kind === 1) {
          // the balcony: a slab (top, edge, underside), a forged railing of bars under a top rail
          const bw = ow + 0.5;
          top(0, yb - 0.01, 0.3, bw, 0.6, 0xf4efe6);
          front(0, yb - 0.07, 0.6, bw, 0.12, 0xe9e2d6);
          under(0, yb - 0.13, 0.3, bw, 0.6, 0xd9d2c6);
          front(0, yb + 0.98, 0.585, bw, 0.06, rail);
          const nb = Math.max(3, Math.round(bw / 0.16));
          for (let b = 0; b <= nb; b++) front(-bw / 2 + (b * bw) / nb, yb + 0.48, 0.585, b === 0 || b === nb ? 0.05 : 0.028, 0.96, rail);
        } else {
          // sill (top and edge) and lintel (edge and underside): they stand out and catch the sun
          top(0, yb - 0.01, 0.09, ow + 0.26, 0.18, sillC);
          front(0, yb - 0.05, 0.18, ow + 0.26, 0.08, sillC);
          front(0, yt + 0.09, 0.1, ow + (old ? 0.36 : 0.2), 0.16, surround);
          under(0, yt + 0.01, 0.05, ow + (old ? 0.36 : 0.2), 0.1, surround);
          // the old town's painted surround: jambs flush with the wall
          if (old) for (const sx of [-1, 1]) front((sx * (ow + 0.24)) / 2, (yb + yt) / 2, 0.02, 0.12, yt - yb, surround);
        }
        p.pop();
      }
    }
  }
}

/** Where a business shows on its building: the nearest façade facing the route (its foot, facing out). */
export interface FacadeSpot {
  x: number;
  z: number;
  /** Rotation about Y that turns +Z into the façade's outward normal. */
  ry: number;
  /** Foot of the wall there, as the wall is drawn (wallFeet). */
  g: number;
  pb: PreparedBuilding;
}

/** The foot of wall i of a building's ring at fraction t along it (as buildings.ts draws it). */
function footOf(ctx: CityCtx, pb: PreparedBuilding, i: number, t: number): number {
  const r = pb.ring;
  const fa = wallFeet(ctx, [r[(i + r.length - 1) % r.length]!, r[i]!, r[(i + 1) % r.length]!, r[(i + 2) % r.length]!]);
  return fa[1]! + (fa[2]! - fa[1]!) * t;
}

export function poiFacade(ctx: CityCtx, poi: CityPoi): FacadeSpot | null {
  let best: FacadeSpot | null = null;
  let bestD = Infinity;
  for (const pb of ctx.buildingGrid.query(poi.x - 25, poi.z - 25, poi.x + 25, poi.z + 25)) {
    const r = pb.ring;
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!;
      const d = r[(i + 1) % r.length]!;
      const len = Math.hypot(d.x - a.x, d.z - a.z);
      if (len < 3) continue;
      const ux = (d.x - a.x) / len;
      const uz = (d.z - a.z) / len;
      const t = Math.max(1.6, Math.min(len - 1.6, (poi.x - a.x) * ux + (poi.z - a.z) * uz));
      const px = a.x + ux * t;
      const pz = a.z + uz * t;
      const dist = Math.hypot(poi.x - px, poi.z - pz);
      const nx = -uz;
      const nz = ux;
      const toRoad = toRoute(ctx, px, pz, nx, nz, poi.s);
      // a wall in the street line (square to the route) is preferred: a short wall stepping out
      // of it at an angle takes the sign only when it is 8 m nearer than any wall in the line
      const score = dist + (toRoute(ctx, px, pz, nx, nz, poi.s, 0.9) < 0 ? 8 : 0);
      if (toRoad < 0 || toRoad > REACH || score >= bestD) continue;
      bestD = score;
      best = { x: px + nx * 0.06, z: pz + nz * 0.06, ry: Math.atan2(nx, nz), g: footOf(ctx, pb, i, t / len), pb };
    }
  }
  return best;
}

/** Distance from a façade point to the route's centre line when the façade (normal n) faces the
 *  route, the cosine between its normal and the way to the route above minCos (0.35: ~70°); else -1. */
function toRoute(ctx: CityCtx, x: number, z: number, nx: number, nz: number, nearS: number, minCos = 0.35): number {
  const fr = ctx.track.frameAt(ctx.track.project(x, z, nearS).s);
  const dist = Math.hypot(fr.x - x, fr.z - z);
  return dist > 0.01 && ((fr.x - x) * nx + (fr.z - z) * nz) / dist > minCos ? dist : -1;
}

/** Over the runnable surface (with a 0.2 m margin, widened across stretch boundaries). */
export function overRunnable(ctx: CityCtx, x: number, z: number, nearS: number): boolean {
  const pr = ctx.track.project(x, z, nearS);
  const lay = ctx.wideLayout(pr.s);
  return pr.lateral > lay.left - 0.2 && pr.lateral < lay.right + 0.2;
}

/** Width of a business's sign on its façade (m). */
const signWidth = (poi: CityPoi): number => Math.min(4.2, 1.4 + poi.name.length * 0.22);

/** A business's sign (and its terrace, for bars) on its façade; false when there is no room for it. */
function poiSign(ctx: CityCtx, bag: Bag, poi: CityPoi, at: FacadeSpot, blocked: (x: number, z: number) => boolean, tree: (x: number, z: number) => boolean): boolean {
  const p = bag.props;
  const m = flatMaterial();
  const look = poiLook(poi.category);
  const w = signWidth(poi);
  // a sign with a tree right in front of it (the terraces' trunk rule) would sit in its crown
  const nx = Math.sin(at.ry);
  const nz = Math.cos(at.ry);
  if ([-0.5, 0, 0.5].some((e) => tree(at.x + nx * 0.8 + nz * e * w, at.z + nz * 0.8 - nx * e * w))) return false;
  p.push(new THREE.Matrix4().makeRotationY(at.ry).setPosition(at.x, at.g, at.z));
  textQuad(bag, `poi-${poi.category}-${poi.name}`, poiDraw(poi), 0, 3.25, 0.05, w, look.kind === "bar" || look.kind === "pharmacy");
  if (look.kind === "pharmacy" && !overRunnable(ctx, at.x + Math.sin(at.ry) * 1.2, at.z + Math.cos(at.ry) * 1.2, poi.s)) {
    // the green cross on a bracket
    p.box(0, 3.9, 0.5, 0.06, 0.06, 1.0, PAL.darkGrey, m);
    p.box(0, 3.45, 1.0, 0.1, 0.8, 0.26, 0x2fd35a, glowMaterial());
    p.box(0, 3.45, 1.0, 0.1, 0.26, 0.8, 0x2fd35a, glowMaterial());
  }
  p.pop();
  // bar and café terraces: a row of tables along the bar's own façade, on the pavement in front of
  // it, each one only where the final geometry has room for it (see terraceSpots)
  if (look.kind === "bar") {
    // its customers (#47): 30-70 % of the seats taken, by bar; each seat on its own chair either
    // side of the table along the façade, inside the terrace's own checked footprint
    const fill = 0.3 + 0.4 * hash01(Math.round(poi.x * 10) + Math.round(poi.z * 10) * 7919, 83);
    for (const t of terraceSpots(ctx, at, poi.s, blocked)) {
      p.cyl(t.x, t.y, t.z, 0.04, 0.72, PAL.darkGrey, 5, m);
      p.cyl(t.x, t.y + 0.72, t.z, 0.38, 0.04, 0xfcf8f1, 8, m);
      p.cyl(t.x, t.y + 0.76, t.z, 0.03, 1.6, 0xfcf8f1, 4, m);
      p.cone(t.x, t.y + 2.2, t.z, 1.3, 0.45, t.k === 0 ? PAL.red : 0xfcf8f1, 6, m);
      bag.seats.push(...tableSeats(t.x, t.y, t.z, nz, -nx, nx, nz, 0.62, fill, true));
    }
  }
  return true;
}

/**
 * Where a bar's terrace tables go: 1.8 m out from its façade (parasol r 1.3 m), one every 2.8 m
 * along it, each standing on the final pavement surface at the façade's own base height. A spot is
 * dropped when it (or its parasol's rim) is blocked (a lane, a street, a building, a tree, the
 * river), comes within 1.5 m of the runnable surface, or where the ground there is not at the
 * façade's base (a terrace never floats or sinks).
 */
export function terraceSpots(ctx: CityCtx, at: FacadeSpot, nearS: number, blocked: (x: number, z: number) => boolean): { x: number; z: number; y: number; k: number }[] {
  const nx = Math.sin(at.ry);
  const nz = Math.cos(at.ry);
  const out: { x: number; z: number; y: number; k: number }[] = [];
  for (let k = -1; k <= 1; k++) {
    const x = at.x + nx * 1.8 + nz * k * 2.8;
    const z = at.z + nz * 1.8 - nx * k * 2.8;
    const rim = [0, 1, 2, 3, 4, 5].map((j) => [x + Math.cos(j * 1.047) * 1.5, z + Math.sin(j * 1.047) * 1.5] as const);
    if (blocked(x, z) || onAnyCarriageway(ctx, x, z, 1.4)) continue;
    if (overRunnable(ctx, x, z, nearS) || rim.some(([rx, rz]) => overRunnable(ctx, rx, rz, nearS) || blocked(rx, rz))) continue;
    if (Math.abs(ctx.surfaceAt(x, z) - at.g) > 0.15) continue;
    out.push({ x, z, y: at.g, k });
  }
  return out;
}

/** Pharmacy crosses blink at night (called every frame by the city). */
export function animateSigns(t: number, night: boolean): void {
  void t;
  void night;
}

function nameLook(pb: PreparedBuilding, name: string): (ctx: CanvasRenderingContext2D, w: number, h: number) => void {
  return pb.typ === "school" ? drawLabel(name, "#3e7bd6", "#ffffff") : pb.typ === "church" ? drawLabel(name, "#d8c9a8", "#1f2328", { serif: true }) : pb.typ === "hospital" ? drawLabel(name, "#ffffff", "#2f9e5b", { border: "#2f9e5b" }) : drawLabel(name, "#fcf8f1", "#1f2328", { serif: pb.typ === "theatre" || pb.typ === "public" });
}

function poiDraw(poi: CityPoi): (ctx: CanvasRenderingContext2D, w: number, h: number) => void {
  const look = poiLook(poi.category);
  return drawLabel(look.kind === "bank" || look.kind === "pharmacy" ? poi.name.toUpperCase() : poi.name, look.bg, look.fg, { serif: look.kind === "bar" });
}

/** Draw every facade text of the lap into the text atlas, straight from the data (prewarm). */
export function prewarmReliefText(ctx: CityCtx): void {
  for (const pb of ctx.buildings) {
    if (!pb.name || pb.src.dist > REACH) continue;
    signSlot(`bname-${pb.typ}-${pb.name}`, nameLook(pb, pb.name));
    if (pb.typ === "theatre") signSlot(`frieze-${pb.name}`, drawLabel(pb.name.toUpperCase(), "#fcf8f1", "#1f2328", { serif: true }));
  }
  for (const poi of ctx.city.pois) if (poi.dist <= REACH && plausibleName(poi.name)) signSlot(`poi-${poi.category}-${poi.name}`, poiDraw(poi));
}

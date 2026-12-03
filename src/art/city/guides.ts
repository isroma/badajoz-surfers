/**
 * Route guidance (docs/design.md, "Guide arrows"): sun-yellow chevron boards on the outside of
 * every bend in `track.turns` (round the island on roundabouts), yellow arrows painted on the
 * runnable road lanes ~40 m before, and red-and-white barriers closing the side streets and the
 * roundabout exits the route does not take. Built per chunk, flat material + the text atlas.
 */
import * as THREE from "three";
import { PAL } from "../palette";
import type { Bag, TS } from "./bag";
import { flatMaterial, paintMaterial, signMaterial, signSlot } from "./cmats";
import type { CityCtx } from "./context";
import { onAnyCarriageway } from "./roundabouts";
import { junctionRingAt } from "./junctions";

const SUN = new THREE.Color(PAL.sun);

export function chevronDraw(dir: "left" | "right"): (ctx: CanvasRenderingContext2D, w: number, h: number) => void {
  return (ctx, w, h) => {
    ctx.fillStyle = "#ffc53d";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#1f2328";
    const s = dir === "left" ? -1 : 1;
    for (let k = 0; k < 3; k++) {
      const cx = w / 2 + (k - 1) * 120;
      ctx.beginPath();
      ctx.moveTo(cx - s * 30, 12);
      ctx.lineTo(cx + s * 30, h / 2);
      ctx.lineTo(cx - s * 30, h - 12);
      ctx.lineTo(cx - s * 6, h - 12);
      ctx.lineTo(cx + s * 54, h / 2);
      ctx.lineTo(cx - s * 6, 12);
      ctx.closePath();
      ctx.fill();
    }
  };
}

/** A chevron board on two posts, facing back down the route at s. */
function board(bag: Bag, ts: TS, s: number, lat: number, dir: "left" | "right", ctx?: CityCtx): void {
  const f = ts.f(s);
  const p = ts.p(s, lat, 0);
  // never on a carriageway (the board and both its posts, a little ahead and behind: the route's
  // own span is measured per metre and may step at the post)
  if (ctx && [-1, 0, 1].some((k) => [-0.4, 0, 0.4].some((a) => onAnyCarriageway(ctx, p.x + f.nx * k * 0.9 + f.tx * a, p.z + f.nz * k * 0.9 + f.tz * a, 0.4)))) return;
  const ry = Math.atan2(-f.tx, -f.tz); // +Z faces the approaching runner
  const b = bag.props;
  const m = flatMaterial();
  b.push(new THREE.Matrix4().makeRotationY(ry).setPosition(p.x, p.y, p.z));
  for (const x of [-0.8, 0.8]) b.box(x, 0.55, 0, 0.08, 1.1, 0.08, PAL.darkGrey, m);
  const uv = signSlot(`chevron-${dir}`, chevronDraw(dir));
  b.box(0, 1.45, -0.03, 2.1, 0.62, 0.05, 0xa7adb3, m); // galvanised back, not a black slab from behind
  b.quad(new THREE.Matrix4().makeScale(2.0, 0.56, 1).setPosition(0, 1.45, 0), 0xffffff, signMaterial(true), uv);
  b.pop();
}

/** A red-and-white barrier block (the guide's danger stripes) centred at p, along direction ry. */
function barrier(bag: Bag, x: number, y: number, z: number, ry: number, len = 1.3, white = false): void {
  const b = bag.props;
  b.box(x, y + 0.45, z, len, 0.9, 0.35, white ? PAL.white : PAL.danger, flatMaterial(), ry);
  // a white block seen on its own (cut by the screen edge) still reads as a barrier: red band
  if (white) b.box(x, y + 0.5, z, len + 0.01, 0.22, 0.37, PAL.danger, flatMaterial(), ry);
}

/** A row of barriers from a to b (alternating red / white). */
function barrierRow(bag: Bag, ax: number, ay: number, az: number, bx: number, bz: number): void {
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.round(len / 1.3));
  const ry = Math.atan2(bx - ax, bz - az) + Math.PI / 2;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    barrier(bag, ax + (bx - ax) * t, ay, az + (bz - az) * t, ry, (len / n) * 0.96, k % 2 === 1);
  }
}

/** Painted arrow (in track space) at s in a lane centred on `lat`; `bend` -1 left, 0 straight, +1 right. */
function arrow(bag: Bag, ts: TS, s: number, lat: number, bend: number, col: THREE.Color): void {
  const acc = bag.acc(paintMaterial());
  const P = (ds: number, dl: number): THREE.Vector3 => ts.p(s + ds, lat + dl, 0.008);
  const up = new THREE.Vector3(0, 1, 0);
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void => acc.quad(a, b, c, d, [0, 0], [0, 0], [0, 0], [0, 0], col, col, col, col, up);
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.y > 0) acc.tri(a, b, c, [0, 0], [0, 0], [0, 0], col, up);
    else acc.tri(a, c, b, [0, 0], [0, 0], [0, 0], col, up);
  };
  // shaft
  quad(P(0, -0.12), P(0, 0.12), P(3, 0.12), P(3, -0.12));
  if (bend === 0) {
    tri(P(3, -0.45), P(3, 0.45), P(4.8, 0));
    return;
  }
  // a bent head towards the turn
  const sgn = bend;
  quad(P(3, -0.12), P(3, 0.12), P(4.2, 0.12 + sgn * 0.6), P(4.2, -0.12 + sgn * 0.6));
  tri(P(3.9, sgn * 0.15), P(4.5, sgn * 1.05), P(5.0, sgn * 0.35));
}

export function buildGuides(ctx: CityCtx, bag: Bag, ts: TS, s0: number, s1: number): void {
  const tr = ctx.track;
  const L = tr.lapLength;
  const inChunk = (s: number): boolean => {
    const w = ((s % L) + L) % L;
    return w >= s0 && w < s1;
  };
  // --- turns -----------------------------------------------------------------------------------
  for (const t of tr.turns ?? []) {
    // roundabouts carry their own island signs and chevrons (roundabouts.ts)
    if (t.roundabout || t.direction === "straight") continue;
    const straightRing = false;
    const dir: "left" | "right" = t.direction;
    // chevron boards along the bend, every 9 m, on the outside (island side on roundabouts)
    const a = t.roundabout && t.entryS !== null ? t.entryS : t.s;
    const b = t.roundabout && t.exitS !== null ? t.exitS : t.endS;
    for (let s = a; s <= b; s += 9) {
      if (!inChunk(s)) continue;
      const lay = ctx.wideLayout(s);
      if (lay.carriageways.length === 0) continue; // pedestrian streets and plazas: painted arrows only
      const islandSide = t.roundabout || dir === "right" ? -1 : 1;
      const outside = t.roundabout ? -1 : dir === "right" ? -1 : 1;
      void islandSide;
      const lat = outside > 0 ? lay.right + 2.6 : lay.left - 2.6;
      board(bag, ts, s, lat, dir, ctx);
    }
    // the exit of a roundabout: a board pointing out of the ring
    if (t.roundabout && t.exitS !== null && inChunk(t.exitS - 4)) {
      const lay = ctx.wideLayout(t.exitS - 4);
      board(bag, ts, t.exitS - 4, lay.left - 2.6, "right", ctx);
    }
    // painted arrows ~40 m before, in every own road lane
    const as = t.s - 40;
    if (inChunk(as)) {
      const lay = ctx.wideLayout(as);
      const bend = straightRing ? 0 : t.direction === "left" ? -1 : 1;
      lay.kinds.forEach((k, i) => {
        if (k !== "road") return;
        arrow(bag, ts, as, lay.offsets[i]!, bend, SUN);
      });
    }
  }
  // --- side streets the route does not take: closed with barriers ---------------------------
  for (const j of ctx.city.junctions) {
    if (j.s < s0 || j.s >= s1) continue;
    const lay = ctx.wideLayout(j.s);
    const f = ts.f(j.s);
    // branch direction from its compass bearing (clockwise from north; north = -Z)
    const br = (j.bearing * Math.PI) / 180;
    const dx = Math.sin(br);
    const dz = -Math.cos(br);
    const side = dx * f.nx + dz * f.nz > 0 ? 1 : -1;
    let edge = side > 0 ? lay.right : lay.left;
    for (const w of lay.sidewalks) edge = side > 0 ? Math.max(edge, w.to) : Math.min(edge, w.from);
    // walk out along the branch until we are 2.5 m beyond the route's paved edge
    let d = 3;
    for (; d < 40; d += 1) {
      const x = j.x + dx * d;
      const z = j.z + dz * d;
      const pr = tr.project(x, z, j.s);
      if (Math.abs(pr.lateral) > Math.abs(edge) + 2.5) break;
    }
    const cx = j.x + dx * d;
    const cz = j.z + dz * d;
    // never on the route itself (branches running alongside it)
    const prc = tr.project(cx, cz, j.s);
    const lc = ctx.wideLayout(prc.s);
    if (prc.lateral > lc.left - 2 && prc.lateral < lc.right + 2) continue;
    // inside a roundabout's junction the junction closes its own arms (roundabouts.ts)
    if (junctionRingAt(ctx, cx, cz, 2)) continue;
    const half = Math.max(2.5, ((j.lanes ?? 2) * 3.2) / 2 + 1);
    const ends = [[cx - dz * half, cz + dx * half], [cx + dz * half, cz - dx * half]] as const;
    if (ends.some(([x, z]) => {
      const pe = tr.project(x, z, j.s);
      const le = ctx.wideLayout(pe.s);
      return pe.lateral > le.left - 0.6 && pe.lateral < le.right + 0.6;
    })) continue;
    const y = ctx.streetLevel(cx, cz, j.s) - 0.13;
    barrierRow(bag, cx - dz * half, y, cz + dx * half, cx + dz * half, cz - dx * half);
  }
}

/** Chevron boards into the text atlas (prewarm). */
export function prewarmGuideText(): void {
  signSlot("chevron-left", chevronDraw("left"));
  signSlot("chevron-right", chevronDraw("right"));
}

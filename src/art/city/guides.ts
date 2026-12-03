/**
 * Route guidance (docs/design.md, "Guide arrows"): sun-yellow chevron boards on the outside of
 * every bend in `track.turns` (round the island on roundabouts), yellow arrows painted on the
 * runnable road lanes ~40 m before, red-and-white barriers closing the side streets and the
 * roundabout exits the route does not take, and where a lane ends (`track.transitions`) a funnel
 * of red-and-white roadworks fences along the engine's taper, with arrow boards at the taper and
 * FENCE_WARN m before it, and merge arrows painted in the lane. Built per chunk, flat material + the text atlas.
 */
import * as THREE from "three";
import { PAL } from "../palette";
import type { Bag, TS } from "./bag";
import { flatMaterial, glowMaterial, paintMaterial, signMaterial, signSlot } from "./cmats";
import { CLEARANCE, type CityCtx } from "./context";
import { mergeEdgeAt, mergesIn } from "./merges";
import { inRingFootprint, onAnyCarriageway } from "./roundabouts";
import { junctionRingAt } from "./junctions";
import { laneOffsetAt } from "../../game/lanes";
import { KERB } from "./road";

const SUN = new THREE.Color(PAL.sun);
const WHITE = new THREE.Color(PAL.white);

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
  // never on a carriageway (the board and both its posts)
  if (ctx && [-1, 0, 1].some((k) => onAnyCarriageway(ctx, p.x + f.tz * k * 0.8 * -1 + f.nx * 0, p.z + f.tx * k * 0.8, 0.4) || onAnyCarriageway(ctx, p.x - f.nx * k * 0.9, p.z - f.nz * k * 0.9, 0.4))) return;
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
  // --- lanes that end: a physical funnel of roadworks fences (vallas de obra) along the eased
  // edge, announced by red-and-white arrow boards at the taper and ~70 m before it -------------
  // (the early board stands FENCE_WARN m BEFORE its taper: a chunk needs the merges that start up
  // to that far after it, not before it)
  for (const m of mergesIn(tr, s0 - 10, s1 + FENCE_WARN + 10)) {
    if (m.begins) continue; // a lane that opens needs no closure: it simply widens out
    const road = m.kind === "road";
    const yBase = (m.kind === "sidewalk" || m.kind === "median") && m.layout.carriageways.length > 0 ? KERB : 0;
    // fences: one panel per FENCE_PANEL m, just outside the ending lane's eased outer edge
    const first = Math.ceil(m.s0 / FENCE_PANEL) * FENCE_PANEL;
    for (let s = first; s < m.s1 - 0.5; s += FENCE_PANEL) {
      if (!inChunk(s)) continue;
      const t = Math.min(m.s1, s + FENCE_PANEL);
      const la = mergeEdgeAt(m, s) + m.side * 0.3;
      const lb = mergeEdgeAt(m, t) + m.side * 0.3;
      const A = ts.p(s, la, yBase);
      const B = ts.p(t, lb, yBase);
      if (inRingFootprint(ctx, A.x, A.z) || inRingFootprint(ctx, B.x, B.z)) continue; // the ring object owns that ground
      fencePanel(bag, A, B, Math.round(s / FENCE_PANEL));
    }
    // the arrow boards: a post just outside the closing lane's full-width outer edge and the board
    // cantilevered over the closing lane above the clearance, pointing to the lane that continues:
    // it stands in the runner's line of sight (from 80 m in the chase camera) and fits the
    // narrowest street, where the closed side has no room for a board beside the lane
    for (const back of [4, FENCE_WARN]) {
      const sb = m.s0 - back;
      if (!inChunk(sb)) continue;
      const lay = ctx.wideLayout(sb);
      const lat = m.edgeFull + m.side * 0.35;
      // the post is never inside a runnable lane, nor on a carriageway
      if (lay.offsets.some((o, k) => Math.abs(lat - o) < (lay.widths[k] ?? 0) / 2 + 0.15)) continue;
      const p = ts.p(sb, lat, yBase);
      if (inRingFootprint(ctx, p.x, p.z) || onAnyCarriageway(ctx, p.x, p.z, 0.3)) continue;
      arrowBoard(bag, ts, sb, p, -m.side as 1 | -1, back === 4 ? 1 : 0.9, m.side);
    }
    // merge arrows in road lanes, pointing to the lane that continues
    if (road) {
      for (const ds of [8, 32]) {
        const sa = m.s0 + ds;
        // centred on the lane where it really is (the engine's offset): never astride a lane line
        if (sa >= s0 && sa < s1) arrow(bag, ts, sa, laneOffsetAt(tr, m.lane, Math.max(m.s0 + 0.01, Math.min(sa, m.s1 - 0.01))), -m.side, WHITE);
      }
    }
  }
}

/** Length of one roadworks fence panel along the funnel (m). */
const FENCE_PANEL = 2;
/** The early arrow board stands this far before the taper (read from 80 m+ before that). */
const FENCE_WARN = 70;

/**
 * One roadworks fence panel (valla de obra) from A to B on the ground: red and white blocks on a
 * white frame with low feet, 1.1 m tall. Red and white only (the deliberate closure colours).
 */
function fencePanel(bag: Bag, A: THREE.Vector3, B: THREE.Vector3, k: number): void {
  const b = bag.props;
  const m = flatMaterial();
  const len = Math.hypot(B.x - A.x, B.z - A.z);
  if (len < 0.2) return;
  const ry = Math.atan2(B.x - A.x, B.z - A.z) + Math.PI / 2;
  const cx = (A.x + B.x) / 2;
  const cz = (A.z + B.z) / 2;
  const y = Math.min(A.y, B.y);
  const w = len * 0.94;
  // two rows of alternating blocks (offset by one), so it reads as striped from any distance
  for (const [row, yy] of [[0, 0.55], [1, 0.9]] as const) {
    const n = 2;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n - 0.5;
      const x = cx + (B.x - A.x) * t;
      const z = cz + (B.z - A.z) * t;
      const red = (i + k + row) % 2 === 0;
      b.box(x, y + yy, z, (w / n) * 0.98, 0.3, 0.06, red ? PAL.danger : PAL.white, m, ry);
    }
  }
  // white frame posts and feet at the panel's ends
  for (const t of [-0.5, 0.5]) {
    const x = cx + (B.x - A.x) * t * 0.94;
    const z = cz + (B.z - A.z) * t * 0.94;
    b.box(x, y + 0.55, z, 0.06, 1.1, 0.06, PAL.white, m, ry);
    b.box(x, y + 0.04, z, 0.12, 0.08, 0.55, PAL.white, m, ry);
  }
}

export function arrowBoardDraw(dir: 1 | -1): (ctx: CanvasRenderingContext2D, w: number, h: number) => void {
  return (ctx, w, h) => {
    ctx.fillStyle = "#e5484d";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, 8);
    ctx.fillRect(0, h - 8, w, 8);
    // three white chevrons pointing to `dir` (+1 right, −1 left as the runner sees it)
    for (let k = 0; k < 3; k++) {
      const cx = w / 2 + (k - 1) * 110;
      ctx.beginPath();
      ctx.moveTo(cx - dir * 30, 16);
      ctx.lineTo(cx + dir * 30, h / 2);
      ctx.lineTo(cx - dir * 30, h - 16);
      ctx.lineTo(cx - dir * 2, h - 16);
      ctx.lineTo(cx + dir * 58, h / 2);
      ctx.lineTo(cx - dir * 2, 16);
      ctx.closePath();
      ctx.fill();
    }
  };
}

/**
 * A red-and-white arrow board (panel direccional) on a post at p, facing the approaching runner,
 * the board cantilevered towards the lanes (`out`: the side the post stands on, +1 right) with its
 * bottom above the clearance. Drawn larger than a real one (1.95 x 0.95 m) so a closure reads
 * from 80 m; a dark frame, two amber lamps that glow.
 */
function arrowBoard(bag: Bag, ts: TS, s: number, p: THREE.Vector3, dir: 1 | -1, scale: number, out: 1 | -1): void {
  const f = ts.f(s);
  const ry = Math.atan2(-f.tx, -f.tz); // +Z faces the approaching runner
  const b = bag.props;
  const m = flatMaterial();
  const W = 3.4 * scale;
  const H = 1.45 * scale;
  const bottom = CLEARANCE + 0.15;
  const yc = bottom + H / 2;
  // facing the runner (+Z), the runner's right is -X in this frame
  const cx = out * (W / 2 - 0.2);
  b.push(new THREE.Matrix4().makeRotationY(ry).setPosition(p.x, p.y, p.z));
  b.box(0, (yc + H / 2) / 2, -0.12, 0.14, yc + H / 2, 0.14, PAL.white, m);
  b.box(0, 0.04, -0.12, 0.6, 0.08, 0.6, PAL.white, m);
  // the dark backing frame (the board's ink) and the unlit-bright panel on it
  b.box(-cx, yc, -0.05, W + 0.16, H + 0.16, 0.06, PAL.ink, m);
  const uv = signSlot(`arrow-board-${dir}`, arrowBoardDraw(dir));
  b.quad(new THREE.Matrix4().makeScale(W, H, 1).setPosition(-cx, yc, 0), 0xffffff, signMaterial(true), uv);
  // the two amber warning lamps on top, glowing (brighter at night)
  for (const x of [-W * 0.42, W * 0.42]) b.box(-cx + x, yc + H / 2 + 0.16, 0, 0.26, 0.26, 0.14, PAL.amber, glowMaterial());
  b.pop();
}

/** Chevron boards into the text atlas (prewarm). */
export function prewarmGuideText(): void {
  signSlot("chevron-left", chevronDraw("left"));
  signSlot("chevron-right", chevronDraw("right"));
  signSlot("arrow-board-1", arrowBoardDraw(1));
  signSlot("arrow-board--1", arrowBoardDraw(-1));
}

/**
 * Trees (docs/design.md): every tree of the dataset at its real position and height, drawn as one
 * of three faceted low-poly shapes: a round crown (plane trees, orange trees, pines, scrub), a
 * tall crown (poplars, cypresses) and a palm. Orange trees carry their oranges. Soft gentle sway;
 * the material draws every face flat (per-face normals), so the crowns show their facets.
 */
import * as THREE from "three";
import { PAL } from "../palette";
import { Acc } from "./acc";
import { hash01 } from "./shared";
import type { ShadowProxies } from "./shadows";

export type Species = "shrub" | "reeds" | "plane" | "orange" | "palm" | "washingtonia" | "pine" | "poplar" | "jacaranda" | "cypress";

export interface TreeSpec {
  x: number;
  z: number;
  y: number;
  h: number;
  r: number;
  sp: Species;
  seed: number;
  chunk: number;
}

const ICO = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
/** Rounder crowns (80 faces) for the trees along the route, the ones seen up close. */
const ICO_FINE = new THREE.IcosahedronGeometry(1, 1).toNonIndexed();
const OCT = new THREE.OctahedronGeometry(1, 0).toNonIndexed();
const TRUNK = new THREE.CylinderGeometry(0.6, 1, 1, 5, 1, true).toNonIndexed();

function emitGeo(acc: Acc, g: THREE.BufferGeometry, m: THREE.Matrix4, col: THREE.Color, swayBase: number, swayTop: number, ph: number): void {
  const p = g.getAttribute("position");
  const v = new THREE.Vector3();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < p.count; i++) pts.push(v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m).clone());
  let minY = Infinity;
  let maxY = -Infinity;
  for (const q of pts) {
    minY = Math.min(minY, q.y);
    maxY = Math.max(maxY, q.y);
  }
  for (let i = 0; i + 2 < pts.length; i += 3) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const c = pts[i + 2]!;
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    for (let j = 0; j < 3; j++) {
      const q = [a, b, c][j]!;
      const t = maxY > minY ? (q.y - minY) / (maxY - minY) : 0;
      acc.set("aSway", swayBase + (swayTop - swayBase) * t, ph);
      // a touch darker underneath
      const k = 0.88 + 0.12 * t;
      acc.vert(q.x, q.y, q.z, n.x, n.y, n.z, col.r * k, col.g * k, col.b * k, 0, 0);
    }
  }
}

const ORANGE = new THREE.Color(PAL.orangeFruit);

/** The fruit of an orange tree: small faceted oranges standing out of the crown's surface. */
export function emitOranges(acc: Acc, x: number, cy: number, z: number, rx: number, ry: number, seed: number, ph: number): void {
  const n = 9;
  for (let k = 0; k < n; k++) {
    const a = seed * 31 + k * 2.4;
    const el = -0.35 + 0.9 * hash01(Math.floor(seed * 1e5) + k, 5);
    const ce = Math.cos(el);
    const r = Math.max(0.11, Math.min(0.16, rx * 0.08));
    emitGeo(acc, OCT, xf(x + Math.cos(a) * ce * rx * 0.97, cy + Math.sin(el) * ry * 0.97, z + Math.sin(a) * ce * rx * 0.97, r, r, r, a), ORANGE, 0.3, 0.7, ph);
  }
}

const xf = (x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));

/**
 * A fuller crown for the trees along the route (#47): three faceted lumps round the crown's
 * centre (a big one and two smaller ones, offset and turned by the seed, each its own tone of
 * green) instead of one smooth ellipsoid; 60 faces, fewer than the old 80-face crown.
 */
function lumpyCrown(acc: Acc, x: number, cy: number, z: number, rx: number, ry: number, col: THREE.Color, seed: number, ph: number, swayBase: number): void {
  const spin = seed * 6.28;
  emitGeo(acc, ICO, xf(x, cy, z, rx * 0.86, ry * 0.9, rx * 0.86, spin), col, swayBase, 1, ph);
  for (let k = 0; k < 2; k++) {
    const a = spin + k * 2.6 + 0.7;
    const s = 0.62 + 0.12 * hash01(Math.floor(seed * 1e5) + k, 7);
    const tone = col.clone().multiplyScalar(k ? 1.07 : 0.93);
    emitGeo(acc, ICO, xf(x + Math.cos(a) * rx * 0.5, cy + ry * (k ? 0.28 : -0.12), z + Math.sin(a) * rx * 0.5, rx * s, ry * s, rx * s, spin + k), tone, swayBase, 1, ph + k);
  }
}

/** Emit one tree; `detail` (trees along the route) gets the fuller crown. */
export function emitTree(acc: Acc, t: TreeSpec, detail: boolean): void {
  const crownGeo = detail ? ICO_FINE : ICO;
  const { x, y, z, h } = t;
  const ph = t.seed * 40;
  const rr = Math.max(1.0, Math.min(t.r, h * 0.55));
  const crown = new THREE.Color(PAL.trees[Math.floor(hash01(Math.floor(t.seed * 1e6), 1) * PAL.trees.length)] ?? PAL.trees[0]);
  const trunk = new THREE.Color(PAL.trunk);
  const spin = t.seed * 6.28;
  acc.set("aChunk", t.chunk);
  switch (t.sp) {
    case "palm":
    case "washingtonia": {
      const H = Math.max(5, h);
      const tw = t.sp === "palm" ? 0.32 : 0.22;
      emitGeo(acc, TRUNK, xf(x, y + H * 0.45, z, tw, H * 0.9, tw), trunk, 0, 0.1, ph);
      const top = y + H * 0.9;
      const L = t.sp === "palm" ? 2.6 : 1.8;
      // the crown's head (the old leaf bases), in the trunk's tone
      emitGeo(acc, OCT, xf(x, top - 0.1, z, tw * 1.9, 0.55, tw * 1.9, spin), trunk.clone().multiplyScalar(1.1), 0.4, 0.6, ph);
      const n = detail ? 9 : 7;
      for (let k = 0; k < n; k++) {
        const a = spin + (k / n) * Math.PI * 2;
        // an arched leaf: a blade rising out of the head, then one drooping from its tip (near the
        // route; far palms keep one blade per leaf); flat stretched octahedra
        const blade = (ox: number, oy: number, len: number, tilt: number, s0: number, s1: number): void => {
          const m = new THREE.Matrix4().compose(
            new THREE.Vector3(x + Math.cos(a) * (ox + len * 0.5 * Math.cos(tilt)), oy + len * 0.5 * Math.sin(tilt), z + Math.sin(a) * (ox + len * 0.5 * Math.cos(tilt))),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, tilt, "YXZ")),
            new THREE.Vector3(len * 0.55, 0.07, 0.34),
          );
          emitGeo(acc, OCT, m, k % 2 ? crown : crown.clone().multiplyScalar(0.9), s0, s1, ph + k);
        };
        if (detail) {
          const l1 = L * 0.55;
          blade(0.1, top, l1, 0.3, 0.6, 0.8);
          blade(0.1 + l1 * Math.cos(0.3), top + l1 * Math.sin(0.3), L * 0.6, -0.55, 0.8, 1);
        } else blade(0.05, top - 0.25 + L * 0.3 * Math.sin(0.35), L * 1.1, -0.35, 0.6, 1);
      }
      return;
    }
    case "poplar":
    case "cypress": {
      const w = t.sp === "cypress" ? Math.min(1.1, rr * 0.4) : Math.min(2.2, rr * 0.55);
      emitGeo(acc, TRUNK, xf(x, y + h * 0.12, z, 0.18, h * 0.25, 0.18), trunk, 0, 0, ph);
      emitGeo(acc, OCT, xf(x, y + h * 0.58, z, w, h * 0.44, w, spin), crown, 0.2, 1, ph);
      return;
    }
    case "reeds":
    case "shrub": {
      emitGeo(acc, crownGeo, xf(x, y + h * 0.4, z, rr * 0.9, h * 0.45, rr * 0.9, spin), crown.clone().multiplyScalar(0.92), 0.1, 0.5, ph);
      return;
    }
    case "pine": {
      emitGeo(acc, TRUNK, xf(x, y + h * 0.36, z, 0.25, h * 0.72, 0.25), trunk, 0, 0.1, ph);
      emitGeo(acc, crownGeo, xf(x, y + h * 0.84, z, rr * 1.05, h * 0.14, rr * 1.05, spin), crown.clone().multiplyScalar(0.9), 0.4, 1, ph);
      return;
    }
    case "orange": {
      const H = Math.min(h, 6);
      emitGeo(acc, TRUNK, xf(x, y + H * 0.18, z, 0.12, H * 0.36, 0.12), trunk, 0, 0, ph);
      const R = Math.min(rr, 2);
      const cy = y + H * 0.62;
      if (detail) lumpyCrown(acc, x, cy, z, R, H * 0.4, new THREE.Color(PAL.orangeLeaf), t.seed, ph, 0.2);
      else emitGeo(acc, crownGeo, xf(x, cy, z, R, H * 0.4, R, spin), new THREE.Color(PAL.orangeLeaf), 0.2, 0.8, ph);
      if (detail) emitOranges(acc, x, cy, z, R, H * 0.4, t.seed, ph);
      return;
    }
    default: {
      // plane tree (and jacaranda, green too): trunk and a broad round crown
      const tH = h * 0.4;
      emitGeo(acc, TRUNK, xf(x, y + tH / 2, z, Math.min(0.35, 0.1 + h * 0.015), tH, Math.min(0.35, 0.1 + h * 0.015)), trunk, 0, 0.1, ph);
      if (detail) lumpyCrown(acc, x, y + tH + (h - tH) * 0.48, z, rr, (h - tH) * 0.55, crown, t.seed, ph, 0.3);
      else emitGeo(acc, crownGeo, xf(x, y + tH + (h - tH) * 0.48, z, rr, (h - tH) * 0.55, rr, spin), crown, 0.3, 1, ph);
    }
  }
}

/** The tree's shadow caster: its crown as a 20-face blob and its trunk (same sizes as emitTree). */
export function treeShadow(px: ShadowProxies, t: TreeSpec): void {
  const { x, y, z, h } = t;
  const rr = Math.max(1.0, Math.min(t.r, h * 0.55));
  switch (t.sp) {
    case "palm":
    case "washingtonia": {
      const H = Math.max(5, h);
      px.tree(x, y, z, y + H * 0.9, t.sp === "palm" ? 2.2 : 1.6, 0.5, t.sp === "palm" ? 0.2 : 0.14);
      return;
    }
    case "poplar":
    case "cypress": {
      const w = t.sp === "cypress" ? Math.min(1.1, rr * 0.4) : Math.min(2.2, rr * 0.55);
      px.tree(x, y, z, y + h * 0.58, w, h * 0.44, 0.15);
      return;
    }
    case "reeds":
    case "shrub":
      px.tree(x, y, z, y + h * 0.4, rr * 0.9, h * 0.45, 0);
      return;
    case "pine":
      px.tree(x, y, z, y + h * 0.84, rr * 1.05, h * 0.14, 0.2);
      return;
    case "orange": {
      const H = Math.min(h, 6);
      px.tree(x, y, z, y + H * 0.62, Math.min(rr, 2), H * 0.4, 0.1);
      return;
    }
    default: {
      const tH = h * 0.4;
      px.tree(x, y, z, y + tH + (h - tH) * 0.48, rr, (h - tH) * 0.55, Math.min(0.3, 0.1 + h * 0.015));
    }
  }
}

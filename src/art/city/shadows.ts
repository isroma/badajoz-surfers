/**
 * Shadow casters for the permanent layers (docs/design.md, "Budget"): buildings and trees near the
 * route cast the sun's shadow through simple proxies (a prism per footprint, a 20-face crown and a
 * trunk per tree) in small tiles, so the shadow pass draws only the few tiles round the camera
 * instead of the big merged tiles the scene pass draws. Proxies live on SHADOW_LAYER only: the
 * shadow camera sees them (../toon/pipeline.ts enables the layer), the scene camera never does,
 * and the real meshes they stand for cast nothing.
 */
import * as THREE from "three";
import { Acc } from "./acc";
import { flatMaterial } from "./cmats";
import { signedArea, type P2 } from "./geo";

/** The layer only the sun's shadow camera renders. */
export const SHADOW_LAYER = 1;
/** Buildings and trees closer to the route than this (m) cast shadows. */
export const SHADOW_REACH = 45;
const TILE = 100;
const C = new THREE.Color(1, 1, 1);
const ICO = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();

export class ShadowProxies {
  private readonly tiles = new Map<string, Acc>();

  private acc(x: number, z: number): Acc {
    const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    let a = this.tiles.get(key);
    if (!a) this.tiles.set(key, (a = new Acc()));
    return a;
  }

  /** A closed prism over a footprint ring from y0 to y1 (walls and a flat top). */
  prism(ring: readonly P2[], y0: number, y1: number): void {
    if (ring.length < 3 || y1 <= y0) return;
    const r = signedArea(ring as P2[]) > 0 ? [...ring].reverse() : ring;
    const a = this.acc(r[0]!.x, r[0]!.z);
    const A = new THREE.Vector3();
    const B = new THREE.Vector3();
    const Cc = new THREE.Vector3();
    const D = new THREE.Vector3();
    for (let i = 0; i < r.length; i++) {
      const p = r[i]!;
      const q = r[(i + 1) % r.length]!;
      A.set(p.x, y0, p.z);
      B.set(q.x, y0, q.z);
      Cc.set(q.x, y1, q.z);
      D.set(p.x, y1, p.z);
      a.quad(A, B, Cc, D, [0, 0], [0, 0], [0, 0], [0, 0], C);
    }
    let tris: number[][];
    try {
      tris = THREE.ShapeUtils.triangulateShape(r.map((p) => new THREE.Vector2(p.x, p.z)), []);
    } catch {
      return;
    }
    for (const t of tris) {
      const p0 = r[t[0]!]!;
      const p1 = r[t[1]!]!;
      const p2 = r[t[2]!]!;
      A.set(p0.x, y1, p0.z);
      B.set(p1.x, y1, p1.z);
      Cc.set(p2.x, y1, p2.z);
      const up = (B.z - A.z) * (Cc.x - A.x) - (B.x - A.x) * (Cc.z - A.z) > 0;
      if (up) a.tri(A, B, Cc, [0, 0], [0, 0], [0, 0], C);
      else a.tri(A, Cc, B, [0, 0], [0, 0], [0, 0], C);
    }
  }

  /** A tree's shadow: a 20-face crown (centre, radii) and a thin box trunk. */
  tree(x: number, y: number, z: number, cy: number, rx: number, ry: number, trunk: number): void {
    const a = this.acc(x, z);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, cy, z), new THREE.Quaternion(), new THREE.Vector3(rx, ry, rx));
    const p = ICO.getAttribute("position");
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
    for (let i = 0; i + 2 < p.count; i += 3) {
      v.forEach((w, k) => w.fromBufferAttribute(p, i + k).applyMatrix4(m));
      a.tri(v[0], v[1], v[2], [0, 0], [0, 0], [0, 0], C);
    }
    const t = trunk;
    const top = cy - ry * 0.6;
    if (top > y) {
      const ring: P2[] = [{ x: x - t, z: z - t }, { x: x + t, z: z - t }, { x: x + t, z: z + t }, { x: x - t, z: z + t }];
      this.prism(ring, y, top);
    }
  }

  /** The proxy meshes (shadow layer only), one per tile. */
  build(name: string): THREE.Group {
    const g = new THREE.Group();
    g.name = name;
    for (const [key, a] of this.tiles) {
      const m = a.mesh(flatMaterial(), `${name}-${key}`);
      if (!m) continue;
      m.castShadow = true;
      m.receiveShadow = false;
      m.layers.set(SHADOW_LAYER);
      g.add(m);
    }
    return g;
  }
}

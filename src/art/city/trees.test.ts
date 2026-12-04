import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Acc } from "./acc";
import { emitTree, type TreeSpec } from "./trees";

// a minimal canvas stub: the art draws small textures through the 2D canvas API
const ctx2d = new Proxy({}, { get: () => () => undefined, set: () => true });
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

interface Tri {
  t: THREE.Triangle;
  w: [number, number, number];
  ph: number;
}

/** Split an emitted orange tree into crown triangles (green) and oranges (8 orange faces each). */
function split(acc: Acc): { crown: Tri[]; fruit: { c: THREE.Vector3; r: number; w: number; ph: number }[] } {
  const g = acc.geometry();
  if (!g) throw new Error("nothing emitted");
  const pos = g.getAttribute("position");
  const col = g.getAttribute("color");
  const sway = g.getAttribute("aSway");
  const crown: Tri[] = [];
  const fruitTris: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const r = col.getX(i);
    const gr = col.getY(i);
    if (gr > r) {
      const v = (k: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(pos, i + k);
      crown.push({ t: new THREE.Triangle(v(0), v(1), v(2)), w: [sway.getX(i), sway.getX(i + 1), sway.getX(i + 2)], ph: sway.getY(i) });
    } else if (r > 0.5) fruitTris.push(i);
  }
  const fruit: { c: THREE.Vector3; r: number; w: number; ph: number }[] = [];
  for (let f = 0; f + 7 < fruitTris.length; f += 8) {
    const c = new THREE.Vector3();
    const verts: THREE.Vector3[] = [];
    for (let k = 0; k < 8; k++) for (let j = 0; j < 3; j++) verts.push(new THREE.Vector3().fromBufferAttribute(pos, (fruitTris[f + k] ?? 0) + j));
    for (const v of verts) c.add(v);
    c.divideScalar(verts.length);
    const r = Math.max(...verts.map((v) => v.distanceTo(c)));
    const i0 = fruitTris[f] ?? 0;
    fruit.push({ c, r, w: sway.getX(i0), ph: sway.getY(i0) });
  }
  return { crown, fruit };
}

describe("orange trees: the fruit stays on its tree", () => {
  const specs: TreeSpec[] = [];
  for (const seed of [0.03, 0.21, 0.47, 0.66, 0.92]) {
    // r 1 is a crown trimmed near a wall (crownClearOfWalls never trims below 1 m)
    for (const r of [1, 1.6, 3]) for (const h of [3, 4.6, 7]) specs.push({ x: 100, y: 2, z: -40, h, r, sp: "orange", seed, chunk: 0 });
  }

  it("every orange touches the crown surface and sways with the crown under it, near and far", () => {
    for (const detail of [true, false]) {
      for (const t of specs) {
        const acc = new Acc({ aSway: 2, aChunk: 1 });
        emitTree(acc, t, detail);
        const { crown, fruit } = split(acc);
        expect(fruit.length).toBe(detail ? 9 : 4);
        for (const f of fruit) {
          let best = Infinity;
          let swayOk = false;
          const p = new THREE.Vector3();
          const bc = new THREE.Vector3();
          for (const tri of crown) {
            tri.t.closestPointToPoint(f.c, p);
            const d = p.distanceTo(f.c);
            best = Math.min(best, d);
            if (d < f.r * 0.8) {
              tri.t.getBarycoord(p, bc);
              const w = tri.w[0] * bc.x + tri.w[1] * bc.y + tri.w[2] * bc.z;
              if (Math.abs(tri.ph - f.ph) < 1e-4 && Math.abs(w - f.w) < 0.08) swayOk = true;
            }
          }
          // sunk into the surface, never floating off it
          expect(best, `seed ${t.seed} r ${t.r} h ${t.h} detail ${detail}`).toBeLessThan(f.r * 0.8);
          expect(swayOk, `sway seed ${t.seed} r ${t.r} h ${t.h} detail ${detail}`).toBe(true);
        }
      }
    }
  });

  it("a potted orange tree's oranges sit on its crown", async () => {
    const { pottedCrown } = await import("./dressing");
    for (const seed of [0, 0.13, 0.5, 0.77, 0.99]) {
      const { crown, fruit } = pottedCrown(5, 1, 7, seed);
      expect(fruit.length).toBe(5);
      const pos = crown.geo.getAttribute("position");
      const tris: THREE.Triangle[] = [];
      for (let i = 0; i + 2 < pos.count; i += 3) {
        const v = (k: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(pos, i + k).applyMatrix4(crown.m);
        tris.push(new THREE.Triangle(v(0), v(1), v(2)));
      }
      const p = new THREE.Vector3();
      for (const f of fruit) {
        const c = new THREE.Vector3(f.x, f.y, f.z);
        const best = Math.min(...tris.map((t) => t.closestPointToPoint(c, p).distanceTo(c)));
        expect(best).toBeLessThan(f.r * 0.8);
      }
    }
  });
});

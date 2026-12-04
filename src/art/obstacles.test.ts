import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { OBSTACLE_DEFS, type ObstacleKind, type ObstacleVariant } from "../contracts";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

const { createObstacle } = await import("./obstacles");
const { GLOW } = await import("./materials");

/** Vertices of the body (lamps, wheels and the blob shadow left out: moving and parked differ only in those). */
function bodyVertices(kind: ObstacleKind, seed: number, moving: boolean, variant?: ObstacleVariant): number {
  let n = 0;
  createObstacle(kind, seed, moving, undefined, variant).traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.material === GLOW || o.name.startsWith("wheel") || o.parent?.name.startsWith("obstacle:")) return;
    n += (o.geometry as THREE.BufferGeometry).getAttribute("position").count;
  });
  return n;
}

describe("stopped-vehicle looks (#42)", () => {
  it("a moving car never has the broken-down parts, whatever the seed (or a variant passed by mistake)", () => {
    for (let seed = 0; seed < 300; seed++) {
      // seeds below 64 never carried the old ROLE_VARIANT_BIT: the reference intact cars
      const plain = bodyVertices("coche", seed % 12, false);
      expect(bodyVertices("coche", seed, false)).toBe(plain);
      expect(bodyVertices("coche", seed, false, "broken")).toBeGreaterThan(plain);
      expect(bodyVertices("coche", seed, true)).toBe(plain);
      expect(bodyVertices("coche", seed, true, "broken")).toBe(plain);
    }
  });

  it("a moving bus never has its doors open, whatever the seed", () => {
    for (let seed = 0; seed < 300; seed++) {
      const plain = bodyVertices("bus", seed % 4, false);
      expect(bodyVertices("bus", seed, false)).toBe(plain);
      expect(bodyVertices("bus", seed, false, "doors-open")).not.toBe(plain);
      expect(bodyVertices("bus", seed, true)).toBe(plain);
      expect(bodyVertices("bus", seed, true, "doors-open")).toBe(plain);
    }
  });
});

describe("one roof height per vehicle type (#47)", () => {
  /** Highest point of the model and the z extent of its top within 1 cm of `top` (the roof the runner stands on). */
  function roof(kind: ObstacleKind, seed: number, top: number): { maxY: number; length: number } {
    let maxY = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    const v = new THREE.Vector3();
    const obj = createObstacle(kind, seed, false);
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.name === "blob-shadow") return;
      const pos = (o.geometry as THREE.BufferGeometry).getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        maxY = Math.max(maxY, v.y);
        if (Math.abs(v.y - top) < 0.01) {
          z0 = Math.min(z0, v.z);
          z1 = Math.max(z1, v.z);
        }
      }
    });
    return { maxY, length: z1 - z0 };
  }

  it("every car (taxis too), van and bus has its type's walkable roof, flat over most of its length", () => {
    for (const [kind, variants] of [["coche", 12], ["furgoneta", 4], ["bus", 4]] as const) {
      const def = OBSTACLE_DEFS[kind];
      for (let seed = 0; seed < variants; seed++) {
        const r = roof(kind, seed, def.yMax);
        const taxi = kind === "coche" && seed % 6 === 3;
        // Nothing stands above the roof but flat fittings (the taxi's low roof sign aside).
        expect(r.maxY).toBeGreaterThan(def.yMax - 0.01);
        expect(r.maxY).toBeLessThan(def.yMax + (taxi ? 0.15 : 0.04));
        expect(r.length).toBeGreaterThan(def.length * 0.7);
      }
    }
  });
});

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { ObstacleKind, ObstacleVariant } from "../contracts";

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

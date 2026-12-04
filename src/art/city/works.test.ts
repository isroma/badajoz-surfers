import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

describe("city art: works zones (issue #47)", () => {
  it("the corridor's works zones lie where it leaves the real paths, and their dressing stands outside the lanes", async () => {
    const { createTrack, validateCity } = await import("../../city");
    const { buildContext, CHUNK } = await import("./context");
    const { Bag, TS } = await import("./bag");
    const { buildWorks, worksZones } = await import("./works");
    const { laneOffsetAt, laneWidthAt } = await import("../../game/lanes");
    const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
    const track = createTrack(city);
    const ctx = buildContext(city, track);
    const ts = new TS(track);
    const zones = worksZones(ctx);
    // Calle Pedro de Valdivia before Plaza Minayo; by Puerta de Palmas, Avenida de Santiago Ramón y Cajal and
    // Plaza de los Reyes Católicos between the ring and the gate
    expect(zones.length).toBe(2);
    for (const [a, b] of zones) {
      expect(b - a).toBeLessThan(60);
      expect(track.stretches[track.stretchIndexAt((a + b) / 2)]!.section.pedestrian).toBe(true);
    }
    const inside: string[] = [];
    const v = new THREE.Vector3();
    for (const [a, b] of zones) {
      const c0 = Math.floor((a - 5) / CHUNK), c1 = Math.floor((b + 5) / CHUNK);
      for (let ci = c0; ci <= c1; ci++) {
        const bag = new Bag();
        buildWorks(ctx, bag, ts, ci * CHUNK, (ci + 1) * CHUNK);
        const g = bag.build(new THREE.Group());
        g.updateMatrixWorld(true);
        g.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const pos = (o.geometry as THREE.BufferGeometry).getAttribute("position");
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
            const pr = track.project(v.x, v.z, (a + b) / 2);
            for (let k = 0; k < 3; k++) {
              if (Math.abs(pr.lateral - laneOffsetAt(track, k, pr.s)) < laneWidthAt(track, k, pr.s) / 2) inside.push(`s ${pr.s.toFixed(1)} lat ${pr.lateral.toFixed(2)} in lane ${k}`);
            }
          }
        });
      }
    }
    expect(inside.slice(0, 10)).toEqual([]);
  }, 600_000);
});

import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

describe("city art: every lane funnel is announced", () => {
  it("each lane that ends has its arrow boards, the early one 70 m before the taper included, built by the chunk it stands in", async () => {
    const { createTrack, validateCity } = await import("../../city");
    const { buildContext, CHUNK } = await import("./context");
    const { Bag, TS } = await import("./bag");
    const { buildGuides } = await import("./guides");
    const { laneMerges } = await import("./merges");
    const { glowMaterial } = await import("./cmats");
    const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
    const track = createTrack(city);
    const ctx = buildContext(city, track);
    const ts = new TS(track);
    const L = track.lapLength;
    /** Glowing lamps (the arrow boards' amber lamps are the guides' only glow) within 3 m of s along the route. */
    const lampsNear = (s: number): number => {
      const c = Math.floor((((s % L) + L) % L) / CHUNK);
      const bag = new Bag();
      buildGuides(ctx, bag, ts, c * CHUNK, Math.min(L, (c + 1) * CHUNK));
      const g = bag.build(new THREE.Group());
      g.updateMatrixWorld(true);
      let n = 0;
      const v = new THREE.Vector3();
      g.traverse((m) => {
        if (!(m instanceof THREE.Mesh) || m.material !== glowMaterial()) return;
        const pos = (m.geometry as THREE.BufferGeometry).getAttribute("position");
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          if (Math.abs(track.project(v.x, v.z, s).s - s) < 3) n++;
        }
      });
      return n;
    };
    const bad: string[] = [];
    for (const m of laneMerges(track)) {
      if (m.begins) continue;
      for (const back of [4, 70]) if (lampsNear(m.s0 - back) === 0) bad.push(`no arrow board ${back} m before the funnel at ${m.s0.toFixed(0)} m (lane ${m.lane}, ${m.kind})`);
    }
    expect(bad).toEqual([]);
  }, 600_000);
});

import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

describe("lane borders (issue #47: the borders kept re-rendering as the runner ran past)", () => {
  it("the chevron period is long against a frame's travel at top speed (no strobing)", async () => {
    const { TILE, CHEV_RUN, CHEV_STROKE } = await import("./borders");
    const { SPEED_MAX } = await import("../../game/tuning");
    // a periodic pattern moving more than about a quarter of its period per frame reads as
    // standing still, running backwards or blinking (the old band: 0.6 m, half a period at 18 m/s)
    expect(TILE).toBeGreaterThanOrEqual((4 * SPEED_MAX) / 60);
    expect(CHEV_RUN + CHEV_STROKE).toBeLessThan(TILE);
  });

  it("is one unbroken band on both sides over every chunk seam of the lap, sampled at one atlas texel, inside its bounds", async () => {
    const { createTrack, validateCity } = await import("../../city");
    const { buildContext, CHUNK } = await import("./context");
    const { Bag, TS } = await import("./bag");
    const { buildBorders, TILE } = await import("./borders");
    const { signMaterial } = await import("./cmats");
    const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
    const track = createTrack(city);
    const ctx = buildContext(city, track);
    const ts = new TS(track);
    const L = track.lapLength;
    const n = Math.ceil(L / CHUNK);
    /** Per side, the tiles (start s) each chunk draws. */
    const tiles: Set<number>[] = [new Set(), new Set()];
    const uvs = new Set<string>();
    const bad: string[] = [];
    const v = new THREE.Vector3();
    for (let ci = 0; ci < n; ci++) {
      const s0 = ci * CHUNK;
      const s1 = Math.min(L, s0 + CHUNK);
      const bag = new Bag();
      buildBorders(ctx, bag, ts, s0, s1);
      const g = bag.build(new THREE.Group());
      const band = g.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh && c.material === signMaterial(true));
      if (!band) {
        bad.push(`chunk ${ci}: no band`);
        continue;
      }
      const geo = band.geometry as THREE.BufferGeometry;
      const pos = geo.getAttribute("position");
      const uv = geo.getAttribute("uv");
      const box = geo.boundingBox!.clone().expandByScalar(1e-3);
      for (let i = 0; i < pos.count; i++) {
        uvs.add(`${uv.getX(i).toFixed(6)},${uv.getY(i).toFixed(6)}`);
        v.fromBufferAttribute(pos, i);
        if (!box.containsPoint(v)) bad.push(`chunk ${ci}: vertex ${i} outside the bounding box`);
        if (v.distanceTo(geo.boundingSphere!.center) > geo.boundingSphere!.radius + 1e-3) bad.push(`chunk ${ci}: vertex ${i} outside the bounding sphere`);
        // which side and tile: project back onto the route
        const pr = track.project(v.x, v.z, s0 + CHUNK / 2);
        const a = Math.floor((pr.s + 1e-3) / TILE) * TILE;
        tiles[pr.lateral > 0 ? 0 : 1]!.add(Math.min(a, Math.floor(L / TILE) * TILE));
      }
    }
    // every tile of the lap on both sides, the ones across each seam included
    for (const [k, set] of tiles.entries()) {
      for (let a = 0; a + TILE <= L; a += TILE) if (!set.has(a)) bad.push(`${k ? "left" : "right"} band: no tile at s ${a.toFixed(1)}`);
    }
    // one texel: no uv change across a triangle, so the sampler never leaves the top mip level
    expect(uvs.size).toBe(1);
    expect(bad.slice(0, 20)).toEqual([]);
  }, 600_000);
});

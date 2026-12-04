import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

describe("city art: painted arrows follow the traffic (issue #47)", () => {
  it("every arrow on the lap and round all the rings points the way its lane's vehicles drive", async () => {
    const { createTrack, validateCity } = await import("../../city");
    const { buildContext, CHUNK } = await import("./context");
    const { Bag, TS } = await import("./bag");
    const { buildRoadChunk } = await import("./road");
    const { buildGuides } = await import("./guides");
    const { buildRoundabout, ringsOf } = await import("./roundabouts");
    const { collectArrows, RING_CIRCULATION } = await import("./arrows");
    const { laneOffsetAt, laneWidthAt } = await import("../../game/lanes");
    const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
    const track = createTrack(city);
    const ctx = buildContext(city, track);
    const ts = new TS(track);
    const L = track.lapLength;
    const rings = ringsOf(ctx);
    expect(rings.length).toBe(13);

    // the route goes round every ring against its real circulation (clockwise on the map)
    for (const r of rings) {
      expect(r.dir).toBe(RING_CIRCULATION);
      const len = (((r.rb.passToS - r.rb.passFromS) % L) + L) % L;
      let cross = 0;
      for (let d = 0; d <= len; d += 2) {
        const f = track.frameAt((r.rb.passFromS + d) % L);
        const rx = f.x - r.rb.cx, rz = f.z - r.rb.cz;
        if (Math.hypot(rx, rz) < r.rb.rOuter + 1) cross += rx * f.tz - rz * f.tx;
      }
      expect(Math.sign(cross), r.rb.name ?? `${r.rb.cx},${r.rb.cz}`).toBe(-RING_CIRCULATION);
    }

    const arrows: Parameters<typeof collectArrows>[0] & object = [];
    collectArrows(arrows);
    try {
      for (const ring of rings) buildRoundabout(ctx, new Bag(), ring);
      for (let ci = 0; ci < Math.ceil(L / CHUNK); ci++) {
        const bag = new Bag();
        buildRoadChunk(ctx, bag, ts, ci * CHUNK, Math.min(L, (ci + 1) * CHUNK));
        buildGuides(ctx, bag, ts, ci * CHUNK, Math.min(L, (ci + 1) * CHUNK));
        bag.build(new THREE.Group());
      }
    } finally {
      collectArrows(null);
    }
    const byKind = (w: string): number => arrows.filter((a) => a.what === w).length;
    // none round a ring (they read as directions for the runner, pointing the wrong way)
    expect(byKind("ring")).toBe(0);
    expect(byKind("ring-lane")).toBe(0);
    expect(byKind("approach")).toBeGreaterThan(10);

    const bad: string[] = [];
    for (const a of arrows) {
      // on a ring's carriageway: the ring's circulation
      const ring = rings.find((r) => {
        const d = Math.hypot(a.x - r.rb.cx, a.z - r.rb.cz);
        return d > r.rb.rInner - 0.5 && d < r.rb.rOuter + 0.5;
      });
      if (ring) {
        const rx = a.x - ring.rb.cx, rz = a.z - ring.rb.cz;
        const turn = Math.sign(rx * a.uz - rz * a.ux);
        if (turn !== RING_CIRCULATION) bad.push(`${a.what} on ring ${ring.rb.name ?? ring.rb.cx} at ${a.x.toFixed(0)},${a.z.toFixed(0)} turns ${turn}`);
        continue;
      }
      // on a street: the flow of the runner's lane under it (or of the carriageway)
      const pr = track.project(a.x, a.z);
      const f = track.frameAt(pr.s);
      const along = Math.sign(a.ux * f.tx + a.uz * f.tz);
      const lay = track.layoutAt(pr.s);
      const k = lay.offsets.findIndex((_, i) => Math.abs(pr.lateral - laneOffsetAt(track, i, pr.s)) < laneWidthAt(track, i, pr.s) / 2);
      const flow = k >= 0 ? lay.flow[k]! : lay.carriageways.find((c) => pr.lateral > c.from && pr.lateral < c.to)?.flow ?? 0;
      if (k >= 0 && lay.kinds[k] !== "road") bad.push(`${a.what} at s=${pr.s.toFixed(1)} on a ${lay.kinds[k]} lane`);
      else if (flow !== along) bad.push(`${a.what} at s=${pr.s.toFixed(1)} lat ${pr.lateral.toFixed(1)} points ${along}, traffic ${flow}`);
    }
    expect(bad).toEqual([]);
  }, 600_000);
});

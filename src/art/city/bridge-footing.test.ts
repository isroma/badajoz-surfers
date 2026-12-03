import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

/** The city as the game builds it: ground, street network, then the drawn surface everything stands on. */
async function world() {
  const { createTrack, validateCity } = await import("../../city");
  const { buildContext, standOnGround } = await import("./context");
  const { buildGround } = await import("./ground");
  const { buildNetwork } = await import("./network");
  const { drawnSurface } = await import("./surface");
  const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
  const track = createTrack(city);
  const ctx = buildContext(city, track);
  const ground = buildGround(ctx);
  const network = buildNetwork(ctx, ground);
  const drawn = drawnSurface(ctx, ground.heightAt, network);
  standOnGround(ctx, drawn);
  /** On one of the route's river decks at s (a short deck is a culvert the streets meet at grade). */
  const deckAt = (s: number): boolean => city.meta.bridges.some((b) => b.length > 100 && s >= b.fromS && s <= b.toS);
  /** Inside the route's drawn span at (x, z) (on a deck: inside the railing). */
  const inSpan = (x: number, z: number): boolean => {
    const pr = track.project(x, z);
    const sp = ctx.routeSpan(pr.s);
    return Math.abs(pr.lateral) < 40 && pr.lateral > sp.lo && pr.lateral < sp.hi;
  };
  return { city, track, ctx, ground, network, drawn, deckAt, inSpan };
}

describe("city art: what stands by the river stands on solid ground", () => {
  it("no posted prop (lamp, sign, signal, bench, bin, shelter, the start sign) stands over the water or off its deck", async () => {
    const { track, ctx, ground, drawn, deckAt, inSpan } = await world();
    const { CHUNK } = await import("./context");
    const { Bag, TS } = await import("./bag");
    const { buildRoadChunk } = await import("./road");
    const { buildChunkDressing, recordFeet } = await import("./dressing");
    const { startSign } = await import("./landmarks");
    const ts = new TS(track);
    const feet: { x: number; z: number; y: number; what: string }[] = [];
    const log: { x: number; z: number; y: number }[] = [];
    recordFeet(log);
    try {
      for (let i = 0; i < ctx.nChunks; i++) {
        const s0 = i * CHUNK;
        const s1 = Math.min(track.lapLength, s0 + CHUNK);
        const bag = new Bag();
        const road = buildRoadChunk(ctx, bag, ts, s0, s1);
        for (const pass of ["road", "furniture"] as const) buildChunkDressing(ctx, bag, ts, i, s0, s1, road.edges, ground, pass);
      }
    } finally {
      recordFeet(null);
    }
    for (const f of log) feet.push({ ...f, what: "prop" });
    // the start sign: the feet of its posts are its lowest vertices
    const bag = new Bag();
    startSign(ctx, bag, ts);
    const g = new THREE.Group();
    bag.props.build(false, g);
    const v = new THREE.Vector3();
    const low: THREE.Vector3[] = [];
    g.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      const pos = (m.geometry as THREE.BufferGeometry).getAttribute("position");
      for (let k = 0; k < pos.count; k++) low.push(v.fromBufferAttribute(pos, k).clone());
    });
    expect(low.length).toBeGreaterThan(0);
    const yMin = Math.min(...low.map((p) => p.y));
    for (const p of low) if (p.y < yMin + 0.5) feet.push({ x: p.x, z: p.z, y: p.y, what: "start sign" });

    const bad: string[] = [];
    for (const f of feet) {
      const pr = track.project(f.x, f.z);
      const at = `${f.what} s=${pr.s.toFixed(0)} lat=${pr.lateral.toFixed(1)}`;
      if (ground.river.at(f.x, f.z) && !inSpan(f.x, f.z)) bad.push(`${at}: over the water`);
      else if (deckAt(pr.s) && Math.abs(pr.lateral) < 40 && !inSpan(f.x, f.z) && f.y > drawn(f.x, f.z) + 0.3) bad.push(`${at}: off the deck`);
      else if (f.y - drawn(f.x, f.z) > 0.3) bad.push(`${at}: ${(f.y - drawn(f.x, f.z)).toFixed(1)} m above the drawn ground`);
    }
    expect(bad.slice(0, 30)).toEqual([]);
  }, 300_000);
});

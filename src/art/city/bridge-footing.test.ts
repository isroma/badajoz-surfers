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

  it("no street surface lies over the river unless it is a bridge, and none ramps up to a route deck", async () => {
    const { city, track, ground, network, deckAt, inSpan } = await world();
    const { widthOf } = await import("./network");
    const bridges = city.streets.filter((st) => st.bridge);
    /** Within a bridge street's carriageway and pavements. */
    const onBridgeStreet = (x: number, z: number): boolean => bridges.some((st) => {
      const w = widthOf(st);
      for (let i = 0; i + 3 < st.pts.length; i += 2) {
        const ax = st.pts[i]!, az = st.pts[i + 1]!, dx = st.pts[i + 2]! - ax, dz = st.pts[i + 3]! - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) < w.road / 2 + w.walk + 1) return true;
      }
      return false;
    });
    network.updateMatrixWorld(true);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const bad = new Set<string>();
    network.traverse((m) => {
      if (!(m instanceof THREE.Mesh) || !["net-road", "net-pavements", "net-casing"].includes(m.name)) return;
      const geo = m.geometry as THREE.BufferGeometry;
      const pos = geo.getAttribute("position");
      const n = geo.index ? geo.index.count : pos.count;
      for (let k = 0; k + 2 < n; k += 3) {
        const ix = (q: number): number => (geo.index ? geo.index.getX(q) : q);
        a.fromBufferAttribute(pos, ix(k)).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(pos, ix(k + 1)).applyMatrix4(m.matrixWorld);
        c.fromBufferAttribute(pos, ix(k + 2)).applyMatrix4(m.matrixWorld);
        const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
        if (Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) < 1e-4) continue; // vertical faces
        const pr = track.project(x, z);
        const at = `${m.name} s=${pr.s.toFixed(0)} lat=${pr.lateral.toFixed(0)}`;
        if (ground.river.at(x, z) && !onBridgeStreet(x, z)) bad.add(`${at}: over the river`);
        // beside a route deck a street lies on its own ground (its pavements may stand up to ~2 m
        // over a steep bank across it: the street follows the ground along its centre line), it
        // never ramps up towards the deck; under one, well below it
        const deck = deckAt(pr.s) && Math.abs(pr.lateral) < 60 && !onBridgeStreet(x, z);
        if (!deck) continue;
        if (inSpan(x, z) ? y > track.frameAt(pr.s).h - 3 : y - ground.heightAt(x, z) > 2.5) bad.add(`${at}: ${y.toFixed(1)} m, ground ${ground.heightAt(x, z).toFixed(1)}, deck ${track.frameAt(pr.s).h.toFixed(1)}`);
      }
    });
    expect([...bad].slice(0, 30)).toEqual([]);
  }, 300_000);
});

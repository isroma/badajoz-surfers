import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

describe("side-street mouths (issue #47: junctions that did not follow the map)", () => {
  it("where a street with a carriageway meets the route, no raised pavement or median of the route lies across it, and its mouth is carriageway", async () => {
    const { createTrack, validateCity } = await import("../../city");
    const { buildContext, CHUNK } = await import("./context");
    const { Bag, TS } = await import("./bag");
    const { buildRoadChunk } = await import("./road");
    const { mouthsOf, mouthKeep, MOUTH_CORNER } = await import("./mouths");
    const { onAnyCarriageway } = await import("./roundabouts");
    const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
    const track = createTrack(city);
    const ctx = buildContext(city, track);
    const ts = new TS(track);
    const L = track.lapLength;
    const mouths = mouthsOf(ctx);
    expect(mouths.length).toBeGreaterThan(25);
    /** The mouth whose inner part (corners and 0.3 m off the kept lanes excluded) holds (s, l). */
    const inner = (s: number, l: number): string | null => {
      for (const m of mouths) {
        if (s < m.from + MOUTH_CORNER || s > m.to - MOUTH_CORNER) continue;
        if (m.through === true) continue;
        if (m.median) {
          if (track.layoutAt(s).median.some((md) => l > md.from + 0.3 && l < md.to - 0.3)) return `the median gap for ${m.name ?? "unnamed"} (${m.osmWay}) at s ${m.s.toFixed(0)}`;
          continue;
        }
        if (Math.sign(l) !== m.side) continue;
        const k = mouthKeep(track.layoutAt(s), m.side);
        const sp = ctx.routeSpan(s);
        if (m.side > 0 ? l > k + 0.3 && l < sp.hi - 0.3 : l < k - 0.3 && l > sp.lo + 0.3) return `${m.name ?? "unnamed"} (${m.osmWay}) at s ${m.s.toFixed(0)}`;
      }
      return null;
    };
    const bad = new Set<string>();
    const chunks = new Set<number>();
    for (const m of mouths) for (let s = m.from; s <= m.to; s += CHUNK / 2) chunks.add(Math.floor((((s % L) + L) % L) / CHUNK));
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const ci of chunks) {
      const bag = new Bag();
      buildRoadChunk(ctx, bag, ts, ci * CHUNK, Math.min(L, (ci + 1) * CHUNK));
      const g = bag.build(new THREE.Group());
      g.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const pos = (o.geometry as THREE.BufferGeometry).getAttribute("position");
        for (let t = 0; t + 2 < pos.count; t += 3) {
          for (let k = 0; k < 3; k++) v[k]!.fromBufferAttribute(pos, t + k);
          const cx = (v[0]!.x + v[1]!.x + v[2]!.x) / 3, cy = (v[0]!.y + v[1]!.y + v[2]!.y) / 3, cz = (v[0]!.z + v[1]!.z + v[2]!.z) / 3;
          const pr = track.project(cx, cz, ci * CHUNK + CHUNK / 2);
          const where = inner(pr.s, pr.lateral);
          if (!where) continue;
          // raised: a pavement top or a kerb top (flat triangles above the route's road level)
          const flat = Math.abs(new THREE.Vector3().subVectors(v[1]!, v[0]!).cross(new THREE.Vector3().subVectors(v[2]!, v[0]!)).normalize().y) > 0.9;
          if (flat && cy - track.frameAt(pr.s).h > 0.1) bad.add(`raised ground across ${where}`);
        }
      });
    }
    // props keep off the mouth: it counts as carriageway
    for (const m of mouths) {
      if (m.median || m.through === true) continue;
      const s = (m.from + m.to) / 2;
      const k = mouthKeep(track.layoutAt(s), m.side);
      const sp = ctx.routeSpan(s);
      const l = m.side > 0 ? (k + sp.hi) / 2 : (k + sp.lo) / 2;
      if (Math.abs(sp[m.side > 0 ? "hi" : "lo"] - k) < 1) continue;
      const fr = track.frameAt(((s % L) + L) % L);
      if (!onAnyCarriageway(ctx, fr.x + fr.nx * l, fr.z + fr.nz * l, 0)) bad.add(`not carriageway: ${m.name ?? "unnamed"} at s ${m.s.toFixed(0)}`);
    }
    expect([...bad].slice(0, 30)).toEqual([]);
  }, 600_000);
});

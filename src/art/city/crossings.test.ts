import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

describe("city art: pavement lanes cross carriageways on zebras (issue #47)", () => {
  it("every side-street mouth and ring arm a pavement lane crosses has a zebra under the lane, and no lane line runs through one", async () => {
    const { createTrack, validateCity } = await import("../../city");
    const { buildContext, CHUNK } = await import("./context");
    const { Bag, TS } = await import("./bag");
    const { buildBorders } = await import("./borders");
    const { mouthsOf } = await import("./mouths");
    const { onCrossing, PITCH } = await import("./crossings");
    const { laneOffsetAt, laneWidthAt } = await import("../../game/lanes");
    const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
    const track = createTrack(city);
    const ctx = buildContext(city, track);
    const ts = new TS(track);
    const L = track.lapLength;

    // every mouth on the side of a pavement lane: a crossing under it
    const missing: string[] = [];
    let crossed = 0;
    for (const m of mouthsOf(ctx)) {
      if (m.median || m.through === true) continue;
      const s = (m.from + m.to) / 2;
      const lay = track.layoutAt(((s % L) + L) % L);
      const k = m.side > 0 ? 2 : 0;
      if (lay.kinds[k] === "road") continue;
      crossed++;
      if (!onCrossing(ctx, s, laneOffsetAt(track, k, s))) missing.push(`${m.name ?? "unnamed"} at s ${m.s.toFixed(0)}`);
    }
    expect(crossed).toBeGreaterThan(10);
    expect(missing).toEqual([]);
    // a main road crossing a pedestrian stretch runs on across it, on a zebra under all three lanes
    // (Avenida Entrepuentes between Puerta de Palmas and Puente de Palmas)
    const js = city.junctions.filter((j) => j.name === "Avenida Entrepuentes" && track.layoutAt(j.s).carriageways.length === 0);
    expect(js.length).toBeGreaterThan(0);
    const mains = mouthsOf(ctx).filter((m) => m.through === true && js.some((j) => m.from < j.s && m.to > j.s));
    expect(mains.length).toBe(1);
    for (const m of mains) for (let k = 0; k < 3; k++) expect(onCrossing(ctx, (m.from + m.to) / 2, laneOffsetAt(track, k, (m.from + m.to) / 2))).toBe(true);

    // the lap's crossings (1 m steps) and the white lines along the route in the borders' paint
    let zebraMetres = 0;
    const runs = [0, 0, 0];
    const long = new Set<string>();
    for (let s = 0; s < L; s += PITCH) {
      const lay = track.layoutAt(s);
      for (let k = 0; k < 3; k++) {
        const on = lay.kinds[k] !== "road" && onCrossing(ctx, s, laneOffsetAt(track, k, s));
        if (on) zebraMetres++;
        runs[k] = on ? runs[k]! + PITCH : 0;
        // a zebra crosses a carriageway: it never runs along one (a shared street, a road the lap follows)
        if (runs[k]! > 30) long.add(`lane ${k} from s ${(s - runs[k]!).toFixed(0)}`);
      }
    }
    expect(zebraMetres).toBeGreaterThan(50);
    expect([...long].slice(0, 10)).toEqual([]);
    const through: string[] = [];
    const v = new THREE.Vector3();
    for (let ci = 0; ci < Math.ceil(L / CHUNK); ci++) {
      const bag = new Bag();
      buildBorders(ctx, bag, ts, ci * CHUNK, Math.min(L, (ci + 1) * CHUNK));
      const g = bag.build(new THREE.Group());
      g.updateMatrixWorld(true);
      g.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mat = o.material as THREE.Material;
        if (!mat.polygonOffset) return; // paint only
        const pos = (o.geometry as THREE.BufferGeometry).getAttribute("position");
        const idx = (o.geometry as THREE.BufferGeometry).index;
        const n = (idx ? idx.count : pos.count) / 3;
        for (let t = 0; t < n; t++) {
          const P = [0, 1, 2].map((j) => {
            v.fromBufferAttribute(pos, idx ? idx.getX(t * 3 + j) : t * 3 + j).applyMatrix4(o.matrixWorld);
            return track.project(v.x, v.z, ci * CHUNK + CHUNK / 2);
          });
          const ds = Math.max(...P.map((p) => p.s)) - Math.min(...P.map((p) => p.s));
          const dl = Math.max(...P.map((p) => p.lateral)) - Math.min(...P.map((p) => p.lateral));
          if (dl > 0.2 || ds < 0.3) continue; // separators: thin lines along the route
          const cs = (P[0]!.s + P[1]!.s + P[2]!.s) / 3, cl = (P[0]!.lateral + P[1]!.lateral + P[2]!.lateral) / 3;
          // (between two lanes: the bars on either side of the line)
          const lay = track.layoutAt(cs);
          const near = lay.offsets.map((_, k) => k).filter((k) => Math.abs(cl - laneOffsetAt(track, k, cs)) < laneWidthAt(track, k, cs) / 2 + 0.6);
          if (near.some((k) => onCrossing(ctx, cs, laneOffsetAt(track, k, cs))) && onCrossing(ctx, cs, cl + 0.4) && onCrossing(ctx, cs, cl - 0.4)) through.push(`line at s ${cs.toFixed(1)} lat ${cl.toFixed(1)}`);
        }
      });
    }
    expect(through.slice(0, 20)).toEqual([]);
  }, 600_000);
});

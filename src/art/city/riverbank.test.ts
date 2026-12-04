import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

/** The city as the game builds it: ground, then the street network on it. */
async function world() {
  const { createTrack, validateCity } = await import("../../city");
  const { buildContext } = await import("./context");
  const { buildGround, isRiver } = await import("./ground");
  const { buildNetwork } = await import("./network");
  const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
  const track = createTrack(city);
  const ctx = buildContext(city, track);
  const ground = buildGround(ctx);
  const network = buildNetwork(ctx, ground);
  // the river's outline, for the distance from a point to the shore
  const edges: [number, number, number, number][] = [];
  for (const a of city.water.filter(isRiver)) {
    for (const ring of [a.ring, ...(a.holes ?? [])]) {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        edges.push([ring[i * 2]!, ring[i * 2 + 1]!, ring[j * 2]!, ring[j * 2 + 1]!]);
      }
    }
  }
  const shoreDist = (x: number, z: number): number => {
    let best = Infinity;
    for (const [ax, az, bx, bz] of edges) {
      const ex = bx - ax, ez = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
    }
    return best;
  };
  return { city, track, ctx, ground, network, shoreDist };
}

/** Every vertex of the meshes named `names` under `root`, in world space. */
function vertices(root: THREE.Object3D, names: readonly string[]): THREE.Vector3[] {
  root.updateMatrixWorld(true);
  const out: THREE.Vector3[] = [];
  const seen = new Set<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
  root.traverse((m) => {
    if (!(m instanceof THREE.Mesh) || !names.includes(m.name)) return;
    const pos = (m.geometry as THREE.BufferGeometry).getAttribute("position");
    if (seen.has(pos)) return; // the terrain blocks share one position buffer
    seen.add(pos);
    for (let k = 0; k < pos.count; k++) out.push(new THREE.Vector3().fromBufferAttribute(pos, k).applyMatrix4(m.matrixWorld));
  });
  return out;
}

describe("city art: the river frontage", () => {
  it("land outside the river is drawn above the water (a clean shoreline, no flooded banks)", async () => {
    const { ctx, ground, shoreDist } = await world();
    const wl = ctx.waterLevel;
    const bad: string[] = [];
    for (const v of vertices(ground.group, ["terrain"])) {
      if (ground.river.at(v.x, v.z)) continue;
      const d = shoreDist(v.x, v.z);
      if (d < 3) continue; // the outline itself (the 20 m grid's vertices are not on it)
      // within the river grid's reach (it draws water a cell past the shore) the land stands clear
      // of the water; farther away it is never below it
      const min = d < 40 ? wl + 0.1 : wl - 0.01;
      if (v.y < min) bad.push(`(${v.x.toFixed(0)}, ${v.z.toFixed(0)}) ${(v.y - wl).toFixed(2)} m, ${d.toFixed(0)} m from the shore`);
    }
    expect(bad.slice(0, 30)).toEqual([]);
  }, 300_000);

  it("streets on the banks lie on the ground: no street surface stands metres above it", async () => {
    const { city, track, ctx, ground, network, shoreDist } = await world();
    const { deckNear, widthOf } = await import("./network");
    const bridges = city.streets.filter((st) => st.bridge);
    /** Within a bridge street's carriageway and pavements (a bridge stands over the ground). */
    const onBridgeStreet = (x: number, z: number): boolean => bridges.some((st) => {
      const w = widthOf(st);
      for (let i = 0; i + 3 < st.pts.length; i += 2) {
        const ax = st.pts[i]!, az = st.pts[i + 1]!, dx = st.pts[i + 2]! - ax, dz = st.pts[i + 3]! - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) < w.road / 2 + w.walk + 1) return true;
      }
      return false;
    });
    const bad: string[] = [];
    for (const v of vertices(network, ["net-road", "net-pavements", "net-casing"])) {
      if (shoreDist(v.x, v.z) > 80 || ground.river.at(v.x, v.z)) continue;
      // a street eased up to the route's own height near it is the route's business, not the bank's
      const pr = track.project(v.x, v.z);
      if (Math.abs(pr.lateral) < 30 && deckNear(ctx, v.x, v.z) === null) continue;
      if (onBridgeStreet(v.x, v.z)) continue;
      // (the ground is a 20 m grid: on the steepest banks a pavement's edge may still stand a
      // little over the triangle under it)
      const over = v.y - ground.heightAt(v.x, v.z);
      if (over > 0.8) bad.push(`s=${pr.s.toFixed(0)} lat=${pr.lateral.toFixed(0)} (${v.x.toFixed(0)}, ${v.z.toFixed(0)}): ${over.toFixed(2)} m over the ground`);
    }
    expect(bad.slice(0, 30)).toEqual([]);
  }, 300_000);
});

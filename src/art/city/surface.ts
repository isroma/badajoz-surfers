/**
 * The height of the drawn surface at a point: what the player sees there, in this order: the
 * route's own carriageway or pavement inside its span, a roundabout junction's ground, a side
 * street, pavement or plaza (read back from the network meshes on a 1 m raster near the route),
 * else the terrain mesh. It is the one rule for the foot of a wall and for everything placed
 * against one (doors, shop fronts, signs, terraces), so walls neither float on a skirt above lower
 * ground nor bury their doors in a higher street.
 */
import * as THREE from "three";
import type { CityCtx } from "./context";
import { KERB } from "./road";
import { junctionRingAt, partitionOf, SURF_DY } from "./junctions";
import { newFrame } from "./track";

const TILE = 32;
/** Raster tiles reach this far from the route's centre line (the buildings that get façade detail and more). */
const REACH = 80;
/** Network meshes that are ground (not paint). */
const SURFACES = new Set(["net-casing", "net-road", "net-pavements", "plazas"]);

const key = (tx: number, tz: number): number => (tx + 4096) * 8192 + (tz + 4096);

export function drawnSurface(ctx: CityCtx, terrainAt: (x: number, z: number) => number, network: THREE.Object3D): (x: number, z: number) => number {
  const tr = ctx.track;
  const f = newFrame();
  // the tiles near the route, then the network's ground triangles rasterised into them (highest wins)
  const tiles = new Map<number, Float32Array>();
  for (let s = 0; s < tr.lapLength; s += 8) {
    tr.frameAt(s, f);
    for (let l = -REACH; l <= REACH; l += TILE / 2) {
      const k = key(Math.floor((f.x + f.nx * l) / TILE), Math.floor((f.z + f.nz * l) / TILE));
      if (!tiles.has(k)) tiles.set(k, new Float32Array(TILE * TILE).fill(NaN));
    }
  }
  const put = (x: number, z: number, y: number): void => {
    const tx = Math.floor(x / TILE);
    const tz = Math.floor(z / TILE);
    const t = tiles.get(key(tx, tz));
    if (!t) return;
    const i = (Math.floor(z) - tz * TILE) * TILE + (Math.floor(x) - tx * TILE);
    if (!(t[i]! >= y)) t[i] = y;
  };
  network.updateMatrixWorld(true);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  network.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !SURFACES.has(o.name)) return;
    const geo = o.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute("position");
    const idx = geo.index;
    const n = idx ? idx.count : pos.count;
    for (let k = 0; k + 2 < n; k += 3) {
      const ia = idx ? idx.getX(k) : k;
      const ib = idx ? idx.getX(k + 1) : k + 1;
      const ic = idx ? idx.getX(k + 2) : k + 2;
      a.fromBufferAttribute(pos, ia).applyMatrix4(o.matrixWorld);
      b.fromBufferAttribute(pos, ib).applyMatrix4(o.matrixWorld);
      c.fromBufferAttribute(pos, ic).applyMatrix4(o.matrixWorld);
      const det = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
      if (Math.abs(det) < 1e-4) continue; // kerb faces and other vertical pieces
      // cell centres inside the triangle (barycentric), at the triangle's height there
      for (let z = Math.floor(Math.min(a.z, b.z, c.z)) + 0.5; z <= Math.max(a.z, b.z, c.z); z++) {
        for (let x = Math.floor(Math.min(a.x, b.x, c.x)) + 0.5; x <= Math.max(a.x, b.x, c.x); x++) {
          const u = ((b.x - x) * (c.z - z) - (c.x - x) * (b.z - z)) / det;
          const v = ((c.x - x) * (a.z - z) - (a.x - x) * (c.z - z)) / det;
          const w = 1 - u - v;
          if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
          put(x, z, a.y * u + b.y * v + c.y * w);
        }
      }
    }
  });
  return (x, z) => {
    const tx = Math.floor(x / TILE);
    const tz = Math.floor(z / TILE);
    const tile = tiles.get(key(tx, tz));
    // away from the route there is only the terrain (and far streets drawn flat on it)
    if (!tile) return terrainAt(x, z);
    const pr = tr.project(x, z);
    const span = ctx.routeSpan(pr.s);
    if (pr.lateral > span.lo && pr.lateral < span.hi) {
      tr.frameAt(pr.s, f);
      const lay = tr.layoutAt(pr.s);
      const onRoad = lay.carriageways.some((cw) => pr.lateral > cw.from && pr.lateral < cw.to);
      return f.h + (onRoad || lay.carriageways.length === 0 ? 0 : KERB);
    }
    const ring = junctionRingAt(ctx, x, z);
    if (ring) {
      const p = partitionOf(ctx, ring);
      const k = p.label(x, z);
      if (k !== 0) return p.height(x, z) + (SURF_DY[k] ?? 0);
    }
    const y = tile[(Math.floor(z) - tz * TILE) * TILE + (Math.floor(x) - tx * TILE)]!;
    return Number.isNaN(y) ? terrainAt(x, z) : Math.max(y, terrainAt(x, z));
  };
}

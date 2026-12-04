/**
 * The real city of Badajoz round the lap, streamed by route chunks.
 *
 * Permanent layers (built in `preload`, or on the first update): terrain + river, every building
 * extruded with facades, the street network, far trees, landmarks and bridges (the skyline).
 * Route chunks (CHUNK m of s): the road surface and markings, building relief and shop signs,
 * detailed trees, street furniture. Chunks within [s - BEHIND, s + AHEAD] are built nearest first
 * under a per-frame time budget, and disposed when they fall out of range.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CityScenery } from "../../contracts";
import type { CityData } from "../../city/data";
import { cityAtmosphere, refreshEnvironment } from "./atmosphere";
import { Bag, TS } from "./bag";
import { buildAllBuildings } from "./buildings";
import { buildContext, CHUNK, standOnGround, type CityCtx } from "./context";
import { drawnSurface } from "./surface";
import { buildGround, type GroundLayer } from "./ground";
import { buildRoadChunk, type EdgeSample } from "./road";
import { animateSigns, prewarmReliefText, setWindowDetail } from "./relief";
import { buildGuides, prewarmGuideText } from "./guides";
import { buildBorders, prewarmBorders } from "./borders";
import { allCityMaterials, lightPoolMaterial, setPoolsAllowed } from "./cmats";
import { CLOTH, COOLLIT, FAR, GLASS, GLOW, NET, PAINT, SOLID, WARMLIT } from "../materials";
import { U, clearChunkMask, setChunkMasked } from "./shared";
import type { Track } from "./track";
import { buildNetwork } from "./network";
import { buildChunkDressing, buildPermanentDressing, prewarmDressingText, setNightDressing, type DressingPass } from "./dressing";
import { buildLandmarks } from "./landmarks";

export interface CityStats {
  chunks: number;
  built: number;
  lastBuildMs: number;
  buildMs: Map<number, number>;
  tris: Map<number, number>;
}

let AHEAD = 300;
const BEHIND = 90;
const KEEP_AHEAD = 620;
const KEEP_BEHIND = 160;
/** Chunks this close get the full dressing (trees, relief, furniture); farther ones only the road. */
let NEAR_AHEAD = 160;
const NEAR_BEHIND = 70;
const BUDGET_MS = 4;
/** Permanent meshes farther than this (beyond the fog) are hidden. */
const CULL_FAR = 720;

export interface CityInternals extends CityScenery {
  ctx: CityCtx;
  ground: GroundLayer | null;
  stats: CityStats;
  chunkGroup(i: number): THREE.Group | undefined;
  /** Build one chunk synchronously (stats views). */
  buildChunkNow(i: number): number;
  /** Drop every chunk outside the wanted range round s (no hysteresis; leak test). */
  trim(s: number): void;
}

/** Merge a chunk's meshes per material (road pass + detail passes): fewer draw calls. */
function mergeChunk(g: THREE.Group): void {
  // per material and per shadow role: the road surfaces stay out of the shadow pass
  const byMat = new Map<string, { mat: THREE.Material; cast: boolean; meshes: THREE.Mesh[] }>();
  g.traverse((o) => {
    if (o instanceof THREE.Mesh && !Array.isArray(o.material)) {
      const key = `${o.material.uuid}-${o.castShadow}`;
      const e = byMat.get(key) ?? { mat: o.material, cast: o.castShadow, meshes: [] as THREE.Mesh[] };
      e.meshes.push(o);
      byMat.set(key, e);
    }
  });
  for (const { mat, cast, meshes } of byMat.values()) {
    if (meshes.length < 2) continue;
    const geos = meshes.map((m) => m.geometry as THREE.BufferGeometry);
    const names = Object.keys(geos[0]!.attributes);
    if (!geos.every((q) => Object.keys(q.attributes).length === names.length && names.every((n) => q.getAttribute(n) !== undefined) && !q.index)) continue;
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    merged.userData["perInstance"] = true;
    for (const m of meshes) {
      (m.geometry as THREE.BufferGeometry).dispose();
      m.removeFromParent();
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = cast;
    mesh.receiveShadow = mat.userData["receive"] !== false;
    g.add(mesh);
  }
  for (const c of [...g.children]) if (c instanceof THREE.Group && c.children.length === 0) c.removeFromParent();
}

export function createCity(city: CityData, track: Track): CityInternals {
  const root = new THREE.Group();
  root.name = "city";
  const ctx = buildContext(city, track);
  const ts = new TS(track);
  const chunks = new Map<number, THREE.Group>();
  const fullChunks = new Set<number>();
  const chunkRoot = new THREE.Group();
  chunkRoot.name = "chunks";
  root.add(chunkRoot);
  let permanent: THREE.Group | null = null;
  const cullList: { o: THREE.Object3D; c: THREE.Vector3; r: number; max: number }[] = [];
  const camPos = new THREE.Vector3();
  let ground: GroundLayer | null = null;
  const stats: CityStats = { chunks: ctx.nChunks, built: 0, lastBuildMs: 0, buildMs: new Map(), tris: new Map() };
  let t0 = performance.now();
  let lastLap = -1;
  clearChunkMask();

  const ensurePermanent = (): void => {
    if (permanent) return;
    permanent = new THREE.Group();
    permanent.name = "permanent";
    ground = buildGround(ctx);
    const gl = ground;
    ctx.greenAt = (x, z) => gl.green.at(x, z) !== null;
    permanent.add(ground.group);
    // the streets and plazas first: buildings stand on the drawn surface they make
    const network = buildNetwork(ctx, ground);
    permanent.add(network);
    // the ground receives the sun's shadows but never casts: it stays out of the shadow pass
    for (const layer of [ground.group, network]) layer.traverse((o) => (o.castShadow = false));
    standOnGround(ctx, drawnSurface(ctx, gl.heightAt, network));
    const buildings = buildAllBuildings(ctx);
    permanent.add(buildings);
    permanent.add(buildPermanentDressing(ctx, ground));
    const landmarks = buildLandmarks(ctx, ground);
    // the roundabouts are ground (rings, islands, kerbs): out of the shadow pass
    landmarks.traverse((o) => {
      if (o.name.startsWith("roundabouts")) o.traverse((c) => (c.castShadow = false));
    });
    permanent.add(landmarks);
    permanent.traverse((o) => {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    });
    root.add(permanent);
    // distance culling list (bounding spheres in world space)
    permanent.updateMatrixWorld(true);
    permanent.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const geo = o.geometry as THREE.BufferGeometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      const sph = geo.boundingSphere!.clone().applyMatrix4(o.matrixWorld);
      if (sph.radius > 2500) return;
      const detail = o.parent?.name.endsWith("-detail") ?? false;
      const tree = o.name === "trees";
      const terrain = o.name === "terrain";
      // the long bridges are one big mesh each: hide them a little earlier than the 720 m default
      const bridge = o.parent?.name.startsWith("puente-") ?? false;
      cullList.push({ o, c: sph.center, r: sph.radius, max: detail ? 260 : tree ? 360 : terrain ? 500 : bridge ? 480 : CULL_FAR });
    });
  };

  const edgesOf = new Map<number, EdgeSample[]>();
  /** Build a chunk's road (pass "road") or add its detail (pass "detail"). */
  const DETAIL_PASSES: (DressingPass | "merge")[] = ["furniture", "relief", "relief2", "merge"];
  const detailDone = new Map<number, number>();
  /** Build a chunk's road (pass "road") or its next detail pass (trees, furniture, relief: one per call, so no frame does too much). */
  const buildChunk = (i: number, pass: "road" | "detail" = "road"): number => {
    const start = performance.now();
    const s0 = i * CHUNK;
    const s1 = Math.min(track.lapLength, s0 + CHUNK);
    const bag = new Bag();
    let g = chunks.get(i);
    if (pass === "road" || !g) {
      g = new THREE.Group();
      g.name = `chunk-${i}`;
      const road = buildRoadChunk(ctx, bag, ts, s0, s1);
      edgesOf.set(i, road.edges);
      if (ground) buildChunkDressing(ctx, bag, ts, i, s0, s1, road.edges, ground, "road");
      buildGuides(ctx, bag, ts, s0, s1);
      buildBorders(ctx, bag, ts, s0, s1);
      bag.build(g);
      // the road pass (surfaces, kerbs, lamps) casts no shadows: half the shadow-pass draw calls
      for (const c of g.children) c.castShadow = false;
      chunkRoot.add(g);
      chunks.set(i, g);
    } else {
      const step = detailDone.get(i) ?? 0;
      const dp = DETAIL_PASSES[step] ?? "merge";
      if (dp === "merge") mergeChunk(g);
      else {
        const d = new THREE.Group();
        d.name = `chunk-${i}-${dp}`;
        if (ground) buildChunkDressing(ctx, bag, ts, i, s0, s1, edgesOf.get(i) ?? [], ground, dp);
        bag.build(d);
        g.add(d);
      }
      detailDone.set(i, step + 1);
      if (step + 1 >= DETAIL_PASSES.length) fullChunks.add(i);
    }
    g.updateMatrixWorld(true);
    const ms = performance.now() - start;
    stats.buildMs.set(i, Math.max(ms, pass === "detail" ? stats.buildMs.get(i) ?? 0 : 0));
    stats.tris.set(i, (pass === "detail" ? stats.tris.get(i) ?? 0 : 0) + bag.triangles);
    stats.built++;
    stats.lastBuildMs = ms;
    return ms;
  };

  const dropChunk = (i: number): void => {
    const g = chunks.get(i);
    if (!g) return;
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const geo = o.geometry as THREE.BufferGeometry;
        if (geo.userData["perInstance"] === true) geo.dispose();
      }
    });
    g.removeFromParent();
    chunks.delete(i);
    edgesOf.delete(i);
    detailDone.delete(i);
    fullChunks.delete(i);
    setChunkMasked(i, false);
  };

  const n = ctx.nChunks;
  const rel = (i: number, s: number): number => {
    // signed distance (in s) from s to the chunk's nearest edge, wrapped
    const L = track.lapLength;
    const a = i * CHUNK;
    let d = a - s;
    d = ((d % L) + L) % L;
    if (d > L / 2) d -= L;
    return d;
  };
  const wanted = (s: number, ahead: number, behind: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const d = rel(i, s);
      if (d + CHUNK > -behind && d < ahead) out.push(i);
    }
    return out.sort((p, q) => Math.abs(rel(p, s) + CHUNK / 2) * (rel(p, s) < 0 ? 2 : 1) - Math.abs(rel(q, s) + CHUNK / 2) * (rel(q, s) < 0 ? 2 : 1));
  };

  const applyLap = (lap: number): void => {
    if (lap === lastLap) return;
    lastLap = lap;
    const night = lap % 2 === 0;
    U.uNight.value = night ? 1 : 0;
    setNightDressing(night);
  };

  const api: CityInternals = {
    root,
    ctx,
    get ground() {
      return ground;
    },
    stats,
    chunkGroup: (i) => chunks.get(i),
    buildChunkNow: (i) => {
      ensurePermanent();
      dropChunk(i);
      let ms = buildChunk(i, "road");
      while (!fullChunks.has(i)) ms += buildChunk(i, "detail");
      return ms;
    },
    trim(s) {
      const keep = new Set(wanted(s, AHEAD, BEHIND));
      for (const i of [...chunks.keys()]) if (!keep.has(i)) dropChunk(i);
      for (const i of [...detailDone.keys()]) {
        const d = rel(i, s);
        if (!(d + CHUNK > -NEAR_BEHIND && d < NEAR_AHEAD)) dropChunk(i);
      }
    },
    update(s, lap, camera, alsoKeepS) {
      const now = performance.now();
      camera.getWorldPosition(camPos);
      for (const e of cullList) e.o.visible = e.c.distanceTo(camPos) - e.r < e.max;
      U.uTime.value = (now - t0) / 1000;
      animateSigns(U.uTime.value, lap % 2 === 0);
      applyLap(lap);
      refreshEnvironment(cityAtmosphere(track.zoneAt(s).id, lap));
      if (!permanent) {
        ensurePermanent();
        return;
      }
      // unload
      // keep the menu's start area built while the run starts elsewhere (alsoKeepS)
      const pinned = alsoKeepS === undefined ? null : new Set(wanted(alsoKeepS, AHEAD, BEHIND));
      for (const i of [...chunks.keys()]) {
        const d = rel(i, s);
        if ((d + CHUNK < -KEEP_BEHIND || d > KEEP_AHEAD) && !pinned?.has(i)) dropChunk(i);
      }
      // load, nearest first, within the time budget; upgrade chunks coming near to full dressing
      const start = performance.now();
      for (const i of wanted(s, AHEAD, BEHIND)) {
        const d = rel(i, s);
        const full = d + CHUNK > -NEAR_BEHIND && d < NEAR_AHEAD;
        if (!chunks.has(i)) buildChunk(i, "road");
        else if (full && !fullChunks.has(i)) buildChunk(i, "detail");
        else continue;
        if (performance.now() - start > BUDGET_MS) break;
      }
      // while the menu is idle, bring the pinned start area up to full detail with the spare
      // budget, so "Jugar" starts with everything built (no slices during the countdown)
      if (alsoKeepS !== undefined && performance.now() - start < BUDGET_MS) {
        for (const i of wanted(alsoKeepS, AHEAD, BEHIND)) {
          const d = rel(i, alsoKeepS);
          const full = d + CHUNK > -NEAR_BEHIND && d < NEAR_AHEAD;
          if (!chunks.has(i)) buildChunk(i, "road");
          else if (full && !fullChunks.has(i)) buildChunk(i, "detail");
          else continue;
          if (performance.now() - start > BUDGET_MS) break;
        }
      }
    },
    atmosphereAt(s, lap) {
      return cityAtmosphere(track.zoneAt(s).id, lap);
    },
    preload(s, lap) {
      applyLap(lap);
      ensurePermanent();
      for (const i of wanted(s, AHEAD, BEHIND)) {
        const d = rel(i, s);
        const full = d + CHUNK > -NEAR_BEHIND && d < NEAR_AHEAD;
        if (!chunks.has(i)) buildChunk(i, "road");
        while (full && !fullChunks.has(i)) buildChunk(i, "detail");
      }
    },
    setQuality(level) {
      AHEAD = [300, 260, 220, 180][level] ?? 300;
      NEAR_AHEAD = [160, 130, 100, 70][level] ?? 160;
      setPoolsAllowed(level < 2);
      setWindowDetail(level < 3);
      lightPoolMaterial().visible = level < 2 && lastLap % 2 === 0;
    },
    async prewarm(renderer, camera, s = 0, lap = 1) {
      api.preload(s, lap);
      // every text of the lap into the atlas straight from the data, then only the start area too
      prewarmReliefText(ctx);
      prewarmDressingText(ctx);
      prewarmGuideText();
      prewarmBorders();
      for (const i of wanted(0, AHEAD, BEHIND)) {
        if (!chunks.has(i)) buildChunk(i, "road");
      }
      // compile in the engine's scene (its lights and fog decide the shader variants)
      let scene: THREE.Object3D | null = root;
      while (scene && !(scene instanceof THREE.Scene)) scene = scene.parent;
      const parent = root.parent;
      const tmp = new THREE.Scene();
      if (!scene) tmp.add(root);
      // one tiny mesh per shared material the chunks may use (parked cars' paint and glass, cloth,
      // floodlit landmarks…), so a chunk streamed in mid-run never meets an uncompiled program
      const staging = new THREE.Group();
      const tri = new THREE.BufferGeometry();
      tri.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, -5, 0.01, 0, -5, 0, 0.01, -5], 3));
      tri.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
      tri.setAttribute("color", new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
      tri.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
      for (const m of new Set<THREE.Material>([...allCityMaterials(), SOLID, FAR, GLOW, GLASS, PAINT, CLOTH, NET, WARMLIT, COOLLIT])) {
        const mesh = new THREE.Mesh(tri, m);
        mesh.frustumCulled = false;
        staging.add(mesh);
      }
      camera.updateMatrixWorld(true);
      staging.applyMatrix4(camera.matrixWorld);
      (scene ?? tmp).add(staging);
      root.updateMatrixWorld(true);
      staging.updateMatrixWorld(true);
      await renderer.compileAsync(scene ?? tmp, camera);
      staging.removeFromParent();
      tri.dispose();
      for (const m of allCityMaterials()) {
        const map = (m as THREE.MeshBasicMaterial).map;
        if (map) renderer.initTexture(map);
      }
      if (!scene) {
        tmp.remove(root);
        if (parent) parent.add(root);
      }
    },
    dispose() {
      for (const i of [...chunks.keys()]) dropChunk(i);
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const geo = o.geometry as THREE.BufferGeometry;
          if (geo.userData["perInstance"] === true) geo.dispose();
        }
      });
      root.removeFromParent();
      clearChunkMask();
      t0 = 0;
    },
  };
  return api;
}

export { configureRenderer } from "./atmosphere";

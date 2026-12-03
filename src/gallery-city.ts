/**
 * Gallery views for the real city (gallery.html):
 *   ?view=city&s=<m>&lap=<n>      chase camera at track position s, looking along the route
 *       &cam=chase|eye|aerial|map|back  &debug=1 lane lines  &fly=<m/s> run along the route
 *       &h=<m> camera height override  &look=<deg> turn the camera  &dist=<m> look distance
 *       &place=bridge|sinforiano|plaza-alta  the art-style proposal's three places (from track.marks; overrides s)
 *       &actors=1 the runner and a vehicle on the route (always with &place or &cam=close)
 *       &cam=close a close view of the runner and the vehicle  &shot=1 no label (screenshots)
 *       &edges=none|soft|ink  the edge look of the final pass (the game's is soft)
 *       window.__cityGo(s, lat) / __cityLanes(s): move the camera without a reload (TOUR in tools/capture.mjs)
 *   ?view=citystats               build every chunk, render it from the chase cam through the toon pipeline:
 *                                 draw calls, triangles, passes, GPU-synced frame time, build ms
 *                                 (&quality=0-3 as the game's levels: pixel ratio, city detail, outlines)
 *   ?view=cityleak                tour the whole lap twice, compare renderer.info.memory to the baseline
 *   ?view=citycheck               nothing solid in the runnable surface (buildings below 4.6 m)
 */
import * as THREE from "three";
import { art } from "./art";
import { createCity, configureRenderer, type CityInternals } from "./art/city";
import { checkRunnableClear, CHUNK } from "./art/city/context";
import { createTrack, loadCity, type Track } from "./city";
import type { Atmosphere, RenderPipeline } from "./contracts";
import { isPlace, placeS, stageActors, type StagedActors } from "./gallery-places";
import { ToonPipeline } from "./art/toon/pipeline";

interface Env {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  label: HTMLDivElement;
  params: URLSearchParams;
  updaters: ((dt: number, t: number) => void)[];
  controls: { target: THREE.Vector3; enabled: boolean; enableDamping: boolean; update(): void };
  pipeline: RenderPipeline;
}

export async function showCityView(env: Env, view: string): Promise<void> {
  const { renderer, scene, camera, label, params } = env;
  label.id = "city-label";
  for (const c of [...scene.children]) if (c instanceof THREE.Light) c.visible = false;
  env.controls.enableDamping = false;
  camera.far = 2600;
  camera.fov = 62;
  camera.updateProjectionMatrix();
  configureRenderer(renderer, scene);
  // &edges=none|soft|ink: compare the edge looks (the game uses soft)
  const edges = params.get("edges");
  if ((edges === "none" || edges === "soft" || edges === "ink") && env.pipeline instanceof ToonPipeline) env.pipeline.setEdges(edges);
  const city = await loadCity("./data/city.json");
  const track = createTrack(city);
  const t0 = performance.now();
  const cs = createCity(city, track);
  const ctxMs = performance.now() - t0;
  scene.add(cs.root);

  // the same lights as the game's world (src/game/world.ts): sun, hemisphere, camera-side fill
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x777777, 1);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0);
  scene.add(sun, sun.target, hemi, fill, fill.target);
  const sky = art.createSkyDome();
  scene.add(sky.mesh);
  const fog = new THREE.Fog(0xffffff, 100, 900);
  scene.fog = fog;
  let sunDir = new THREE.Vector3(0.5, 1, 0.4).normalize();
  const lap = Number(params.get("lap") ?? "1");
  const apply = (a: Atmosphere): void => {
    fog.color.setHex(a.fogColor);
    fog.near = a.fogNear;
    fog.far = a.fogFar;
    scene.background = fog.color;
    sun.color.setHex(a.sunColor);
    sun.intensity = a.sunIntensity;
    sunDir = new THREE.Vector3(...a.sunPosition).normalize();
    hemi.color.setHex(a.ambientColor);
    hemi.groundColor.setHex(a.ambientColor).multiplyScalar(0.45);
    hemi.intensity = a.ambientIntensity;
    const light = a.sunIntensity * 0.35 + a.ambientIntensity;
    fill.intensity = Math.max(0, Math.min(1.2, (1.6 - light) * 1.1));
    sky.setColors(new THREE.Color(a.skyTop), new THREE.Color(a.skyBottom));
  };
  let staged: StagedActors | null = null;

  if (view === "citycheck") {
    const bad = checkRunnableClear(cs.ctx);
    label.textContent = `runnable-surface check: ${bad.length} building(s) intrude\n` + bad.map((b) => `${b.id} s=${b.s.toFixed(1)} by ${b.intrusion.toFixed(2)} m`).join("\n");
    return;
  }

  const place = (s: number, mode: string): THREE.Vector3 => {
    const f = track.frameAt(s);
    const look = (Number(params.get("look") ?? "0") * Math.PI) / 180;
    const fx = f.tx * Math.cos(look) - f.nx * Math.sin(look) * -1;
    const fz = f.tz * Math.cos(look) - f.nz * Math.sin(look) * -1;
    const hOver = params.get("h");
    const lat = Number(params.get("lat") ?? "0");
    const px = f.x + f.nx * lat;
    const pz = f.z + f.nz * lat;
    const dist = Number(params.get("dist") ?? "0");
    if (mode === "map") {
      const H = Number(hOver ?? "380");
      camera.position.set(px, f.h + H, pz + 0.01);
      env.controls.target.set(px, f.h, pz);
      camera.up.set(0, 0, -1);
    } else if (mode === "aerial") {
      const H = Number(hOver ?? "45");
      camera.position.set(px - fx * 70, f.h + H, pz - fz * 70);
      env.controls.target.set(px + fx * (dist || 60), f.h, pz + fz * (dist || 60));
    } else if (mode === "eye") {
      const H = Number(hOver ?? "1.7");
      camera.position.set(px, f.h + H, pz);
      env.controls.target.set(px + fx * (dist || 30), f.h + H, pz + fz * (dist || 30));
    } else if (mode === "close" && staged) {
      camera.position.copy(staged.close.eye);
      env.controls.target.copy(staged.close.target);
    } else if (mode === "back") {
      const H = Number(hOver ?? "3");
      camera.position.set(px + fx * 6, f.h + H, pz + fz * 6);
      env.controls.target.set(px - fx * 30, f.h + 1.5, pz - fz * 30);
    } else {
      const H = Number(hOver ?? "3.4");
      camera.position.set(px - fx * 6.5, f.h + H, pz - fz * 6.5);
      env.controls.target.set(px + fx * (dist || 20), f.h + 1.3, pz + fz * (dist || 20));
    }
    const tgt0 = params.get("target");
    if (tgt0) {
      const [tx, tz] = tgt0.split(",").map(Number);
      env.controls.target.set(tx ?? 0, f.h + 5, tz ?? 0);
    }
    camera.lookAt(env.controls.target);
    sky.mesh.position.copy(camera.position);
    const tgt = new THREE.Vector3(f.x, f.h, f.z);
    sun.target.position.copy(tgt);
    sun.position.copy(tgt).addScaledVector(sunDir, 200);
    sun.target.updateMatrixWorld();
    fill.target.position.copy(tgt);
    fill.position.copy(camera.position).add(new THREE.Vector3(0, 6, 0));
    fill.target.updateMatrixWorld();
    return tgt;
  };

  if (view === "citystats") return stats(env, cs, track, apply, place, ctxMs, lap);
  if (view === "cityleak") return leak(env, cs, track, apply);

  const placeName = params.get("place");
  let s = isPlace(placeName) ? placeS(track, placeName) : Number(params.get("s") ?? "300");
  const mode = params.get("cam") ?? "chase";
  apply(cs.atmosphereAt(s, lap));
  const pre = performance.now();
  cs.preload(s, lap);
  const preMs = performance.now() - pre;
  if (isPlace(placeName) || mode === "close" || params.get("actors") === "1") {
    staged = stageActors(art, track, s);
    scene.add(staged.root);
  }
  if (params.get("shot") === "1") label.style.display = "none";
  place(s, mode);
  const hide = (params.get("hide") ?? "").split(",").filter(Boolean);
  if (hide.length) cs.root.traverse((o) => {
    if (hide.some((h) => o.name.startsWith(h))) o.visible = false;
  });
  if (params.get("debug") === "1") scene.add(laneLines(track, s));
  const fly = Number(params.get("fly") ?? "0");
  let frames = 0;
  let acc = 0;
  let fps = 0;
  let shotFrames = 0;
  // the lap audit (tools/audit-lap.mjs) moves the camera without reloading the page
  const tour = globalThis as { __cityGo?: (s: number, lat: number) => void; __cityLanes?: (s: number) => number[]; __shotReady?: boolean };
  tour.__cityLanes = (at) => [...track.layoutAt(at).offsets];
  tour.__cityGo = (at, lat) => {
    s = at;
    params.set("lat", String(lat));
    apply(cs.atmosphereAt(s, lap));
    cs.preload(s, lap);
    place(s, mode);
    shotFrames = 0;
    tour.__shotReady = false;
  };
  env.updaters.push((dt) => {
    if (fly > 0) {
      s = (s + fly * dt) % track.lapLength;
      apply(cs.atmosphereAt(s, lap));
    }
    if (fly > 0 || frames < 3) place(s, mode);
    cs.update(s, lap, camera);
    staged?.update(dt);
    if (++shotFrames === 24) tour.__shotReady = true;
    frames++;
    acc += dt;
    if (acc > 0.5) {
      fps = frames / acc;
      frames = 0;
      acc = 0;
    }
    const info = renderer.info.render;
    const z = track.zoneAt(s);
    let extra = "";
    if (params.get("breakdown") === "1") {
      const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const sums = new Map<string, number>();
      cs.root.traverseVisible((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const geo = o.geometry as THREE.BufferGeometry;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const sph = geo.boundingSphere!.clone().applyMatrix4(o.matrixWorld);
        if (!fr.intersectsSphere(sph)) return;
        const n = (geo.index ? geo.index.count : geo.getAttribute("position").count) / 3;
        const key = (o.parent?.name.startsWith("chunk") ? "chunk:" : (o.parent?.name ?? "") + ":") + (o.name || (o.material as THREE.Material).type);
        sums.set(key, (sums.get(key) ?? 0) + n);
      });
      extra = "\n" + [...sums].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => `${k} ${(v / 1000).toFixed(1)}k`).join("\n");
    }
    // &pick=px,py: name the object under that screen pixel (debugging stray geometry)
    const pick = params.get("pick");
    if (pick) {
      const [px, py] = pick.split(",").map(Number);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(new THREE.Vector2(((px ?? 0) / window.innerWidth) * 2 - 1, -((py ?? 0) / window.innerHeight) * 2 + 1), camera);
      const hit = rc.intersectObject(cs.root, true)[0];
      if (hit) {
        const pr = track.project(hit.point.x, hit.point.z);
        const o = hit.object as THREE.Mesh;
        const geo = o.geometry as THREE.BufferGeometry;
        const col = geo.getAttribute("color");
        const ci = hit.face ? hit.face.a : 0;
        const mt = o.material as THREE.MeshBasicMaterial;
        extra += `\nMAT ${mt.name} col=${mt.color?.getHexString?.() ?? "-"} op=${mt.opacity} tr=${mt.transparent} map=${mt.map ? (mt.map.name || mt.map.uuid.slice(0, 6)) : "-"} verts=${geo.getAttribute("position").count} off=${mt.polygonOffset ? mt.polygonOffsetFactor + "/" + mt.polygonOffsetUnits : "-"}`;
        extra += `\nPICK ${o.parent?.name ?? ""}/${o.name} ${(o.material as THREE.Material).type} d=${hit.distance.toFixed(1)} s=${pr.s.toFixed(1)} lat=${pr.lateral.toFixed(1)} y=${(hit.point.y - track.frameAt(pr.s).h).toFixed(2)} at ${hit.point.x.toFixed(1)},${hit.point.z.toFixed(1)}` + (col ? ` col=${col.getX(ci).toFixed(2)},${col.getY(ci).toFixed(2)},${col.getZ(ci).toFixed(2)}` : "");
      }
    }
    label.textContent = `s=${s.toFixed(0)} ${z.id} · ${track.streetNameAt(s) ?? ""}\ncalls ${info.calls} tris ${(info.triangles / 1000).toFixed(0)}k fps ${fps.toFixed(0)}\nctx ${ctxMs.toFixed(0)} ms preload ${preMs.toFixed(0)} ms chunks ${cs.stats.built}` + extra;
  });
}

function laneLines(track: Track, s: number): THREE.LineSegments {
  const pos: number[] = [];
  const col: number[] = [];
  const f = track.frameAt(0);
  for (let t = s - 40; t < s + 200; t += 1) {
    const lay = track.layoutAt(t);
    const lay2 = track.layoutAt(t + 1);
    const f2 = track.frameAt(t + 1);
    track.frameAt(t, f);
    const lines: [number, number, number][] = [];
    lay.offsets.forEach((o, i) => lines.push([o, lay2.offsets[i] ?? o, lay.flow[i] === 1 ? 0x00ff00 : lay.flow[i] === -1 ? 0xff3333 : 0xffff00]));
    lines.push([lay.left, lay2.left, 0xffffff], [lay.right, lay2.right, 0xffffff]);
    for (const [a, b, c] of lines) {
      pos.push(f.x + f.nx * a, f.h + 0.1, f.z + f.nz * a, f2.x + f2.nx * b, f2.h + 0.1, f2.z + f2.nz * b);
      const cc = new THREE.Color(c);
      col.push(cc.r, cc.g, cc.b, cc.r, cc.g, cc.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, fog: false }));
}

/**
 * Whole-lap cost from the chase camera, through the toon pipeline (scene pass + outline pass, both
 * counted), at the game's quality level from &quality= (pixel ratio, city detail, outlines). Each
 * sample also reports a GPU-synced frame time (median of five renders, each ended by a 1-pixel
 * read), plus the rows at the art-style proposal's three places.
 */
function stats(env: Env, cs: CityInternals, track: Track, apply: (a: Atmosphere) => void, place: (s: number, m: string) => THREE.Vector3, ctxMs: number, lap = 1): void {
  const { renderer, scene, camera, label, pipeline } = env;
  const q = Math.max(0, Math.min(3, Math.round(Number(env.params.get("quality") ?? "0")))) as 0 | 1 | 2 | 3;
  // as src/game/index.ts pixelRatioFor
  const dpr = window.devicePixelRatio || 1;
  renderer.setPixelRatio([Math.min(dpr, 1.5), Math.min(dpr, 1.25), 1, 0.85][q] ?? 1);
  renderer.setSize(window.innerWidth, window.innerHeight);
  cs.setQuality(q);
  pipeline.setQuality(q);
  const rows: string[] = [];
  const placeRows: string[] = [];
  let worstCalls = 0, worstTris = 0, worstMs = 0, sumCalls = 0, sumTris = 0, sumMs = 0, n = 0;
  let worstFrame = 0, sumFrame = 0;
  let worstShCalls = 0, worstShTris = 0, sumShCalls = 0, sumShTris = 0;
  const sunLight = scene.children.find((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight && o.visible && o.castShadow) ?? null;
  const step = Number(env.params.get("step") ?? String(CHUNK));
  const permStart = performance.now();
  cs.preload(0, lap);
  const permMs = performance.now() - permStart;
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const draw = (): void => {
    renderer.info.reset();
    pipeline.render(scene, camera);
  };
  const frameMs = (): number => {
    const t: number[] = [];
    for (let k = 0; k < 6; k++) {
      const t0 = performance.now();
      draw();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (k > 0) t.push(performance.now() - t0);
    }
    t.sort((a, b) => a - b);
    return t[2] ?? 0;
  };
  renderer.info.autoReset = false;
  const samples: number[] = [];
  for (let s = 0; s < track.lapLength; s += step) samples.push(s);
  const marks = (["bridge", "sinforiano", "plaza-alta"] as const).map((p) => placeS(track, p));
  for (const s of [...samples, ...marks]) {
    const isMark = marks.includes(s);
    apply(cs.atmosphereAt(s, lap));
    cs.preload(s, lap);
    cs.update(s, lap, camera);
    place(s, "chase");
    const ms = cs.stats.buildMs.get(Math.floor(s / CHUNK)) ?? 0;
    draw();
    const calls = renderer.info.render.calls;
    const tris = renderer.info.render.triangles;
    // the shadow pass's share: the same frame without updating the shadow map
    let shCalls = 0, shTris = 0;
    if (sunLight && sunLight.castShadow && sunLight.shadow.autoUpdate) {
      sunLight.shadow.autoUpdate = false;
      draw();
      shCalls = calls - renderer.info.render.calls;
      shTris = tris - renderer.info.render.triangles;
      sunLight.shadow.autoUpdate = true;
    }
    const fm = frameMs();
    if (isMark) {
      placeRows.push(`PLACE ${String(Math.round(s)).padStart(5)} ${track.zoneAt(s).id.padEnd(16)} calls ${String(calls).padStart(4)} tris ${String(Math.round(tris / 1000)).padStart(4)}k frame ${fm.toFixed(1)} ms`);
      continue;
    }
    worstFrame = Math.max(worstFrame, fm);
    sumFrame += fm;
    worstCalls = Math.max(worstCalls, calls);
    worstTris = Math.max(worstTris, tris);
    worstMs = Math.max(worstMs, ms);
    sumCalls += calls; sumTris += tris; sumMs += ms; n++;
    worstShCalls = Math.max(worstShCalls, shCalls); worstShTris = Math.max(worstShTris, shTris); sumShCalls += shCalls; sumShTris += shTris;
    rows.push(`${String(s).padStart(5)} ${track.zoneAt(s).id.padEnd(16)} calls ${String(calls).padStart(4)} tris ${String(Math.round(tris / 1000)).padStart(4)}k build ${ms.toFixed(1).padStart(6)} ms frame ${fm.toFixed(1)} ms`);
  }
  renderer.info.autoReset = true;
  const outlines = q < 3;
  const head = `toon, quality ${q}: full-screen passes 1 (${outlines ? "edges" : "copy only, edges off"}), shadow map ${sunLight?.shadow.autoUpdate ? `${sunLight.shadow.mapSize.x}² (pass: worst calls ${worstShCalls} tris ${(worstShTris / 1000).toFixed(0)}k, avg calls ${(sumShCalls / Math.max(1, n)).toFixed(0)} tris ${(sumShTris / Math.max(1, n) / 1000).toFixed(0)}k)` : "off"}, programs ${renderer.info.programs?.length ?? 0}, gpu ${gpuName(gl)}\nFRAME worst ${worstFrame.toFixed(1)} ms avg ${(sumFrame / Math.max(1, n)).toFixed(1)} ms (${renderer.domElement.width}x${renderer.domElement.height})\n`
    + placeRows.join("\n") + "\n";
  label.style.fontSize = "10px";
  label.textContent = head + `context ${ctxMs.toFixed(0)} ms, permanent ${permMs.toFixed(0)} ms\nWORST calls ${worstCalls} tris ${(worstTris / 1000).toFixed(0)}k build ${worstMs.toFixed(1)} ms · AVG calls ${(sumCalls / n).toFixed(0)} tris ${(sumTris / n / 1000).toFixed(0)}k build ${(sumMs / n).toFixed(1)} ms\n` + rows.join("\n");
  (globalThis as { __cityStats?: string }).__cityStats = label.textContent;
  (globalThis as { __shotReady?: boolean }).__shotReady = true;
}

function leak(env: Env, cs: CityInternals, track: Track, apply: (a: Atmosphere) => void): void {
  const { renderer, scene, camera, label } = env;
  apply(cs.atmosphereAt(0, 1));
  cs.preload(0, 1);
  renderer.render(scene, camera);
  const base = { ...renderer.info.memory };
  const peak = { geometries: 0, textures: 0 };
  for (let lapN = 1; lapN <= 2; lapN++) {
    for (let s = 0; s < track.lapLength; s += 25) {
      cs.preload(s, lapN);
      cs.update(s, lapN, camera);
      renderer.render(scene, camera);
      peak.geometries = Math.max(peak.geometries, renderer.info.memory.geometries);
      peak.textures = Math.max(peak.textures, renderer.info.memory.textures);
    }
  }
  // back to the start: everything else must be gone
  cs.trim(0);
  cs.preload(0, 1);
  renderer.render(scene, camera);
  const end = renderer.info.memory;
  const ok = end.geometries <= base.geometries;
  label.textContent = `leak test (2 laps)\nbaseline geometries ${base.geometries} textures ${base.textures}\npeak geometries ${peak.geometries} textures ${peak.textures}\nend geometries ${end.geometries} textures ${end.textures}\n${ok ? "OK: back to baseline" : "LEAK"}`;
}

/** The GPU the frame times were measured on (when the browser exposes it). */
function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unknown";
}

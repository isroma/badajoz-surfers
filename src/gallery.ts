/**
 * Dev gallery for the procedural art (gallery.html). URL params:
 *   ?view=obstacles                         every obstacle kind x a few seeds, with collision boxes
 *   ?view=actors&anim=run                   runner + waiter animating (keys 1-8 switch the anim, R toggles the BiBa bike)
 *       &solo=runner|waiter &outfit=<id> &carry=1 &ride=1 &night=1 &cam=front|back|side|three|chase|face
 *   ?view=sheet&anim=run&who=runner|waiter  contact sheet: n frames of a clip side by side (&n, &dur, &start, &cam, &prev)
 *   ?view=outfits                           every outfit, front and back rows (&anim, &ride=1)
 *   ?view=storks                            the stork flying, carrying and standing (&beat=<0..1> freezes the flap)
 *   ?view=pickups                           all pickups
 *   ?view=people                            the pedestrians standing and walking (&face=side, &frames=<n>&who=<0-7>)
 *   ?view=zone&zone=<id>&from=<i>&n=<count> consecutive segments, chase-cam view; &fly=1 flies forward
 *   ?view=city|citystats|cityleak|citycheck the real city (see src/gallery-city.ts)
 * Extra: &cam=x,y,z,tx,ty,tz overrides the camera; &t=<sec> pre-advances animations.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { art } from "./art";
import { showCityView } from "./gallery-city";
import { actorDebug, createStork } from "./art/characters";
import { StorkRig } from "./art/characters/stork";
import { PEDESTRIAN_STRIDE, tableSeats, terraceOccupants, type TerraceSeat } from "./art/pedestrians";
import { SOLID, setHazardPhase } from "./art/materials";
import { Builder } from "./art/geom";
import { Acc } from "./art/city/acc";
import { foliageMaterial } from "./art/city/cmats";
import { emitTree } from "./art/city/trees";
import { pottedCrown } from "./art/city/dressing";
import {
  OBSTACLE_DEFS,
  SEGMENT_LENGTH,
  ZONES,
  WORD,
  type Actor,
  type ActorAnim,
  type Atmosphere,
  type ObstacleKind,
  type ObstacleVariant,
  type PickupKind,
  type ZoneId,
  OUTFITS,
  type OutfitId,
} from "./contracts";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "obstacles";

const canvas = document.getElementById("gallery");
if (!(canvas instanceof HTMLCanvasElement)) throw new Error("missing #gallery canvas");
document.body.style.margin = "0";
document.body.style.overflow = "hidden";
document.body.style.background = "#000";

// As in the game: the art's toon pipeline does the antialiasing, the outlines and the output encoding.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
art.configureRenderer(renderer, scene);
const pipeline = art.createPipeline(renderer);
const quality = Number(params.get("quality") ?? "0");
if (quality >= 0 && quality <= 3) pipeline.setQuality(quality as 0 | 1 | 2 | 3);
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 2500);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

const hemi = new THREE.AmbientLight(0xffffff, 1.1);
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = -40;
sc.right = 40;
sc.top = 40;
sc.bottom = -40;
sc.near = 1;
sc.far = 300;
scene.add(hemi, sun, sun.target);

const label = document.createElement("div");
label.style.cssText = "position:fixed;left:8px;top:8px;color:#fff;font:12px monospace;background:rgba(0,0,0,.55);padding:6px 8px;white-space:pre;pointer-events:none";
document.body.appendChild(label);

const updaters: ((dt: number, t: number) => void)[] = [];

function applyAtmosphere(a: Atmosphere): void {
  scene.fog = new THREE.Fog(a.fogColor, a.fogNear, a.fogFar);
  sun.color.set(a.sunColor);
  sun.intensity = a.sunIntensity;
  const d = new THREE.Vector3(...a.sunPosition).normalize();
  sun.userData["dir"] = d;
  hemi.color.set(a.ambientColor);
  hemi.intensity = a.ambientIntensity;
}

function setSunAround(target: THREE.Vector3): void {
  const d = (sun.userData["dir"] as THREE.Vector3 | undefined) ?? new THREE.Vector3(0.5, 1, 0.4).normalize();
  sun.target.position.copy(target);
  sun.position.copy(target).addScaledVector(d, 120);
}

function textSprite(text: string, color = "#fff"): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.font = "bold 34px monospace";
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 256, 32);
  }
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.set(4, 0.5, 1);
  return s;
}

function countStats(o: THREE.Object3D): { draws: number; tris: number } {
  let draws = 0;
  let tris = 0;
  o.traverseVisible((c) => {
    if (c instanceof THREE.Mesh && c.visible) {
      draws++;
      const g = c.geometry;
      tris += (g.index ? g.index.count : g.getAttribute("position").count) / 3;
    }
  });
  return { draws, tris: Math.round(tris) };
}

function groundPlane(size: number, color: number): THREE.Mesh {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshLambertMaterial({ color }));
  g.rotation.x = -Math.PI / 2;
  g.receiveShadow = true;
  return g;
}

function showObstacles(): void {
  scene.background = new THREE.Color(0x9cc9f5);
  scene.add(groundPlane(400, 0x8a8f96));
  const kinds = Object.keys(OBSTACLE_DEFS) as ObstacleKind[];
  const seeds = (params.get("seeds") ?? "0,1,2,3,4,5").split(",").map(Number);
  const only = params.get("kind");
  const list = only ? kinds.filter((k) => k === only) : kinds;
  const lines: string[] = [];
  let z = 0;
  for (const kind of list) {
    const def = OBSTACLE_DEFS[kind];
    let x = 0;
    let maxDraw = 0;
    let maxTri = 0;
    const variants: { seed: number; moving: boolean; look?: ObstacleVariant }[] = seeds.map((s) => ({ seed: s, moving: false }));
    if (def.vehicle) variants.push({ seed: 1, moving: true }, { seed: 5, moving: true });
    if (kind === "coche") variants.push({ seed: 1, moving: false, look: "broken" });
    if (kind === "bus") variants.push({ seed: 1, moving: false, look: "doors-open" });
    for (const v of variants) {
      const o = art.createObstacle(kind, v.seed, v.moving, undefined, v.look);
      o.position.set(x, 0, z);
      scene.add(o);
      const st = countStats(o);
      maxDraw = Math.max(maxDraw, st.draws);
      maxTri = Math.max(maxTri, st.tris);
      const box = new THREE.Box3Helper(
        new THREE.Box3(new THREE.Vector3(x - def.width / 2, def.yMin, z - def.length / 2), new THREE.Vector3(x + def.width / 2, def.yMax, z + def.length / 2)),
        v.moving ? 0xff3300 : 0xffff00,
      );
      scene.add(box);
      x += Math.max(def.width, 2) + 1.6;
    }
    const lab = textSprite(`${kind}  draws<=${maxDraw} tris<=${maxTri}`);
    lab.position.set(-4, 3.5, z);
    scene.add(lab);
    lines.push(`${kind.padEnd(13)} draws ${maxDraw}  tris ${maxTri}`);
    z -= Math.max(def.length, 1.5) + 3;
  }
  label.textContent = lines.join("\n");
  const cam = params.get("cam");
  const onlyDef = only ? OBSTACLE_DEFS[only as ObstacleKind] : undefined;
  if (!cam && onlyDef) {
    const n = seeds.length + (onlyDef.vehicle ? 2 : 0);
    const span = n * (Math.max(onlyDef.width, 2) + 1.6);
    const mid = span / 2 - (Math.max(onlyDef.width, 2) + 1.6) / 2;
    const side = Number(params.get("side") ?? "0");
    camera.position.set(mid + side * span * 0.6, onlyDef.yMax + 2.5 + span * 0.12, onlyDef.length / 2 + span * 0.55);
    controls.target.set(mid, onlyDef.yMax * 0.45, 0);
  } else if (!cam) {
    camera.position.set(20, 22, 14);
    controls.target.set(10, 0, z / 2);
  }
  setSunAround(new THREE.Vector3(10, 0, z / 2));
  sc.left = -60;
  sc.right = 60;
  sc.top = 60;
  sc.bottom = -60;
}

const ANIMS: ActorAnim[] = ["idle", "run", "jump", "fall", "roll", "stumble", "caught", "celebrate"];

/** Game-like character lighting: hemisphere sky/ground + sun (+ a cool fill at night). */
function actorLights(): void {
  const night = params.get("night") === "1";
  hemi.intensity = 0;
  const sky = new THREE.HemisphereLight(night ? 0x5a6a9a : 0xffffff, night ? 0x1c1a24 : 0x5a5048, night ? 0.55 : 1.05);
  scene.add(sky);
  sun.intensity = night ? 0.5 : 2.2;
  sun.color.set(night ? 0xffd2a0 : 0xfff4e0);
  sun.userData["dir"] = new THREE.Vector3(0.45, 0.9, 0.35).normalize();
  if (night) {
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.9);
    fill.position.set(0, 4, 8);
    scene.add(fill);
    scene.background = new THREE.Color(0x10182c);
  }
}

/** Named camera presets around a target: front, back, side, three (3/4 front), chase (game camera). */
function camPreset(name: string | null, target: THREE.Vector3, dist = 4.2): boolean {
  if (!name || name.includes(",")) return false;
  const t = target;
  const y = t.y;
  switch (name) {
    case "front": camera.position.set(t.x, y + 0.25, t.z - dist); break;
    case "back": camera.position.set(t.x, y + 0.35, t.z + dist); break;
    case "side": camera.position.set(t.x + dist, y + 0.2, t.z); break;
    case "three": camera.position.set(t.x + dist * 0.6, y + 0.35, t.z - dist * 0.8); break;
    case "chase": {
      camera.position.set(t.x, 3.2, t.z + 6.5);
      camera.fov = 62;
      camera.updateProjectionMatrix();
      controls.target.set(t.x * 0.9, 1.0, t.z - 12);
      return true;
    }
    case "face": camera.position.set(t.x + 0.25, 1.68, t.z - 0.75); controls.target.set(t.x, 1.64, t.z); return true;
    default: return false;
  }
  controls.target.copy(t);
  return true;
}

/** Highest point of an actor right now (skinned vertices, current bones). */
function actorTop(root: THREE.Object3D, box: THREE.Box3): number {
  box.makeEmpty();
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => {
    if (o instanceof THREE.SkinnedMesh) o.skeleton.update();
    if (o instanceof THREE.Mesh) box.expandByObject(o, true);
  });
  return box.max.y;
}

function showActors(): void {
  scene.background = new THREE.Color(0x9cc9f5);
  scene.add(groundPlane(60, 0x8a8f96));
  actorLights();
  let anim = (params.get("anim") ?? "run") as ActorAnim;
  let riding = params.get("ride") === "1";
  const outfit = (params.get("outfit") ?? "clasico") as OutfitId;
  const solo = params.get("solo");
  const actors: Actor[] = [];
  if (solo === "runner" || solo === "waiter") {
    const a = solo === "runner" ? art.createRunner(outfit) : art.createWaiter();
    actors.push(a);
    scene.add(a.root);
  } else {
    const runner = art.createRunner(outfit);
    const waiter = art.createWaiter();
    runner.root.position.set(-3, 0, 0);
    waiter.root.position.set(-1, 0, 0);
    const runner2 = art.createRunner(outfit);
    const waiter2 = art.createWaiter();
    runner2.root.position.set(1, 0, 0);
    runner2.root.rotation.y = Math.PI;
    waiter2.root.position.set(3, 0, 0);
    waiter2.root.rotation.y = Math.PI;
    actors.push(runner, waiter, runner2, waiter2);
    scene.add(runner.root, waiter.root, runner2.root, waiter2.root);
  }
  const carry = params.get("carry") === "1";
  for (const a of actors) {
    a.setRiding?.(riding);
    a.setCarried?.(carry);
    for (const k of (params.get("powerups") ?? (params.get("vacuum") === "1" ? "iman" : "")).split(",")) if (k === "iman" || k === "zapatillas" || k === "jamon") a.setPowerup?.(k, true);
    if (carry) a.root.position.y = 0.3;
  }
  // reference heights
  for (const h of [0.8, 1.8]) {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-4.5, h, -0.6), new THREE.Vector3(4.5, h, -0.6)]),
      new THREE.LineBasicMaterial({ color: h < 1 ? 0xff0000 : 0x00ff00 }),
    );
    scene.add(line);
  }
  const speed = Number(params.get("speed") ?? "14");
  const box = new THREE.Box3();
  let maxH = 0;
  const first = actors[0];
  const tris = first ? actorDebug.get(first)?.triangles() ?? 0 : 0;
  updaters.push((dt) => {
    for (const a of actors) a.update(dt, anim, speed);
    const h = first ? actorTop(first.root, box) - first.root.position.y : 0;
    maxH = Math.max(maxH, h);
    const st = first ? countStats(first.root) : { draws: 0, tris: 0 };
    label.textContent = `anim: ${anim} (keys 1-8, R = ride)\nheight now ${h.toFixed(2)} m (peak ${maxH.toFixed(2)})\ndraws ${st.draws}, tris ${st.tris} (body+face ${tris})\n${ANIMS.map((a, i) => `${i + 1}:${a}`).join(" ")}`;
  });
  window.addEventListener("keydown", (e) => {
    const i = Number(e.key) - 1;
    const next = ANIMS[i];
    if (next) {
      anim = next;
      maxH = 0;
    }
    if (e.key === "r") {
      riding = !riding;
      for (const a of actors) a.setRiding?.(riding);
    }
  });
  const target = new THREE.Vector3(solo ? 0 : 0, carry ? 1.6 : 0.95, 0);
  if (!camPreset(params.get("cam"), target, solo ? 3.4 : 5.5) && !params.get("cam")) {
    camera.position.set(0, 1.3, 4.6);
    controls.target.set(0, 0.85, 0);
  }
  setSunAround(new THREE.Vector3(0, 0, 0));
}

/**
 * Contact sheet: N copies of one actor laid out in a row, each frozen at a successive time of the
 * clip (`dur` seconds, default one stride for run/stumble, 0.7 s for roll, 0.9 s for jump/fall).
 *   ?view=sheet&anim=run&who=runner|waiter&outfit=<id>&n=8&dur=<s>&cam=side|front|back
 */
function showSheet(): void {
  scene.background = new THREE.Color(0xb7d3ee);
  scene.add(groundPlane(80, 0x8a8f96));
  actorLights();
  const anim = (params.get("anim") ?? "run") as ActorAnim;
  const who = params.get("who") ?? "runner";
  const outfit = (params.get("outfit") ?? "clasico") as OutfitId;
  const n = Number(params.get("n") ?? "8");
  const speed = Number(params.get("speed") ?? "14");
  const freq = who === "waiter" ? Math.min(2.6, 1.35 + 0.07 * speed) : Math.min(3.2, 1.5 + 0.072 * speed);
  const defDur = anim === "run" || anim === "stumble" ? 1 / freq : anim === "roll" ? 0.7 : anim === "jump" || anim === "fall" ? 0.9 : 2;
  const dur = Number(params.get("dur") ?? String(defDur));
  const start = Number(params.get("start") ?? "0");
  const view = params.get("cam") ?? "side";
  const ride = params.get("ride") === "1";
  const carry = params.get("carry") === "1";
  const prev = params.get("prev") as ActorAnim | null;
  const spacing = Number(params.get("gap") ?? "1.05");
  const box = new THREE.Box3();
  const tops: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = who === "waiter" ? art.createWaiter() : art.createRunner(outfit);
    a.setRiding?.(ride);
    actorDebug.get(a)?.reset(0, 0);
    const x = (i - (n - 1) / 2) * spacing;
    a.root.position.set(x, 0, 0);
    a.root.rotation.y = view === "side" ? -Math.PI / 2 : 0;
    scene.add(a.root);
    for (const k of (params.get("powerups") ?? (params.get("vacuum") === "1" ? "iman" : "")).split(",")) if (k === "iman" || k === "zapatillas" || k === "jamon") a.setPowerup?.(k, true);
    if (prev) for (let k = 0; k < 20; k++) a.update(1 / 60, prev, speed);
    a.setCarried?.(carry);
    const turn = params.get("turn") === "1";
    if (turn) a.root.rotation.y = Math.PI - (i * Math.PI * 2) / n;
    let tEnd = turn ? start : start + (dur * i) / n;
    let tt = 0;
    if (params.get("bind") === "1") {
      tt = 0;
      tEnd = 0;
    }
    else a.update(0, anim, speed);
    const release = Number(params.get("release") ?? "-1");
    while (tt < tEnd - 1e-6) {
      const h = Math.min(1 / 120, tEnd - tt);
      if (release >= 0 && tt <= release && tt + h > release) a.setCarried?.(false);
      a.update(h, anim, speed);
      tt += h;
    }
    tops.push(actorTop(a.root, box).toFixed(2));
    const lab = textSprite(turn ? `${Math.round((i * 360) / n)}°` : `${tEnd.toFixed(2)}s`);
    lab.position.set(x, 2.05, 0);
    lab.scale.set(1.6, 0.2, 1);
    scene.add(lab);
  }
  for (const h of [0.8, 1.8]) {
    const w = (n * spacing) / 2 + 0.5;
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-w, h, 0.5), new THREE.Vector3(w, h, 0.5)]),
      new THREE.LineBasicMaterial({ color: h < 1 ? 0xff0000 : 0x00ff00 }),
    );
    scene.add(line);
  }
  const probe = who === "waiter" ? art.createWaiter() : art.createRunner(outfit);
  label.textContent = `${who} ${outfit} ${anim}${ride ? " (riding)" : ""}: ${n} frames over ${dur.toFixed(2)} s, body+face tris ${actorDebug.get(probe)?.triangles() ?? 0}\ntops: ${tops.join(" ")}`;
  const span = n * spacing;
  camera.fov = Number(params.get("fov") ?? "26");
  camera.updateProjectionMatrix();
  if (!params.get("cam") || !params.get("cam")?.includes(",")) {
    const d = Math.max(3.2, span * 0.62) * (60 / camera.fov) * 0.62;
    if (view === "front") camera.position.set(0, 1.1, -d);
    else if (view === "back") camera.position.set(0, 1.3, d);
    else camera.position.set(0, 1.0, d);
    controls.target.set(0, 0.9, 0);
  }
  setSunAround(new THREE.Vector3(0, 0, 0));
  // freeze the sheet: no further updates
  updaters.length = 0;
}

function showStorks(): void {
  scene.background = new THREE.Color(0x9cc9f5);
  scene.add(groundPlane(60, 0x8a8f96));
  actorLights();
  const flying = new StorkRig();
  flying.root.position.set(-1.4, 1.3, 0);
  const carrying = new StorkRig();
  carrying.root.position.set(1.4, 1.3, 0);
  const standing = createStork();
  standing.root.position.set(0, 0, 0.4);
  scene.add(flying.root, carrying.root, standing.root);
  const beatAt = Number(params.get("beat") ?? "-1");
  updaters.push((dt, t) => {
    const b = beatAt >= 0 ? beatAt : t * 1.25;
    flying.fly(b, 1, 0, 0);
    carrying.fly(b, 1, 1, 0.48);
    standing.update(dt);
  });
  label.textContent = "stork: flying (left), carrying hover (right), standing (centre)";
  if (!camPreset(params.get("cam"), new THREE.Vector3(0, 1.0, 0), 4.5) && !params.get("cam")) {
    camera.position.set(0, 1.8, 4.6);
    controls.target.set(0, 1.0, 0);
  }
  setSunAround(new THREE.Vector3(0, 0, 0));
}

function showPickups(): void {
  scene.background = new THREE.Color(0x9cc9f5);
  scene.add(groundPlane(60, 0x8a8f96));
  const kinds: PickupKind[] = ["bellota", "iman", "zapatillas", "jamon", "patinete", "ciguena", "letra"];
  let x = -kinds.length;
  for (const k of kinds) {
    const p = art.createPickup(k, "B");
    p.root.position.set(x, 1, 0);
    scene.add(p.root);
    updaters.push((dt, t) => p.update(dt, t));
    x += 2;
  }
  // a row of acorns going into the distance and the letters of the word
  for (let i = 0; i < 12; i++) {
    const p = art.createPickup("bellota");
    p.root.position.set(0, 1, -4 - i * 3);
    scene.add(p.root);
    updaters.push((dt, t) => p.update(dt, t));
  }
  [...WORD].forEach((ch, i) => {
    const p = art.createPickup("letra", ch);
    p.root.position.set(-6 + i * 2, 2.6, 0);
    scene.add(p.root);
    updaters.push((dt, t) => p.update(dt, t));
  });
  if (!params.get("cam")) {
    camera.position.set(0, 2.2, 7);
    controls.target.set(0, 1.2, 0);
  }
  setSunAround(new THREE.Vector3(0, 0, 0));
}

/**
 * Pedestrians up close (#47): the eight people standing and walking (&face=side turns them to
 * profile), or a walk cycle (&frames=<n>&who=<0-7>): n copies of one walker, each a stride
 * fraction further along its way, so the sheet shows the cycle the vertex shader draws from the
 * walker's position. &seeds overrides the seeds of the first two rows.
 */
function showPeople(): void {
  scene.background = new THREE.Color(0x9cc9f5);
  scene.add(groundPlane(80, 0xb9b2a5));
  const side = params.get("face") === "side";
  const frames = Number(params.get("frames") ?? "0");
  const lines: string[] = [];
  if (params.get("terrace") === "1") {
    // terrace customers (#47): four tables, every seat taken, chairs drawn with them
    const seats: TerraceSeat[] = [];
    for (let k = 0; k < 4; k++) {
      const x = (k - 1.5) * 2.4;
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.04, 12), new THREE.MeshLambertMaterial({ color: 0xfcf8f1 }));
      t.position.set(x, 0.74, 0);
      scene.add(t);
      seats.push(...tableSeats(x + k * 0.013, 0, 0, 1, 0, 0, 1, 0.62, 1, true).map((s) => ({ ...s, x: s.x - k * 0.013 })));
    }
    const mesh = terraceOccupants(seats);
    if (mesh) {
      scene.add(mesh);
      const tris = (mesh.geometry.index?.count ?? 0) / 3;
      lines.push(`${seats.length} terrace customers: 1 draw call, ${tris} tris (${Math.round(tris / seats.length)} each)`);
    }
    if (!params.get("cam")) {
      camera.position.set(0, 1.8, 5.5);
      controls.target.set(0, 0.7, 0);
    }
  } else if (frames > 0) {
    const who = Number(params.get("who") ?? "0");
    const cycle = PEDESTRIAN_STRIDE * 2;
    for (let k = 0; k < frames; k++) {
      const o = art.createObstacle("peaton", who, true);
      // facing +X; each copy a whole cycle plus k/n of one further on
      o.rotation.y = Math.PI / 2;
      o.position.set(k * cycle * (1 + 1 / frames) - frames * 0.8, 0, 0);
      scene.add(o);
    }
    if (!params.get("cam")) {
      camera.position.set(0, 1.0, 9.5);
      camera.fov = 40;
      camera.updateProjectionMatrix();
      controls.target.set(0, 0.85, 0);
    }
    lines.push(`peaton ${who}: walk cycle, ${frames} frames`);
  } else {
    const seeds = (params.get("seeds") ?? "0,1,2,3,4,5,6,7").split(",").map(Number);
    seeds.forEach((seed, i) => {
      for (const [row, moving] of [[0, false], [1, true]] as const) {
        const o = art.createObstacle("peaton", seed, moving);
        o.position.set((i - (seeds.length - 1) / 2) * 1.5, 0, -row * 2.6);
        if (side) o.rotation.y = Math.PI / 2;
        scene.add(o);
        if (row === 0) {
          const st = countStats(o);
          lines.push(`peaton ${seed}: draws ${st.draws} (incl. blob)  tris ${st.tris}`);
        }
      }
    });
    if (!params.get("cam")) {
      camera.position.set(0, 1.5, side ? 7.5 : 6.8);
      camera.fov = 50;
      camera.updateProjectionMatrix();
      controls.target.set(0, 0.85, -1.3);
    }
  }
  label.textContent = lines.join("\n");
  setSunAround(new THREE.Vector3(0, 0, 0));
  let n = 0;
  updaters.push(() => {
    if (++n === 20) (globalThis as { __shotReady?: boolean }).__shotReady = true;
  });
}

/**
 * Stopped vehicles (#47): every stopped look from the front (the near row, turned to face the
 * camera as in an oncoming lane) and from behind (the far row): broken-down and crashed cars, vans,
 * buses and scooters on their hazard lights, a bus at its stop, a car waiting at a light.
 * &hazard=on|off freezes the blink; &night=1.
 */
function showStopped(): void {
  const night = params.get("night") === "1";
  scene.background = new THREE.Color(night ? 0x10182c : 0x9cc9f5);
  scene.add(groundPlane(120, 0x5d6066));
  if (night) {
    hemi.intensity = 0.35;
    sun.intensity = 0.4;
  }
  const hz = params.get("hazard");
  setHazardPhase(hz === "on" ? true : hz === "off" ? false : null);
  const list: { kind: ObstacleKind; seed: number; look?: ObstacleVariant; name: string }[] = [
    { kind: "coche", seed: 0, look: "broken", name: "broken" },
    { kind: "coche", seed: 1, look: "broken", name: "crashed" },
    { kind: "coche", seed: 4, look: "broken", name: "crashed" },
    { kind: "coche", seed: 5, look: "hazard", name: "hazard" },
    { kind: "furgoneta", seed: 1, look: "hazard", name: "van" },
    { kind: "bus", seed: 0, look: "doors-open", name: "bus stop" },
    { kind: "moto", seed: 1, look: "hazard", name: "moto" },
    { kind: "coche", seed: 2, name: "at a light" },
  ];
  const gap = 3.6;
  let x = -((list.length - 1) / 2) * gap;
  for (const v of list) {
    const half = OBSTACLE_DEFS[v.kind].length / 2;
    for (const [row, yaw] of [[0, Math.PI], [1, 0]] as const) {
      const o = art.createObstacle(v.kind, v.seed, false, undefined, v.look);
      o.rotation.y = yaw;
      // near row: fronts lined up at z = 0; far row: rears lined up at z = -18
      o.position.set(x, 0, row === 0 ? -half : -18 + half);
      scene.add(o);
    }
    const lab = textSprite(v.name);
    lab.scale.set(3.4, 0.42, 1);
    lab.position.set(x, 3.7, 0.5);
    scene.add(lab);
    x += gap;
  }
  if (!params.get("cam")) {
    camera.position.set(0, 3.4, 19);
    camera.fov = 55;
    camera.updateProjectionMatrix();
    controls.target.set(0, 0.6, -4);
  }
  setSunAround(new THREE.Vector3(0, 0, -8));
  let n = 0;
  updaters.push(() => {
    if (++n === 20) (globalThis as { __shotReady?: boolean }).__shotReady = true;
  });
}

/**
 * Orange trees (#47): the near crown (three lumps) and the far one (one lump) at a few sizes and
 * trims, and potted ones, each with its oranges.
 */
function showOranges(): void {
  scene.background = new THREE.Color(0x9cc9f5);
  scene.add(groundPlane(80, 0xc9b48a));
  const acc = new Acc({ aSway: 2, aChunk: 1 });
  const row = (z: number, detail: boolean): void => {
    [[1, 3.2], [1.6, 4.2], [2.4, 5.5], [3, 6.5]].forEach(([r, h], i) => {
      emitTree(acc, { x: (i - 1.5) * 5.5, y: 0, z, h: h ?? 4, r: r ?? 1, sp: "orange", seed: 0.17 + i * 0.23, chunk: 0 }, detail);
    });
  };
  row(0, true);
  row(-9, false);
  const m = acc.mesh(foliageMaterial(false), "trees");
  if (m) scene.add(m);
  const b = new Builder();
  const fruitGeo = new THREE.OctahedronGeometry(1, 0);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 2.2;
    const { crown, fruit } = pottedCrown(x, 0, 5, i * 0.31);
    b.cyl(x, 0, 5, 0.34, 0.55, 0xb5653a, 6, SOLID, 0.44);
    b.cyl(x, 0.6, 5, 0.06, 0.7, 0x7b5a3f, 5, SOLID);
    b.add(crown.geo, crown.m, 0x3f7f35, SOLID);
    for (const f of fruit) b.add(fruitGeo, new THREE.Matrix4().makeScale(f.r, f.r, f.r).setPosition(f.x, f.y, f.z), 0xf2831f, SOLID);
  }
  scene.add(b.build(true));
  if (!params.get("cam")) {
    camera.position.set(0, 4.5, 15);
    controls.target.set(0, 2.2, -2);
  }
  setSunAround(new THREE.Vector3(0, 0, 0));
  let n = 0;
  updaters.push(() => {
    if (++n === 20) (globalThis as { __shotReady?: boolean }).__shotReady = true;
  });
}

function showZone(): void {
  const zone = (params.get("zone") ?? "puente-real") as ZoneId;
  const def = ZONES.find((z) => z.id === zone) ?? ZONES[0];
  if (!def) return;
  const count = def.length / SEGMENT_LENGTH;
  const from = Number(params.get("from") ?? "0");
  const n = Number(params.get("n") ?? "8");
  const lap = Number(params.get("lap") ?? "1");
  const scenery = art.createZoneScenery(zone);
  const atm = scenery.atmosphereFor(Number(params.get("lap") ?? "1"));
  applyAtmosphere(atm);
  const sky = art.createSkyDome();
  sky.setColors(new THREE.Color(atm.skyTop), new THREE.Color(atm.skyBottom));
  scene.add(sky.mesh);
  const lines: string[] = [`${zone} segments ${from}..${from + n - 1} of ${count}`];
  const chain: { id: ZoneId; from: number; n: number }[] = [{ id: zone, from, n }];
  const zone2 = params.get("zone2") as ZoneId | null;
  if (zone2) chain.push({ id: zone2, from: Number(params.get("from2") ?? "0"), n: Number(params.get("n2") ?? "4") });
  let slot = 0;
  for (const c of chain) {
    const zd = ZONES.find((z) => z.id === c.id);
    if (!zd) continue;
    const cnt = zd.length / SEGMENT_LENGTH;
    const sc = c.id === zone ? scenery : art.createZoneScenery(c.id);
    for (let i = 0; i < c.n; i++) {
      const raw = c.from + i;
      const idx = raw < 0 ? raw : raw % cnt;
      const t0 = performance.now();
      const seg = sc.buildSegment(idx, cnt, lap);
      const ms = performance.now() - t0;
      seg.position.z = -slot * SEGMENT_LENGTH;
      slot++;
      scene.add(seg);
      const st = countStats(seg);
      lines.push(`${c.id} ${idx}: draws ${st.draws} tris ${st.tris} build ${ms.toFixed(1)}ms`);
    }
  }
  const runner = params.get("runner") !== "0" ? art.createRunner((params.get("outfit") ?? "clasico") as OutfitId) : null;
  const zoneAnim = (params.get("anim") ?? "run") as ActorAnim;
  const waiterZ = params.get("waiter");
  const chaser = waiterZ ? art.createWaiter() : null;
  if (chaser) {
    chaser.root.position.set(0, 0, -6.5 + Number(waiterZ));
    scene.add(chaser.root);
  }
  if (runner && params.get("carry") === "1") runner.setCarried?.(true);
  if (runner) {
    runner.root.position.set(0, 0, -6.5);
    scene.add(runner.root);
  }
  const obst = params.get("obst");
  if (obst) {
    const kinds = obst.split(",") as ObstacleKind[];
    kinds.forEach((k, i) => {
      const o = art.createObstacle(k, i, false);
      o.position.set(((i % 3) - 1) * 2.6, 0, -25 - i * 12);
      scene.add(o);
    });
  }
  if (params.get("pickups") === "1") {
    for (let k = 0; k < 14; k++) {
      const p = art.createPickup("bellota");
      p.root.position.set(2.6, 1.0, -12 - k * 2.5);
      scene.add(p.root);
      updaters.push((dt, t) => p.update(dt, t));
    }
    (["iman", "zapatillas", "jamon", "patinete"] as const).forEach((k, i) => {
      const p = art.createPickup(k);
      p.root.position.set(-2.6, 1.2, -16 - i * 8);
      scene.add(p.root);
      updaters.push((dt, t) => p.update(dt, t));
    });
    const letter = art.createPickup("letra", "J");
    letter.root.position.set(0, 1.3, -40);
    scene.add(letter.root);
    updaters.push((dt, t) => letter.update(dt, t));
  }
  if (runner && params.get("ride") === "1") runner.setRiding?.(true);
  label.textContent = lines.join("\n");
  const fly = params.get("fly") === "1";
  const camOverride = params.get("cam");
  if (!camOverride) {
    camera.position.set(0, 3.2, 0);
    controls.target.set(0, 1.6, -12);
  }
  camera.fov = 62;
  camera.updateProjectionMatrix();
  const total = slot * SEGMENT_LENGTH;
  updaters.push((dt) => {
    if (runner) runner.update(dt, zoneAnim, 15);
    if (chaser) chaser.update(dt, "run", 15);
    if (fly) {
      camera.position.z -= dt * 15;
      if (camera.position.z < -total + 200) camera.position.z = 0;
      controls.target.set(camera.position.x, 1.6, camera.position.z - 12);
      camera.lookAt(controls.target);
      if (runner) runner.root.position.z = camera.position.z - 6.5;
    }
    sky.mesh.position.copy(camera.position);
    setSunAround(new THREE.Vector3(0, 0, camera.position.z - 20));
  });
  sc.left = -50;
  sc.right = 50;
  sc.top = 60;
  sc.bottom = -60;
  sc.far = 400;
}

/** Scan every segment of every zone for triangles intruding into the runnable volume. */
function showCheck(): void {
  const lines: string[] = ["road intrusion check (laps 1 and 2): |x| < 4.2, 0.1 < y < 4"];
  let total = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const z of ZONES) {
    const scenery = art.createZoneScenery(z.id);
    const count = z.length / SEGMENT_LENGTH;
    for (let n = 0; n < (count + 4) * 2; n++) {
      const lap = n < count + 4 ? 1 : 2;
      const i = (n % (count + 4)) - (z.id === "puente-real" ? 4 : 0);
      if (i >= count) continue;
      const seg = scenery.buildSegment(i, count, lap);
      let bad = 0;
      let example = "";
      seg.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        // additive light-pool decals are not solid
        if (o.material instanceof THREE.Material && o.material.blending === THREE.AdditiveBlending) return;
        const pos = (o.geometry as THREE.BufferGeometry).getAttribute("position");
        for (let t = 0; t < pos.count; t += 3) {
          a.fromBufferAttribute(pos, t);
          b.fromBufferAttribute(pos, t + 1);
          c.fromBufferAttribute(pos, t + 2);
          const minX = Math.min(a.x, b.x, c.x);
          const maxX = Math.max(a.x, b.x, c.x);
          const minY = Math.min(a.y, b.y, c.y);
          const maxY = Math.max(a.y, b.y, c.y);
          if (!(maxX > -4.19 && minX < 4.19 && maxY > 0.1 && minY < 4)) continue;
          // sample the triangle surface (long thin beams have huge bounding boxes)
          let hit = false;
          const N = 24;
          for (let u = 0; u <= N && !hit; u++) {
            for (let v = 0; u + v <= N && !hit; v++) {
              const wa = 1 - (u + v) / N;
              const px = a.x * wa + b.x * (u / N) + c.x * (v / N);
              const py = a.y * wa + b.y * (u / N) + c.y * (v / N);
              if (Math.abs(px) < 4.19 && py > 0.1 && py < 4) hit = true;
            }
          }
          if (hit) {
            bad++;
            if (!example) example = `x ${minX.toFixed(1)}..${maxX.toFixed(1)} y ${minY.toFixed(1)}..${maxY.toFixed(1)} z ${a.z.toFixed(1)}`;
          }
        }
      });
      art.release(seg);
      if (bad > 0) {
        total += bad;
        lines.push(`${z.id} #${i} lap ${lap}: ${bad} tris, e.g. ${example}`);
      }
    }
  }
  lines.push(total === 0 ? "OK: nothing intrudes" : `TOTAL ${total}`);
  lines.push("", "obstacle fit (actual bounds vs OBSTACLE_DEFS box, tolerance 3 cm):");
  const box = new THREE.Box3();
  for (const kind of Object.keys(OBSTACLE_DEFS) as ObstacleKind[]) {
    const d = OBSTACLE_DEFS[kind];
    let worst = "";
    for (let seed = 0; seed < 24; seed++) {
      for (const moving of d.vehicle ? [false, true] : [false]) {
        const o = art.createObstacle(kind, seed, moving);
        o.updateMatrixWorld(true);
        box.setFromObject(o, true);
        const over = [
          box.min.x + d.width / 2, d.width / 2 - box.max.x, box.min.z + d.length / 2, d.length / 2 - box.max.z, d.yMax - box.max.y,
        ].map((v) => Math.min(0, v));
        const m = Math.min(...over);
        if (m < -0.03 && !worst) worst = `seed ${seed}${moving ? " moving" : ""}: x ${box.min.x.toFixed(2)}..${box.max.x.toFixed(2)} y ${box.min.y.toFixed(2)}..${box.max.y.toFixed(2)} z ${box.min.z.toFixed(2)}..${box.max.z.toFixed(2)}`;
      }
    }
    lines.push(`${kind.padEnd(13)} ${worst || "fits"}`);
  }
  label.textContent = lines.join("\n");
  label.style.fontSize = "16px";
}

/** Build, render and release many segments (plus obstacles/pickups/skies) and compare GPU memory. */
function showLeak(): void {
  camera.position.set(0, 3.2, 0);
  camera.lookAt(0, 1.6, -12);
  const zones = ZONES.map((z) => ({ id: z.id, count: z.length / SEGMENT_LENGTH, scenery: art.createZoneScenery(z.id) }));
  const kinds = Object.keys(OBSTACLE_DEFS) as ObstacleKind[];
  const show = (objs: THREE.Object3D[]): void => {
    for (const o of objs) scene.add(o);
    renderer.render(scene, camera);
    for (const o of objs) {
      scene.remove(o);
      art.release(o);
    }
  };
  /** Every segment of every zone (lead-in included) for laps 1-4. */
  const allSegments = (): number => {
    let n = 0;
    for (let lap = 1; lap <= 4; lap++) {
      for (const z of zones) {
        for (let i = z.id === "puente-real" ? -4 : 0; i < z.count; i++) {
          const seg = z.scenery.buildSegment(i, z.count, lap);
          seg.position.z = -20;
          const sky = art.createSkyDome();
          show([seg, sky.mesh]);
          n++;
        }
      }
    }
    return n;
  };
  const obstacles = (n: number, seedOf: (k: number) => number): void => {
    for (let k = 0; k < n; k += 20) {
      const batch: THREE.Object3D[] = [];
      for (let j = 0; j < 20; j++) {
        const kind = kinds[(k + j) % kinds.length] ?? "valla";
        const o = art.createObstacle(kind, seedOf(k + j), (k + j) % 3 === 0);
        o.position.set(((j % 5) - 2) * 3, 0, -10 - Math.floor(j / 5) * 6);
        batch.push(o);
        const pk: PickupKind[] = ["bellota", "letra", "ciguena", "iman"];
        const p = art.createPickup(pk[j % 4] ?? "bellota", "BADAJOZ"[j % 7]);
        p.root.position.set(0, 1, -8);
        batch.push(p.root);
      }
      show(batch);
    }
  };
  // warm every shared cache: all variants of all kinds, all segments of laps 1-4
  obstacles(kinds.length * 60, (k) => Math.floor(k / kinds.length));
  const segs = allSegments();
  renderer.render(scene, camera);
  const before = { ...renderer.info.memory };
  // churn: 2,000 obstacles with random 32-bit seeds, then every segment of laps 1-4 again
  obstacles(2000, () => Math.floor(Math.random() * 4294967296));
  allSegments();
  renderer.render(scene, camera);
  const after = { ...renderer.info.memory };
  const ok = after.geometries === before.geometries && after.textures === before.textures;
  label.textContent = [
    `leak test: 2,000 obstacles (random 32-bit seeds) + pickups, ${segs} segments x laps 1-4 + skies`,
    `after warm-up  geometries ${before.geometries}  textures ${before.textures}`,
    `after churn    geometries ${after.geometries}  textures ${after.textures}`,
    ok ? "OK: plateau, nothing leaks" : "LEAK",
  ].join("\n");
  label.style.fontSize = "16px";
}

function showOutfits(): void {
  scene.background = new THREE.Color(0x9cc9f5);
  scene.add(groundPlane(60, 0x8a8f96));
  actorLights();
  const anim = (params.get("anim") ?? "idle") as ActorAnim;
  const actors = OUTFITS.flatMap((o, i) => {
    const front = art.createRunner(o.id);
    const back = art.createRunner(o.id);
    const x = (i - (OUTFITS.length - 1) / 2) * 1.3;
    if (params.get("ride") === "1") {
      front.setRiding?.(true);
      back.setRiding?.(true);
    }
    front.root.position.set(x, 0, 1.6);
    front.root.rotation.y = Math.PI;
    back.root.position.set(x, 0, -0.6);
    scene.add(front.root, back.root);
    const lab = textSprite(o.name);
    lab.position.set(x, 2.25, 1.6);
    lab.scale.set(2, 0.25, 1);
    scene.add(lab);
    return [front, back];
  });
  const box = new THREE.Box3();
  updaters.push((dt) => {
    let worst = 0;
    for (const a of actors) {
      a.update(dt, anim, 14);
      worst = Math.max(worst, actorTop(a.root, box));
    }
    label.textContent = `outfits, anim ${anim}: tallest now ${worst.toFixed(2)} m`;
  });
  if (!params.get("cam")) {
    camera.position.set(0, 1.6, 7.5);
    controls.target.set(0, 0.9, 0.5);
  }
  setSunAround(new THREE.Vector3(0, 0, 0));
}

/** Draw calls / triangles of every segment of every zone, laps 1 and 2. */
function showStats(): void {
  const lines: string[] = ["segment budgets (max over the zone): draws / triangles"];
  for (const z of ZONES) {
    const count = z.length / SEGMENT_LENGTH;
    const sc = art.createZoneScenery(z.id);
    for (const lap of [1, 2]) {
      let md = 0;
      let mt = 0;
      let at = -99;
      let sum = 0;
      for (let i = z.id === "puente-real" ? -4 : 0; i < count; i++) {
        const seg = sc.buildSegment(i, count, lap);
        const st = countStats(seg);
        art.release(seg);
        md = Math.max(md, st.draws);
        sum += st.tris;
        if (st.tris > mt) {
          mt = st.tris;
          at = i;
        }
      }
      lines.push(`${z.id.padEnd(16)} lap ${lap}: max draws ${md}, max tris ${mt} (#${at}), avg tris ${Math.round(sum / count)}`);
    }
  }
  label.textContent = lines.join("\n");
  label.style.fontSize = "15px";
}

switch (view) {
  case "stats":
    showStats();
    break;
  case "outfits":
    showOutfits();
    break;
  case "leak":
    showLeak();
    break;
  case "check":
    showCheck();
    break;
  case "actors":
    showActors();
    break;
  case "sheet":
    showSheet();
    break;
  case "storks":
    showStorks();
    break;
  case "pickups":
    showPickups();
    break;
  case "people":
    showPeople();
    break;
  case "stopped":
    showStopped();
    break;
  case "oranges":
    showOranges();
    break;
  case "zone":
    showZone();
    break;
  case "city":
  case "citystats":
  case "cityleak":
  case "citycheck":
  case "cityatlas":
    void showCityView({ renderer, scene, camera, label, params, updaters, controls, pipeline }, view);
    break;
  default:
    showObstacles();
}

const camParam = params.get("cam");
if (camParam && camParam.includes(",")) {
  const v = camParam.split(",").map(Number);
  camera.position.set(v[0] ?? 0, v[1] ?? 3, v[2] ?? 10);
  controls.target.set(v[3] ?? 0, v[4] ?? 1, v[5] ?? 0);
}
controls.update();

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Optional pre-advance so headless screenshots capture a mid-animation frame.
const preT = Number(params.get("t") ?? "0");
let time = 0;
for (let s = 0; s < preT; s += 1 / 30) {
  time += 1 / 30;
  for (const u of updaters) u(1 / 30, time);
}

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta());
  time += dt;
  for (const u of updaters) u(dt, time);
  if (!params.get("fly")) controls.update();
  pipeline.render(scene, camera);
  const info = renderer.info.render;
  label.dataset["calls"] = String(info.calls);
});

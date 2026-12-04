/**
 * Pedestrians ("peaton" obstacles, #47: redrawn to the runner's standard). Eight people of
 * Badajoz's streets, each with seeded colours: an office worker with a briefcase, a shopper with
 * her bags, an abuela pulling her tartan shopping trolley, a tourist with sun hat, camera and
 * backpack, a student in a hoodie with a backpack and headphones, a dog walker with a small dog on
 * a lead, an old man in a flat cap with his walking stick, and a mother pushing a pram. Smooth
 * rounded forms in real proportions (about seven heads tall), a face, hair, clothes that read at a
 * glance.
 *
 * One merged mesh per person (one draw call, shared by every copy of a variant), posed in the
 * vertex shader from the attribute `aRig` (swing direction, part, pivot heights): a walker's stride
 * is phased by how far along its own facing it has come (`PEDESTRIAN_STRIDE` per step), so its feet
 * stay planted at whatever speed it walks; legs swing from the hip with the knee bending on the
 * forward swing, the body bobs so the standing foot stays on the ground, the arms swing against
 * the legs, the dog trots. Standing people idle: a slow weight shift, small arm movements, a
 * look around. The shadow pass poses them too. Origin at the feet, facing +Z (towards the runner).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SkinBuilder, ellipsoid, tube, v3, type Paint, type Piece, type V } from "./characters/skin";
import { makeRng, type Rng } from "./rng";
import { withRim } from "./toon/shading";

/** Metres per step of a walker (a whole stride, both legs, is twice this). */
export const PEDESTRIAN_STRIDE = 0.68;

/** Parts of a person for the vertex shader (aRig.y). */
const PART = { body: 0, thigh: 1, shin: 2, arm: 3, head: 4, dogLeg: 5 } as const;

const uTime = { value: 0 };

const POSE_GLSL = /* glsl */ `
attribute vec4 aRig;
uniform float uPedTime;
vec3 pedRotX(vec3 p, float a, float py, float isPoint) {
  float c = cos(a), s = sin(a);
  float dy = p.y - py * isPoint;
  return vec3(p.x, py * isPoint + dy * c + p.z * s, p.z * c - dy * s);
}
vec3 pedRotY(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}
vec3 pedPose(vec3 p, float isPoint) {
  float dir = aRig.x;
  float part = aRig.y;
  float hash = fract(dot(modelMatrix[3].xz, vec2(0.37, 0.71)));
  #ifdef PED_WALK
  // stride phase from the distance come along its own facing: planted feet at any speed
  vec2 fwd = modelMatrix[2].xz;
  float len = max(length(fwd), 1e-5);
  float ph = dot(modelMatrix[3].xz, fwd / len) / ${(PEDESTRIAN_STRIDE * 2).toFixed(3)} * 6.2831853 + hash * 6.2831853;
  float sw = sin(ph);
  float legA = 0.36 * sw;
  if (part > 0.5 && part < 2.5) {
    float a = legA * dir;
    if (part > 1.5) {
      // the knee bends while the leg swings forward, straight at the heel strike
      float k = -0.95 * max(0.0, cos(ph) * dir);
      p = pedRotX(p, k, aRig.w, isPoint);
    }
    p = pedRotX(p, a, aRig.z, isPoint);
  } else if (part > 2.5 && part < 3.5) {
    p = pedRotX(p, -0.32 * sw * dir, aRig.z, isPoint);
  } else if (part > 4.5) {
    // the dog trots: diagonal pairs, twice the cadence
    p = pedRotX(p, 0.45 * sin(ph * 2.0) * dir, aRig.z, isPoint);
  }
  // the body drops as the legs spread, so the standing foot stays on the ground
  if (part < 4.5) p.y -= isPoint * 0.86 * (1.0 - cos(legA));
  #else
  float t = uPedTime + hash * 40.0;
  if (part > 2.5 && part < 3.5) p = pedRotX(p, 0.05 * sin(t * 1.1 + hash * 3.0) * dir, aRig.z, isPoint);
  if (part > 3.5 && part < 4.5) {
    // a slow look around
    float look = sin(t * 0.33 + hash * 9.0);
    p = pedRotY(p, 0.45 * look * look * look);
  }
  if (part < 4.5 && part != 1.0 && part != 2.0) {
    // weight shifting from foot to foot
    float lean = 0.014 * sin(t * 0.7 + hash * 5.0);
    if (isPoint > 0.5) p.x += lean * clamp(p.y / 1.7, 0.0, 1.0);
  }
  #endif
  return p;
}
`;

function patch(s: THREE.WebGLProgramParametersWithUniforms, walk: boolean): void {
  s.uniforms["uPedTime"] = uTime;
  s.vertexShader = s.vertexShader
    .replace("#include <common>", `#include <common>\n${walk ? "#define PED_WALK\n" : ""}${POSE_GLSL}`)
    .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed = pedPose(transformed, 1.0);");
  if (s.vertexShader.includes("#include <beginnormal_vertex>")) {
    s.vertexShader = s.vertexShader.replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nobjectNormal = pedPose(objectNormal, 0.0);");
  }
}

const MATS = new Map<string, THREE.Material>();
function mat(walking: boolean, depth: boolean): THREE.Material {
  const key = `${walking}:${depth}`;
  let m = MATS.get(key);
  if (m) return m;
  if (depth) {
    m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  } else {
    // smooth, with the rim, like the runner and the waiter (./toon/shading.ts)
    m = withRim(new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.userData["cast"] = true;
  }
  m.onBeforeCompile = (s) => patch(s, walking);
  m.customProgramCacheKey = () => `peaton-${walking ? "walk" : "idle"}-${depth ? "depth" : "colour"}`;
  MATS.set(key, m);
  return m;
}

// ---------------------------------------------------------------------------
// building blocks
// ---------------------------------------------------------------------------

/** One part of the person: a SkinBuilder plus its rig values (aRig). */
class Part {
  readonly b = new SkinBuilder(null);
  /** dir: swing direction and amount (0: held still); pivot (and knee): heights it turns about. */
  constructor(public dir: number, readonly part: number, public pivot: number, public knee = 0) {}
  add(p: Piece, paint: Paint, mottle = 0.03): this {
    this.b.add(p, paint, null, { mottle });
    return this;
  }
  geometry(): THREE.BufferGeometry | null {
    if (this.b.triangles === 0) return null;
    const g = this.b.build(false);
    g.deleteAttribute("rough");
    const n = g.getAttribute("position").count;
    const rig = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) rig.set([this.dir, this.part, this.pivot, this.knee], i * 4);
    g.setAttribute("aRig", new THREE.BufferAttribute(rig, 4));
    return g;
  }
}

/** A box as a piece (flat faces keep their own normals: three's box has a vertex per face). */
function box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): Piece {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(cx, cy, cz);
  const p = g.getAttribute("position");
  const pts: V[] = [];
  for (let i = 0; i < p.count; i++) pts.push(v3(p.getX(i), p.getY(i), p.getZ(i)));
  const tris = Array.from(g.getIndex()?.array ?? []);
  g.dispose();
  return { pts, tris };
}

/** Low detail (terrace occupants, seen from the street): fewer segments, no small face parts. */
const LOD = { low: false };
const ball = (x: number, y: number, z: number, rx: number, ry = rx, rz = rx, w = 8, h = 6): Piece =>
  ellipsoid(v3(x, y, z), rx, ry, rz, LOD.low ? Math.min(w, 6) : w, LOD.low ? Math.min(h, 4) : h);
/** A limb: a tube from a to b (radius ra to rb). */
const limb = (a: V, b: V, ra: number, rb: number, segs = 6, depth = 1): Piece =>
  tube([a, b], [[0, ra, ra * depth], [1, rb, rb * depth]], LOD.low ? Math.min(segs, 5) : segs, 1, { capA: 0, capB: 0, up: v3(0, 0, 1) });

/** The look of one person: build, clothes and colours. */
interface Look {
  h: number;
  /** Width multiplier for the torso and hips. */
  girth: number;
  skin: number;
  hair: number;
  hairStyle: "short" | "long" | "bun" | "ponytail" | "bald" | "curly";
  top: number;
  sleeve: "long" | "short";
  /** Torso length kept to the hips (jacket, cardigan) or a hoodie's hem. */
  bottom: number;
  bottomStyle: "trousers" | "skirt" | "shorts" | "leggings";
  legs: number;
  shoes: number;
  /** Forward stoop of the upper body (old people). */
  stoop: number;
}

const SKINS = [0xf1c9a5, 0xe8b896, 0xd49a74, 0xc68642, 0xa86b45, 0x8d5524];
const HAIRS = [0x2b2420, 0x4a3122, 0x6b4a2b, 0x9b7a52, 0x1a1a1a, 0xc59a5a];
const GREYS = [0xcfcac2, 0xe6e2dc, 0xb9b4ad];

/** The person's body (everything but the props), into the parts. */
function person(l: Look, parts: { body: Part; head: Part; thighL: Part; shinL: Part; thighR: Part; shinR: Part; armL: Part; armR: Part }, opts: { armL?: [number, number, number]; armR?: [number, number, number] } = {}): void {
  const s = l.h / 1.72;
  const y = (v: number): number => v * s;
  const g = l.girth;
  const hipY = y(0.87);
  const kneeY = y(0.47);
  const shoulderY = y(1.42);
  const st = l.stoop;
  // legs: thigh (to the knee), shin and shoe; trousers to the ankle, shorts or skirt above the knee
  for (const [side, thigh, shin] of [[-1, parts.thighL, parts.shinL], [1, parts.thighR, parts.shinR]] as const) {
    const x = side * 0.092 * Math.min(1.15, g);
    const legCol = (yy: number): number => {
      if (l.bottomStyle === "trousers" || l.bottomStyle === "leggings") return l.bottom;
      if (l.bottomStyle === "shorts") return yy > y(0.55) ? l.bottom : l.legs;
      return l.legs;
    };
    thigh.add(limb(v3(x, hipY + 0.03, 0), v3(x * 0.97, kneeY, 0.012), 0.083 * g, 0.056), (p, out) => {
      out.set(legCol(p.y));
    });
    const shinCol = l.bottomStyle === "trousers" || l.bottomStyle === "leggings" ? l.bottom : l.legs;
    if (!LOD.low) shin.add(ball(x * 0.97, kneeY, 0.012, 0.056, 0.056, 0.056, 6, 4), shinCol);
    shin.add(limb(v3(x * 0.97, kneeY, 0.012), v3(x * 0.95, y(0.085), -0.005), 0.054, 0.038), shinCol);
    // the shoe: a rounded toe box forward (+Z) on a flat sole
    shin.add(ball(x * 0.95, 0.055, 0.045, 0.052, 0.05, 0.12, 6, 4), l.shoes);
    shin.add(box(x * 0.95, 0.012, 0.04, 0.088, 0.024, 0.215), 0x2a2522);
  }
  const body = parts.body;
  // hips / seat
  body.add(ball(0, hipY + 0.02, -0.005, 0.165 * g, 0.11, 0.115 * g, 8, 5), l.bottomStyle === "skirt" ? l.bottom : l.bottom);
  if (l.bottomStyle === "skirt") {
    // a skirt flaring to just below the knee
    body.add(tube([v3(0, hipY + 0.05, 0), v3(0, kneeY - 0.04, 0.01)], [[0, 0.17 * g, 0.12 * g], [1, 0.22 * g, 0.17 * g]], 10, 2, { capA: 0.4, capB: -1, up: v3(0, 0, 1) }), l.bottom);
  }
  // torso: waist to shoulders, leaning forward by the stoop
  const top = v3(0, shoulderY + 0.01, st * 0.12);
  body.add(tube([v3(0, hipY + 0.04, 0), v3(0, y(1.15), st * 0.05), top], [[0, 0.15 * g, 0.105 * g], [0.55, 0.175 * g, 0.12 * g], [1, 0.165 * Math.min(g, 1.1), 0.095]], LOD.low ? 6 : 8, LOD.low ? 2 : 3, { capA: 0, capB: LOD.low ? 0.3 : 0.55, up: v3(0, 0, 1) }), l.top);
  // neck and head (the head is its own part: it looks around while standing)
  const head = parts.head;
  const hy = y(1.6);
  const hz = st * 0.16 + 0.01;
  body.add(limb(v3(0, shoulderY - 0.02, st * 0.12), v3(0, hy - 0.08, hz - 0.01), 0.048, 0.043), l.skin);
  head.add(ball(0, hy, hz, 0.094, 0.114, 0.104, 9, 6), l.skin);
  // face: nose, eyes, brows, ears (the eyes alone at low detail)
  if (!LOD.low) head.add(ball(0, hy - 0.018, hz + 0.103, 0.017, 0.026, 0.02, 5, 4), l.skin);
  for (const sx of [-1, 1]) {
    head.add(ball(sx * 0.036, hy + 0.012, hz + 0.092, 0.013, 0.016, 0.01, 4, 3), 0x1e1a18, 0);
    if (!LOD.low) head.add(ball(sx * 0.093, hy - 0.004, hz - 0.005, 0.016, 0.026, 0.014, 4, 3), l.skin);
  }
  if (!LOD.low) head.add(ball(0, hy - 0.06, hz + 0.088, 0.024, 0.006, 0.008, 5, 3), 0x9a4a42, 0);
  // hair
  const hc = l.hair;
  switch (l.hairStyle) {
    case "bald":
      head.add(ball(0, hy - 0.005, hz - 0.03, 0.1, 0.075, 0.095, 8, 5), hc);
      break;
    case "short":
      head.add(ball(0, hy + 0.035, hz - 0.018, 0.1, 0.098, 0.106, 8, 5), hc);
      break;
    case "curly":
      head.add(ball(0, hy + 0.04, hz - 0.015, 0.112, 0.1, 0.115, 8, 5), hc);
      for (const [dx, dy, dz] of [[-0.07, 0.07, -0.04], [0.07, 0.07, -0.04], [0, 0.1, -0.03], [-0.05, 0.03, -0.08], [0.05, 0.03, -0.08]] as const) {
        head.add(ball(dx, hy + dy, hz + dz, 0.05, 0.045, 0.05, 6, 4), hc);
      }
      break;
    case "bun":
      head.add(ball(0, hy + 0.035, hz - 0.018, 0.102, 0.1, 0.108, 8, 5), hc);
      head.add(ball(0, hy + 0.08, hz - 0.1, 0.05, 0.048, 0.048, 7, 5), hc);
      break;
    case "ponytail":
      head.add(ball(0, hy + 0.035, hz - 0.018, 0.102, 0.1, 0.108, 8, 5), hc);
      head.add(limb(v3(0, hy + 0.05, hz - 0.1), v3(0, hy - 0.16, hz - 0.13), 0.035, 0.018, 6), hc);
      break;
    case "long":
      head.add(ball(0, hy + 0.035, hz - 0.018, 0.104, 0.102, 0.11, 8, 5), hc);
      // falling to the shoulder blades behind
      head.add(tube([v3(0, hy + 0.03, hz - 0.05), v3(0, hy - 0.22, hz - 0.08)], [[0, 0.1, 0.06], [1, 0.11, 0.035]], 8, 2, { capA: 0.3, capB: 0.4, up: v3(0, 0, 1) }), hc);
      break;
  }
  // arms: shoulder to elbow to wrist, then the hand; sleeves in the top's colour
  for (const [side, arm, pose] of [[-1, parts.armL, opts.armL], [1, parts.armR, opts.armR]] as const) {
    const sx = side * (0.2 * Math.min(1.12, g));
    // pose: [forward reach of the elbow, forward reach of the wrist, wrist drop] (0 = hanging)
    const [ef, wf, wd] = pose ?? [0.0, 0.05, 0];
    const sh = v3(sx, shoulderY - 0.03, st * 0.1);
    const el = v3(sx + side * 0.025, shoulderY - 0.3 + ef * 0.1, st * 0.1 + ef);
    const wr = v3(sx + side * 0.03, shoulderY - 0.55 + wd + (wf > 0.15 ? 0.2 : 0), st * 0.08 + wf);
    // the shoulder's round cap and the elbow, so the joints read round; a short sleeve ends
    // halfway down the upper arm
    arm.add(ball(sh.x - side * 0.012, sh.y + 0.005, sh.z, 0.064, 0.058, 0.06, 7, 5), l.top);
    if (l.sleeve === "long") arm.add(limb(sh, el, 0.05, 0.04), l.top);
    else {
      const mid = sh.clone().lerp(el, 0.45);
      arm.add(limb(sh, mid, 0.053, 0.05), l.top);
      arm.add(limb(mid, el, 0.044, 0.04), l.skin);
    }
    if (!LOD.low) arm.add(ball(el.x, el.y, el.z, 0.04, 0.04, 0.04, 5, 4), l.sleeve === "long" ? l.top : l.skin);
    arm.add(limb(el, wr, 0.04, 0.032), l.sleeve === "long" ? l.top : l.skin);
    const hd = wr.clone().addScaledVector(wr.clone().sub(el).normalize(), 0.055);
    arm.add(ball(hd.x, hd.y, hd.z, 0.034, 0.048, 0.03, 5, 4), l.skin);
  }
}

/** Where a hand is (the end of the arm as person() draws it), for props held in it. */
function handAt(l: Look, side: -1 | 1, pose?: [number, number, number]): V {
  const s = l.h / 1.72;
  const shoulderY = 1.42 * s;
  const sx = side * (0.2 * Math.min(1.12, l.girth));
  const [ef, wf, wd] = pose ?? [0.0, 0.05, 0];
  const el = v3(sx + side * 0.025, shoulderY - 0.3 + ef * 0.1, l.stoop * 0.1 + ef);
  const wr = v3(sx + side * 0.03, shoulderY - 0.55 + wd + (wf > 0.15 ? 0.2 : 0), l.stoop * 0.08 + wf);
  return wr.clone().addScaledVector(wr.clone().sub(el).normalize(), 0.06);
}

function pick<T>(r: Rng, items: readonly T[]): T {
  return r.pick(items);
}

// ---------------------------------------------------------------------------
// the eight people
// ---------------------------------------------------------------------------

/** Number of distinct pedestrians (kinds); each comes in seeded colours. */
export const PEDESTRIAN_KINDS = 8;

/** Build a pedestrian template. Origin at the feet, facing +Z (towards the runner). */
export function buildPedestrian(seed: number, walking: boolean): THREE.Group {
  const r = makeRng(seed * 2654435761 + 7);
  const kind = seed % PEDESTRIAN_KINDS;
  const hipY = 0.87;
  const shoulder = 1.39;
  const P = {
    body: new Part(0, PART.body, hipY),
    head: new Part(0, PART.head, 1.5),
    thighL: new Part(1, PART.thigh, hipY),
    shinL: new Part(1, PART.shin, hipY, 0.47),
    thighR: new Part(-1, PART.thigh, hipY),
    shinR: new Part(-1, PART.shin, hipY, 0.47),
    armL: new Part(-1, PART.arm, shoulder),
    armR: new Part(1, PART.arm, shoulder),
  };
  const extra: Part[] = [];
  let height = 1.72;
  const skin = pick(r, SKINS);
  const base: Look = {
    h: 1.72, girth: 1, skin, hair: pick(r, HAIRS), hairStyle: "short", top: 0x2a5d73, sleeve: "long",
    bottom: 0x283044, bottomStyle: "trousers", legs: skin, shoes: 0x2a2522, stoop: 0,
  };
  switch (kind) {
    case 0: {
      // office worker: dark suit, white shirt and tie, briefcase in the right hand
      const l: Look = { ...base, h: r.range(1.74, 1.82), top: pick(r, [0x2b2f3a, 0x3a3f4b, 0x1f2a44, 0x4a4e57]), hairStyle: r.chance(0.2) ? "bald" : "short" };
      l.bottom = l.top;
      height = l.h;
      person(l, P);
      const s = l.h / 1.72;
      P.body.add(box(0, 1.36 * s, 0.096, 0.08, 0.11, 0.02, 0.25), 0xf4f2ee);
      P.body.add(box(0, 1.3 * s, 0.112, 0.03, 0.18, 0.012, 0.2), pick(r, [0xa82a2a, 0x2a4a8a, 0x6a2a6a, 0x2a6a4a]));
      const h = handAt(l, 1);
      P.armR.add(box(h.x + 0.03, h.y - 0.14, h.z, 0.08, 0.27, 0.37), pick(r, [0x3a2416, 0x1d1d1d, 0x5a3a22]));
      P.armR.add(box(h.x + 0.02, h.y - 0.01, h.z, 0.03, 0.03, 0.12), 0x1d1d1d);
      break;
    }
    case 1: {
      // shopper: blouse, skirt or trousers, long hair, a handbag and a paper bag
      const skirt = r.chance(0.55);
      const l: Look = {
        ...base, h: r.range(1.6, 1.7), girth: 0.92, hairStyle: pick(r, ["long", "ponytail", "bun"] as const),
        top: pick(r, [0xe07a5f, 0xf2cc8f, 0x81b29a, 0xf4f1de, 0xc94f6d, 0x5e9fd8]), sleeve: pick(r, ["short", "long"] as const),
        bottom: pick(r, [0x283044, 0x3d405b, 0xd9cfbd, 0x6b705c, 0x22223b]), bottomStyle: skirt ? "skirt" : "trousers",
        shoes: pick(r, [0x2a2522, 0x8a3b2e, 0xd9cfbd]),
      };
      height = l.h;
      person(l, P);
      const s = l.h / 1.72;
      // handbag hanging at the left hip from the shoulder strap
      P.body.add(box(-0.215, 1.0 * s, 0.02, 0.06, 0.18, 0.26), pick(r, [0x6b3a2a, 0x1d1d1d, 0xb5833f, 0x8a2a3a]));
      P.body.add(tube([v3(-0.2, 1.08 * s, 0.03), v3(-0.13, 1.42 * s, 0.02), v3(0.05, 1.41 * s, -0.02)], [[0, 0.012], [1, 0.012]], 4, 3, { capA: 0, capB: 0 }), 0x3a2a20);
      // a paper shopping bag with handles in the right hand
      const h = handAt(l, 1);
      P.armR.add(box(h.x + 0.04, h.y - 0.2, h.z, 0.1, 0.3, 0.26), pick(r, [0xc9a66b, 0xe9e2d0, 0x2f6b4f, 0xd62828]));
      break;
    }
    case 2: {
      // abuela: short and round, grey curls, cardigan, skirt, pulling her tartan trolley
      const l: Look = {
        ...base, h: r.range(1.52, 1.6), girth: 1.18, hair: pick(r, GREYS), hairStyle: r.chance(0.5) ? "curly" : "bun",
        top: pick(r, [0x7a2433, 0x2f4a6b, 0x5a4a7a, 0x3a5a3a, 0x8a6a4a]), bottom: pick(r, [0x2a2a33, 0x4a3f46, 0x3b3540]),
        bottomStyle: "skirt", legs: 0xc8a48a, shoes: 0x2a2522, stoop: 0.15,
      };
      const armR: [number, number, number] = [-0.02, -0.12, 0.02];
      height = l.h;
      // the right arm holds the trolley: it does not swing
      P.armR.dir = 0;
      person(l, P, { armR });
      // the trolley behind her right hand, its handle in the hand (it rolls along: no swing)
      const h = handAt(l, 1, armR);
      const tx = h.x + 0.06;
      const tz = h.z - 0.24;
      const tartan = pick(r, [0x7a2433, 0x2f4a6b, 0x3a5a3a, 0x4a3f2a]);
      P.body.add(box(tx, 0.45, tz, 0.26, 0.5, 0.2, 0.18), tartan);
      for (const by of [0.34, 0.52]) P.body.add(box(tx, by, tz, 0.265, 0.035, 0.205, 0.18), 0xd8c27a);
      P.body.add(box(tx, 0.73, tz + 0.05, 0.27, 0.06, 0.21, 0.18), 0x2a2522);
      P.body.add(limb(v3(tx, 0.7, tz + 0.06), v3(h.x, h.y, h.z), 0.012, 0.012, 5), 0x8a8d91);
      P.body.add(ball(tx, 0.08, tz - 0.06, 0.02, 0.075, 0.075, 8, 5), 0x1a1a1a);
      break;
    }
    case 3: {
      // tourist: sun hat, bright T-shirt, shorts, white trainers, backpack, camera at the chest
      const l: Look = {
        ...base, h: r.range(1.68, 1.84), girth: r.range(0.95, 1.12), skin: pick(r, [0xf1c9a5, 0xf5d3b8, 0xe8b896]),
        hair: pick(r, [0xc59a5a, 0x9b7a52, 0x4a3122]), top: pick(r, [0xe63946, 0x2a9d8f, 0xf4a261, 0x457b9d, 0xffffff]), sleeve: "short",
        bottom: pick(r, [0xc2b280, 0x8a7b6a, 0x6b705c]), bottomStyle: "shorts", shoes: 0xf2f2f2,
      };
      l.legs = l.skin;
      height = l.h;
      person(l, P);
      const s = l.h / 1.72;
      const hz = 0.01;
      P.head.add(tube([v3(0, 1.7 * s, hz), v3(0, 1.71 * s, hz)], [[0, 0.2, 0.2], [1, 0.2, 0.2]], 12, 1, { capA: 0, capB: 0 }), 0xe8dcb5);
      P.head.add(ball(0, 1.73 * s, hz - 0.01, 0.105, 0.07, 0.11, 10, 5), 0xe8dcb5);
      P.head.add(box(0, 1.618 * s, 0.103, 0.12, 0.03, 0.015), 0x1a1a1a);
      P.body.add(box(0, 1.15 * s, -0.2, 0.28, 0.38, 0.16), pick(r, [0x2a6f97, 0xd35400, 0x27ae60, 0x34495e]));
      P.body.add(box(0, 1.2 * s, 0.14, 0.13, 0.08, 0.07), 0x1d1d1d);
      P.body.add(ball(0, 1.2 * s, 0.185, 0.03, 0.03, 0.025, 6, 4), 0x333333);
      break;
    }
    case 4: {
      // student: hoodie, jeans, trainers, a big backpack, headphones
      const l: Look = {
        ...base, h: r.range(1.66, 1.8), girth: 0.95, hairStyle: pick(r, ["short", "ponytail", "long", "curly"] as const),
        top: pick(r, [0x6a4c93, 0xe76f51, 0x2a9d8f, 0x264653, 0xe9c46a, 0x8ab17d]), bottom: pick(r, [0x3b5675, 0x4a6a8a, 0x2c3e50]),
        shoes: pick(r, [0xf2f2f2, 0x1d1d1d, 0xd62828]),
      };
      height = l.h;
      person(l, P);
      const s = l.h / 1.72;
      // the hood down on the back, the backpack over it
      P.body.add(ball(0, 1.43 * s, -0.08, 0.12, 0.06, 0.07, 8, 5), l.top);
      P.body.add(box(0, 1.1 * s, -0.2, 0.3, 0.4, 0.17), pick(r, [0x1d1d1d, 0xd62828, 0x2a6f97, 0x3a5a40]));
      P.body.add(box(0, 1.0 * s, -0.29, 0.22, 0.14, 0.04), 0x2a2a2a);
      P.head.add(tube([v3(-0.105, 1.6 * s, 0.01), v3(0, 1.73 * s, 0.0), v3(0.105, 1.6 * s, 0.01)], [[0, 0.012], [1, 0.012]], 4, 4, { capA: 0, capB: 0 }), 0x1d1d1d);
      for (const sx of [-1, 1]) P.head.add(ball(sx * 0.1, 1.6 * s, 0.01, 0.025, 0.04, 0.04, 6, 4), pick(r, [0xd62828, 0xffffff, 0x1d1d1d]));
      break;
    }
    case 5: {
      // dog walker: sporty jacket, the lead in the right hand to a small dog trotting ahead
      const l: Look = {
        ...base, h: r.range(1.62, 1.8), girth: r.range(0.92, 1.08), hairStyle: pick(r, ["short", "ponytail", "bun"] as const),
        top: pick(r, [0x3d5a80, 0x98c1d9, 0xee6c4d, 0x293241, 0x6d597a]), bottom: pick(r, [0x1d1d1d, 0x3d405b, 0x4a4e69]),
        bottomStyle: r.chance(0.5) ? "leggings" : "trousers", shoes: pick(r, [0xf2f2f2, 0x5e9fd8]),
      };
      const armR: [number, number, number] = [0.08, 0.22, 0.05];
      height = l.h;
      P.armR.dir = 0;
      person(l, P, { armR });
      // the dog: a small white or tan dog ahead and to the right, on four trotting legs
      const coat = pick(r, [0xf4f1ea, 0xc8a06a, 0x3a2a20, 0x9a7a5a]);
      const dx = 0.28;
      const dz = 0.42;
      const dog = P.body;
      dog.add(ball(dx, 0.27, dz, 0.075, 0.08, 0.17, 8, 5), coat);
      dog.add(ball(dx, 0.38, dz + 0.19, 0.06, 0.065, 0.075, 8, 5), coat);
      dog.add(ball(dx, 0.365, dz + 0.26, 0.028, 0.028, 0.04, 6, 4), coat);
      dog.add(ball(dx, 0.37, dz + 0.3, 0.012, 0.012, 0.01, 4, 3), 0x1a1a1a);
      for (const sx of [-1, 1]) dog.add(ball(dx + sx * 0.04, 0.44, dz + 0.17, 0.018, 0.04, 0.02, 5, 4), coat === 0xf4f1ea ? 0xc8a06a : coat);
      dog.add(limb(v3(dx, 0.3, dz - 0.16), v3(dx, 0.42, dz - 0.24), 0.015, 0.01, 5), coat);
      dog.add(tube([v3(dx, 0.33, dz + 0.12), v3(dx, 0.33, dz + 0.1)], [[0, 0.05], [1, 0.05]], 8, 1, { capA: 0, capB: 0 }), 0xd62828);
      const hand = handAt(l, 1, armR);
      dog.add(limb(v3(hand.x, hand.y, hand.z), v3(dx, 0.36, dz + 0.12), 0.006, 0.006, 4), 0xd62828);
      for (const [lx, lz, dir] of [[-1, 1, 1], [1, 1, -1], [-1, -1, -1], [1, -1, 1]] as const) {
        const leg = new Part(dir, PART.dogLeg, 0.24);
        leg.add(limb(v3(dx + lx * 0.04, 0.24, dz + lz * 0.11), v3(dx + lx * 0.04, 0.02, dz + lz * 0.11), 0.022, 0.017, 5), coat);
        extra.push(leg);
      }
      break;
    }
    case 6: {
      // old man: flat cap, cardigan over a shirt, trousers, walking stick, a little stooped
      const l: Look = {
        ...base, h: r.range(1.62, 1.72), girth: 1.05, hair: pick(r, GREYS), hairStyle: "bald",
        top: pick(r, [0x6b5a4a, 0x4a4e57, 0x5a6a5a, 0x7a6a5a]), bottom: pick(r, [0x4a4a4a, 0x5a5048, 0x3a3f4b]), stoop: 0.35,
      };
      const armR: [number, number, number] = [0.04, 0.12, 0.02];
      height = l.h;
      P.armR.dir = 0;
      person(l, P, { armR });
      const s = l.h / 1.72;
      const hz = 0.35 * 0.16 + 0.01;
      const cap = pick(r, [0x5a5048, 0x3a3f4b, 0x6b5a3a]);
      P.head.add(ball(0, 1.665 * s, hz - 0.005, 0.108, 0.05, 0.115, 10, 5), cap);
      P.head.add(box(0, 1.66 * s, hz + 0.11, 0.17, 0.018, 0.08, -0.15), cap);
      P.body.add(ball(0, 1.405 * s, 0.35 * 0.12 + 0.01, 0.068, 0.028, 0.062, 8, 4), 0xe9e2d0); // the shirt collar
      const h = handAt(l, 1, armR);
      P.body.add(limb(v3(h.x, h.y, h.z), v3(h.x + 0.04, 0.0, h.z + 0.12), 0.013, 0.012, 5), 0x5a3a22);
      P.body.add(limb(v3(h.x - 0.05, h.y + 0.01, h.z), v3(h.x + 0.01, h.y + 0.01, h.z), 0.014, 0.014, 5), 0x5a3a22);
      break;
    }
    default: {
      // mother pushing a pram: ponytail, top, jeans, both hands on the handle
      const l: Look = {
        ...base, h: r.range(1.6, 1.72), girth: 0.95, hairStyle: pick(r, ["ponytail", "bun", "long"] as const),
        top: pick(r, [0xf4f1de, 0xe07a5f, 0x81b29a, 0xf2cc8f, 0x3d405b]), sleeve: "short", bottom: pick(r, [0x3b5675, 0x4a6a8a, 0x1d1d1d]),
        shoes: pick(r, [0xf2f2f2, 0x8a3b2e]),
      };
      const reach: [number, number, number] = [0.14, 0.34, 0.08];
      height = l.h;
      P.armL.dir = 0;
      P.armR.dir = 0;
      person(l, P, { armL: reach, armR: reach });
      const h = handAt(l, 1, reach);
      const pc = pick(r, [0x2f3e4e, 0x6b4a6b, 0x3a5a40, 0xb9b2a5, 0x8a3b4e]);
      const pz = h.z + 0.38;
      P.body.add(box(0, 0.58, pz, 0.38, 0.26, 0.5), pc);
      P.body.add(ellipsoid(v3(0, 0.7, pz - 0.12), 0.2, 0.22, 0.2, 8, 5), pc);
      P.body.add(limb(v3(-0.2, h.y, h.z + 0.02), v3(0.2, h.y, h.z + 0.02), 0.016, 0.016, 5), 0x1a1a1a);
      for (const sx of [-1, 1]) {
        P.body.add(limb(v3(sx * 0.2, h.y, h.z + 0.02), v3(sx * 0.17, 0.62, pz - 0.2), 0.012, 0.012, 4), 0x1a1a1a);
        for (const dz of [-0.17, 0.2]) P.body.add(ball(sx * 0.18, 0.1, pz + dz, 0.025, 0.1, 0.1, 8, 5), 0x1a1a1a);
      }
      break;
    }
  }
  // the joints follow the person's height
  const s = height / 1.72;
  for (const p of Object.values(P)) {
    p.pivot *= s;
    p.knee *= s;
  }
  const geos = [...Object.values(P), ...extra].map((p) => p.geometry()).filter((g): g is THREE.BufferGeometry => g !== null);
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  const out = new THREE.Group();
  if (!merged) return out;
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  if (merged.boundingSphere) merged.boundingSphere.radius += 0.3; // room for the swing
  const mesh = new THREE.Mesh(merged, mat(walking, false));
  mesh.customDepthMaterial = mat(walking, true);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.onBeforeRender = () => {
    uTime.value = performance.now() / 1000;
  };
  out.add(mesh);
  return out;
}

// ---------------------------------------------------------------------------
// terrace occupants (#47, round 4: the bars' terraces were empty)
// ---------------------------------------------------------------------------

/** A seat at a bar terrace (world position on the ground, facing `ry`: +Z turned by ry). */
export interface TerraceSeat {
  x: number;
  y: number;
  z: number;
  ry: number;
  /** Standing at the table rather than sitting. */
  standing: boolean;
  /** Draw a chair under a seated person (terraces whose tables have none). */
  chair: boolean;
  seed: number;
  /** Still there at night (bars are lit, but fewer people sit out). */
  night: boolean;
}

/** Turn a part about the X axis through height `py` (the pose shader's rotation: + swings forward). */
function swing(g: THREE.BufferGeometry, a: number, py: number): void {
  g.translate(0, -py, 0);
  g.applyMatrix4(new THREE.Matrix4().makeRotationX(-a));
  g.translate(0, py, 0);
}

const terraceCache = new Map<string, THREE.BufferGeometry>();

/** A terrace customer: low detail, static, seated (with a chair or without) or standing, facing +Z. */
function terraceTemplate(seed: number, standing: boolean, chair: boolean): THREE.BufferGeometry {
  const key = `${seed % 24}:${standing}:${chair}`;
  const hit = terraceCache.get(key);
  if (hit) return hit;
  const r = makeRng((seed % 24) * 7919 + 101);
  const old = r.chance(0.25);
  const skin = pick(r, SKINS);
  const l: Look = {
    h: r.range(1.6, 1.82), girth: r.range(0.92, 1.15), skin,
    hair: old ? pick(r, GREYS) : pick(r, HAIRS), hairStyle: old ? pick(r, ["bald", "curly", "short"] as const) : pick(r, ["short", "long", "ponytail", "bun", "curly"] as const),
    top: pick(r, [0xe07a5f, 0xf2cc8f, 0x81b29a, 0xf4f1de, 0x3d405b, 0x2a5d73, 0xc94f6d, 0x5e9fd8, 0xffffff, 0x6b5a4a]),
    sleeve: pick(r, ["short", "long"] as const), bottom: pick(r, [0x283044, 0x3b5675, 0xd9cfbd, 0x6b705c, 0x22223b, 0x8a7b6a]),
    bottomStyle: pick(r, ["trousers", "trousers", "skirt", "shorts"] as const), legs: skin, shoes: pick(r, [0x2a2522, 0xf2f2f2, 0x8a3b2e]), stoop: 0,
  };
  // (a skirt is part of the body: it would not sit down with the thighs)
  if (!standing && l.bottomStyle === "skirt") l.bottomStyle = "trousers";
  const s = l.h / 1.72;
  const hipY = 0.87 * s;
  const kneeY = 0.47 * s;
  const P = {
    body: new Part(0, PART.body, 0), head: new Part(0, PART.head, 0),
    thighL: new Part(0, PART.thigh, 0), shinL: new Part(0, PART.shin, 0), thighR: new Part(0, PART.thigh, 0), shinR: new Part(0, PART.shin, 0),
    armL: new Part(0, PART.arm, 0), armR: new Part(0, PART.arm, 0),
  };
  LOD.low = true;
  try {
    person(l, P);
  } finally {
    LOD.low = false;
  }
  const geos: THREE.BufferGeometry[] = [];
  for (const [name, part] of Object.entries(P)) {
    const g = part.geometry();
    if (!g) continue;
    g.deleteAttribute("aRig");
    if (!standing) {
      // sitting: thighs forward, shins hanging down, forearms towards the table
      if (name === "shinL" || name === "shinR") {
        swing(g, -Math.PI / 2, kneeY);
        swing(g, Math.PI / 2, hipY);
      } else if (name === "thighL" || name === "thighR") swing(g, Math.PI / 2, hipY);
      else if (name === "armL" || name === "armR") swing(g, 0.75, 1.39 * s);
    }
    geos.push(g);
  }
  if (!standing && chair) {
    // an aluminium bar chair under them (these bars' tables have none of their own)
    const c = new Part(0, 0, 0);
    const seat = hipY - 0.06;
    c.add(box(0, seat - 0.03, 0.09, 0.42, 0.04, 0.48), 0x9aa0a6, 0);
    c.add(box(0, seat + 0.24, -0.17, 0.42, 0.42, 0.035), 0x9aa0a6, 0);
    for (const [dx, dz] of [[-0.18, -0.12], [0.18, -0.12], [-0.18, 0.3], [0.18, 0.3]] as const) c.add(box(dx, (seat - 0.05) / 2, dz, 0.03, seat - 0.05, 0.03), 0x8a8f96, 0);
    const g = c.geometry();
    if (g) {
      g.deleteAttribute("aRig");
      geos.push(g);
    }
  }
  const merged = mergeGeometries(geos, false) ?? new THREE.BufferGeometry();
  for (const g of geos) g.dispose();
  // seated: the seat at chair height (0.45 m)
  if (!standing) merged.translate(0, 0.45 - (hipY - 0.06), 0);
  terraceCache.set(key, merged);
  return merged;
}

const uTerraceNight = { value: 0 };
/** Night thins the terraces out (the people flagged for the day only fold away). */
export function setTerraceNight(night: boolean): void {
  uTerraceNight.value = night ? 1 : 0;
}

const terraceMats = new Map<boolean, THREE.Material>();
/** The customers' material (and its shadow-pass twin): those not out at night fold away. */
function terraceMaterial(depth: boolean): THREE.Material {
  const hit = terraceMats.get(depth);
  if (hit) return hit;
  const m = depth ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }) : withRim(new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.userData["cast"] = true;
  m.onBeforeCompile = (s) => {
    s.uniforms["uTerraceNight"] = uTerraceNight;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aKeep;\nuniform float uTerraceNight;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nif (uTerraceNight > 0.5 && aKeep < 0.5) transformed = vec3(0.0);");
  };
  m.customProgramCacheKey = () => `terrace-people-${depth}`;
  terraceMats.set(depth, m);
  return m;
}

/**
 * Everyone at a chunk's terraces as one static mesh (one draw call): low-detail people seated
 * (with their chair where the table has none) and a few standing.
 */
export function terraceOccupants(seats: readonly TerraceSeat[]): THREE.Mesh | null {
  if (seats.length === 0) return null;
  const geos: THREE.BufferGeometry[] = [];
  const m4 = new THREE.Matrix4();
  for (const st of seats) {
    const g = terraceTemplate(st.seed, st.standing, st.chair).clone();
    g.applyMatrix4(m4.makeRotationY(st.ry).setPosition(st.x, st.y, st.z));
    const n = g.getAttribute("position").count;
    g.setAttribute("aKeep", new THREE.BufferAttribute(new Float32Array(n).fill(st.night ? 1 : 0), 1));
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, terraceMaterial(false));
  mesh.customDepthMaterial = terraceMaterial(true);
  mesh.name = "terrace-people";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The seats of one terrace table at (x, y, z) whose chairs stand `off` metres either side along
 * (ux, uz): each taken with probability `fill`, now and then someone standing at the table on the
 * street side (nx, nz). Deterministic from the table's position.
 */
export function tableSeats(x: number, y: number, z: number, ux: number, uz: number, nx: number, nz: number, off: number, fill: number, chair: boolean): TerraceSeat[] {
  const r = makeRng((Math.floor(x * 31.7) * 73856093) ^ (Math.floor(z * 17.3) * 19349663));
  const out: TerraceSeat[] = [];
  for (const sd of [-1, 1]) {
    if (!r.chance(fill)) continue;
    // facing the table: +Z turned towards it
    out.push({ x: x + ux * sd * off, y, z: z + uz * sd * off, ry: Math.atan2(-ux * sd, -uz * sd), standing: false, chair, seed: r.int(0, 9999), night: r.chance(0.55) });
  }
  if (r.chance(0.15)) out.push({ x: x + nx * 0.75, y, z: z + nz * 0.75, ry: Math.atan2(-nx, -nz), standing: true, chair: false, seed: r.int(0, 9999), night: r.chance(0.4) });
  return out;
}

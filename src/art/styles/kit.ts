/**
 * The machinery every prototype look shares: recolouring the city's vertex colours by palette role,
 * replacing the lighting of every lit material with the look's own GLSL light function, and the
 * uniforms that carry the sun, sky and night state into it. Gallery only (issue #46).
 */
import * as THREE from "three";
import type { Atmosphere } from "../../contracts";
import { foliageMaterial } from "../city/cmats";
import { PAL } from "../palette";

/** Which part of the scene a mesh belongs to (from its ancestors' names). */
export type Group = "buildings" | "landmarks" | "ground" | "network" | "far" | "chunk" | "actor" | "vehicle" | "other";

export interface Look {
  name: string;
  /** Recolour one city vertex colour (linear working space, in place). */
  recolour?(c: THREE.Color, group: Group): void;
  /**
   * GLSL defining `vec3 styleLight(vec3 albedo, vec3 N, vec3 P, vec3 V)` (world space) for every
   * lit material, or none to keep three.js lighting. Uniforms: uSunDir, uSunCol, uSkyCol,
   * uGroundCol, uNight, uTime (see STYLE_PARS).
   */
  light?: string;
  /** Composite pass body (see post.ts), or none for a direct render. */
  post?: string;
  /** The look's sky, fog and light for a zone's atmosphere. */
  atmosphere(a: Atmosphere, night: boolean): Atmosphere;
  shadows?: boolean;
  toneMapping?: THREE.ToneMapping;
  exposure?: number;
  /** Extra GLSL added after the lighting (sees albedo in `diffuseColor`, world pos `vStyleW`). */
  surface?: string;
  /**
   * Redraw one cell of the shared window texture (4 x 4 cells, one bay x one floor each; the
   * window sits in the cell's middle, sill near the bottom). `lit` draws the night emissive map:
   * black, with the lit windows white (`on` says whether this cell is lit).
   */
  /** Two surface colours (hex, as recoloured) that get paving joints: the runnable strips and the pavement. */
  tiles?: [number, number];
  window?(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, i: number, lit: boolean, on: boolean): void;
}

export const styleUniforms = {
  uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uSkyCol: { value: new THREE.Color(0.8, 0.85, 0.9) },
  uGroundCol: { value: new THREE.Color(0.5, 0.45, 0.4) },
  uNight: { value: 0 },
  uTime: { value: 0 },
  /** Ground height round the camera (for height washes on walls). */
  uGroundY: { value: 0 },
  uTile0: { value: new THREE.Color(-1, -1, -1) },
  uTile1: { value: new THREE.Color(-1, -1, -1) },
};

export function setStyleLights(a: Atmosphere, night: boolean): void {
  const u = styleUniforms;
  u.uSunDir.value.set(...a.sunPosition).normalize();
  u.uSunCol.value.setHex(a.sunColor).multiplyScalar(a.sunIntensity);
  u.uSkyCol.value.setHex(a.ambientColor).multiplyScalar(a.ambientIntensity);
  u.uGroundCol.value.setHex(a.ambientColor).multiplyScalar(a.ambientIntensity * 0.55);
  u.uNight.value = night ? 1 : 0;
}

const STYLE_PARS = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyCol;
uniform vec3 uGroundCol;
uniform float uNight;
uniform float uTime;
uniform float uGroundY;
uniform vec3 uTile0;
uniform vec3 uTile1;
varying vec3 vStyleW;
/** 1 on the paved colours (runnable strips, pavement), 0 elsewhere. */
float stOnTile(vec3 a) {
  float d = min(distance(a, uTile0), distance(a, uTile1));
  return 1.0 - smoothstep(0.015, 0.04, d);
}
float stHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float stNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(stHash(i), stHash(i + vec2(1, 0)), u.x), mix(stHash(i + vec2(0, 1)), stHash(i + vec2(1, 1)), u.x), u.y);
}
float stHash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float stNoise3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(stHash3(i), stHash3(i + vec3(1, 0, 0)), f.x), mix(stHash3(i + vec3(0, 1, 0)), stHash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(stHash3(i + vec3(0, 0, 1)), stHash3(i + vec3(1, 0, 1)), f.x), mix(stHash3(i + vec3(0, 1, 1)), stHash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
/** Foliage: soften a faceted crown's normal towards up and break it into leaf clumps. */
vec3 stLeafNormal(vec3 N, vec3 P, float clump) {
  vec3 q = P * clump;
  vec3 g = vec3(stNoise3(q), stNoise3(q + 17.3), stNoise3(q + 41.7)) - 0.5;
  return normalize(N * 0.55 + vec3(0.0, 0.55, 0.0) + g * 1.3);
}
float stFbm(vec2 p) { return 0.5 * stNoise(p) + 0.25 * stNoise(p * 2.07 + 3.1) + 0.125 * stNoise(p * 4.13 + 7.7); }
float stLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

const VERT_W = /* glsl */ `
#include <project_vertex>
{
  vec4 stW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  stW = instanceMatrix * stW;
  #endif
  vStyleW = (modelMatrix * stW).xyz;
}`;

const LIT = new Set(["MeshLambertMaterial", "MeshPhongMaterial", "MeshStandardMaterial", "MeshPhysicalMaterial", "MeshToonMaterial"]);

/**
 * Light `m` by the look's light function, in place (the gallery page shows one look; patching in
 * place keeps the city's night switches on its shared materials working). Keeps the material's
 * own shader edits.
 */
export function restyleMaterial(m: THREE.Material, look: Look, key: string): THREE.Material {
  if (!LIT.has(m.type) || (!look.light && !look.surface) || m.userData["styleLook"] !== undefined) return m;
  m.userData["styleLook"] = look.name;
  const out = m;
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = m.customProgramCacheKey();
  out.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    Object.assign(shader.uniforms, styleUniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStyleW;")
      .replace("#include <project_vertex>", VERT_W);
    const body = [
      "vec3 stN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);",
      "vec3 stV = normalize(cameraPosition - vStyleW);",
      look.light ? "outgoingLight = styleLight(diffuseColor.rgb, stN, vStyleW, stV) + totalEmissiveRadiance;" : "",
      look.surface ?? "",
      "#include <opaque_fragment>",
    ].join("\n");
    shader.fragmentShader = (key === "foliage" ? "#define STYLE_FOLIAGE\n" : "") + shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${STYLE_PARS}\n${look.light ?? ""}`)
      .replace("#include <opaque_fragment>", body);
  };
  out.customProgramCacheKey = () => `${prevKey}|style-${look.name}-${key}`;
  out.needsUpdate = true;
  return out;
}

export function groupOf(o: THREE.Object3D): Group {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    const n = p.name;
    if (n === "buildings") return "buildings";
    if (n === "landmarks") return "landmarks";
    if (n === "ground") return "ground";
    if (n === "network") return "network";
    if (n === "dressing-far") return "far";
    if (n.startsWith("chunk-")) return "chunk";
    if (n.startsWith("obstacle:")) return "vehicle";
    if (n === "style-actors") return "actor";
  }
  return "other";
}

/**
 * Applies a look to everything under a root, incrementally (new chunks stream in): recolours each
 * city geometry once and swaps each material for its restyled copy.
 */
export class Restyler {
  /** Colour arrays already recoloured (geometries share attributes and arrays). */
  private seen = new WeakSet<object>();
  private mats = new Map<THREE.Material, THREE.Material>();
  constructor(private look: Look) {}

  apply(root: THREE.Object3D): void {
    const look = this.look;
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (o.userData["styled"] === true) return;
      o.userData["styled"] = true;
      const group = groupOf(o);
      const geo = o.geometry as THREE.BufferGeometry;
      const col = geo.getAttribute("color");
      const arr: object | undefined = col instanceof THREE.InterleavedBufferAttribute ? col.data.array : col?.array;
      if (look.recolour && col && arr && !this.seen.has(arr) && group !== "actor") {
        this.seen.add(arr);
        recolourAttribute(col, (c) => look.recolour?.(c, group));
      }
      if (look.shadows) {
        o.receiveShadow = true;
        o.castShadow = !(o.name === "terrain" || o.name === "far-ground" || o.name === "far-fill" || o.name === "blob-shadow" || group === "ground");
      }
      if (o.name === "blob-shadow" && look.shadows) o.visible = false;
      const swap = (m: THREE.Material): THREE.Material => {
        let r = this.mats.get(m);
        if (!r) {
          r = restyleMaterial(m, look, m === foliageMaterial(false) || m === foliageMaterial(true) ? "foliage" : "");
          this.mats.set(m, r);
        }
        return r;
      };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    });
  }
}

/** Recolour a colour attribute through `f`, caching by colour (attributes repeat a few colours). */
function recolourAttribute(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, f: (c: THREE.Color) => void): void {
  const cache = new Map<number, [number, number, number]>();
  const c = new THREE.Color();
  for (let i = 0; i < attr.count; i++) {
    const r = attr.getX(i), g = attr.getY(i), b = attr.getZ(i);
    const key = Math.round(r * 1023) * 1048576 + Math.round(g * 1023) * 1024 + Math.round(b * 1023);
    let v = cache.get(key);
    if (!v) {
      c.setRGB(r, g, b, THREE.LinearSRGBColorSpace);
      f(c);
      v = [c.r, c.g, c.b];
      cache.set(key, v);
    }
    attr.setXYZ(i, v[0], v[1], v[2]);
  }
  attr.needsUpdate = true;
}

// ---------------------------------------------------------------------------------------------
// Palette matching: find which design-palette role a (possibly shaded) vertex colour came from.
// ---------------------------------------------------------------------------------------------

export type Role = keyof typeof ROLE_HEX;
const ROLE_HEX = {
  land: PAL.land,
  pavement: PAL.pavement,
  road: PAL.road,
  roadOff: PAL.roadOff,
  marking: PAL.marking,
  runnable: PAL.runnable,
  kerb: PAL.kerb,
  wall0: PAL.buildings[0],
  wall1: PAL.buildings[1],
  wall2: PAL.buildings[2],
  wall3: PAL.buildings[3],
  brick: PAL.brick,
  albero: PAL.albero,
  glass: PAL.glass,
  terracotta: PAL.terracotta,
  flatRoof: PAL.flatRoof,
  window: PAL.window,
  tree0: PAL.trees[0],
  tree1: PAL.trees[1],
  tree2: PAL.trees[2],
  trunk: PAL.trunk,
  grass: PAL.grass,
  water: PAL.water,
  stone: PAL.stone,
  sun: PAL.sun,
  danger: PAL.danger,
  whitewash: 0xfbf8f1,
  ink: PAL.ink,
  blue: PAL.blue,
} as const;

/** Matchable roles: the palette's, plus the brick-blend walls buildings.ts mixes (wall → brick 55 %). */
export type MatchRole = Role | "brickWall";
const ROLES: { r: MatchRole; c: THREE.Color }[] = [
  ...(Object.keys(ROLE_HEX) as Role[]).map((r) => ({ r, c: new THREE.Color(ROLE_HEX[r]) })),
  ...PAL.buildings.map((w) => ({ r: "brickWall" as const, c: new THREE.Color(w).lerp(new THREE.Color(PAL.brick), 0.55) })),
];
for (const e of ROLES) e.c.convertLinearToSRGB();

/**
 * The palette role nearest to `c` (sRGB), allowing a brightness factor (baked bands, per-building
 * shading); returns the role and that factor, or null when nothing is close.
 */
export function matchRole(c: THREE.Color, tol = 0.05): { role: MatchRole; k: number } | null {
  const sum = c.r + c.g + c.b;
  let best: { role: MatchRole; k: number } | null = null;
  let bestD = tol;
  for (const { r, c: p } of ROLES) {
    const ps = p.r + p.g + p.b;
    const k = ps > 0.01 ? sum / ps : 1;
    if (k < 0.55 || k > 1.2) continue;
    const d = Math.hypot(c.r / k - p.r, c.g / k - p.g, c.b / k - p.b) + Math.abs(1 - k) * 0.08;
    if (d < bestD) {
      bestD = d;
      best = { role: r, k };
    }
  }
  return best;
}

/** Recolour by a role table: matched roles take the table colour times their shading factor. */
export function tableRecolour(table: Partial<Record<MatchRole, number>>, fallback?: (c: THREE.Color, group: Group) => void, byGroup?: (role: MatchRole, group: Group) => number | undefined): (c: THREE.Color, group: Group) => void {
  const tmp = new THREE.Color();
  return (c, group) => {
    const srgb = c.clone().convertLinearToSRGB();
    const m = matchRole(srgb);
    const hex = m ? byGroup?.(m.role, group) ?? table[m.role] : undefined;
    if (m && hex !== undefined) {
      tmp.setHex(hex);
      c.copy(tmp).multiplyScalar(Math.min(1.15, Math.pow(m.k, 2.2)));
      return;
    }
    fallback?.(c, group);
  };
}

/** Saturation / lightness nudge in sRGB space (for colours no table names). */
export function grade(c: THREE.Color, sat: number, light = 0, hueShift = 0): void {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  c.setHSL((hsl.h + hueShift + 1) % 1, Math.min(1, hsl.s * sat), Math.min(1, Math.max(0, hsl.l + light)), THREE.SRGBColorSpace);
}

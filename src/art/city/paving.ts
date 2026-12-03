/**
 * Ground patterns without ground geometry (docs/design.md, "Ground"): the city's flat and decal
 * materials draw a world-space pattern on every up-facing face whose vertex colour is one of the
 * ground colours of the palette, so the street meshes need nothing new:
 *
 * - runnable lanes (albero): faceted cobbles, irregular stones in a few warm tones, each tilted a
 *   little so the sun picks out its facets, with darker joints;
 * - pavements and plazas: larger, flatter paving slabs in the same way;
 * - asphalt (route, off-route and far roads): a calm, large-scale tone variation;
 * - grass and bare land: a soft mottling.
 *
 * The pattern fades to the plain colour where a stone would be smaller than a few pixels, so
 * distant streets stay calm and never shimmer. One program for every material that uses it.
 */
import * as THREE from "three";
import { PAL } from "../palette";

const lin = (hex: number): THREE.Color => new THREE.Color(hex);
/** Chroma (colour / its largest channel) of a palette colour, as a GLSL vec3. */
function chroma(c: THREE.Color): string {
  const m = Math.max(c.r, c.g, c.b, 1e-4);
  return `vec3(${(c.r / m).toFixed(4)}, ${(c.g / m).toFixed(4)}, ${(c.b / m).toFixed(4)})`;
}
const far = lin(PAL.road).lerp(lin(PAL.land), 0.45);

const PARS = /* glsl */ `
varying vec3 vGW;
vec2 gStone = vec2(0.0);
float gHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 gHash2(vec2 p) { return vec2(gHash(p), gHash(p + 17.17)); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// stones: x = distance to the nearest joint (approx., cell units), yz = the stone's id
vec3 gStones(vec2 x, float jitter) {
  vec2 n = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0;
  vec2 id = n;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 r = g + 0.5 + (gHash2(n + g) - 0.5) * jitter - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = n + g; } else if (d < d2) { d2 = d; }
    }
  }
  return vec3(sqrt(d2) - sqrt(d1), id);
}
float gNear(vec3 cn, vec3 t, float tol) { return step(length(cn - t), tol); }
// stones of size s (m): tone variation, joints, and a tilt for the facets; returns the colour factor
float gPaving(vec2 p, float s, float jitter, float toneVar, float joint, float tilt, float px) {
  vec3 v = gStones(p / s, jitter);
  float lod = smoothstep(2.5, 7.0, s / px);
  float aa = px / s * 1.2;
  float j = 1.0 - smoothstep(joint - aa, joint + aa, v.x);
  float h = gHash(v.yz);
  float tone = 1.0 + (h - 0.5) * toneVar;
  gStone = (gHash2(v.yz + 3.1) - 0.5) * tilt * lod * (1.0 - j);
  return mix(1.0, tone * mix(1.0, 0.8, j), lod);
}
`;

const COLOR = /* glsl */ `
#include <color_fragment>
{
  vec3 gdx = dFdx(vGW);
  vec3 gdy = dFdy(vGW);
  float gUp = abs(normalize(cross(gdx, gdy)).y);
  // metres per pixel on the ground here
  float gPx = max(length(vec2(gdx.x, gdx.z)), length(vec2(gdy.x, gdy.z))) + 1e-4;
  vec3 gc = vColor.rgb;
  float gm = max(max(gc.r, gc.g), gc.b);
  vec3 gcn = gc / max(gm, 1e-4);
  float gf = 1.0;
  if (gUp > 0.9) {
    if (gNear(gcn, RUNNABLE_C, 0.03) > 0.5) {
      gf = gPaving(vGW.xz, 0.42, 0.85, 0.16, 0.1, 0.42, gPx);
    } else if (gNear(gcn, PAVEMENT_C, 0.035) > 0.5) {
      gf = gPaving(vGW.xz, 0.68, 0.45, 0.1, 0.06, 0.22, gPx);
    } else if (gNear(gcn, ROAD_C, 0.06) + gNear(gcn, ROAD_OFF_C, 0.05) + gNear(gcn, ROAD_FAR_C, 0.05) > 0.5) {
      float lod = smoothstep(1.5, 5.0, 0.8 / gPx);
      gf = 1.0 + (gNoise(vGW.xz * 0.28) - 0.5) * 0.1 + (gNoise(vGW.xz * 1.3 + 7.0) - 0.5) * 0.06 * lod;
    } else if (gNear(gcn, GRASS_C, 0.06) > 0.5) {
      gf = 1.0 + (gNoise(vGW.xz * 0.45) - 0.5) * 0.16 + (gNoise(vGW.xz * 1.9) - 0.5) * 0.08 * smoothstep(1.5, 5.0, 0.5 / gPx);
    } else if (gNear(gcn, LAND_C, 0.04) > 0.5) {
      gf = 1.0 + (gNoise(vGW.xz * 0.2) - 0.5) * 0.1;
    }
  }
  diffuseColor.rgb *= gf;
}
`;

const NORMAL = /* glsl */ `
#include <normal_fragment_begin>
if (gStone.x != 0.0 || gStone.y != 0.0) normal = normalize(normal + (viewMatrix * vec4(gStone.x, 0.0, gStone.y, 0.0)).xyz);
`;

const DEFINES = (): string =>
  [
    `#define RUNNABLE_C ${chroma(lin(PAL.runnable))}`,
    `#define PAVEMENT_C ${chroma(lin(PAL.pavement))}`,
    `#define ROAD_C ${chroma(lin(PAL.road))}`,
    `#define ROAD_OFF_C ${chroma(lin(PAL.roadOff))}`,
    `#define ROAD_FAR_C ${chroma(far)}`,
    `#define GRASS_C ${chroma(lin(PAL.grass))}`,
    `#define LAND_C ${chroma(lin(PAL.land))}`,
  ].join("\n");

/** Give a vertex-coloured Lambert material the ground patterns (all users share one program). */
export function withPaving<T extends THREE.MeshLambertMaterial>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGW;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${DEFINES()}\n${PARS}`)
      .replace("#include <color_fragment>", COLOR)
      .replace("#include <normal_fragment_begin>", NORMAL);
  };
  m.customProgramCacheKey = () => "city-paving";
  return m;
}

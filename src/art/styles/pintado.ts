/**
 * Pintado (painted): gouache on simple shapes. Every surface is painted in the shader from
 * world-space noise (procedural: no texture memory, no per-building texture work): soft pigment
 * patches, brush work that fades with distance, a darker warm wash at the foot of walls, painted
 * paving joints on the runnable strips. Warm light and cool shadows in loose bands; the façade
 * colours pushed to Badajoz pigments (lime white, ochre, almagra red, albero). On top, a paper
 * grain and sepia pen lines that wobble like a hand. Windows get green shutters, rejas and rails.
 */
import type { Look } from "./kit";
import { grade, tableRecolour } from "./kit";
import { pintadoWindow } from "./windows";

const RUNNABLE = 0xdcbb88;
const PAVEMENT = 0xeadcc4;

export const pintado: Look = {
  name: "pintado",
  tiles: [RUNNABLE, PAVEMENT],
  recolour: tableRecolour(
    {
      land: 0xe6d6b8,
      pavement: PAVEMENT,
      road: 0x545b6b,
      roadOff: 0x868c98,
      marking: 0xf6f2e8,
      runnable: RUNNABLE,
      kerb: 0xcdbfa6,
      wall0: 0xf6ead4,
      wall1: 0xf1dcb6,
      wall2: 0xeacca2,
      wall3: 0xf8f0e2,
      whitewash: 0xfbf6ec,
      brick: 0xb9643d,
      brickWall: 0xc47a4e,
      albero: 0xdca34a,
      glass: 0x9db8c9,
      terracotta: 0xb0583a,
      flatRoof: 0xe8e0d0,
      window: 0x4d6378,
      tree0: 0x6f9a4f,
      tree1: 0x8db362,
      tree2: 0x5c8644,
      trunk: 0x6e4c34,
      grass: 0x9dbd6b,
      water: 0x5f9cc7,
      stone: 0xd4b98a,
      danger: 0xb8342c,
    },
    (c) => grade(c, 1.1),
  ),
  light: /* glsl */ `
vec3 styleLight(vec3 albedo, vec3 N, vec3 P, vec3 V) {
  #ifdef STYLE_FOLIAGE
  // dabs of paint: clumps lit and shaded, a yellower green where the light lands
  N = stLeafNormal(N, P, 0.7);
  float dab = stNoise3(P * 1.4);
  float lightSide = smoothstep(-0.1, 0.6, dot(N, uSunDir));
  albedo *= 0.8 + 0.4 * dab;
  albedo = mix(albedo, albedo * vec3(1.15, 1.1, 0.75), lightSide * dab * 0.6);
  #endif
  float dist = length(cameraPosition - P);
  float near = 1.0 - smoothstep(18.0, 90.0, dist);
  float mid = 1.0 - smoothstep(60.0, 260.0, dist);
  vec3 an = abs(N);
  bool hz = an.y > 0.75;
  vec2 q = hz ? P.xz : (an.x > an.z ? P.zy : P.xy);
  // soft pigment patches, then brush strokes (horizontal on walls, along x on the ground)
  float patchy = stFbm(q * 0.16 + 11.0);
  float brush = stNoise(vec2(q.x * 0.6, q.y * 5.0)) * 0.65 + stNoise(vec2(q.x * 1.7, q.y * 12.0)) * 0.35;
  vec3 a = albedo;
  a *= 1.0 + (patchy - 0.5) * 0.18 * mid;
  a *= 1.0 + (brush - 0.5) * 0.12 * near;
  a *= mix(vec3(0.98, 1.0, 1.04), vec3(1.04, 1.0, 0.94), stNoise(q * 0.08 + 3.0));
  if (!hz) {
    // walls: a warm, darker wash at the foot, lifting towards the eaves
    float hgt = P.y - uGroundY;
    a *= mix(vec3(0.82, 0.76, 0.7), vec3(1.02), smoothstep(0.0, 3.5, hgt));
  } else {
    vec2 tq = q / 0.5 + vec2(stNoise(q * 1.7) * 0.06);
    vec2 g = abs(fract(tq) - 0.5);
    // joints fade out before the grid gets finer than a few pixels (no moiré in the distance)
    float aa = 1.0 - smoothstep(0.08, 0.25, max(fwidth(tq).x, fwidth(tq).y));
    float j = smoothstep(0.43, 0.5, max(g.x, g.y)) * stOnTile(albedo) * aa;
    a *= 1.0 - 0.13 * j;
  }
  // light: soft wrap, pulled towards three loose bands
  float ndl = dot(N, uSunDir);
  float w = smoothstep(-0.2, 0.75, ndl);
  w = mix(w, floor(w * 2.0 + 0.5) / 2.0, 0.4);
  float up = 0.5 + 0.5 * N.y;
  vec3 cool = mix(uGroundCol, uSkyCol, up) * vec3(0.84, 0.9, 1.1);
  return a * (cool + uSunCol * w);
}`,
  post: /* glsl */ `
  // pen line: depth edges, the lookup jittered by noise so the line wobbles like a hand
  vec2 wob = (vec2(pNoise(uv * 70.0), pNoise(uv * 70.0 + 7.3)) - 0.5) * 2.6 / uRes;
  float fade = 1.0 - smoothstep(35.0, 180.0, depthM);
  float e = edgeAt(uv + wob, 1.2, 0.9) * fade;
  vec3 sepia = mix(vec3(0.32, 0.22, 0.15), vec3(0.06, 0.05, 0.1), uNight);
  col = mix(col, col * 0.45 + sepia * 0.25, e * 0.75);
  // paper: coarse fibres and fine tooth
  float paper = pNoise(uv * uRes / 7.0) * 0.55 + pNoise(uv * uRes / 1.7) * 0.45;
  col *= 0.955 + 0.075 * paper;
  col = mix(col, col * vec3(1.03, 1.0, 0.95), 1.0 - uNight);
  vec2 q = uv - 0.5;
  col *= 1.0 - 0.24 * dot(q, q) * 2.0;
  `,
  window: pintadoWindow,
  atmosphere(a, night) {
    if (night) return { ...a, skyTop: 0x141a38, skyBottom: 0x3b3a5e, fogColor: 0x34345a, fogNear: 150, fogFar: 850, sunColor: 0xaab8ff, sunIntensity: 0.25, ambientColor: 0x6a72a6, ambientIntensity: 0.5 };
    return { ...a, skyTop: 0x6aa6d8, skyBottom: 0xf2dfc0, fogColor: 0xefdcbd, fogNear: 180, fogFar: 880, sunColor: 0xffe6bf, sunIntensity: 0.62, ambientColor: 0xd4dcec, ambientIntensity: 0.66 };
  },
};

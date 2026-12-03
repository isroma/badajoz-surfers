/**
 * Toon: cel shading in two tones with a warm shade, ink outlines from depth, and bolder local
 * colours (whitewash, albero, terracotta, Valdepasillas brick, the red and white of Plaza Alta).
 * Windows get a dark reveal, bright glass and green blinds.
 */
import type { Look } from "./kit";
import { grade, tableRecolour } from "./kit";
import { toonWindow } from "./windows";

export const toon: Look = {
  name: "toon",
  recolour: tableRecolour(
    {
      land: 0xeee0c2,
      pavement: 0xf3e9d6,
      road: 0x465068,
      roadOff: 0x7a8396,
      marking: 0xffffff,
      runnable: 0xe6bf7f,
      kerb: 0xd8ccb8,
      wall0: 0xfffcf4,
      wall1: 0xfbefd6,
      wall2: 0xf3dfb8,
      wall3: 0xfff7e8,
      whitewash: 0xffffff,
      brick: 0xc8643c,
      brickWall: 0xd27a4c,
      albero: 0xe9ac3c,
      glass: 0x8fc0de,
      terracotta: 0xc35a35,
      flatRoof: 0xefe9de,
      window: 0x3f6584,
      tree0: 0x66a845,
      tree1: 0x86c055,
      tree2: 0x4f923e,
      trunk: 0x7a5236,
      grass: 0x96c763,
      water: 0x4fa8e3,
      stone: 0xdcc287,
      danger: 0xd6322c,
    },
    (c) => grade(c, 1.3),
  ),
  light: /* glsl */ `
vec3 styleLight(vec3 albedo, vec3 N, vec3 P, vec3 V) {
  #ifdef STYLE_FOLIAGE
  // crowns as clumps of leaves: the cel line follows the clumps, not the facets
  N = stLeafNormal(N, P, 0.55);
  #endif
  float ndl = dot(N, uSunDir);
  float lit = smoothstep(0.0, 0.05, ndl);
  float up = smoothstep(-0.3, 0.9, N.y);
  vec3 amb = mix(uGroundCol, uSkyCol, 0.55 + 0.45 * up);
  vec3 shade = albedo * amb * mix(vec3(0.9, 0.86, 0.94), vec3(0.72, 0.74, 1.0), uNight);
  vec3 lite = albedo * (amb + uSunCol);
  vec3 c = mix(shade, lite, lit);
  // a third, brighter band where the sun hits square on, and a rim that lifts figures off walls
  c += albedo * uSunCol * 0.22 * smoothstep(0.82, 0.86, ndl);
  float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
  c += rim * 0.14 * (uSkyCol + uSunCol * lit);
  return c;
}`,
  post: /* glsl */ `
  float fade = 1.0 - smoothstep(70.0, 280.0, depthM);
  float e = max(edgeAt(uv, 1.4, 1.0), colourEdge(uv, 1.0) * 0.45) * fade;
  vec3 ink = mix(vec3(0.1, 0.08, 0.12), vec3(0.03, 0.04, 0.1), uNight);
  col = mix(col, col * 0.2 + ink * 0.4, e * 0.9);
  `,
  window: toonWindow,
  atmosphere(a, night) {
    if (night) return { ...a, skyTop: 0x0d1330, skyBottom: 0x2b2f5c, fogColor: 0x2b2f5c, fogNear: 160, fogFar: 900, sunColor: 0xa9b8ff, sunIntensity: 0.3, ambientColor: 0x6270aa, ambientIntensity: 0.5 };
    return { ...a, skyTop: 0x3a96e6, skyBottom: 0xd4ecf8, fogColor: 0xd4ecf8, fogNear: 220, fogFar: 950, sunColor: 0xfff1d6, sunIntensity: 0.5, ambientColor: 0xf2f0f0, ambientIntensity: 0.78 };
  },
};

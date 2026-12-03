/**
 * Plano ("map come to life"): the Sol y Cerveza map stood up in 3D, drawn like a flat isometric
 * illustration. Every face takes one of three tones (roof lightest, sunny side, shaded side), no
 * gradients, thin outlines in a darker shade of the face's own colour, soft contact shading at
 * the foot of walls. Cream land and pale blocks with white roofs like the map; the carriageway a
 * calm blue-grey a step lighter than today, so the white paint and the sand runnable strips still
 * read and the outlines do the casing.
 */
import type { Look } from "./kit";
import { grade, tableRecolour } from "./kit";
import { planoWindow } from "./windows";

export const plano: Look = {
  name: "plano",
  recolour: tableRecolour(
    {
      land: 0xf6eee2,
      pavement: 0xf4ece0,
      road: 0x6f7a8c,
      roadOff: 0xaab1bc,
      marking: 0xffffff,
      runnable: 0xefd3a0,
      kerb: 0xe2d8c8,
      wall0: 0xfbf6ee,
      wall1: 0xf8efe2,
      wall2: 0xf4e6d2,
      wall3: 0xfdfaf4,
      whitewash: 0xffffff,
      brick: 0xe0aa80,
      brickWall: 0xedc7a4,
      albero: 0xf2cf86,
      glass: 0xd0dfea,
      terracotta: 0xe0a084,
      flatRoof: 0xffffff,
      window: 0xa9bccb,
      tree0: 0x9fcc84,
      tree1: 0xb8df98,
      tree2: 0x88bd72,
      grass: 0xcbe6a8,
      water: 0x92c8f0,
      stone: 0xebdcbc,
      danger: 0xe96462,
    },
    (c) => grade(c, 0.9, 0.02),
  ),
  light: /* glsl */ `
vec3 styleLight(vec3 albedo, vec3 N, vec3 P, vec3 V) {
  #ifdef STYLE_FOLIAGE
  N = stLeafNormal(N, P, 0.5);
  #endif
  // three flat tones by face: up, towards the sun, away from it (no gradients across a face)
  float up = smoothstep(0.55, 0.75, N.y);
  float sunny = smoothstep(-0.05, 0.05, dot(normalize(vec3(N.x, 0.0, N.z) + 1e-4), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))));
  float tone = mix(mix(0.8, 0.93, sunny), 1.0, up);
  vec3 tint = mix(vec3(0.94, 0.96, 1.04), vec3(1.0), max(up, sunny));
  return albedo * tone * tint * (uSkyCol + uSunCol);
}`,
  post: /* glsl */ `
  float fade = 1.0 - smoothstep(90.0, 340.0, depthM);
  float ao = contactAO(uv, 1.6, 2.5) * (1.0 - smoothstep(40.0, 170.0, depthM));
  col *= 1.0 - 0.3 * ao;
  float e = max(edgeAt(uv, 1.0, 1.0), colourEdge(uv, 1.0) * 0.5) * fade;
  vec3 mapInk = mix(vec3(0.29, 0.27, 0.24), vec3(0.62, 0.68, 0.86), uNight);
  col = mix(col, mapInk, e * 0.7);
  col *= 0.988 + 0.024 * pNoise(uv * uRes / 2.5);
  `,
  window: planoWindow,
  atmosphere(a, night) {
    if (night) return { ...a, skyTop: 0x141826, skyBottom: 0x2b3144, fogColor: 0x262c40, fogNear: 180, fogFar: 950, sunColor: 0xb8c4ff, sunIntensity: 0.12, ambientColor: 0x8c98c8, ambientIntensity: 0.42 };
    return { ...a, skyTop: 0x9ccdf0, skyBottom: 0xf6eee2, fogColor: 0xf3ecdf, fogNear: 220, fogFar: 950, sunColor: 0xfff8ec, sunIntensity: 0.15, ambientColor: 0xffffff, ambientIntensity: 0.88 };
  },
};

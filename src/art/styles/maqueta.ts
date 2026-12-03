/**
 * Maqueta (miniature): the city as a scale model under a warm late sun. A real shadow map (one
 * 2048 cascade round the runner), contact shading, a tilt-shift that keeps the runner's distance
 * sharp and softens the far city and the top of the frame, neutral filmic tone mapping and a warm
 * grade. Surfaces read as painted plaster and card: a faint mottling on walls, paving joints on
 * the runnable strips and pavements, a grain on the asphalt. Windows get frames and persianas.
 */
import * as THREE from "three";
import type { Look } from "./kit";
import { grade, tableRecolour } from "./kit";
import { maquetaWindow } from "./windows";

const RUNNABLE = 0xdcc39a;
const PAVEMENT = 0xe6d9c4;

export const maqueta: Look = {
  name: "maqueta",
  shadows: true,
  toneMapping: THREE.NeutralToneMapping,
  exposure: 1.0,
  tiles: [RUNNABLE, PAVEMENT],
  recolour: tableRecolour(
    {
      land: 0xe9dcc4,
      pavement: PAVEMENT,
      road: 0x5a606c,
      roadOff: 0x8a8e96,
      marking: 0xf4f1ea,
      runnable: RUNNABLE,
      kerb: 0xcbbfac,
      wall0: 0xf2e6d2,
      wall1: 0xeedcc2,
      wall2: 0xe6cfae,
      wall3: 0xf6eddf,
      whitewash: 0xf7f3ea,
      brick: 0xbf7a4f,
      brickWall: 0xc98a62,
      albero: 0xdcab5e,
      glass: 0xa9bfce,
      terracotta: 0xb56a48,
      flatRoof: 0xe9e3d8,
      window: 0x5d7488,
      tree0: 0x7fa65e,
      tree1: 0x97b96e,
      tree2: 0x6c9552,
      trunk: 0x6f5440,
      grass: 0xa9c77f,
      water: 0x6fa9cf,
      stone: 0xd2bf98,
      danger: 0xc8443c,
    },
    (c) => grade(c, 1.05),
  ),
  surface: /* glsl */ `
  {
    float stD = length(cameraPosition - vStyleW);
    float near = 1.0 - smoothstep(25.0, 100.0, stD);
    vec3 an = abs(stN);
    #ifdef STYLE_FOLIAGE
    // model trees: foam clumps, lit by clump rather than by facet, with a fine sponge grain
    vec3 leafN = stLeafNormal(stN, vStyleW, 0.8);
    outgoingLight *= (0.62 + 0.55 * max(dot(leafN, uSunDir), 0.0)) / (0.62 + 0.55 * max(dot(stN, uSunDir), 0.0));
    outgoingLight *= 0.86 + 0.28 * stNoise3(vStyleW * 7.0) * (0.3 + 0.7 * near);
    #else
    if (an.y > 0.8) {
      vec2 q = vStyleW.xz;
      vec2 tq = q / 0.55;
      vec2 g = abs(fract(tq) - 0.5);
      float aa = 1.0 - smoothstep(0.08, 0.25, max(fwidth(tq).x, fwidth(tq).y));
      float joint = smoothstep(0.45, 0.5, max(g.x, g.y)) * stOnTile(diffuseColor.rgb) * aa;
      outgoingLight *= 1.0 - 0.1 * joint;
      outgoingLight *= 0.97 + 0.06 * stNoise(q * 2.3) * near;
    } else if (an.y < 0.3) {
      vec2 q = an.x > an.z ? vStyleW.zy : vStyleW.xy;
      outgoingLight *= 0.965 + 0.07 * stFbm(q * 0.6) * (0.3 + 0.7 * near);
      // the foot of walls a little darker and dirtier, like a painted model base
      outgoingLight *= mix(0.86, 1.0, smoothstep(0.0, 1.6, vStyleW.y - uGroundY));
    }
    #endif
  }`,
  post: /* glsl */ `
  float ao = contactAO(uv, 1.0, 2.0) * (1.0 - smoothstep(50.0, 200.0, depthM));
  col *= 1.0 - 0.4 * ao;
  // tilt-shift: sharp from the camera to the middle distance, soft beyond and at the top
  float dof = smoothstep(45.0, 160.0, depthM);
  float band = smoothstep(0.78, 1.0, uv.y);
  float px = max(dof, band) * 4.0;
  if (px > 0.5) col = mix(col, blurAt(uv, px) * (1.0 - 0.4 * ao), clamp(px / 2.5, 0.0, 1.0));
  // warm grade, lifted blacks like printed photo paper, vignette
  col = mix(col, col * vec3(1.06, 1.0, 0.9), 0.55 * (1.0 - uNight));
  col = col * 0.97 + vec3(0.012, 0.01, 0.014);
  vec2 q = uv - 0.5;
  col *= 1.0 - 0.32 * dot(q, q) * 2.0;
  `,
  window: maquetaWindow,
  atmosphere(a, night) {
    if (night) return { ...a, skyTop: 0x0c1126, skyBottom: 0x2a2840, fogColor: 0x26253a, fogNear: 140, fogFar: 800, sunColor: 0xa8b6ff, sunIntensity: 0.9, ambientColor: 0x6e78a6, ambientIntensity: 1.7 };
    return { ...a, skyTop: 0x6fa8dc, skyBottom: 0xf1dcc0, fogColor: 0xeedfca, fogNear: 160, fogFar: 820, sunColor: 0xffe1b5, sunIntensity: 2.6, ambientColor: 0xdfe6ee, ambientIntensity: 2.0 };
  },
};

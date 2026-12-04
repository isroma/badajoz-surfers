/**
 * Shared materials. Everything in the world is coloured through vertex colours so that whole
 * segments / vehicles merge into a handful of meshes (one per material). All lit materials are
 * Lambert, which the faceted light model (./toon/shading.ts) lights per face; there is no
 * specular anywhere (docs/design.md, "Materials").
 * `userData.cast` marks materials whose meshes cast the sun's shadow.
 */
import * as THREE from "three";
import { withRim } from "./toon/shading";

function tag<T extends THREE.Material>(m: T, cast: boolean, receive = true): T {
  m.userData["cast"] = cast;
  m.userData["receive"] = receive;
  return m;
}

/**
 * Hazard lamps (#47): faces of SOLID flagged through their uv (`HAZARD_UV`, uv.y far below any
 * real uv) light up amber together, on one shared uniform: every stopped vehicle's four
 * indicators blink in step with no extra material, draw call or per-vehicle work.
 */
export const HAZARD_UV = [0, -7777, 0, -7777] as const;
const uHazard = { value: 0 };
let hazardForced: boolean | null = null;
/** Freeze the hazard lamps on or off (gallery), or null to blink. */
export function setHazardPhase(on: boolean | null): void {
  hazardForced = on;
}
/** Advance the blink (about 1.5 Hz, on a little longer than off, as real indicators). */
export function tickHazards(): void {
  const on = hazardForced ?? (performance.now() / 1000) % 0.66 < 0.36;
  uHazard.value = on ? 1 : 0;
}

/** Faceted, lit, vertex coloured. Near-road geometry. */
export const SOLID = tag(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), true);
SOLID.onBeforeCompile = (s) => {
  s.uniforms["uHazard"] = uHazard;
  s.vertexShader = s.vertexShader
    .replace("#include <common>", "#include <common>\nvarying float vHaz;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHaz = uv.y < -7000.0 ? 1.0 : 0.0;");
  s.fragmentShader = s.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vHaz;\nuniform float uHazard;")
    .replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * vHaz * uHazard * 1.4;
      diffuseColor.rgb *= 1.0 - 0.55 * vHaz * (1.0 - uHazard);`,
    );
};
SOLID.customProgramCacheKey = () => "solid-hazard";
/** Same look, no shadow casting (distant scenery, ground, road decals). */
export const FAR = tag(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), false);
/** Unlit vertex colour: lamps, lit windows, headlights, LED displays. */
export const GLOW = tag(new THREE.MeshBasicMaterial({ vertexColors: true }), false, false);
/** Glass: flat faceted tones of its vertex colour (dark glass reads as glass in this style). */
export const GLASS = tag(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), false);
/** Painted vehicle bodies: faceted, with the rim light that lifts them off the road. */
export const PAINT = withRim(tag(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), true));
/** River water (zone scenery fallback; the city's river uses cmats waterMaterial). */
export const WATER = tag(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), false);
/** Smooth shaded, for characters. */
export const SKIN = withRim(tag(new THREE.MeshLambertMaterial({ vertexColors: true }), true));
/** Thin see-through scaffold netting. */
export const NET = tag(
  new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }),
  false,
);
/** Double-sided lit material (cloth, fronds, flags). */
export const CLOTH = tag(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), true);

/** Night floodlighting: landmarks keep their colours but glow softly (warm stone, cool concrete). */
export const WARMLIT = tag(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0xc07a3a, emissiveIntensity: 0.55 }), false);
export const COOLLIT = tag(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x9fb4ff, emissiveIntensity: 0.6 }), false);
/** Unlit and unfogged, for fireworks frozen in the night sky. */
export const SKYGLOW = tag(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), false, false);

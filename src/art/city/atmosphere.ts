/**
 * Light, sky and fog in the toon style (docs/design.md, "Lighting"): one sun and a sky fill, no
 * shadow maps. The toon light model (../toon/shading.ts) gives every face one of two tones, so the
 * sun is strong and the sky fill (the shade) lower than a soft-lit look would use: lit walls
 * read warm and bright, shaded walls a step down and a little cooler. The time of day travels
 * with the lap (late morning on Puente Real → golden late afternoon on the right bank). Night
 * laps are designed, not darkened: a deep blue sky, moonlight in a cool lit tone, blue shade,
 * and the warm light of windows, lamps and floodlit landmarks. Fog matches the sky's horizon.
 */
import * as THREE from "three";
import type { Atmosphere } from "../../contracts";
import type { ZoneId } from "../../city/data";
import { skyState } from "../sky";
import { installToonShading } from "../toon/shading";

const day = (top: number, horizon: number, sun: number, sunI: number, pos: [number, number, number], amb: number): Atmosphere => ({
  skyTop: top, skyBottom: horizon, fogColor: horizon, fogNear: 220, fogFar: 950,
  sunColor: sun, sunIntensity: sunI, sunPosition: pos,
  ambientColor: amb, ambientIntensity: 2.25,
});

const DAY: Record<ZoneId, Atmosphere> = {
  "puente-real": day(0x5aa6e6, 0xdcecf5, 0xfff3dc, 1.75, [55, 80, 45], 0xe9ebf4),
  valdepasillas: day(0x55a2e4, 0xdeedf4, 0xfff5e2, 1.8, [25, 100, 30], 0xebecf4),
  "san-francisco": day(0x5fa4e2, 0xe6ebec, 0xffefd4, 1.75, [-60, 60, 30], 0xeeeaf0),
  "casco-antiguo": day(0x67a5dd, 0xf0e6d6, 0xffe6c0, 1.75, [-80, 34, 20], 0xf0e8ec),
  "alcazaba-palmas": day(0x739fd4, 0xf2dcc6, 0xffd8a8, 1.7, [-90, 22, -10], 0xefe4e8),
  "margen-derecha": day(0x6f8ccb, 0xeed6cc, 0xffc9a0, 1.65, [-70, 18, -30], 0xe9e0ec),
};

const night = (top: number, horizon: number): Atmosphere => ({
  skyTop: top, skyBottom: horizon, fogColor: horizon, fogNear: 200, fogFar: 1000,
  sunColor: 0xaebcff, sunIntensity: 0.75, sunPosition: [-35, 70, 25],
  ambientColor: 0x8a98d8, ambientIntensity: 1.25,
});

const NIGHT: Record<ZoneId, Atmosphere> = {
  "puente-real": night(0x0c1230, 0x2a3160),
  valdepasillas: night(0x0c1230, 0x2a3160),
  "san-francisco": night(0x0d1230, 0x2d3160),
  "casco-antiguo": night(0x0e1230, 0x33305e),
  "alcazaba-palmas": night(0x0e1230, 0x36305c),
  "margen-derecha": night(0x0b1230, 0x29315e),
};

export function cityAtmosphere(zone: ZoneId, lap: number): Atmosphere {
  return lap % 2 === 0 ? NIGHT[zone] : DAY[zone];
}

/**
 * Renderer settings for the toon style, called once by the engine before anything compiles: the
 * toon light model, no shadow maps, no tone mapping (the palette is shown as designed), linear
 * output (every frame goes through the toon pipeline, whose last pass encodes sRGB; one output
 * colour space means compiles and frames use the same programs), no environment map.
 */
export function configureRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
  installToonShading();
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = false;
  scene.environment = null;
}

/** Point the sky's soft sun glow at this atmosphere's sun (cheap; no environment re-bake). */
export function refreshEnvironment(a: Atmosphere): void {
  skyState.sun.set(...a.sunPosition).normalize();
  skyState.sunColor.setHex(a.sunColor);
}

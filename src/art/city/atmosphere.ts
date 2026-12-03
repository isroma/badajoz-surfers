/**
 * Light, sky and fog for bright Mediterranean daylight (docs/design.md, "Lighting"): one warm,
 * strong sun that casts crisp shadows (../toon/pipeline.ts) and a cooler, lower sky fill, so lit
 * and shaded faces of a faceted block are clearly apart and the shade reads blue. The sun stays
 * high (late morning to mid afternoon along the lap, a little lower and warmer on the right bank)
 * so narrow old-town streets still get light on their upper walls. Night laps are designed, not
 * darkened: a deep blue sky, moonlight in a cool tone, blue shade, and the warm light of windows,
 * lamps and floodlit landmarks. Fog matches the sky's horizon.
 */
import * as THREE from "three";
import type { Atmosphere } from "../../contracts";
import type { ZoneId } from "../../city/data";
import { skyState } from "../sky";
import { installToonShading } from "../toon/shading";

const day = (top: number, horizon: number, sun: number, sunI: number, pos: [number, number, number], amb: number, ambI = 2.3): Atmosphere => ({
  skyTop: top, skyBottom: horizon, fogColor: horizon, fogNear: 240, fogFar: 1000,
  sunColor: sun, sunIntensity: sunI, sunPosition: pos,
  ambientColor: amb, ambientIntensity: ambI,
});

const DAY: Record<ZoneId, Atmosphere> = {
  "puente-real": day(0x2e7fd9, 0xc6e4f6, 0xfff0d8, 2.7, [50, 95, 45], 0xcdd9ee),
  valdepasillas: day(0x2b7cd8, 0xc8e5f6, 0xfff1da, 2.75, [30, 100, 40], 0xcfdaee),
  "san-francisco": day(0x3080d6, 0xcfe5f2, 0xffecd0, 2.7, [-55, 90, 35], 0xd1dbec),
  "casco-antiguo": day(0x3482d4, 0xd8e6ee, 0xffe8c8, 2.7, [-60, 80, 30], 0xd3dceb),
  "alcazaba-palmas": day(0x3a82d0, 0xe0e4e6, 0xffe2b8, 2.65, [-70, 70, 15], 0xd6dcea),
  "margen-derecha": day(0x3d80cc, 0xe6e0d8, 0xffdaa8, 2.6, [-70, 58, -20], 0xd8dce8),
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
 * Renderer settings, called once by the engine before anything compiles: the faceted light model,
 * the sun's shadow map on (PCF; the pipeline sizes it per quality level and the sun casts from the
 * first frame, so no level change compiles a shader), no tone mapping, linear output (every frame
 * goes through the pipeline, whose last pass encodes sRGB), no environment map.
 */
export function configureRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
  installToonShading();
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  // the sun's shadow map (the pipeline drives it; see ../toon/pipeline.ts)
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  scene.environment = null;
}

/** Point the sky's soft sun glow at this atmosphere's sun (cheap; no environment re-bake). */
export function refreshEnvironment(a: Atmosphere): void {
  skyState.sun.set(...a.sunPosition).normalize();
  skyState.sunColor.setHex(a.sunColor);
}

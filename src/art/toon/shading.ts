/**
 * Toon shading (docs/design.md, "Lighting"): every lit material in the game is a Lambert material,
 * and the Lambert light model is replaced once, here, by cel shading. Each directional light (the
 * sun, and the engine's camera-side fill at night) lights a face in two tones, shade or lit, with
 * a third, brighter band where it hits square on; the hemisphere light (sky and ground) is the
 * shade colour, so the zone's ambient colour sets how warm or cool the shade is. Steps are
 * antialiased with screen-space derivatives, so smooth figures get clean cel lines and flat-shaded
 * city faces take a single tone each.
 *
 * Materials that set `defines.TOON_RIM` (characters, vehicles, pickups) also get a thin rim of
 * light that lifts them off the walls and the road behind them.
 *
 * The replacement is a shader chunk, not a per-material patch: it changes no program variant, no
 * draw call and no uniform, and every material's own shader edits (sway, walking, chunk masks)
 * keep working. It must be installed before the first shader compiles (configureRenderer does).
 */
import * as THREE from "three";

/** Where the lit tone starts (cosine of the light angle) and where the bright band starts. */
const EDGE = 0.04;
const TOP = 0.86;

export const TOON_LAMBERT = /* glsl */ `
varying vec3 vViewPosition;

struct LambertMaterial {
  vec3 diffuseColor;
  float specularStrength;
};

// Toon: two tones per light (shade below EDGE, lit above) and a third band above TOP. fwidth keeps
// the steps antialiased on smooth normals; on flat faces it is zero and the step is exact.
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float d = dot( geometryNormal, directLight.direction );
  float aa = fwidth( d ) * 0.75 + 1e-4;
  float lit = smoothstep( ${EDGE.toFixed(3)} - aa, ${EDGE.toFixed(3)} + aa, d );
  float top = smoothstep( ${TOP.toFixed(3)} - aa, ${TOP.toFixed(3)} + aa, d );
  vec3 irradiance = directLight.color * ( lit * 0.82 + top * 0.18 );
  #ifdef TOON_RIM
  // a thin rim on the lit side, where the surface turns away from the camera
  float rim = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
  float raa = fwidth( rim ) + 1e-4;
  irradiance += directLight.color * lit * smoothstep( 0.72 - raa, 0.72 + raa, rim ) * 0.45;
  #endif
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}

void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 sky = irradiance;
  #ifdef TOON_RIM
  // the same rim in the shade, from the sky
  float rim = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
  float raa = fwidth( rim ) + 1e-4;
  sky *= 1.0 + smoothstep( 0.78 - raa, 0.78 + raa, rim ) * 0.35;
  #endif
  reflectedLight.indirectDiffuse += sky * BRDF_Lambert( material.diffuseColor );
}

#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

let installed = false;

/** Make every Lambert material toon (idempotent). Call before anything compiles. */
export function installToonShading(): void {
  if (installed) return;
  installed = true;
  (THREE.ShaderChunk as Record<string, string>)["lights_lambert_pars_fragment"] = TOON_LAMBERT;
}

/** Mark a material for the rim light (figures, vehicles, pickups). Returns it. */
export function withRim<T extends THREE.Material>(m: T): T {
  m.defines = { ...(m.defines ?? {}), TOON_RIM: "" };
  return m;
}

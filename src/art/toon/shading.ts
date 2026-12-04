/**
 * Faceted daylight shading (docs/design.md, "Lighting"): every lit material in the game is a
 * Lambert material, and the Lambert light model is replaced once, here. Each directional light
 * (the sun, and the engine's camera-side fill at night) lights a face by plain Lambert on its flat
 * normal, so every polygon of a faceted model takes its own tone and the facets show; the sun's
 * shadow map (./pipeline.ts) darkens the light before it gets here, so cast shadows fall into the
 * same shade. The hemisphere light is the shade colour: cool sky blue, lifted on walls and
 * undersides (they see the bright sky and the sunlit street), so plaster in the shade stays light.
 *
 * Materials that set `defines.TOON_RIM` (characters, vehicles, pickups) also get a rim of light
 * where the surface turns away from the camera, which lifts gameplay objects off the walls and
 * the road behind them, by day and by night.
 *
 * The replacement is a shader chunk, not a per-material patch: it changes no program variant, no
 * draw call and no uniform, and every material's own shader edits (sway, walking, chunk masks)
 * keep working. It must be installed before the first shader compiles (configureRenderer does).
 */
import * as THREE from "three";

export const TOON_LAMBERT = /* glsl */ `
varying vec3 vViewPosition;

struct LambertMaterial {
  vec3 diffuseColor;
  float specularStrength;
};

// Faceted Lambert: the cosine of the light on the face's own normal, with a short smooth foot at
// the terminator so a face turning away fades rather than snapping.
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float d = dot( geometryNormal, directLight.direction );
  float lit = saturate( d ) * 0.92 + smoothstep( -0.08, 0.12, d ) * 0.08;
  vec3 irradiance = directLight.color * lit;
  #ifdef TOON_RIM
  // a rim on the lit side, where the surface turns away from the camera
  float rim = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
  irradiance += directLight.color * smoothstep( 0.0, 0.2, d ) * smoothstep( 0.55, 0.9, rim ) * 0.6;
  #endif
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}

void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 sky = irradiance;
  // walls and undersides see the bright sky and the sunlit street, not just the hemisphere's dim
  // ground half: lift them, a little cool, so plaster in the shade stays light (never olive or brown)
  float upW = ( vec4( geometryNormal, 0.0 ) * viewMatrix ).y;
  sky *= 1.0 + 0.75 * saturate( 0.7 - upW * 0.7 );
  #ifdef TOON_RIM
  // the same rim in the shade, from the sky
  float rim = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
  sky *= 1.0 + smoothstep( 0.6, 0.95, rim ) * 0.55;
  #endif
  // the shade leans cool without tinting the colour: a mostly neutral fill (a blue fill multiplied
  // into ochre or cream plaster turns it olive) plus a little cool sky light added on top
  // By night (a dim, deep blue fill) the fill keeps its blue and colours fade towards grey, so
  // walls read cool blue-grey under the moon, with the lamps' pools and the windows warm.
  float skyL = dot( sky, vec3( 0.2126, 0.7152, 0.0722 ) );
  float moon = 1.0 - smoothstep( 0.9, 1.5, skyL );
  vec3 fill = mix( vec3( skyL ), sky, mix( 0.3, 1.0, moon ) );
  vec3 albedo = material.diffuseColor;
  // (gameplay objects and figures keep their day colours)
  #ifndef TOON_RIM
  albedo = mix( albedo, vec3( dot( albedo, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.55 * moon );
  #endif
  reflectedLight.indirectDiffuse += fill * BRDF_Lambert( albedo ) + sky * 0.025;
}

#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

/**
 * The shadow lookup fades out towards the edge of the sun's shadow map, so the shadows that follow
 * the camera end softly in the distance instead of along a line.
 */
const SHADOW_EDGE = /* glsl */ `
float shadowEdgeFade( vec2 c ) {
  float e = min( min( c.x, 1.0 - c.x ), min( c.y, 1.0 - c.y ) );
  return smoothstep( 0.0, 0.12, e );
}
`;

let installed = false;

/** Install the faceted light model and the shadow edge fade (idempotent). Call before anything compiles. */
export function installToonShading(): void {
  if (installed) return;
  installed = true;
  const chunks = THREE.ShaderChunk as Record<string, string>;
  chunks["lights_lambert_pars_fragment"] = TOON_LAMBERT;
  const pars = chunks["shadowmap_pars_fragment"] ?? "";
  if (pars.includes("return mix( 1.0, shadow, shadowIntensity );")) {
    chunks["shadowmap_pars_fragment"] = pars
      .replace("#if NUM_SPOT_LIGHT_MAPS > 0", `${SHADOW_EDGE}\n#if NUM_SPOT_LIGHT_MAPS > 0`)
      .replaceAll("return mix( 1.0, shadow, shadowIntensity );", "return mix( 1.0, shadow, shadowIntensity * shadowEdgeFade( shadowCoord.xy ) );");
  }
}

/** Mark a material for the rim light (figures, vehicles, pickups). Returns it. */
export function withRim<T extends THREE.Material>(m: T): T {
  m.defines = { ...(m.defines ?? {}), TOON_RIM: "" };
  return m;
}

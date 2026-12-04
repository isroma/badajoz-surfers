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
 *
 * Wall and roof patterns (#47) work the same way but are asked for explicitly: a face whose uv.x
 * is a PAT flag (patUv, patRect) gets the pattern of that kind in wall space (along the face and
 * up), its vertex colour multiplying it:
 *
 * - ashlar: granite and ochre stone in running bond, each block its own tone and tilted a little so
 *   the sun shows its facets (Puerta and Puente de Palmas, the cathedral, the bastions, piers);
 * - rubble: the Alcazaba's rammed earth and rubble masonry, irregular chunky stones;
 * - colorada: Plaza Alta's Casas Coloradas, almagra red and white blocks in a staggered bond;
 * - mudejar: the white houses with grey lozenges by the Torre de Espantaperros;
 * - tiles: terracotta roof tiles, faceted barrel rows down the slope with a shadow line per course.
 *
 * The window sheet (windowsMaterial) takes the same wall patterns on its wall part (the flag on
 * uv.y, a whole number of sheets away, so the sheet still samples the same texels).
 */
import * as THREE from "three";
import { ART, PAL } from "../palette";

const lin = (hex: number): THREE.Color => new THREE.Color(hex);
/** Chroma (colour / its largest channel) of a palette colour, as a GLSL vec3. */
function chroma(c: THREE.Color): string {
  const m = Math.max(c.r, c.g, c.b, 1e-4);
  return `vec3(${(c.r / m).toFixed(4)}, ${(c.g / m).toFixed(4)}, ${(c.b / m).toFixed(4)})`;
}
/** A palette colour (linear) as a GLSL vec3. */
function vec3(hex: number): string {
  const c = lin(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}
const far = lin(PAL.road).lerp(lin(PAL.land), 0.45);

/** Wall and roof pattern kinds (the flag goes in uv.x of a flat-material face: patUv). */
export const PAT = { ashlar: 1, rubble: 2, colorada: 3, mudejar: 4, tiles: 5 } as const;
export type PatKind = keyof typeof PAT;
/** The uv corner that flags a face with a pattern (u = -1000 × kind: never a real uv). */
export const patUv = (k: PatKind): [number, number] => [-1000 * PAT[k], 0];
/** A Builder uv rect that flags a whole prop (box, cylinder…) with a pattern. */
export const patRect = (k: PatKind): [number, number, number, number] => [-1000 * PAT[k], 0, -1000 * PAT[k], 0];
/** The v offset that flags a window-sheet quad with a wall pattern (whole sheets: the same texels). */
export const patV = (k: PatKind): number => -1000 * PAT[k];
/** Where a painted pattern fades out at a distance: its average colour. */
const PAT_AVG = { colorada: 0xd29487, mudejar: 0xdcdadd } as const;

/** Plaza Alta's paving (centre x, z; long axis x, z) and half sizes (setPlazaAltaPaving). */
const PLAZA_ALTA = { uPlazaAlta: { value: new THREE.Vector4(0, 0, 1, 0) }, uPlazaAltaSize: { value: new THREE.Vector2(0, 0) } };
/** Where Plaza Alta's granite paving is drawn: the square's oriented box. */
export function setPlazaAltaPaving(cx: number, cz: number, ux: number, uz: number, hl: number, hw: number): void {
  PLAZA_ALTA.uPlazaAlta.value.set(cx, cz, ux, uz);
  PLAZA_ALTA.uPlazaAltaSize.value.set(hl, hw);
}

const PARS = /* glsl */ `
uniform vec4 uPlazaAlta;
uniform vec2 uPlazaAltaSize;
varying vec3 vGW;
varying vec3 vWN;
varying float vPat;
vec2 gStone = vec2(0.0);
vec3 gTilt = vec3(0.0);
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
// big stone slabs laid in rows (the postcard draft): the colour factor; sets the facet tilt
float gSlabs(vec2 p, float px) {
  float row = floor(p.y / 1.05);
  float hr = gHash(vec2(row, 7.0));
  float w = mix(1.25, 1.9, hr);
  float x = p.x / w + hr * 5.0;
  vec2 f = vec2(fract(x), fract(p.y / 1.05));
  vec2 id = vec2(floor(x), row);
  float jd = min(min(f.x, 1.0 - f.x) * w, min(f.y, 1.0 - f.y) * 1.05);
  float lod = smoothstep(1.5, 5.0, 1.0 / px);
  float j = 1.0 - smoothstep(0.022 - px * 0.7, 0.022 + px * 0.7, jd);
  float h = gHash(id);
  gStone = (gHash2(id + 3.1) - 0.5) * 0.1 * lod * (1.0 - j);
  return mix(1.0, (1.0 + (h - 0.5) * 0.1) * mix(1.0, 0.5, j), lod);
}
// running bond on a wall: x = distance to the nearest joint (m), yz = the block's id
vec3 gBond(vec2 p, vec2 size) {
  float row = floor(p.y / size.y);
  float x = p.x / size.x + 0.5 * mod(row, 2.0);
  vec2 f = vec2(fract(x), fract(p.y / size.y));
  float jd = min(min(f.x, 1.0 - f.x) * size.x, min(f.y, 1.0 - f.y) * size.y);
  return vec3(jd, floor(x), row);
}
// the wall or roof pattern of kind k at wall point p (m: along, up); tA, tU the face's along and
// up directions (world), px metres per pixel. Returns the colour factor and sets gTilt.
vec3 gPattern(float k, vec2 p, vec3 tA, vec3 tU, float px) {
  if (k < 1.5) {
    // ashlar: blocks 1.1 x 0.48 m, a tone each, dark joints, a little tilt
    vec3 b = gBond(p, vec2(1.1, 0.48));
    float lod = smoothstep(2.0, 6.0, 0.48 / px);
    float j = 1.0 - smoothstep(0.03 - px, 0.03 + px, b.x);
    float h = gHash(b.yz);
    vec2 tl = (gHash2(b.yz + 5.3) - 0.5) * 0.34 * lod * (1.0 - j);
    gTilt = tA * tl.x + tU * tl.y;
    return vec3(mix(1.0, (1.0 + (h - 0.5) * 0.16) * mix(1.0, 0.78, j), lod));
  }
  if (k < 2.5) {
    // rubble: irregular chunky stones about 0.62 x 0.42 m
    vec3 v = gStones(p / vec2(0.62, 0.42), 0.8);
    float lod = smoothstep(2.0, 6.0, 0.42 / px);
    float j = 1.0 - smoothstep(0.1 - px * 3.0, 0.1 + px * 3.0, v.x);
    float h = gHash(v.yz);
    vec2 tl = (gHash2(v.yz + 3.1) - 0.5) * 0.45 * lod * (1.0 - j);
    gTilt = tA * tl.x + tU * tl.y;
    return vec3(mix(1.0, (1.0 + (h - 0.5) * 0.2) * mix(1.0, 0.74, j), lod));
  }
  if (k < 3.5) {
    // Casas Coloradas: almagra and white blocks in a staggered bond, thin pale joints
    vec3 b = gBond(p, vec2(0.7, 0.34));
    float lod = smoothstep(1.5, 4.0, 0.34 / px);
    float red = mod(b.y + b.z, 2.0);
    float h = gHash(b.yz);
    vec3 c = mix(PAT_WHITE, h < 0.12 ? PAT_GREY : PAT_RED, red);
    float j = 1.0 - smoothstep(0.012 - px * 0.5, 0.012 + px * 0.5, b.x);
    c = mix(c, PAT_JOINT, j * 0.35);
    return mix(PAT_COLORADA, c, lod);
  }
  if (k < 4.5) {
    // white with grey lozenges on a 0.62 m lattice
    vec2 q = vec2(p.x + p.y, p.y - p.x) / 0.62;
    vec2 cell = floor(q);
    vec2 f = fract(q);
    float on = (1.0 - mod(cell.x, 2.0)) * (1.0 - mod(cell.y, 2.0));
    float aa = px / 0.62 * 1.5;
    float inside = smoothstep(0.08 - aa, 0.08 + aa, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
    float lod = smoothstep(1.5, 4.0, 0.44 / px);
    vec3 c = mix(PAT_WHITE, PAT_LOZENGE, on * inside);
    return mix(PAT_MUDEJAR, c, lod);
  }
  // roof tiles: barrel rows 0.3 m wide down the slope (two facets each), a course every 0.42 m
  float lod = smoothstep(1.5, 5.0, 0.3 / px);
  float col = floor(p.x / 0.3);
  float fx = fract(p.x / 0.3);
  float course = floor(p.y / 0.42);
  float fy = fract(p.y / 0.42);
  float h = gHash(vec2(col, course));
  float facet = fx < 0.5 ? 1.04 : 0.88;
  float line = 1.0 - smoothstep(0.0, 0.12 + px * 2.0, fy);
  return vec3(mix(1.0, facet * (1.0 + (h - 0.5) * 0.12) * mix(1.0, 0.72, line), lod));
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
  if (vPat < -500.0) {
    // a wall or roof pattern (PAT), in the face's own plane: along it and up (down the slope on a
    // roof), from the face's vertex normal (a normal from derivatives is too noisy this far from
    // the origin: a 1 % error swings the pattern by metres)
    vec3 gN = normalize(vWN);
    vec3 tA = normalize(vec3(-gN.z, 0.0, gN.x) + vec3(1e-5, 0.0, 0.0));
    vec3 tU = normalize(cross(gN, tA));
    if (tU.y < 0.0) tU = -tU;
    float wPx = max(length(gdx), length(gdy)) + 1e-4;
    diffuseColor.rgb *= gPattern(floor(-vPat / 1000.0 + 0.5), vec2(dot(vGW, tA), dot(vGW, tU)), tA, tU, wPx);
  } else if (gUp > 0.9 && vPat < 400.0) {
#ifdef ART_SLABS
    if (gNear(gcn, RUNNABLE_C, 0.03) + gNear(gcn, PAVEMENT_C, 0.035) + gNear(gcn, ROAD_C, 0.03) + gNear(gcn, ROAD_OFF_C, 0.03) > 0.5) {
      gf = gPaving(vGW.xz, 1.25, 0.6, 0.12, 0.045, 0.1, gPx);
    } else
#endif
    if (gNear(gcn, RUNNABLE_C, 0.03) > 0.5) {
      gf = gPaving(vGW.xz, 0.42, 0.85, 0.16, 0.1, 0.42, gPx);
    } else if (gNear(gcn, PAVEMENT_C, 0.035) > 0.5) {
      // Plaza Alta: large granite slabs laid along the square, framed by darker granite bands
      vec2 pq = vGW.xz - uPlazaAlta.xy;
      vec2 pl = vec2(dot(pq, uPlazaAlta.zw), dot(pq, vec2(-uPlazaAlta.w, uPlazaAlta.z)));
      if (abs(pl.x) < uPlazaAltaSize.x && abs(pl.y) < uPlazaAltaSize.y) {
        vec3 b = gBond(pl, vec2(1.2, 0.8));
        float lod = smoothstep(2.0, 6.0, 0.8 / gPx);
        float j = 1.0 - smoothstep(0.025 - gPx, 0.025 + gPx, b.x);
        vec2 bd = abs(fract(pl / 6.0 + 0.5) - 0.5) * 6.0;
        float band = 1.0 - smoothstep(0.3 - gPx, 0.3 + gPx, min(bd.x, bd.y));
        gf = mix(1.0, (1.0 + (gHash(b.yz) - 0.5) * 0.08) * mix(1.0, 0.82, j), lod) * mix(1.0, 0.8, band);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.93, 0.95, 1.0), band);
      } else
      gf = gPaving(vGW.xz, 0.68, 0.45, 0.1, 0.06, 0.22, gPx);
    } else if (gNear(gcn, ROAD_C, 0.06) + gNear(gcn, ROAD_OFF_C, 0.05) + gNear(gcn, ROAD_FAR_C, 0.05) > 0.5) {
      float lod = smoothstep(1.5, 5.0, 0.8 / gPx);
      gf = 1.0 + (gNoise(vGW.xz * 0.28) - 0.5) * 0.1 + (gNoise(vGW.xz * 1.3 + 7.0) - 0.5) * 0.06 * lod;
    } else if (gNear(gcn, GRASS_C, 0.06) > 0.5) {
      gf = 1.0 + (gNoise(vGW.xz * 0.45) - 0.5) * 0.16 + (gNoise(vGW.xz * 1.9) - 0.5) * 0.08 * smoothstep(1.5, 5.0, 0.5 / gPx);
    } else if (gNear(gcn, LAND_C, 0.04) > 0.5) {
      gf = 1.0 + (gNoise(vGW.xz * 0.2) - 0.5) * 0.1;
    }
  } else if (gUp > 0.2 && gNear(gcn, LAND_C, 0.04) > 0.5) {
    // steep banks of bare land (the Alcazaba's hill, the river terraces) are dry grass, mottled,
    // not one flat slab of sand in the shade
    vec2 gq = vec2(vGW.x + vGW.z, vGW.y * 2.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * SLOPE_TINT, 0.75);
    gf = 1.0 + (gNoise(gq * 0.35) - 0.5) * 0.18 + (gNoise(gq * 1.4) - 0.5) * 0.08;
  }
  diffuseColor.rgb *= gf;
}
`;

const NORMAL = /* glsl */ `
#include <normal_fragment_begin>
if (gStone.x != 0.0 || gStone.y != 0.0) normal = normalize(normal + (viewMatrix * vec4(gStone.x, 0.0, gStone.y, 0.0)).xyz);
if (dot(gTilt, gTilt) > 0.0) normal = normalize(normal + (viewMatrix * vec4(gTilt, 0.0)).xyz);
`;

const DEFINES = (): string =>
  [
    ...(ART !== "actual" ? ["#define ART_SLABS"] : []),
    `#define RUNNABLE_C ${chroma(lin(PAL.runnable))}`,
    `#define PAVEMENT_C ${chroma(lin(PAL.pavement))}`,
    `#define ROAD_C ${chroma(lin(PAL.road))}`,
    `#define ROAD_OFF_C ${chroma(lin(PAL.roadOff))}`,
    `#define ROAD_FAR_C ${chroma(far)}`,
    `#define GRASS_C ${chroma(lin(PAL.grass))}`,
    `#define LAND_C ${chroma(lin(PAL.land))}`,
    // land colour → dry grass on steep banks (a multiplier)
    `#define SLOPE_TINT vec3(${(0.62).toFixed(2)}, ${(0.78).toFixed(2)}, ${(0.5).toFixed(2)})`,
    `#define PAT_RED ${vec3(PAL.almagra)}`,
    `#define PAT_WHITE ${vec3(PAL.whitewash)}`,
    `#define PAT_GREY ${vec3(0x6e6a70)}`,
    `#define PAT_JOINT ${vec3(0xe9e2d6)}`,
    `#define PAT_LOZENGE ${vec3(0x77737c)}`,
    `#define PAT_COLORADA ${vec3(PAT_AVG.colorada)}`,
    `#define PAT_MUDEJAR ${vec3(PAT_AVG.mudejar)}`,
  ].join("\n");

const VERTEX_PARS = "#include <common>\nvarying vec3 vGW;\nvarying vec3 vWN;\nvarying float vPat;";
const VERTEX_WORLD = "#include <begin_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = mat3(modelMatrix) * normal;";

/** Give a vertex-coloured Lambert material the ground and wall patterns (all users share one program). */
export function withPaving<T extends THREE.MeshLambertMaterial>(m: T): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, PLAZA_ALTA);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", VERTEX_PARS)
      .replace("#include <begin_vertex>", `${VERTEX_WORLD}\nvPat = uv.x;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${DEFINES()}\n${PARS}`)
      .replace("#include <color_fragment>", COLOR)
      .replace("#include <normal_fragment_begin>", NORMAL);
  };
  m.customProgramCacheKey = () => "city-paving";
  return m;
}

/**
 * The wall patterns on the window sheet's wall part (Plaza Alta's upper floors): the flag is a
 * whole number of sheets down in uv.y (patV); the pattern multiplies only where the sheet is wall
 * (white), so glass, blinds and sills keep their colours.
 */
export function withWallPattern<T extends THREE.MeshLambertMaterial>(m: T, key: string): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, PLAZA_ALTA);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", VERTEX_PARS)
      .replace("#include <begin_vertex>", `${VERTEX_WORLD}\nvPat = uv.y;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${DEFINES()}\n${PARS}`).replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      if (vPat < -500.0) {
        vec3 gdx = dFdx(vGW);
        vec3 gdy = dFdy(vGW);
        vec3 gN = normalize(vWN);
        vec3 tA = normalize(vec3(-gN.z, 0.0, gN.x) + vec3(1e-5, 0.0, 0.0));
        float wPx = max(length(gdx), length(gdy)) + 1e-4;
        #ifdef USE_MAP
        float wall = smoothstep(0.86, 0.97, min(sampledDiffuseColor.r, min(sampledDiffuseColor.g, sampledDiffuseColor.b)));
        #else
        float wall = 1.0;
        #endif
        diffuseColor.rgb *= mix(vec3(1.0), gPattern(floor(-vPat / 1000.0 + 0.5), vec2(dot(vGW, tA), vGW.y), tA, vec3(0.0, 1.0, 0.0), wPx), wall);
      }`,
    );
  };
  m.customProgramCacheKey = () => `city-wall-pattern-${key}`;
  return m;
}

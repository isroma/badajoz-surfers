/**
 * The frame's render path (docs/design.md, "Lighting", "Edges" and "Budget"): the sun's shadow
 * map, then the scene once into a multisampled target with a depth texture, then one full-screen
 * pass that adds the soft contact edges from depth, grades the colour and writes the frame to the
 * screen.
 *
 * Shadows: one tight shadow map for the sun that follows the camera (a square a little ahead of
 * it, snapped to whole texels in the light's view so edges do not crawl), filtered by three's PCF
 * into soft-edged, crisp shadows; the lookup fades out at the square's edge (./shading.ts). The
 * sun keeps `castShadow` from the first frame on, so no quality level change ever compiles a
 * shader: the lightest level stops updating the map and sets the shadow's intensity to 0.
 *
 * Edges: silhouettes only, on the near side of a depth jump, tested on inverse depth (1/z), which
 * is exactly linear across any plane on screen, so a flat road or wall at a grazing angle never
 * draws a line and road paint (polygon offset) is never edged. The edge is not ink: it darkens
 * the colour under it a little, a contact line that separates a kerb or a car from what is behind
 * it, fading out with distance.
 *
 * Every scene material renders into the target, so the renderer's output colour space is linear
 * (configureRenderer) and the pass encodes to sRGB itself.
 */
import * as THREE from "three";
import { lookFromUrl, type Look } from "./looks";
import type { RenderPipeline } from "../../contracts";
import { setBlobShadowStrength } from "../obstacles";
import { SHADOW_LAYER } from "../city/shadows";

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform float uNear;
uniform float uFar;
uniform float uLines;
uniform float uInkMix;
uniform float uDarken;
uniform vec2 uFade;
uniform vec3 uInk;
uniform int uStep;
uniform float uSat;
uniform float uContrast;
uniform float uLift;
uniform vec3 uShadowTint;
uniform vec3 uLightTint;
uniform float uPoster;
uniform float uHalftone;
uniform vec3 uHazeLow;
uniform vec3 uHazeHigh;
uniform vec4 uHaze;
uniform float uHazeSky;
uniform float uVignette;
uniform float uGrain;
uniform float uTilt;
uniform float uAO;
uniform float uAORadius;
uniform vec3 uAOTint;
uniform vec2 uProj;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// 1 / view depth (metres) at a pixel: linear across planes in screen space.
float invZ(ivec2 p) {
  float z = texelFetch(tDepth, p, 0).x * 2.0 - 1.0;
  return (uFar + uNear - z * (uFar - uNear)) / (2.0 * uNear * uFar);
}

// How strongly this pixel is the near side of a silhouette along one axis (a, b the neighbours).
float silhouette(float a, float c, float b, float slope) {
  // centre nearer than its neighbours' average, by more than the polygon offset of paint could make
  float jump = (2.0 * c - a - b) / c;
  return jump - 7.0 * slope;
}

// View-space position of the pixel at uv, from the depth texture.
vec3 viewPos(vec2 uv) {
  ivec2 hi = textureSize(tDepth, 0) - 1;
  float d = 1.0 / invZ(clamp(ivec2(uv * vec2(hi + 1)), ivec2(0), hi));
  return vec3((uv * 2.0 - 1.0) * uProj * d, -d);
}

// Soft contact shade from depth alone (look): how much of the hemisphere over the pixel's surface,
// within uAORadius metres, is filled by nearby geometry. The bounced-light softness of a rendered
// model: corners, the foot of every wall and prop, the underside of things.
float contactShade() {
  vec3 P = viewPos(vUv);
  float dist = -P.z;
  if (dist > 220.0) return 0.0;
  vec2 px = 1.0 / vec2(textureSize(tDepth, 0));
  vec3 Pr = viewPos(vUv + vec2(px.x, 0.0)), Pl = viewPos(vUv - vec2(px.x, 0.0));
  vec3 Pu = viewPos(vUv + vec2(0.0, px.y)), Pd = viewPos(vUv - vec2(0.0, px.y));
  vec3 dx = abs(Pr.z - P.z) < abs(P.z - Pl.z) ? Pr - P : P - Pl;
  vec3 dy = abs(Pu.z - P.z) < abs(P.z - Pd.z) ? Pu - P : P - Pd;
  vec3 N = normalize(cross(dx, dy));
  float rot = hash21(gl_FragCoord.xy) * 6.2832;
  float occ = 0.0;
  for (int i = 0; i < 20; i++) {
    float a = rot + float(i) * 2.39996;
    float rr = sqrt((float(i) + 0.5) / 20.0);
    vec2 off = vec2(cos(a), sin(a)) * rr * uAORadius / (dist * uProj) * 0.5;
    vec3 v = viewPos(vUv + off) - P;
    float l = length(v);
    occ += max(0.0, dot(N, v) / (l + 1e-4) - 0.1) * (1.0 - smoothstep(uAORadius * 0.6, uAORadius * 1.8, l));
  }
  return clamp(occ / 20.0 * 2.6, 0.0, 1.0) * (1.0 - smoothstep(120.0, 220.0, dist));
}

vec3 srgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

void main() {
  vec3 col = texture2D(tColor, vUv).rgb;
  // look: a shallow depth of field towards the top and bottom of the frame (a model on a table)
  if (uTilt > 0.0) {
    float k = uTilt * smoothstep(0.12, 0.5, abs(vUv.y - 0.46)) * 5.0;
    vec2 px = k / vec2(textureSize(tColor, 0));
    vec3 sum = col * 2.0;
    sum += texture2D(tColor, vUv + px * vec2(1.0, 0.0)).rgb + texture2D(tColor, vUv - px * vec2(1.0, 0.0)).rgb;
    sum += texture2D(tColor, vUv + px * vec2(0.0, 1.0)).rgb + texture2D(tColor, vUv - px * vec2(0.0, 1.0)).rgb;
    sum += texture2D(tColor, vUv + px * vec2(0.7, 0.7)).rgb + texture2D(tColor, vUv - px * vec2(0.7, 0.7)).rgb;
    sum += texture2D(tColor, vUv + px * vec2(0.7, -0.7)).rgb + texture2D(tColor, vUv - px * vec2(0.7, -0.7)).rgb;
    col = sum / 10.0;
  }
  if (uAO > 0.0 && texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).x < 0.99999) col *= mix(vec3(1.0), uAOTint, contactShade() * uAO);
  if (uLines > 0.0) {
    ivec2 p = ivec2(gl_FragCoord.xy);
    ivec2 hi = textureSize(tDepth, 0) - 1;
    ivec2 ox = ivec2(uStep, 0);
    ivec2 oy = ivec2(0, uStep);
    float c = invZ(p);
    float l = invZ(clamp(p - ox, ivec2(0), hi));
    float r = invZ(clamp(p + ox, ivec2(0), hi));
    float d = invZ(clamp(p - oy, ivec2(0), hi));
    float u = invZ(clamp(p + oy, ivec2(0), hi));
    // the surface's own depth slope per pixel (the smoother side of each axis), relative
    float slope = max(min(abs(l - c), abs(r - c)), min(abs(d - c), abs(u - c))) / c;
    float s = max(silhouette(l, c, r, slope), silhouette(d, c, u, slope));
    float e = smoothstep(0.018, 0.055, s);
    float dist = 1.0 / c;
    e *= 1.0 - smoothstep(uFade.x, uFade.y, dist);
    // a darker line of the colour underneath, mixed towards ink by uInkMix
    vec3 edge = mix(col * uDarken, col * 0.22 + uInk, uInkMix);
    col = mix(col, edge, e * uLines);
  }
  // look: aerial haze by distance (the sky takes a share of it)
  if (uHaze.x > 0.0) {
    float rawZ = texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).x;
    float dist = 1.0 / invZ(ivec2(gl_FragCoord.xy));
    float f = (1.0 - exp(-max(0.0, dist - uHaze.y) * uHaze.x)) * uHaze.z;
    if (rawZ > 0.99999) f = uHaze.z * uHazeSky;
    col = mix(col, mix(uHazeLow, uHazeHigh, smoothstep(0.35, 0.95, vUv.y)), f);
  }
  // look: light in flat bands, dots in the shade, split toning
  float l0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (uPoster > 0.0 && l0 > 0.0005) {
    float q = (floor(sqrt(l0) * uPoster) + 0.6) / uPoster;
    col *= (q * q) / l0;
  }
  if (uHalftone > 0.0) {
    vec2 g = gl_FragCoord.xy * mat2(0.7071, -0.7071, 0.7071, 0.7071) / (float(uStep) * 5.0);
    float d = length(fract(g) - 0.5);
    float need = smoothstep(0.34, 0.04, sqrt(max(l0, 0.0)));
    col *= 1.0 - uHalftone * 0.42 * step(d, need * 0.62);
  }
  float lt = smoothstep(0.08, 0.6, dot(col, vec3(0.2126, 0.7152, 0.0722)));
  col *= mix(uShadowTint, uLightTint, lt);
  col = (col - 0.18) * uContrast + 0.18;
  col = col * (1.0 - uLift) + uLift;
  if (uVignette > 0.0) {
    vec2 v = vUv - 0.5;
    col *= 1.0 - uVignette * smoothstep(0.25, 0.8, dot(v, v) * 2.2);
  }
  if (uGrain > 0.0) col *= 1.0 + uGrain * (hash21(floor(gl_FragCoord.xy / float(uStep))) - 0.5);
  // grade: a touch more saturation for the sunlit Mediterranean palette, and a soft shoulder so
  // sunlit whitewash keeps its facets instead of clipping to flat white
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(luma), col, uSat), vec3(0.0));
  vec3 over = max(col - 0.72, vec3(0.0));
  col = min(col, vec3(0.72)) + 0.28 * (1.0 - exp(-over / 0.28));
  gl_FragColor = vec4(srgb(col), 1.0);
}`;

/** Per quality level: shadow map size (texels), half the side of the shadowed square (m), on. */
const SHADOW = [
  { size: 2048, half: 55, on: true },
  { size: 2048, half: 45, on: true },
  { size: 1024, half: 38, on: true },
  { size: 512, half: 30, on: false },
] as const;

/** Edge looks: none, soft contact lines (the game's), and the old ink outlines (comparisons). */
export type EdgeStyle = "none" | "soft" | "ink";

export class ToonPipeline implements RenderPipeline {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly size = new THREE.Vector2();
  private level: 0 | 1 | 2 | 3 = 0;
  private edgeStyle: EdgeStyle = "soft";
  private look: Look = lookFromUrl();
  private readonly sunColour = new THREE.Color();
  private sun: THREE.DirectionalLight | null = null;
  private readonly dir = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly centre = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    this.target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, depthTexture: depth, depthBuffer: true });
    // sRGB storage: shaders write linear light, the hardware encodes (no banding in the dark night tones)
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: depth },
        uNear: { value: 0.1 },
        uFar: { value: 1000 },
        uLines: { value: 1 },
        uInkMix: { value: 0 },
        uDarken: { value: 0.72 },
        uFade: { value: new THREE.Vector2(40, 110) },
        uInk: { value: new THREE.Color(0x14101c) },
        // the stencil's reach in device pixels: lines stay about one CSS pixel wide on dense screens
        uStep: { value: 1 },
        uSat: { value: 1.02 },
        uContrast: { value: 1 },
        uLift: { value: 0 },
        uShadowTint: { value: new THREE.Vector3(1, 1, 1) },
        uLightTint: { value: new THREE.Vector3(1, 1, 1) },
        uPoster: { value: 0 },
        uHalftone: { value: 0 },
        uHazeLow: { value: new THREE.Vector3(1, 1, 1) },
        uHazeHigh: { value: new THREE.Vector3(1, 1, 1) },
        uHaze: { value: new THREE.Vector4(0, 0, 0, 0) },
        uHazeSky: { value: 0 },
        uVignette: { value: 0 },
        uGrain: { value: 0 },
        uTilt: { value: 0 },
        uAO: { value: 0 },
        uAORadius: { value: 1.5 },
        uAOTint: { value: new THREE.Vector3(0.5, 0.55, 0.7) },
        uProj: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(tri, this.material);
    this.quad.frustumCulled = false;
    this.applyEdges();
    setBlobShadowStrength(0.45);
    this.setLook(lookFromUrl());
  }

  /** A draft look for comparison (`?look=`): the grade, the lines and the sun (see looks.ts). */
  setLook(look: Look): void {
    this.look = look;
    const u = this.material.uniforms;
    const set = (k: string, v: number): void => {
      if (u[k]) u[k].value = v;
    };
    const set3 = (k: string, v: readonly number[]): void => {
      (u[k]?.value as THREE.Vector3 | undefined)?.set(v[0] ?? 1, v[1] ?? 1, v[2] ?? 1);
    };
    set("uSat", look.sat);
    set("uContrast", look.contrast);
    set("uLift", look.lift);
    set3("uShadowTint", look.shadowTint);
    set3("uLightTint", look.lightTint);
    set("uPoster", look.poster);
    set("uHalftone", look.halftone);
    set3("uHazeLow", look.hazeLow);
    set3("uHazeHigh", look.hazeHigh);
    (u["uHaze"]?.value as THREE.Vector4 | undefined)?.set(look.hazeDensity, look.hazeStart, look.hazeMax, 0);
    set("uHazeSky", look.hazeSky);
    set("uVignette", look.vignette);
    set("uGrain", look.grain);
    if (look.id === "postal") setBlobShadowStrength(0);
    set("uTilt", look.tilt);
    set("uAO", look.ao);
    set("uAORadius", look.aoRadius);
    set3("uAOTint", look.aoTint);
    this.applyEdges();
  }

  /** 0..2 shadows and edges on (smaller shadow maps as the level rises); 3 blob shadows only, no edges. */
  setQuality(level: 0 | 1 | 2 | 3): void {
    this.level = level;
    this.applyEdges();
    setBlobShadowStrength(SHADOW[level].on ? 0.45 : 1);
    if (this.sun) this.applyShadow(this.sun);
  }

  /** The edge look (the game uses "soft"; the gallery compares the others). */
  setEdges(style: EdgeStyle): void {
    this.edgeStyle = style;
    this.applyEdges();
  }

  /** Whether the shadow map is drawn at the current level. */
  get shadows(): boolean {
    return SHADOW[this.level].on;
  }

  get outlines(): boolean {
    return this.level < 3 && this.edgeStyle !== "none";
  }

  private applyEdges(): void {
    const u = this.material.uniforms;
    const on = this.outlines;
    const ink = this.edgeStyle === "ink";
    const lk = this.look;
    if (lk.id !== "actual") {
      // a draft look sets its own lines
      if (u["uLines"]) u["uLines"].value = this.level < 3 ? lk.lines : 0;
      if (u["uInkMix"]) u["uInkMix"].value = lk.inkMix;
      if (u["uDarken"]) u["uDarken"].value = lk.darken;
      if (u["uFade"]) (u["uFade"].value as THREE.Vector2).set(lk.fade[0], lk.fade[1]);
      (u["uInk"]?.value as THREE.Color | undefined)?.setHex(lk.ink);
      return;
    }
    if (u["uLines"]) u["uLines"].value = on ? (ink ? 0.88 : 0.75) : 0;
    if (u["uInkMix"]) u["uInkMix"].value = ink ? 1 : 0;
    if (u["uFade"]) (u["uFade"].value as THREE.Vector2).set(ink ? 90 : 40, ink ? 240 : 110);
  }

  private applyShadow(sun: THREE.DirectionalLight): void {
    const q = SHADOW[this.level];
    const sh = sun.shadow;
    if (sh.mapSize.x !== q.size) {
      sh.mapSize.set(q.size, q.size);
      sh.map?.dispose();
      sh.map = null;
    }
    const cam = sh.camera;
    if (cam.right !== q.half) {
      cam.left = -q.half;
      cam.right = q.half;
      cam.top = q.half;
      cam.bottom = -q.half;
      cam.near = 1;
      cam.far = 420;
      cam.updateProjectionMatrix();
    }
    // (the postcard draft: crisp-edged shadows, and no soft blob under things)
    sh.radius = this.look.id === "postal" ? 0.35 : 1.6;
    sh.bias = -0.0004;
    sh.normalBias = 0.035 * (q.half * 2 / q.size) / 0.05;
    sh.autoUpdate = q.on;
    if (!q.on) sh.needsUpdate = false;
  }

  /** The scene's sun: its first visible directional light that casts shadows (the engine and the gallery add it first). */
  private findSun(scene: THREE.Scene): THREE.DirectionalLight | null {
    if (this.sun && this.sun.parent) return this.sun;
    this.sun = null;
    for (const o of scene.children) {
      if (o instanceof THREE.DirectionalLight && o.visible && o.castShadow) {
        this.sun = o;
        break;
      }
    }
    if (this.sun) {
      // the shadow proxies of the city's permanent layers (src/art/city/shadows.ts)
      this.sun.shadow.camera.layers.enable(SHADOW_LAYER);
      this.applyShadow(this.sun);
    }
    return this.sun;
  }

  /**
   * Centre the sun's shadow square a little ahead of the camera on the ground, snapped to whole
   * shadow-map texels in the light's own view plane, keeping the light's direction.
   */
  private followCamera(sun: THREE.DirectionalLight, camera: THREE.Camera): void {
    const q = SHADOW[this.level];
    const dir = this.dir.subVectors(sun.position, sun.target.position);
    if (dir.lengthSq() < 1e-8) return;
    dir.normalize();
    camera.getWorldDirection(this.fwd);
    this.fwd.y = 0;
    if (this.fwd.lengthSq() < 1e-6) this.fwd.set(0, 0, -1);
    this.fwd.normalize();
    const c = this.centre.setFromMatrixPosition(camera.matrixWorld).addScaledVector(this.fwd, q.half * 0.72);
    c.y -= 2;
    const right = this.right.set(0, 1, 0).cross(dir);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = this.up.copy(dir).cross(right).normalize();
    const texel = (q.half * 2) / q.size;
    const u = Math.round(c.dot(right) / texel) * texel;
    const v = Math.round(c.dot(up) / texel) * texel;
    const w = c.dot(dir);
    c.copy(right).multiplyScalar(u).addScaledVector(up, v).addScaledVector(dir, w);
    sun.target.position.copy(c);
    sun.position.copy(c).addScaledVector(dir, 200);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    // the moon casts softer shadows than the sun
    sun.shadow.intensity = q.on ? (sun.intensity < 1.2 ? 0.55 : 0.9) : 0;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    if (this.target.width !== this.size.x || this.target.height !== this.size.y) this.target.setSize(this.size.x, this.size.y);
    const u = this.material.uniforms;
    if (u["uStep"]) u["uStep"].value = (r.getPixelRatio() >= 1.4 ? 2 : 1) * this.look.step;
    if (camera instanceof THREE.PerspectiveCamera) {
      if (u["uNear"]) u["uNear"].value = camera.near;
      if (u["uFar"]) u["uFar"].value = camera.far;
      const t = Math.tan((camera.fov * Math.PI) / 360);
      (u["uProj"]?.value as THREE.Vector2 | undefined)?.set(t * camera.aspect, t);
    }
    const sun = this.findSun(scene);
    // a draft look may lower and tint the sun for this frame (the scene's own values come back after)
    const lk = this.look;
    if (sun) this.sunColour.copy(sun.color);
    if (sun && lk.id !== "actual") {
      sun.color.setRGB(sun.color.r * lk.sunTint[0], sun.color.g * lk.sunTint[1], sun.color.b * lk.sunTint[2]);
      if (lk.sunElevation !== null) {
        const d = this.dir.subVectors(sun.position, sun.target.position);
        const h = Math.hypot(d.x, d.z) || 1;
        const e = (lk.sunElevation * Math.PI) / 180;
        d.set((d.x / h) * Math.cos(e), Math.sin(e), (d.z / h) * Math.cos(e)).multiplyScalar(200);
        sun.position.copy(sun.target.position).add(d);
      }
    }
    if (sun) this.followCamera(sun, camera);
    // the frame's counters cover every pass
    const autoReset = r.info.autoReset;
    r.info.autoReset = false;
    if (autoReset) r.info.reset();
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.render(this.quad, this.cam);
    r.info.autoReset = autoReset;
    if (sun) sun.color.copy(this.sunColour);
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

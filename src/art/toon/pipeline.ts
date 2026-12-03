/**
 * The frame's render path for the toon look (docs/design.md, "Outlines" and "Budget"): the scene
 * renders once into a multisampled target with a depth texture, then one full-screen pass draws
 * the ink outlines from depth and writes the frame to the screen. One extra draw call, no second
 * scene render, no normal buffer, no shadow map.
 *
 * Outlines are silhouettes only, drawn on the near side of a depth jump, so they belong to the
 * object in front, stay one pixel wide and never double. The test runs on inverse depth (1/z),
 * which is exactly linear across any plane on screen: a flat road or wall at a grazing angle never
 * draws a line, however far away. Road paint and decals are drawn with a polygon offset, which
 * steps their depth a few times the surface's own depth slope; a jump must be well beyond the
 * local slope to count, so paint, crossings and arrows are never outlined. Lines fade out with
 * distance before thin far geometry could shimmer.
 *
 * Every scene material renders into the target, so the renderer's output colour space is linear
 * (configureRenderer) and the pass encodes to sRGB itself: programs are the same whether a frame
 * goes through the pass or a compile runs without a target, and no quality level change ever
 * compiles a shader. At the lowest quality the pass only copies (outlines off).
 */
import * as THREE from "three";
import type { RenderPipeline } from "../../contracts";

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
uniform vec2 uFade;
uniform vec3 uInk;
uniform int uStep;
varying vec2 vUv;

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

vec3 srgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

void main() {
  vec3 col = texture2D(tColor, vUv).rgb;
  if (uLines > 0.5) {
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
    col = mix(col, col * 0.22 + uInk, e * 0.88);
  }
  gl_FragColor = vec4(srgb(max(col, vec3(0.0))), 1.0);
}`;

export class ToonPipeline implements RenderPipeline {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly size = new THREE.Vector2();
  private level = 0;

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
        uFade: { value: new THREE.Vector2(90, 240) },
        uInk: { value: new THREE.Color(0x14101c) },
        // the stencil's reach in device pixels: lines stay about one CSS pixel wide on dense screens
        uStep: { value: 1 },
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
  }

  /** 0..2 outlines on; 3 (the lightest) draws the scene without them. */
  setQuality(level: 0 | 1 | 2 | 3): void {
    this.level = level;
    const u = this.material.uniforms;
    if (u["uLines"]) u["uLines"].value = level >= 3 ? 0 : 1;
  }

  get outlines(): boolean {
    return this.level < 3;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    if (this.target.width !== this.size.x || this.target.height !== this.size.y) this.target.setSize(this.size.x, this.size.y);
    const u = this.material.uniforms;
    if (u["uStep"]) u["uStep"].value = r.getPixelRatio() >= 1.4 ? 2 : 1;
    if (camera instanceof THREE.PerspectiveCamera) {
      if (u["uNear"]) u["uNear"].value = camera.near;
      if (u["uFar"]) u["uFar"].value = camera.far;
    }
    // the frame's counters cover both passes
    const autoReset = r.info.autoReset;
    r.info.autoReset = false;
    if (autoReset) r.info.reset();
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.render(this.quad, this.cam);
    r.info.autoReset = autoReset;
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

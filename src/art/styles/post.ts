/**
 * One composite pass after the scene: the scene renders once into a multisampled target with a
 * depth texture, then a single full-screen shader does the look's outlines, contact shading,
 * blur and grade from colour + depth only (no normal pass, so no second scene render).
 * Cost: one extra draw call and the shader's texture taps.
 */
import * as THREE from "three";

/** Helpers every composite body can use. `lin(uv)` is view depth in metres. */
const PARS = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform float uNight;
uniform float uTime;
uniform float uTanFov;
varying vec2 vUv;
float lin(vec2 uv) {
  float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}
float pHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float pNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(pHash(i), pHash(i + vec2(1, 0)), u.x), mix(pHash(i + vec2(0, 1)), pHash(i + vec2(1, 1)), u.x), u.y);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 viewPos(vec2 uv) {
  float z = lin(uv);
  return vec3((uv * 2.0 - 1.0) * vec2(uTanFov * uRes.x / uRes.y, uTanFov) * z, -z);
}
// Outlines from depth alone: silhouettes where depth jumps (relative to the local slope), and
// creases where the surface normal turns by more than ~20 degrees. Small bends (terrain
// triangles, gentle ramps) stay unlined. Returns 0..1.
float edgeAt(vec2 uv0, float px, float strength) {
  // whole-pixel stencil on texel centres (the depth texture is point-sampled)
  vec2 uv = (floor(uv0 * uRes) + 0.5) / uRes;
  vec2 o = max(1.0, floor(px + 0.5)) / uRes;
  vec3 c = viewPos(uv);
  vec3 l = viewPos(uv - vec2(o.x, 0.0));
  vec3 r = viewPos(uv + vec2(o.x, 0.0));
  vec3 d = viewPos(uv - vec2(0.0, o.y));
  vec3 u = viewPos(uv + vec2(0.0, o.y));
  // silhouette: second difference of depth, large next to the depth itself
  float sil = max(abs(l.z + r.z - 2.0 * c.z), abs(u.z + d.z - 2.0 * c.z)) / -c.z;
  // crease: normals from the two one-sided stencils disagree
  vec3 n1 = normalize(cross(r - c, u - c));
  vec3 n2 = normalize(cross(c - l, c - d));
  float crease = 1.0 - dot(n1, n2);
  return max(smoothstep(0.04, 0.1, sil * strength), smoothstep(0.06, 0.16, crease * strength));
}
// Colour edges (paint lines, kerbs, window frames) from luma differences.
float colourEdge(vec2 uv, float px) {
  vec2 o = px / uRes;
  float c = luma(texture2D(tColor, uv).rgb);
  float g = abs(luma(texture2D(tColor, uv + vec2(o.x, 0.0)).rgb) - c) + abs(luma(texture2D(tColor, uv + vec2(0.0, o.y)).rgb) - c);
  return smoothstep(0.05, 0.18, g);
}
// Interleaved gradient noise: a fine, even per-pixel rotation for the sample patterns.
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
// Contact shading from depth alone: neighbours in front of this pixel (within a few metres)
// darken it. Radius in metres, projected. 12 taps.
float contactAO(vec2 uv, float radiusM, float rangeM) {
  float c = lin(uv);
  float rpx = clamp(radiusM / c * uRes.y * 0.9, 2.0, 70.0);
  float occ = 0.0;
  float a = ign(uv * uRes) * 6.2832;
  for (int i = 0; i < 12; i++) {
    float t = (float(i) + 0.5) / 12.0;
    float ang = a + float(i) * 2.39996;
    vec2 o = vec2(cos(ang), sin(ang)) * rpx * sqrt(t) / uRes;
    float s = lin(uv + o);
    float dz = c - s;
    occ += smoothstep(0.03, rangeM * 0.3, dz) * (1.0 - smoothstep(rangeM, rangeM * 2.0, dz));
  }
  return occ / 12.0;
}
vec3 blurAt(vec2 uv, float px) {
  vec3 acc = texture2D(tColor, uv).rgb;
  float a = ign(uv * uRes + 3.0) * 6.2832;
  for (int i = 0; i < 12; i++) {
    float t = (float(i) + 0.5) / 12.0;
    float ang = a + float(i) * 2.39996;
    acc += texture2D(tColor, uv + vec2(cos(ang), sin(ang)) * sqrt(t) * px / uRes).rgb;
  }
  return acc / 13.0;
}
`;

export class Composite {
  readonly target: THREE.WebGLRenderTarget;
  private readonly quad: THREE.Mesh;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly material: THREE.ShaderMaterial;

  constructor(body: string) {
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: depth, depthBuffer: true });
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: depth },
        uRes: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 0.1 },
        uFar: { value: 1000 },
        uNight: { value: 0 },
        uTime: { value: 0 },
        uTanFov: { value: 0.6 },
      },
      vertexShader: "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `${PARS}\nvoid main() {\n  vec2 uv = vUv;\n  vec3 col = texture2D(tColor, uv).rgb;\n  float depthM = lin(uv);\n${body}\n  gl_FragColor = vec4(col, 1.0);\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, night: number, time: number): void {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.target.width !== size.x || this.target.height !== size.y) this.target.setSize(size.x, size.y);
    const u = this.material.uniforms;
    (u["uRes"]?.value as THREE.Vector2).copy(size);
    if (u["uNear"]) u["uNear"].value = camera.near;
    if (u["uFar"]) u["uFar"].value = camera.far;
    if (u["uNight"]) u["uNight"].value = night;
    if (u["uTime"]) u["uTime"].value = time;
    if (u["uTanFov"]) u["uTanFov"].value = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.cam);
  }
}

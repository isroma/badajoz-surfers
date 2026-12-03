/**
 * Sky dome: a clean blue gradient from the zone colours (deep blue overhead to a pale horizon),
 * the sun with a soft glow and faint rays fanning out from it, and a ring of faceted low-poly
 * clouds (one merged mesh, flat colours per face: a sunlit top, cool undersides). At night: stars,
 * the moon with its halo, the orange glow of the city's lights on the horizon and the same clouds
 * a step lighter than the sky. Fog-free; the engine keeps it centred on the camera. The sun
 * direction comes from `skyState` (set by the city art from the current atmosphere).
 */
import * as THREE from "three";
import type { SkyDome } from "../contracts";
import { makeRng } from "./rng";

const RADIUS = 900;

/** Shared sky inputs (the city updates them every frame from the zone's atmosphere). */
export const skyState = {
  sun: new THREE.Vector3(0.45, 0.7, 0.35).normalize(),
  sunColor: new THREE.Color(1, 0.95, 0.86),
};

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const SKY_FRAG = /* glsl */ `
uniform vec3 top;
uniform vec3 bottom;
uniform vec3 sunDir;
uniform vec3 sunCol;
uniform float night;
uniform float time;
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  // the gradient: pale at the horizon, clean saturated blue from about 25 degrees up
  vec3 col = mix(bottom, top, smoothstep(0.0, 1.0, pow(h, 0.42)));
  vec3 s = normalize(sunDir);
  float sd = max(dot(d, s), 0.0);
  // a warm haze along the horizon, brighter towards the sun
  col = mix(col, bottom * 1.04 + sunCol * 0.1 * sd, (1.0 - smoothstep(0.0, 0.1, h)) * 0.55);
  float day = 1.0 - night;
  float sunUp = smoothstep(-0.05, 0.08, s.y);
  // glow and disc
  col += sunCol * (pow(sd, 5.0) * 0.16 + pow(sd, 48.0) * 0.45) * day * sunUp;
  col += sunCol * smoothstep(0.9993, 0.9997, sd) * 5.0 * day * sunUp;
  // soft rays: a slow fan of light round the sun, fading with the angle from it
  vec3 ax = normalize(cross(s, abs(s.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 ay = cross(s, ax);
  float a = atan(dot(d, ay), dot(d, ax));
  float fan = 0.5 + 0.5 * sin(a * 9.0 + time * 0.05) * sin(a * 5.0 - time * 0.03 + 1.3);
  col += sunCol * smoothstep(0.35, 0.95, fan) * pow(sd, 10.0) * 0.12 * day * sunUp * smoothstep(0.0, 0.05, h);
  if (night > 0.0) {
    vec3 cell = floor(d * 300.0);
    float st = step(0.9984, hash(cell)) * smoothstep(0.1, 0.4, h);
    col += vec3(0.9, 0.92, 1.0) * st * night * (0.4 + 0.6 * hash(cell + 7.0));
    vec3 md = normalize(vec3(0.55, 0.38, -0.74));
    float m = dot(d, md);
    col += vec3(1.0, 0.97, 0.88) * smoothstep(0.99925, 0.9995, m) * night * 1.6;
    col += vec3(0.35, 0.4, 0.6) * pow(max(m, 0.0), 120.0) * 0.5 * night;
    // light pollution over the city on the horizon
    col += vec3(0.55, 0.32, 0.16) * (1.0 - smoothstep(0.0, 0.18, h)) * 0.22 * night;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function skyUniforms(): Record<string, THREE.IUniform> {
  return {
    top: { value: new THREE.Color(0x2f7fd8) },
    bottom: { value: new THREE.Color(0xcfe8ff) },
    sunDir: { value: skyState.sun },
    sunCol: { value: skyState.sunColor },
    night: { value: 0 },
    time: { value: 0 },
  };
}

/**
 * A ring of low-poly clouds round the horizon: each a cluster of flattened icosahedra with a flat
 * base, coloured per face (lit top, light sides, cool underside), all in one mesh.
 */
function cloudGeometry(): THREE.BufferGeometry {
  const rng = makeRng(4711);
  const rnd = (): number => rng.next();
  const ico = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
  const src = ico.getAttribute("position");
  const pos: number[] = [];
  const col: number[] = [];
  const v = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  const topC = new THREE.Color(0xffffff);
  const sideC = new THREE.Color(0xe9f0fa);
  const underC = new THREE.Color(0xbfcde3);
  const tmp = new THREE.Color();
  const CLOUDS = 16;
  for (let k = 0; k < CLOUDS; k++) {
    const az = (k / CLOUDS) * Math.PI * 2 + rnd() * 0.3;
    const dist = 560 + rnd() * 120;
    const elev = 0.09 + rnd() * 0.22;
    const cx = Math.cos(az) * dist;
    const cz = Math.sin(az) * dist;
    const cy = Math.tan(elev) * dist;
    const size = 26 + rnd() * 30;
    const blobs = 4 + Math.floor(rnd() * 4);
    // along the tangent of the ring, so each cloud is seen broadside
    const tx = -Math.sin(az);
    const tz = Math.cos(az);
    for (let j = 0; j < blobs; j++) {
      const t = (j / (blobs - 1) - 0.5) * 2;
      const r = size * (0.55 + 0.45 * (1 - Math.abs(t))) * (0.8 + rnd() * 0.4);
      const ox = cx + tx * t * size * 1.4 + (rnd() - 0.5) * size * 0.4;
      const oz = cz + tz * t * size * 1.4 + (rnd() - 0.5) * size * 0.4;
      const oy = cy + r * 0.25 * rnd();
      const spin = rnd() * Math.PI;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(ox, oy, oz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin), new THREE.Vector3(r * 1.2, r * 0.62, r));
      for (let i = 0; i + 2 < src.count; i += 3) {
        const tri = [a, b, c];
        for (let q = 0; q < 3; q++) {
          v.fromBufferAttribute(src, i + q).applyMatrix4(m);
          // a flat base: nothing hangs below the cloud's floor
          v.y = Math.max(v.y, cy - r * 0.18);
          tri[q]!.copy(v);
        }
        n.subVectors(b, a).cross(c.clone().sub(a)).normalize();
        if (!Number.isFinite(n.x)) continue;
        // per-face tone from the face's normal: lit top, light sides, cool underside
        const up = n.y;
        if (up > 0.25) tmp.copy(sideC).lerp(topC, Math.min(1, (up - 0.25) / 0.6));
        else tmp.copy(underC).lerp(sideC, Math.max(0, (up + 0.6) / 0.85));
        for (const p of tri) {
          pos.push(p.x, p.y, p.z);
          col.push(tmp.r, tmp.g, tmp.b);
        }
      }
    }
  }
  ico.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export function createSkyDome(): SkyDome {
  const uniforms = skyUniforms();
  const mat = new THREE.ShaderMaterial({ uniforms, side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG });
  const domeGeo = new THREE.SphereGeometry(RADIUS, 48, 24);
  domeGeo.userData["perInstance"] = true;
  mat.userData["perInstance"] = true;
  const dome = new THREE.Mesh(domeGeo, mat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  const t0 = performance.now();
  dome.onBeforeRender = () => {
    uniforms["time"]!.value = (performance.now() - t0) / 1000;
  };
  const cloudMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false });
  cloudMat.userData["perInstance"] = true;
  const cloudGeo = cloudGeometry();
  cloudGeo.userData["perInstance"] = true;
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);
  clouds.name = "clouds";
  clouds.renderOrder = -9;
  clouds.frustumCulled = false;
  const group = new THREE.Group();
  group.name = "sky";
  group.add(dome, clouds);
  return {
    mesh: group,
    setColors(topC, bottomC) {
      (uniforms["top"]!.value as THREE.Color).copy(topC);
      (uniforms["bottom"]!.value as THREE.Color).copy(bottomC);
      const lumTop = topC.r * 0.3 + topC.g * 0.59 + topC.b * 0.11;
      const night = Math.min(1, Math.max(0, (0.06 - lumTop) / 0.045));
      uniforms["night"]!.value = night;
      // by night the clouds are a step lighter than the sky, lit by the moon and the city's glow
      cloudMat.color.setRGB(1, 1, 1).lerp(new THREE.Color(bottomC).multiplyScalar(1.5).add(new THREE.Color(0.03, 0.03, 0.05)), night);
    },
  };
}

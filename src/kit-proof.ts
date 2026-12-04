/**
 * Look proof (dev only, /kit.html?look=postal): one frame at the game's camera built from designed
 * low-poly models (Kenney's CC0 kits in public/kit) on modelled ground, lit and graded by the
 * game's own render pipeline. It answers one question: does the engine reach the concept's look
 * once the models are designed objects? Nothing here is wired into the game.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { configureRenderer } from "./art/city";
import { createRunner } from "./art/characters";
import { ToonPipeline } from "./art/toon/pipeline";

const canvas = document.getElementById("c") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight, false);
const scene = new THREE.Scene();
configureRenderer(renderer, scene);
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 1200);
camera.position.set(0, 2.8, 5.3);
camera.lookAt(0, 1.3, -7);
const pipeline = new ToonPipeline(renderer);

const rand = ((): (() => number) => {
  let a = 12345;
  return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
})();
const loader = new GLTFLoader();
const cache = new Map<string, Promise<THREE.Object3D>>();
/** A kit model, flat shaded, scaled so its `axis` extent is `size` m, standing on y = 0. */
async function kit(path: string, size: number, axis: "x" | "y" | "z" = "y"): Promise<THREE.Object3D> {
  let p = cache.get(path);
  if (!p) {
    p = loader.loadAsync(`./kit/${path}.glb`).then((g) => g.scene);
    cache.set(path, p);
  }
  const src = await p;
  const o = src.clone(true);
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const old = m.material as THREE.MeshStandardMaterial;
    m.material = new THREE.MeshLambertMaterial({ map: old.map ?? null, color: old.color, flatShading: true });
    m.castShadow = true;
    m.receiveShadow = true;
  });
  const box = new THREE.Box3().setFromObject(o);
  const ext = box.getSize(new THREE.Vector3());
  const k = size / (ext[axis] || 1);
  const holder = new THREE.Group();
  o.scale.setScalar(k);
  o.position.set(-((box.min.x + box.max.x) / 2) * k, -box.min.y * k, -((box.min.z + box.max.z) / 2) * k);
  holder.add(o);
  return holder;
}
const put = (o: THREE.Object3D, x: number, y: number, z: number, ry = 0): THREE.Object3D => {
  o.position.set(x, y, z);
  o.rotation.y = ry;
  scene.add(o);
  return o;
};
const lambert = (c: number): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
function box(w: number, h: number, d: number, c: number, x: number, y: number, z: number, ry = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(c));
  m.position.set(x, y + h / 2, z);
  m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  scene.add(m);
  return m;
}

async function build(): Promise<void> {
  // light: a warm sun, blue sky light from above, warm bounce from the ground
  const sun = new THREE.DirectionalLight(0xfff1d6, 3.1);
  sun.position.set(-60, 110, 40);
  sun.castShadow = true;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xbcd9ff, 0xd9c49a, 1.25));
  scene.background = new THREE.Color(0x5fa8ea);
  // sky: a paler band at the horizon and flat faceted clouds
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec3 vP; void main(){ float h = clamp(normalize(vP).y, 0.0, 1.0); vec3 c = mix(vec3(0.62, 0.82, 0.96), vec3(0.16, 0.42, 0.82), pow(h, 0.55)); gl_FragColor = vec4(c, 1.0); }",
    }),
  );
  scene.add(sky);
  for (let i = 0; i < 9; i++) {
    const g = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(10 + rand() * 9, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      m.position.set((k - 1.5) * 13, rand() * 3, rand() * 6);
      m.scale.y = 0.32;
      g.add(m);
    }
    g.position.set(-330 + i * 85 + rand() * 30, 120 + rand() * 60, -420 - rand() * 120);
    scene.add(g);
  }

  // ground: grass under everything, each lane a row of thick stone slabs with real joints
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(700, 900), lambert(0x86b84c));
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(344.3, -0.14, -300);
  grass.receiveShadow = true;
  scene.add(grass);
  const slabGeo = new THREE.BoxGeometry(1, 1, 1);
  const slabs = new THREE.InstancedMesh(slabGeo, new THREE.MeshLambertMaterial({ flatShading: true }), 4000);
  slabs.castShadow = true;
  slabs.receiveShadow = true;
  const M = new THREE.Matrix4();
  const C = new THREE.Color();
  const tones = [0xefe4d0, 0xe9dcc6, 0xf3ead9, 0xe4d6bf, 0xeadfce, 0xe6d3bd];
  let n = 0;
  const slab = (x: number, z: number, w: number, d: number, y = 0, h = 0.3): void => {
    M.compose(new THREE.Vector3(x, y - h / 2, z), new THREE.Quaternion(), new THREE.Vector3(w - 0.05, h, d - 0.05));
    slabs.setMatrixAt(n, M);
    slabs.setColorAt(n, C.setHex(tones[Math.floor(rand() * tones.length)]!));
    n++;
  };
  for (const lx of [-3.1, 0, 3.1]) {
    for (let z = 9; z > -260; ) {
      const d = 1.1 + rand() * 0.9;
      if (rand() < 0.45) {
        const w = 1.0 + rand() * 0.6;
        slab(lx - 1.3 + w / 2, z - d / 2, w, d);
        slab(lx + 1.3 - (2.6 - w) / 2, z - d / 2, 2.6 - w, d);
      } else slab(lx, z - d / 2, 2.6, d);
      z -= d;
    }
  }
  // a promenade on the right, a step lower
  for (let z = 9; z > -260; z -= 2.2) for (let x = 6.2; x < 12; x += 2.9) slab(x + 1.45, z - 1.1, 2.9, 2.2, -0.02, 0.3);
  slabs.count = n;
  scene.add(slabs);

  // left: kerb stones, the embankment and the river
  for (let z = 8; z > -260; z -= 2.6) box(0.55, 0.5, 2.1, 0xd9c193, -5.3, -0.14, z);
  box(1.0, 3.2, 300, 0xcfb588, -6.2, -3.34, -130);
  box(0.9, 0.3, 300, 0xe3cfa6, -6.2, -0.14, -130);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(70, 600), new THREE.MeshLambertMaterial({ color: 0x3f9fe2 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(-41.5, -2.6, -200);
  water.receiveShadow = true;
  scene.add(water);
  for (let i = 0; i < 26; i++) {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(5 + rand() * 9, 0.5 + rand() * 0.5), new THREE.MeshBasicMaterial({ color: 0x7cc3f2 }));
    r.rotation.x = -Math.PI / 2;
    r.position.set(-12 - rand() * 55, -2.58, 5 - rand() * 300);
    scene.add(r);
  }
  // far bank: a green slope and the wall with its towers
  const bank = new THREE.Mesh(new THREE.BoxGeometry(160, 8, 600), lambert(0x7fb24a));
  bank.position.set(-158, -3.2, -200);
  bank.receiveShadow = true;
  scene.add(bank);
  box(26, 8, 600, 0xd3b983, -89, -3, -200);
  box(14, 4, 600, 0x7fb24a, -69, -3.2, -200);
  const seg = 9;
  for (let z = -10; z > -330; z -= seg) {
    const w = await kit("castle-kit/wall", seg, "x");
    put(w, -76, 5, z, -Math.PI / 2);
    w.scale.y *= 1.0;
  }
  for (let z = -28; z > -330; z -= 54) {
    let y = 5;
    for (const part of ["tower-square-base", "tower-square-mid", "tower-square-mid-windows", "tower-square-top"]) {
      const t = await kit(`castle-kit/${part}`, 12, "x");
      put(t, -76, y, z);
      y += new THREE.Box3().setFromObject(t).getSize(new THREE.Vector3()).y;
    }
  }
  for (let z = 0; z > -330; z -= 17) put(await kit("nature-kit/tree_palmDetailedTall", 9 + rand() * 4), -66 + rand() * 5, -2.6, z + rand() * 6, rand() * 6);

  // right: palms along the lanes, then buildings
  for (let z = 2; z > -260; z -= 11) put(await kit(rand() < 0.6 ? "nature-kit/tree_palmDetailedTall" : "nature-kit/tree_palmTall", 7 + rand() * 2.5), 5.5, -0.14, z - rand() * 2, rand() * 6);
  const blds = ["building-a", "building-c", "building-e", "building-g", "building-i", "building-k", "building-m", "building-b", "building-f", "building-h", "building-skyscraper-b", "building-l"];
  let bz = 6;
  for (let i = 0; i < 22; i++) {
    const name = blds[i % blds.length]!;
    const b = await kit(`city-kit-commercial/${name}`, 14 + rand() * 3, "z");
    const s = new THREE.Box3().setFromObject(b).getSize(new THREE.Vector3());
    put(b, 13.5 + s.x / 2, -0.1, bz - s.z / 2, -Math.PI / 2);
    bz -= s.z + 0.6;
  }

  // on the lanes: vehicles, chunky cones and barriers, things to collect
  put(await kit("car-kit/van", 5.2, "z"), 0, 0, -21);
  put(await kit("car-kit/taxi", 4.6, "z"), 3.1, 0, -38);
  put(await kit("car-kit/delivery", 5.6, "z"), 0, 0, -58);
  put(await kit("car-kit/sedan", 4.6, "z"), -3.1, 0, -74);
  put(await kit("car-kit/truck", 6.4, "z"), 3.1, 0, -96);
  for (const [x, z] of [[-3.9, -9], [-3.1, -9.4], [-2.3, -9], [2.4, -17], [3.8, -17], [-0.8, -33], [0.8, -33]] as const) put(await kit("car-kit/cone", 1.05), x, 0, z);
  for (const [x, z] of [[3.1, -11.5], [-3.1, -27]] as const) {
    for (let k = 0; k < 5; k++) box(0.5, 1.05, 0.5, k % 2 ? 0xf4c33a : 0xef7d2c, x - 1 + k * 0.5, 0, z);
    box(2.7, 0.16, 0.62, 0xd9d2c4, x, 1.05, z);
  }
  for (let k = 0; k < 7; k++) {
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14), new THREE.MeshLambertMaterial({ color: 0xffc928, emissive: 0x8a5a00, flatShading: true }));
    coin.rotation.set(Math.PI / 2, 0, 0.5);
    coin.position.set(-3.1, 1.0, -13 - k * 2.2);
    coin.castShadow = true;
    scene.add(coin);
  }

  const runner = createRunner();
  runner.update(0.21, "run", 11);
  scene.add(runner.root);
  runner.root.traverse((m) => {
    if (m instanceof THREE.Mesh) m.castShadow = true;
  });
}

void build().then(() => {
  let frames = 0;
  const tick = (): void => {
    pipeline.render(scene, camera);
    if (++frames === 8) (window as unknown as { __shotReady: boolean }).__shotReady = true;
    requestAnimationFrame(tick);
  };
  tick();
});

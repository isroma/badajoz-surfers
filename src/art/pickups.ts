/**
 * Pickups: the golden "bellota" (acorn) coin, the power-ups inside glowing halos (the "ciguena"
 * one is the skinned stork from ./characters/stork in miniature, flapping), and the letter tiles of
 * BADAJOZ. Geometry and materials are shared; each pickup is 1-4 draw calls.
 */
import * as THREE from "three";
import type { PickupKind, PickupMesh } from "../contracts";
import { Builder, T, xf } from "./geom";
import { glowTexture, letterMat, sparkleTexture } from "./text";
import { storkIcon } from "./characters/stork";
import { withRim } from "./toon/shading";

/** The bellota: toon gold with a warm glow of its own and the rim, so it reads by day and by night. */
const GOLD = withRim(new THREE.MeshLambertMaterial({
  vertexColors: true,
  emissive: 0xb07400,
  emissiveIntensity: 0.85,
  flatShading: true,
}));

const ITEM = withRim(new THREE.MeshLambertMaterial({
  vertexColors: true,
  emissive: 0x222222,
  side: THREE.DoubleSide,
  flatShading: true,
}));

const HALO_COLOURS: Record<Exclude<PickupKind, "bellota">, number> = {
  iman: 0xff4d4d,
  zapatillas: 0x3ee0ff,
  jamon: 0xffb347,
  patinete: 0x7dff6a,
  ciguena: 0xbfe6ff,
  letra: 0xffe14d,
};

const geoCache = new Map<string, THREE.BufferGeometry>();

function cachedGeo(key: string, build: (b: Builder) => void): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    const b = new Builder();
    build(b);
    const mesh = b.build(true).children[0];
    if (!(mesh instanceof THREE.Mesh)) throw new Error("empty pickup geometry");
    g = mesh.geometry as THREE.BufferGeometry;
    geoCache.set(key, g);
  }
  return g;
}

function acorn(b: Builder): void {
  // nut
  b.add(T.sphere(12, 9), xf(0, -0.06, 0, 0.17, 0.21, 0.17), 0xffd23a, GOLD);
  b.add(T.cone(10), xf(0, -0.3, 0, 0.05, 0.08, 0.05, Math.PI, 0, 0), 0xe8a312, GOLD);
  // cupule (scaly cap) and stem
  b.add(T.dome(12, 4), xf(0, 0.05, 0, 0.2, 0.15, 0.2), 0xd08a2a, GOLD);
  b.add(T.torus(Math.PI * 2, 0.25, 5, 14), xf(0, 0.05, 0, 0.19, 0.19, 0.19, Math.PI / 2, 0, 0), 0xb87420, GOLD);
  b.cyl(0, 0.18, 0, 0.025, 0.1, 0x7a4a10, 6, GOLD);
}

function magnet(b: Builder): void {
  b.add(T.torus(Math.PI, 0.38, 8, 14), xf(0, 0.02, 0, 0.22, 0.22, 0.22), 0xe0262b, ITEM);
  for (const sx of [-1, 1]) {
    b.add(T.cyl(10), xf(sx * 0.22, -0.08, 0, 0.085, 0.2, 0.085), 0xe0262b, ITEM);
    b.add(T.cyl(10), xf(sx * 0.22, -0.24, 0, 0.087, 0.13, 0.087), 0xdfe4ea, ITEM);
  }
}

function trainer(b: Builder): void {
  // sole, upper, toe cap, laces, heel tab; toe towards -X so it reads in profile
  b.box(0, -0.13, 0, 0.5, 0.06, 0.2, 0xffffff, ITEM);
  b.box(0, -0.165, 0, 0.5, 0.02, 0.2, 0x18c29c, ITEM);
  b.add(T.capsule(1.2, 4, 10), xf(0.03, -0.03, 0, 0.1, 0.18, 0.095, 0, 0, Math.PI / 2), 0xff6a13, ITEM);
  b.box(0.12, 0.06, 0, 0.16, 0.2, 0.17, 0xff6a13, ITEM);
  b.box(-0.17, -0.07, 0, 0.14, 0.08, 0.18, 0xffffff, ITEM);
  for (let i = 0; i < 3; i++) b.box(-0.02 + i * 0.05, 0.035 + i * 0.012, 0, 0.02, 0.02, 0.14, 0xffffff, ITEM);
  b.box(0.2, 0.17, 0, 0.04, 0.08, 0.06, 0x1e88e5, ITEM);
  // wings
  for (const sz of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const z = sz * 0.1;
      b.tri([0.12, 0.05, z], [0.18 + k * 0.08, 0.36 - k * 0.07, z + sz * (0.12 + k * 0.03)], [0.28 + k * 0.06, 0.12 - k * 0.02, z + sz * 0.06], 0xffffff, ITEM);
    }
  }
}

function ham(b: Builder): void {
  // Iberian ham leg: plump rounded body tapering to the shank and the black hoof
  const pts: THREE.Vector2[] = [];
  const prof: [number, number][] = [[0, -0.3], [0.12, -0.28], [0.19, -0.2], [0.21, -0.08], [0.18, 0.04], [0.12, 0.12], [0.06, 0.2], [0.045, 0.3], [0.045, 0.34]];
  for (const [r, y] of prof) pts.push(new THREE.Vector2(r, y));
  const lathe = new THREE.LatheGeometry(pts, 10);
  b.add(lathe, xf(0, 0, 0, 1, 1, 0.75, 0, 0, -0.5), 0x8a3320, ITEM);
  // cut face showing the marbled meat
  b.add(T.cyl(10), xf(0.04, -0.06, 0.1, 0.13, 0.02, 0.1, Math.PI / 2, 0, -0.5), 0xd8574a, ITEM);
  b.add(T.cyl(10), xf(0.04, -0.06, 0.111, 0.08, 0.01, 0.06, Math.PI / 2, 0, -0.5), 0xf3c8b8, ITEM);
  // hoof and string
  b.add(T.cone(6), xf(0.2, 0.39, 0, 0.05, 0.1, 0.04, 0, 0, -0.5 + Math.PI), 0x1a1a1a, ITEM);
  b.add(T.torus(Math.PI * 2, 0.2, 4, 10), xf(0.15, 0.3, 0, 0.05, 0.05, 0.05, 0, 0, -0.5), 0xf4e3c0, ITEM);
}

/** A small BiBa bike (Badajoz's public bike: black and red, a basket at the front); front towards -Z. */
function bike(b: Builder): void {
  const RED = 0xd8262e;
  const BLACK = 0x1c1d21;
  for (const z of [-0.26, 0.26]) {
    b.add(T.torus(Math.PI * 2, 0.15, 6, 16), xf(0, -0.16, z, 0.15, 0.15, 0.15, 0, Math.PI / 2, 0), 0x111111, ITEM);
    b.add(T.cyl(8), xf(0, -0.16, z, 0.03, 0.05, 0.03, 0, 0, Math.PI / 2), 0x9aa0a8, ITEM);
  }
  // step-through frame: red down tube and seat tube, black stays
  b.beam([0, 0.12, -0.2], [0, -0.14, -0.04], 0.045, RED, ITEM, 6);
  b.beam([0, -0.14, -0.04], [0, 0.14, 0.08], 0.04, RED, ITEM, 6);
  b.beam([0, -0.14, -0.04], [0, -0.16, 0.26], 0.02, BLACK, ITEM, 6);
  b.beam([0, -0.16, 0.26], [0, 0.1, 0.06], 0.02, BLACK, ITEM, 6);
  b.beam([0, -0.16, -0.26], [0, 0.2, -0.2], 0.022, BLACK, ITEM, 6);
  // saddle, handlebar, basket
  b.box(0, 0.16, 0.08, 0.08, 0.03, 0.14, BLACK, ITEM);
  b.beam([-0.12, 0.22, -0.19], [0.12, 0.22, -0.19], 0.02, BLACK, ITEM, 6);
  b.box(0, 0.16, -0.31, 0.16, 0.1, 0.12, BLACK, ITEM);
}

const ITEM_BUILD: Record<"iman" | "zapatillas" | "jamon" | "patinete", (b: Builder) => void> = {
  iman: magnet,
  zapatillas: trainer,
  jamon: ham,
  patinete: bike,
};

const haloMats = new Map<string, { ring: THREE.MeshBasicMaterial; sprite: THREE.SpriteMaterial }>();

function halo(kind: Exclude<PickupKind, "bellota">): { ring: THREE.Mesh; sprite: THREE.Sprite } {
  let m = haloMats.get(kind);
  if (!m) {
    const color = HALO_COLOURS[kind];
    m = {
      ring: new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      sprite: new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
    haloMats.set(kind, m);
  }
  const ring = new THREE.Mesh(T.torus(Math.PI * 2, 0.06, 6, 32), m.ring);
  ring.scale.setScalar(0.46);
  const sprite = new THREE.Sprite(m.sprite);
  sprite.scale.setScalar(1.35);
  return { ring, sprite };
}

let BELLOTA_SPARK: THREE.SpriteMaterial | null = null;

const _sp = new THREE.Vector3();
/**
 * Keep a billboard from blowing up when it passes close to the camera: full size beyond 12 m,
 * shrinking linearly closer in (it stays a small sparkle instead of covering the HUD).
 */
function clampNearCamera(sprite: THREE.Sprite, minK = 0.15): void {
  sprite.onBeforeRender = (_r, _s, camera) => {
    const base = (sprite.userData["base"] as number | undefined) ?? 1;
    sprite.getWorldPosition(_sp);
    const d = _sp.distanceTo(camera.position);
    const k = Math.min(1, Math.max(minK, (d - 2) / 10));
    sprite.scale.setScalar(base * k);
    sprite.updateMatrixWorld();
    sprite.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, sprite.matrixWorld);
  };
}

const LETTER_EDGE = new THREE.MeshLambertMaterial({ color: 0xffb703, emissive: 0x7a4a00 });

export function createPickup(kind: PickupKind, letter?: string): PickupMesh {
  const root = new THREE.Group();
  root.name = `pickup:${kind}`;
  const spinner = new THREE.Group();
  root.add(spinner);
  let ring: THREE.Mesh | null = null;
  let sprite: THREE.Sprite | null = null;
  let stork: ReturnType<typeof storkIcon> | null = null;

  if (kind === "bellota") {
    const mesh = new THREE.Mesh(cachedGeo("bellota", acorn), GOLD);
    mesh.castShadow = true;
    mesh.rotation.z = 0.25;
    spinner.add(mesh);
    // one shared sparkle billboard behind the acorn: 2 draw calls per coin
    if (!BELLOTA_SPARK) {
      BELLOTA_SPARK = new THREE.SpriteMaterial({ map: sparkleTexture(), transparent: true, depthWrite: false, opacity: 0.85 });
    }
    sprite = new THREE.Sprite(BELLOTA_SPARK);
    sprite.scale.setScalar(0.95);
    sprite.userData["base"] = 0.95;
    clampNearCamera(sprite);
    sprite.renderOrder = 1;
    root.add(sprite);
  } else {
    if (kind === "letra") {
      const ch = (letter ?? "B").slice(0, 1).toUpperCase();
      const edge = new THREE.Mesh(T.box, LETTER_EDGE);
      edge.scale.set(0.62, 0.62, 0.14);
      const faces = new THREE.Mesh(cachedGeo("letter-faces", (b) => {
        b.quad(xf(0, 0, 0.071, 0.6, 0.6, 1), 0xffffff, ITEM);
        b.quad(xf(0, 0, -0.071, 0.6, 0.6, 1, 0, Math.PI, 0), 0xffffff, ITEM);
      }), letterMat(ch));
      spinner.add(edge, faces);
    } else if (kind === "ciguena") {
      // the real (skinned) stork in miniature, flapping inside its halo
      stork = storkIcon();
      stork.mesh.scale.setScalar(0.47);
      stork.mesh.position.set(0, -0.02, 0.06);
      spinner.add(stork.mesh);
    } else {
      const mesh = new THREE.Mesh(cachedGeo(kind, ITEM_BUILD[kind]), ITEM);
      mesh.castShadow = true;
      spinner.add(mesh);
    }
    const h = halo(kind);
    ring = h.ring;
    sprite = h.sprite;
    sprite.userData["base"] = 1.35;
    clampNearCamera(sprite, 0.55);
    root.add(sprite, ring);
  }

  const phase = Math.random() * Math.PI * 2;
  return {
    root,
    update(dt, t) {
      spinner.rotation.y += dt * (kind === "letra" ? 1.6 : kind === "ciguena" ? 1.4 : 2.6);
      if (stork) stork.update(t);
      spinner.position.y = Math.sin(t * 3 + phase) * 0.07;
      if (ring) {
        ring.rotation.y += dt * 1.3;
        ring.rotation.x = Math.PI / 2 + Math.sin(t * 1.7 + phase) * 0.35;
        ring.position.y = spinner.position.y * 0.5;
      }
      if (sprite && kind === "bellota") {
        sprite.userData["base"] = 0.85 + 0.15 * Math.sin(t * 6 + phase);
        sprite.position.y = spinner.position.y;
        sprite.material.rotation = t * 0.8;
      } else if (sprite) sprite.material.opacity = 0.6 + 0.2 * Math.sin(t * 5 + phase);
    },
  };
}

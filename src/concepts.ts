/**
 * Art-direction drafts (dev page, `concepts.html?style=<id>`): the same moment of play (the runner
 * in the middle lane, an oncoming car, a barrier, a line of bellotas, a street of buildings) built
 * from scratch in different shape languages. Nothing here is used by the game: it is a sketchbook
 * for choosing a direction.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

type Vec3 = [number, number, number];

interface Kit {
  id: string;
  name: string;
  blurb: string;
  sky: [number, number];
  fog: [number, number, number];
  sun: { colour: number; intensity: number; dir: Vec3 };
  ambient: { sky: number; ground: number; intensity: number };
  softShadows: boolean;
  exposure: number;
  mat(colour: number, opts?: { glow?: boolean; glass?: boolean }): THREE.Material;
  ground(scene: THREE.Object3D): void;
  /** A building `w` wide along the street, `d` deep, `h` tall, its street front at local z = 0 facing +z. */
  building(w: number, d: number, h: number, seed: number): THREE.Object3D;
  tree(seed: number): THREE.Object3D;
  lamp(): THREE.Object3D;
  car(colour: number): THREE.Object3D;
  barrier(): THREE.Object3D;
  pickup(): THREE.Object3D;
  runner(): THREE.Object3D;
  extras?(scene: THREE.Object3D): void;
}

const rnd = (seed: number): (() => number) => {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
};
const pick = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)] as T;

const LANE = 3;
const ROAD_HALF = 4.7;
const WALK = 3.6;

/** Material cache per kit. */
function cache(make: (colour: number, opts?: { glow?: boolean; glass?: boolean }) => THREE.Material): Kit["mat"] {
  const map = new Map<string, THREE.Material>();
  return (colour, opts) => {
    const key = `${colour}:${opts?.glow ? 1 : 0}:${opts?.glass ? 1 : 0}`;
    let m = map.get(key);
    if (!m) map.set(key, (m = make(colour, opts)));
    return m;
  };
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...p);
  m.rotation.set(...r);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const rbox = (w: number, h: number, d: number, r: number): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
const grp = (...kids: THREE.Object3D[]): THREE.Group => {
  const g = new THREE.Group();
  g.add(...kids);
  return g;
};

/** A running figure from six limb parts and a head, posed mid-stride. `part(len, thick, colour)` is drawn with its top at the origin, hanging down -y. */
function figure(
  part: (len: number, thick: number, colour: number) => THREE.Object3D,
  head: () => THREE.Object3D,
  torso: () => THREE.Object3D,
  c: { skin: number; top: number; shorts: number; shoe: number },
  s = 1,
): THREE.Group {
  const g = new THREE.Group();
  const limb = (x: number, y: number, a: number, len: number, thick: number, colour: number, knee: number, len2: number, colour2: number, end?: number): void => {
    const up = new THREE.Group();
    up.position.set(x, y, 0);
    up.rotation.x = a;
    up.add(part(len, thick, colour));
    const lo = new THREE.Group();
    lo.position.y = -len;
    lo.rotation.x = knee;
    lo.add(part(len2, thick * 0.9, colour2));
    if (end !== undefined) {
      const foot = part(0.26, thick * 1.1, end);
      foot.position.y = -len2;
      foot.rotation.x = -Math.PI / 2 - knee * 0.2;
      lo.add(foot);
    }
    up.add(lo);
    g.add(up);
  };
  // legs: left forward, right back (running away from the camera, towards -z)
  limb(-0.14, 0.92, 0.75, 0.44, 0.16, c.shorts, -1.0, 0.44, c.skin, c.shoe);
  limb(0.14, 0.92, -0.55, 0.44, 0.16, c.shorts, -1.35, 0.44, c.skin, c.shoe);
  const t = torso();
  t.position.y = 0.9;
  t.rotation.x = -0.16;
  g.add(t);
  // arms: opposite to the legs
  limb(-0.27, 1.42, -0.9, 0.3, 0.12, c.top, 1.3, 0.28, c.skin);
  limb(0.27, 1.42, 0.8, 0.3, 0.12, c.top, 1.2, 0.28, c.skin);
  const h = head();
  h.position.set(0, 1.56, -0.06);
  g.add(h);
  g.scale.setScalar(s);
  return g;
}

function gradientSky(top: number, bottom: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(900, 24, 12);
  const t = new THREE.Color(top);
  const b = new THREE.Color(bottom);
  const cols: number[] = [];
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const k = Math.min(1, Math.max(0, pos.getY(i) / 500));
    const c = b.clone().lerp(t, Math.pow(k, 0.6));
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }));
}

function plainGround(mat: Kit["mat"], c: { road: number; walk: number; kerb: number; land: number; line: number }, dash: (z: number, x: number) => THREE.Object3D): (scene: THREE.Object3D) => void {
  return (scene) => {
    const flat = (w: number, d: number, colour: number, x: number, y: number): void => {
      const m = mesh(box(w, 0.2, d), mat(colour), [x, y - 0.1, -70]);
      m.castShadow = false;
      scene.add(m);
    };
    flat(400, 260, c.land, 0, -0.02);
    flat(ROAD_HALF * 2, 260, c.road, 0, 0);
    for (const sx of [-1, 1]) {
      flat(WALK, 260, c.walk, sx * (ROAD_HALF + WALK / 2), 0.16);
      flat(0.3, 260, c.kerb, sx * (ROAD_HALF + 0.05), 0.17);
    }
    for (let z = 8; z > -180; z -= 6) for (const x of [-LANE / 2, LANE / 2]) scene.add(dash(z, x));
  };
}

// --- A. Juguete: a toy town. Rounded, chunky, glossy plastic. ------------------------------------

function juguete(): Kit {
  const mat = cache((colour, o) => new THREE.MeshStandardMaterial({ color: colour, roughness: o?.glass ? 0.15 : 0.42, metalness: 0, emissive: o?.glow ? colour : 0, emissiveIntensity: o?.glow ? 0.5 : 0 }));
  const WALLS = [0xff8f6b, 0xffd166, 0x7fd1c7, 0xf7a8c4, 0x9ec5ff, 0xfff1d6, 0xc3e88d];
  return {
    id: "juguete", name: "A · Juguete", blurb: "Ciudad de juguete: redondeada, gordita, plástico brillante",
    sky: [0x62b8ff, 0xd9f1ff], fog: [0xd9f1ff, 90, 260],
    sun: { colour: 0xfff4e0, intensity: 2.6, dir: [0.55, 1, 0.35] }, ambient: { sky: 0xffffff, ground: 0xffe0c2, intensity: 1.5 },
    softShadows: true, exposure: 1.02, mat,
    ground: plainGround(mat, { road: 0x55607a, walk: 0xf4e3c8, kerb: 0xffffff, land: 0x9bdc7a, line: 0xffffff }, (z, x) => mesh(rbox(0.22, 0.06, 2.2, 0.03), mat(0xffffff), [x, 0.02, z])),
    building(w, d, h, seed) {
      const r = rnd(seed);
      const g = new THREE.Group();
      const col = pick(r, WALLS);
      g.add(mesh(rbox(w - 0.3, h, d, 0.7), mat(col), [0, h / 2, -d / 2]));
      g.add(mesh(rbox(w - 0.1, 0.5, d + 0.2, 0.25), mat(0xffffff), [0, h + 0.1, -d / 2]));
      const floors = Math.max(2, Math.round(h / 3.4));
      const cols = Math.max(2, Math.round(w / 3.2));
      for (let f = 1; f < floors; f++) for (let i = 0; i < cols; i++) {
        const x = (i - (cols - 1) / 2) * ((w - 1.6) / Math.max(1, cols - 1 || 1));
        g.add(mesh(rbox(1.3, 1.6, 0.3, 0.3), mat(0xffffff), [x, f * 3.4 + 1.2, 0.02]));
        g.add(mesh(rbox(1.0, 1.3, 0.3, 0.25), mat(0x3d6fb5, { glass: true }), [x, f * 3.4 + 1.2, 0.08]));
      }
      // shop front and a fat awning
      g.add(mesh(rbox(w - 1.6, 2.2, 0.3, 0.3), mat(0x2f4a7a, { glass: true }), [0, 1.35, 0.06]));
      g.add(mesh(rbox(w - 1.0, 0.34, 1.7, 0.16), mat(pick(r, [0xff5d73, 0x2ec4b6, 0xffb703])), [0, 2.85, 0.75], [0.32, 0, 0]));
      return g;
    },
    tree(seed) {
      const r = rnd(seed);
      const s = 0.9 + r() * 0.4;
      return grp(
        mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.2, 12), mat(0xa9744f), [0, 1.1, 0]),
        mesh(new THREE.SphereGeometry(1.5 * s, 24, 16), mat(0x58c46a), [0, 3.2, 0]),
        mesh(new THREE.SphereGeometry(1.0 * s, 20, 14), mat(0x6fd67f), [0.7, 4.0, 0.3]),
      );
    },
    lamp: () => grp(mesh(new THREE.CylinderGeometry(0.09, 0.12, 4.6, 12), mat(0x4a5568), [0, 2.3, 0]), mesh(new THREE.SphereGeometry(0.36, 16, 12), mat(0xfff3b0, { glow: true }), [0, 4.8, 0])),
    car(colour) {
      const g = grp(
        mesh(rbox(1.9, 0.8, 4.0, 0.38), mat(colour), [0, 0.72, 0]),
        mesh(rbox(1.7, 0.75, 2.1, 0.36), mat(0xcfe8ff, { glass: true }), [0, 1.36, -0.2]),
        mesh(rbox(1.55, 0.2, 1.9, 0.1), mat(colour), [0, 1.74, -0.2]),
      );
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        g.add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.36, 20), mat(0x2b2f3a), [sx * 0.92, 0.42, sz * 1.25], [0, 0, Math.PI / 2]));
        g.add(mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.38, 14), mat(0xffffff), [sx * 0.92, 0.42, sz * 1.25], [0, 0, Math.PI / 2]));
      }
      for (const sx of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(0.2, 12, 10), mat(0xfff3b0, { glow: true }), [sx * 0.6, 0.78, 2.0]));
      return g;
    },
    barrier: () => {
      const g = new THREE.Group();
      for (let i = 0; i < 5; i++) g.add(mesh(rbox(0.56, 0.5, 0.3, 0.12), mat(i % 2 ? 0xffffff : 0xff4d5e), [(i - 2) * 0.56, 0.95, 0]));
      for (const sx of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.1, 0.16, 1.0, 12), mat(0x4a5568), [sx * 1.2, 0.5, 0]));
      return g;
    },
    pickup: () => grp(mesh(new THREE.SphereGeometry(0.3, 20, 14), mat(0xffb703, { glow: true }), [0, 0, 0]), mesh(new THREE.SphereGeometry(0.31, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), mat(0x9a5b2b), [0, 0.05, 0]), mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.16, 8), mat(0x6b3d1a), [0, 0.38, 0])),
    runner() {
      const part = (len: number, thick: number, colour: number): THREE.Object3D => mesh(new THREE.CapsuleGeometry(thick * 0.62, Math.max(0.01, len - thick), 6, 12), mat(colour), [0, -len / 2, 0]);
      return figure(
        part,
        () => grp(mesh(new THREE.SphereGeometry(0.34, 24, 18), mat(0xf2b38c)), mesh(new THREE.SphereGeometry(0.36, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.1), mat(0x2f6fdb), [0, 0.03, 0]), mesh(rbox(0.5, 0.06, 0.3, 0.03), mat(0x2f6fdb), [0, 0.06, -0.3])),
        () => mesh(new THREE.CapsuleGeometry(0.27, 0.34, 8, 16), mat(0xff6a1f), [0, 0.3, 0]),
        { skin: 0xf2b38c, top: 0xff6a1f, shorts: 0x1f3a5f, shoe: 0xffffff },
        1.05,
      );
    },
  };
}

// --- B. Papel: folded card and cut paper. Flat faces, white fold lines, hard shadows. -------------

function papel(): Kit {
  const mat = cache((colour, o) => new THREE.MeshLambertMaterial({ color: colour, flatShading: true, emissive: o?.glow ? colour : 0, emissiveIntensity: o?.glow ? 0.25 : 0 }));
  const edge = new THREE.LineBasicMaterial({ color: 0xfffaf0 });
  const folded = (geo: THREE.BufferGeometry, colour: number, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]): THREE.Object3D => {
    const m = mesh(geo, mat(colour), p, r);
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edge));
    return m;
  };
  const CARD = [0xe07a5f, 0xf2cc8f, 0x81b29a, 0x3d5a80, 0xf4f1de, 0xd4a373, 0xb56576];
  /** A prism with a gabled (folded) roof. */
  const gable = (w: number, d: number, rise: number): THREE.BufferGeometry => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(0, rise);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d);
    return g;
  };
  return {
    id: "papel", name: "B · Papel", blurb: "Recortable: cartulina doblada, pliegues blancos, sombras duras",
    sky: [0xbfd9e6, 0xf6efe0], fog: [0xf6efe0, 110, 300],
    sun: { colour: 0xfff1dc, intensity: 3.0, dir: [0.7, 0.85, 0.25] }, ambient: { sky: 0xffffff, ground: 0xe9dcc3, intensity: 1.15 },
    softShadows: false, exposure: 1, mat,
    ground: plainGround(mat, { road: 0x4a4e57, walk: 0xe9dcc3, kerb: 0xfffaf0, land: 0xcbd9a6, line: 0xfffaf0 }, (z, x) => mesh(box(0.2, 0.03, 2.4), mat(0xfffaf0), [x, 0.015, z])),
    building(w, d, h, seed) {
      const r = rnd(seed);
      const g = new THREE.Group();
      const col = pick(r, CARD);
      g.add(folded(box(w, h, d), col, [0, h / 2, -d / 2]));
      const roof = folded(gable(w + 0.4, d + 0.4, 1.6 + r() * 1.4), pick(r, [0xb5503c, 0x8d5a4a, 0x6d6875]), [0, h, 0.2]);
      g.add(roof);
      const floors = Math.max(2, Math.round(h / 3.3));
      const cols = Math.max(2, Math.round(w / 2.8));
      for (let f = 0; f < floors; f++) for (let i = 0; i < cols; i++) {
        const x = (i - (cols - 1) / 2) * ((w - 1.6) / Math.max(1, cols - 1));
        const door = f === 0 && i === Math.floor(cols / 2);
        // cut-out windows: a dark card behind a white frame, a flap folded open beside it
        g.add(mesh(box(door ? 1.2 : 1.0, door ? 2.3 : 1.5, 0.05), mat(0xfffaf0), [x, f * 3.3 + (door ? 1.15 : 1.75), 0.03]));
        g.add(mesh(box(door ? 1.0 : 0.8, door ? 2.1 : 1.3, 0.05), mat(door ? 0x5c4033 : 0x2f3e55), [x, f * 3.3 + (door ? 1.05 : 1.75), 0.05]));
        if (!door && r() > 0.45) g.add(folded(box(0.42, 1.3, 0.03), pick(r, [0x588157, 0x3d5a80, 0xbc4749]), [x + 0.62, f * 3.3 + 1.75, 0.22], [0, -0.9, 0]));
      }
      return g;
    },
    tree(seed) {
      const r = rnd(seed);
      const g = grp(folded(new THREE.CylinderGeometry(0.14, 0.2, 1.6, 5), 0x8d6e53, [0, 0.8, 0]));
      const col = pick(r, [0x588157, 0x6a994e, 0x81b29a]);
      for (let i = 0; i < 3; i++) g.add(folded(new THREE.ConeGeometry(1.5 - i * 0.35, 1.7, 6), col, [0, 2.2 + i * 1.05, 0], [0, i * 0.5, 0]));
      return g;
    },
    lamp: () => grp(folded(box(0.14, 4.4, 0.14), 0x3d405b, [0, 2.2, 0]), folded(new THREE.ConeGeometry(0.42, 0.5, 4), 0xf2cc8f, [0, 4.6, 0], [0, Math.PI / 4, 0])),
    car(colour) {
      // a box net folded into a wedge car
      const body = new THREE.Shape();
      body.moveTo(-2.0, 0.3);
      body.lineTo(2.0, 0.3);
      body.lineTo(2.0, 0.85);
      body.lineTo(1.1, 1.0);
      body.lineTo(0.55, 1.55);
      body.lineTo(-1.0, 1.55);
      body.lineTo(-1.6, 1.0);
      body.lineTo(-2.0, 0.95);
      body.closePath();
      const geo = new THREE.ExtrudeGeometry(body, { depth: 1.8, bevelEnabled: false });
      geo.translate(0, 0, -0.9);
      geo.rotateY(-Math.PI / 2);
      const g = grp(folded(geo, colour));
      g.add(mesh(box(1.82, 0.42, 0.9), mat(0x2f3e55), [0, 1.26, -0.25]));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(folded(new THREE.CylinderGeometry(0.4, 0.4, 0.2, 8), 0x2b2d42, [sx * 0.92, 0.4, sz * 1.25], [0, 0, Math.PI / 2]));
      return g;
    },
    barrier: () => {
      const g = new THREE.Group();
      for (let i = 0; i < 6; i++) g.add(mesh(box(0.47, 0.5, 0.06), mat(i % 2 ? 0xfffaf0 : 0xbc4749), [(i - 2.5) * 0.47, 0.95, 0]));
      for (const sx of [-1, 1]) g.add(folded(new THREE.ConeGeometry(0.3, 1.2, 4), 0x3d405b, [sx * 1.25, 0.6, 0], [0, Math.PI / 4, 0]));
      return g;
    },
    pickup: () => grp(folded(new THREE.OctahedronGeometry(0.34, 0), 0xf2a541, [0, 0, 0]), folded(new THREE.ConeGeometry(0.28, 0.22, 6), 0x8d5a2b, [0, 0.3, 0])),
    runner() {
      const part = (len: number, thick: number, colour: number): THREE.Object3D => folded(box(thick, len, thick * 0.8), colour, [0, -len / 2, 0]);
      return figure(
        part,
        () => grp(folded(box(0.36, 0.4, 0.36), 0xe8b796), folded(box(0.4, 0.14, 0.4), 0x3d5a80, [0, 0.2, 0]), folded(box(0.4, 0.04, 0.22), 0x3d5a80, [0, 0.14, -0.3])),
        () => folded(box(0.5, 0.6, 0.28), 0xe76f51, [0, 0.32, 0]),
        { skin: 0xe8b796, top: 0xe76f51, shorts: 0x2f3e55, shoe: 0xfffaf0 },
      );
    },
    extras(scene) {
      // flat paper clouds
      for (const [x, y, z, s] of [[-40, 55, -200, 14], [30, 70, -220, 18], [70, 48, -180, 10]] as const) {
        const c = new THREE.Mesh(new THREE.CircleGeometry(s, 7), new THREE.MeshBasicMaterial({ color: 0xfffaf0, fog: false }));
        c.position.set(x, y, z);
        c.scale.set(1.8, 0.6, 1);
        scene.add(c);
      }
    },
  };
}

// --- C. Barrio: rich low-poly Mediterranean. Arcades, balconies, tiles, cobbles, orange trees. ----

function barrio(): Kit {
  const mat = cache((colour, o) => new THREE.MeshLambertMaterial({ color: colour, flatShading: true, emissive: o?.glow ? colour : 0, emissiveIntensity: o?.glow ? 0.35 : 0 }));
  const WALLS = [0xfbf1e3, 0xf2d7a0, 0xe8a87c, 0xd96c4e, 0xf7e3c4, 0xb9d6e8, 0xf0c7b0, 0xe9b44c];
  const TRIM = [0xc97b3c, 0x3a6ea5, 0x2f7d5b, 0x9c3d2e];
  /** A wall plate `w` × `h` with `n` round arches cut through it. */
  const arcade = (w: number, h: number, n: number): THREE.BufferGeometry => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, h);
    s.lineTo(-w / 2, h);
    s.closePath();
    const bay = w / n;
    const aw = bay * 0.62;
    for (let i = 0; i < n; i++) {
      const cx = -w / 2 + bay * (i + 0.5);
      const p = new THREE.Path();
      p.moveTo(cx - aw / 2, 0);
      p.lineTo(cx - aw / 2, h - 1.2 - aw / 2);
      p.absarc(cx, h - 1.2 - aw / 2, aw / 2, Math.PI, 0, true);
      p.lineTo(cx + aw / 2, 0);
      p.closePath();
      s.holes.push(p);
    }
    return new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: false, curveSegments: 6 });
  };
  return {
    id: "barrio", name: "C · Barrio", blurb: "Low-poly mediterráneo detallado: soportales, balcones, tejas, adoquín, naranjos",
    sky: [0x3f8fe0, 0xcfe9fb], fog: [0xdcecf7, 120, 320],
    sun: { colour: 0xfff0d2, intensity: 3.1, dir: [0.6, 0.9, 0.4] }, ambient: { sky: 0xdcefff, ground: 0xf3d9b1, intensity: 1.25 },
    softShadows: false, exposure: 1, mat,
    ground(scene) {
      plainGround(mat, { road: 0xb9a184, walk: 0xead9bf, kerb: 0xcbb89c, land: 0xe6d3ae, line: 0xfff8ea }, () => new THREE.Group())(scene);
      // cobbles: every stone its own block, jittered and toned
      const r = rnd(7);
      const stone = new THREE.BoxGeometry(1, 0.12, 1);
      const count = 5200;
      const inst = new THREE.InstancedMesh(stone, new THREE.MeshLambertMaterial({ flatShading: true }), count);
      inst.receiveShadow = true;
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const tones = [0xd9c2a3, 0xe3cfb3, 0xcfb292, 0xecdcc4, 0xd6b596, 0xc7ab8e].map((c) => new THREE.Color(c));
      let i = 0;
      for (let z = 9; z > -150 && i < count; z -= 0.62) {
        const off = (Math.round(z / 0.62) % 2) * 0.33;
        for (let x = -ROAD_HALF + 0.35 + off; x < ROAD_HALF - 0.3 && i < count; x += 0.66) {
          q.setFromEuler(new THREE.Euler((r() - 0.5) * 0.06, (r() - 0.5) * 0.3, (r() - 0.5) * 0.06));
          m.compose(new THREE.Vector3(x + (r() - 0.5) * 0.08, 0.03 + r() * 0.03, z + (r() - 0.5) * 0.08), q, new THREE.Vector3(0.56 + r() * 0.08, 1, 0.5 + r() * 0.08));
          inst.setMatrixAt(i, m);
          inst.setColorAt(i, pick(r, tones));
          i++;
        }
      }
      inst.count = i;
      scene.add(inst);
      // two pale stone bands mark the three lanes
      for (const x of [-LANE / 2, LANE / 2]) {
        const band = mesh(box(0.16, 0.05, 260), mat(0xf7ecd9), [x, 0.11, -70]);
        band.castShadow = false;
        scene.add(band);
      }
      // sidewalk slabs
      for (const sx of [-1, 1]) for (let z = 8; z > -150; z -= 1.8) {
        const slab = mesh(box(WALK - 0.2, 0.04, 0.05), mat(0xd4c2a4), [sx * (ROAD_HALF + WALK / 2), 0.17, z]);
        slab.castShadow = false;
        scene.add(slab);
      }
    },
    building(w, d, h, seed) {
      const r = rnd(seed);
      const g = new THREE.Group();
      const wall = pick(r, WALLS);
      const trim = pick(r, TRIM);
      const gh = 3.9;
      // upper floors
      g.add(mesh(box(w, h - gh, d), mat(wall), [0, gh + (h - gh) / 2, -d / 2]));
      // ground floor: an arcade with a shaded walk behind, or shops under awnings
      if (r() > 0.4) {
        const n = Math.max(2, Math.round(w / 3));
        g.add(mesh(arcade(w, gh, n), mat(0xf6ead6), [0, 0, -0.5]));
        g.add(mesh(box(w, gh, d - 2.6), mat(0x6f5a48), [0, gh / 2, -2.6 - (d - 2.6) / 2]));
        for (let i = 0; i <= n; i++) g.add(mesh(box(0.5, 0.3, 0.6), mat(0xc9b79c), [-w / 2 + (w / n) * i, 0.15, -0.25]));
      } else {
        g.add(mesh(box(w, gh, d), mat(0xf6ead6), [0, gh / 2, -d / 2]));
        const n = Math.max(1, Math.round(w / 4));
        for (let i = 0; i < n; i++) {
          const x = -w / 2 + (w / n) * (i + 0.5);
          g.add(mesh(box(w / n - 1.0, 2.5, 0.12), mat(0x27465e), [x, 1.5, 0.04]));
          const aw = mesh(box(w / n - 0.6, 0.1, 1.5), mat(pick(r, [0xc8553d, 0x2f7d5b, 0xe9b44c, 0x3a6ea5])), [x, 3.1, 0.6], [0.35, 0, 0]);
          g.add(aw);
        }
      }
      g.add(mesh(box(w + 0.2, 0.28, 0.5), mat(0xd9c7aa), [0, gh, 0.05]));
      // windows with frames, shutters and iron balconies
      const floors = Math.max(1, Math.round((h - gh) / 3.2));
      const cols = Math.max(2, Math.round(w / 2.7));
      for (let f = 0; f < floors; f++) for (let i = 0; i < cols; i++) {
        const x = (i - (cols - 1) / 2) * ((w - 1.8) / Math.max(1, cols - 1));
        const y = gh + f * 3.2 + 1.55;
        g.add(mesh(box(1.25, 2.05, 0.1), mat(0xfffaf0), [x, y, 0.03]));
        g.add(mesh(box(0.95, 1.8, 0.1), mat(0x2b4257), [x, y - 0.03, 0.06]));
        for (const sx of [-1, 1]) g.add(mesh(box(0.42, 1.8, 0.07), mat(trim), [x + sx * 0.72, y - 0.03, 0.13], [0, sx * 0.5, 0]));
        if ((i + f) % 2 === 0) {
          g.add(mesh(box(1.9, 0.12, 0.75), mat(0xd9c7aa), [x, y - 1.0, 0.4]));
          g.add(mesh(box(1.9, 0.05, 0.05), mat(0x2a2a2e), [x, y - 0.1, 0.75]));
          for (let k = -3; k <= 3; k++) g.add(mesh(box(0.04, 0.85, 0.04), mat(0x2a2a2e), [x + k * 0.3, y - 0.52, 0.75]));
          if (r() > 0.5) g.add(mesh(new THREE.IcosahedronGeometry(0.28, 0), mat(0xd1495b), [x + 0.5, y - 0.72, 0.45]));
        }
      }
      // cornice and a tiled roof: rows of curved tiles
      g.add(mesh(box(w + 0.5, 0.3, 0.7), mat(0xe5d3b5), [0, h, 0.1]));
      const tile = new THREE.CylinderGeometry(0.17, 0.17, w + 0.6, 6, 1, false, 0, Math.PI);
      for (let k = 0; k < 6; k++) {
        const t = mesh(tile, mat(k % 2 ? 0xc65a3a : 0xd9714e), [0, h + 0.28 + k * 0.2, 0.2 - k * 0.5]);
        t.rotation.set(0, 0, Math.PI / 2);
        g.add(t);
      }
      return g;
    },
    tree(seed) {
      const r = rnd(seed);
      // a potted orange tree
      const g = grp(
        mesh(new THREE.CylinderGeometry(0.62, 0.45, 0.8, 8), mat(0xc8693f), [0, 0.4, 0]),
        mesh(new THREE.CylinderGeometry(0.66, 0.62, 0.14, 8), mat(0xd98050), [0, 0.84, 0]),
        mesh(new THREE.CylinderGeometry(0.1, 0.13, 1.9, 6), mat(0x7a5236), [0, 1.8, 0]),
        mesh(new THREE.IcosahedronGeometry(1.3, 1), mat(0x3f8f4a), [0, 3.3, 0]),
        mesh(new THREE.IcosahedronGeometry(0.85, 1), mat(0x57a85c), [0.5, 3.9, 0.3]),
      );
      for (let i = 0; i < 9; i++) {
        const a = r() * Math.PI * 2;
        const e = (r() - 0.3) * 1.4;
        g.add(mesh(new THREE.IcosahedronGeometry(0.16, 0), mat(0xff8c1a, { glow: true }), [Math.cos(a) * Math.cos(e) * 1.28, 3.3 + Math.sin(e) * 1.25, Math.sin(a) * Math.cos(e) * 1.28]));
      }
      return g;
    },
    lamp: () => grp(
      mesh(new THREE.CylinderGeometry(0.07, 0.12, 3.9, 6), mat(0x23262b), [0, 1.95, 0]),
      mesh(box(0.7, 0.06, 0.06), mat(0x23262b), [0.3, 3.85, 0]),
      mesh(new THREE.CylinderGeometry(0.2, 0.13, 0.42, 6), mat(0xfff0b8, { glow: true }), [0.6, 3.6, 0]),
      mesh(new THREE.ConeGeometry(0.28, 0.2, 6), mat(0x23262b), [0.6, 3.92, 0]),
    ),
    car(colour) {
      const g = grp(
        mesh(box(1.8, 0.62, 4.0), mat(colour), [0, 0.72, 0]),
        mesh(box(1.66, 0.14, 3.9), mat(0x2a2d33), [0, 0.38, 0]),
        mesh(box(1.6, 0.62, 2.0), mat(0x9fc4dd), [0, 1.32, -0.25]),
        mesh(box(1.64, 0.1, 2.05), mat(colour), [0, 1.66, -0.25]),
        mesh(box(1.5, 0.3, 0.06), mat(0x2a2d33), [0, 0.78, 2.01]),
      );
      for (const sx of [-1, 1]) {
        g.add(mesh(box(0.4, 0.2, 0.06), mat(0xfff3c4, { glow: true }), [sx * 0.6, 0.86, 2.02]));
        for (const sz of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.26, 10), mat(0x1e1f24), [sx * 0.9, 0.38, sz * 1.25], [0, 0, Math.PI / 2]));
      }
      return g;
    },
    barrier: () => {
      const g = new THREE.Group();
      for (let i = 0; i < 6; i++) g.add(mesh(box(0.45, 0.42, 0.12), mat(i % 2 ? 0xfffaf0 : 0xd1352b), [(i - 2.5) * 0.45, 0.98, 0]));
      g.add(mesh(box(2.7, 0.1, 0.1), mat(0xfffaf0), [0, 0.55, 0]));
      for (const sx of [-1, 1]) g.add(mesh(box(0.12, 1.2, 0.6), mat(0x8a8f98), [sx * 1.25, 0.6, 0]));
      return g;
    },
    pickup: () => grp(mesh(new THREE.IcosahedronGeometry(0.3, 1), mat(0xf4a11c, { glow: true })), mesh(new THREE.ConeGeometry(0.33, 0.26, 7), mat(0x8a4f22), [0, 0.2, 0]), mesh(box(0.05, 0.14, 0.05), mat(0x5c3317), [0, 0.38, 0])),
    runner() {
      const part = (len: number, thick: number, colour: number): THREE.Object3D => mesh(new THREE.CylinderGeometry(thick * 0.5, thick * 0.42, len, 6), mat(colour), [0, -len / 2, 0]);
      return figure(
        part,
        () => grp(mesh(new THREE.IcosahedronGeometry(0.24, 1), mat(0xe9b08a)), mesh(new THREE.CylinderGeometry(0.25, 0.26, 0.16, 8), mat(0x2a6fd6), [0, 0.14, 0]), mesh(box(0.36, 0.04, 0.24), mat(0x2a6fd6), [0, 0.09, -0.28]), mesh(box(0.3, 0.14, 0.1), mat(0x4a2f1e), [0, -0.02, 0.2])),
        () => grp(mesh(box(0.5, 0.58, 0.3), mat(0xf26419), [0, 0.3, 0]), mesh(box(0.52, 0.1, 0.32), mat(0xfff3e0), [0, 0.36, 0]), mesh(box(0.36, 0.42, 0.16), mat(0x4f6d7a), [0, 0.32, 0.22])),
        { skin: 0xe9b08a, top: 0xf26419, shorts: 0x1d3557, shoe: 0xfff3e0 },
      );
    },
    extras(scene) {
      // bunting across the street
      const r = rnd(3);
      const flags = [0xd1352b, 0xf4a11c, 0x2f7d5b, 0x3a6ea5, 0xfffaf0];
      for (const z of [-14, -32, -52, -76]) {
        for (let i = 0; i <= 16; i++) {
          const t = i / 16;
          const x = -ROAD_HALF - 2 + t * (ROAD_HALF * 2 + 4);
          const y = 7.2 - Math.sin(t * Math.PI) * 1.1;
          const f = mesh(new THREE.ConeGeometry(0.22, 0.42, 3), mat(pick(r, flags)), [x, y, z], [Math.PI, 0, 0]);
          f.castShadow = false;
          scene.add(f);
        }
      }
      // a stone gate at the end of the street
      const stone = mat(0xd9b98a);
      const gate = grp(mesh(box(5, 13, 5), stone, [-6.5, 6.5, 0]), mesh(box(5, 13, 5), stone, [6.5, 6.5, 0]), mesh(box(18, 4, 4), stone, [0, 11, 0]));
      for (let k = -8; k <= 8; k += 2) gate.add(mesh(box(1, 1.1, 4.4), stone, [k, 13.5, 0]));
      gate.position.set(0, 0, -150);
      scene.add(gate);
    },
  };
}

// --- D. Mínimo: pure volumes, two tones and one accent, long shadows. ----------------------------

function minimo(): Kit {
  const mat = cache((colour, o) => new THREE.MeshLambertMaterial({ color: colour, emissive: o?.glow ? colour : 0, emissiveIntensity: o?.glow ? 0.55 : 0 }));
  const SAND = 0xf3e2cf;
  const ACCENT = 0xff5a4f;
  const TEAL = 0x2a9d8f;
  return {
    id: "minimo", name: "D · Mínimo", blurb: "Volúmenes puros: dos tonos y un acento, sombras largas",
    sky: [0xf7b79a, 0xfde6cf], fog: [0xfde6cf, 60, 230],
    sun: { colour: 0xffd7b0, intensity: 3.4, dir: [0.85, 0.42, 0.3] }, ambient: { sky: 0xffe9d6, ground: 0xe6c5b0, intensity: 1.35 },
    softShadows: true, exposure: 1, mat,
    ground: plainGround(mat, { road: 0xe9cdb8, walk: SAND, kerb: SAND, land: 0xf0d9c2, line: 0xffffff }, (z, x) => {
      const m = mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 16), mat(0xffffff), [x, 0.015, z]);
      m.castShadow = false;
      return m;
    }),
    building(w, d, h, seed) {
      const r = rnd(seed);
      const g = new THREE.Group();
      const tone = pick(r, [0xfbeedd, 0xf6dcc6, 0xf9e6d3, 0xeed2bd]);
      g.add(mesh(box(w, h, d), mat(tone), [0, h / 2, -d / 2]));
      // stepped top, a tower or a dome
      const kind = r();
      if (kind < 0.35) g.add(mesh(box(w * 0.55, 3 + r() * 4, d * 0.6), mat(tone), [(r() - 0.5) * w * 0.3, h + 2, -d / 2]));
      else if (kind < 0.6) g.add(mesh(new THREE.SphereGeometry(Math.min(w, d) * 0.3, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(ACCENT), [0, h, -d / 2]));
      else if (kind < 0.8) g.add(mesh(new THREE.CylinderGeometry(1.2, 1.2, 6, 24), mat(tone), [w * 0.25, h + 3, -d / 2]), mesh(new THREE.ConeGeometry(1.5, 2.2, 24), mat(TEAL), [w * 0.25, h + 7.1, -d / 2]));
      // a few deep arched openings: dark recess with a round head
      const n = Math.max(1, Math.round(w / 4.5));
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (w / n) * (i + 0.5);
        g.add(mesh(box(1.5, 2.4, 0.5), mat(0xc98f7a), [x, 1.2, -0.2]));
        const a = mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.5, 20, 1, false, 0, Math.PI), mat(0xc98f7a), [x, 2.4, -0.2]);
        a.rotation.set(Math.PI / 2, Math.PI / 2, 0);
        g.add(a);
      }
      // one row of small square windows high up
      for (let i = 0; i < n * 2; i++) g.add(mesh(box(0.6, 0.6, 0.3), mat(0xc98f7a), [-w / 2 + (w / (n * 2)) * (i + 0.5), h - 1.6, -0.1]));
      return g;
    },
    tree: () => grp(mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 8), mat(0x6b4f4f), [0, 1.6, 0]), mesh(new THREE.SphereGeometry(1.15, 24, 16), mat(TEAL), [0, 3.6, 0])),
    lamp: () => grp(mesh(new THREE.CylinderGeometry(0.04, 0.04, 4.4, 8), mat(0x6b4f4f), [0, 2.2, 0]), mesh(new THREE.SphereGeometry(0.26, 16, 12), mat(0xffffff, { glow: true }), [0, 4.5, 0])),
    car(colour) {
      void colour;
      const g = grp(mesh(rbox(1.8, 0.9, 4.0, 0.2), mat(0x3d405b), [0, 0.75, 0]), mesh(rbox(1.6, 0.6, 2.0, 0.2), mat(0x5a5d7a), [0, 1.4, -0.2]));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 20), mat(0x23253a), [sx * 0.9, 0.4, sz * 1.25], [0, 0, Math.PI / 2]));
      for (const sx of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 16), mat(0xffffff, { glow: true }), [sx * 0.6, 0.8, 2.0], [Math.PI / 2, 0, 0]));
      return g;
    },
    barrier: () => grp(mesh(box(2.7, 0.5, 0.2), mat(0x3d405b), [0, 0.95, 0]), mesh(box(0.14, 1.2, 0.14), mat(0x3d405b), [-1.2, 0.6, 0]), mesh(box(0.14, 1.2, 0.14), mat(0x3d405b), [1.2, 0.6, 0])),
    pickup: () => mesh(new THREE.OctahedronGeometry(0.32, 0), mat(0xffc93c, { glow: true })),
    runner() {
      const part = (len: number, thick: number, colour: number): THREE.Object3D => mesh(new THREE.CapsuleGeometry(thick * 0.42, Math.max(0.01, len - thick * 0.8), 4, 10), mat(colour), [0, -len / 2, 0]);
      return figure(
        part,
        () => mesh(new THREE.SphereGeometry(0.22, 20, 14), mat(ACCENT)),
        () => mesh(new THREE.CapsuleGeometry(0.2, 0.36, 6, 12), mat(ACCENT), [0, 0.3, 0]),
        { skin: ACCENT, top: ACCENT, shorts: ACCENT, shoe: ACCENT },
      );
    },
    extras(scene) {
      // a low sun disc
      const s = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshBasicMaterial({ color: 0xfff3e0, fog: false }));
      s.position.set(0, 60, -700);
      scene.add(s);
    },
  };
}

// --- E. Vóxel: everything out of cubes. ----------------------------------------------------------

function voxel(): Kit {
  const mat = cache((colour, o) => new THREE.MeshLambertMaterial({ color: colour, flatShading: true, emissive: o?.glow ? colour : 0, emissiveIntensity: o?.glow ? 0.4 : 0 }));
  const V = 0.5;
  /** A block of nx × ny × nz voxels (shown as one box per run: the look is the stepping and the grid). */
  const vox = (nx: number, ny: number, nz: number, colour: number, p: Vec3): THREE.Mesh => mesh(box(nx * V, ny * V, nz * V), mat(colour), p);
  const WALLS = [0xf4d35e, 0xee964b, 0xf95738, 0x8ecae6, 0xfaf0ca, 0x90be6d, 0xc77dff];
  return {
    id: "voxel", name: "E · Vóxel", blurb: "Todo de cubos: edificios, árboles, coches y corredor",
    sky: [0x4aa8ff, 0xbfe4ff], fog: [0xbfe4ff, 100, 280],
    sun: { colour: 0xffffff, intensity: 3.0, dir: [0.5, 1, 0.45] }, ambient: { sky: 0xffffff, ground: 0xdfe8c8, intensity: 1.3 },
    softShadows: false, exposure: 1, mat,
    ground(scene) {
      // checker tiles: every surface is a grid
      const r = rnd(5);
      const tile = new THREE.BoxGeometry(1, 0.2, 1);
      const inst = new THREE.InstancedMesh(tile, new THREE.MeshLambertMaterial({ flatShading: true }), 9000);
      inst.receiveShadow = true;
      const m = new THREE.Matrix4();
      const c = new THREE.Color();
      let i = 0;
      for (let z = 10; z > -150; z -= 1) for (let x = -22; x <= 22; x += 1) {
        const ax = Math.abs(x);
        const road = ax < ROAD_HALF;
        const walk = !road && ax < ROAD_HALF + WALK;
        const y = road ? -0.1 : walk ? 0.06 : -0.02;
        const base = road ? 0x5b6477 : walk ? 0xe9dfc8 : 0x7ec850;
        c.setHex(base).offsetHSL(0, 0, ((x + z) & 1 ? 0.025 : -0.02) + (r() - 0.5) * 0.02);
        if (road && ax === 2 && Math.floor(-z / 3) % 2 === 0) c.setHex(0xf5f5f5);
        m.makeTranslation(x, y, z);
        inst.setMatrixAt(i, m);
        inst.setColorAt(i, c);
        if (++i >= 9000) break;
      }
      inst.count = i;
      scene.add(inst);
    },
    building(w, d, h, seed) {
      const r = rnd(seed);
      const g = new THREE.Group();
      const col = pick(r, WALLS);
      const nx = Math.round(w / V);
      const ny = Math.round(h / V);
      const nz = Math.round(d / V);
      g.add(vox(nx, ny, nz, col, [0, (ny * V) / 2, -(nz * V) / 2]));
      // windows: a regular grid of 2×3 dark voxels with a light sill voxel row
      for (let fy = 4; fy + 3 < ny; fy += 6) for (let fx = 2; fx + 2 <= nx - 2; fx += 4) {
        const x = -w / 2 + (fx + 1) * V;
        g.add(vox(2, 3, 1, 0x274060, [x, (fy + 1.5) * V, 0.02]));
        g.add(vox(2, 1, 1, 0xffffff, [x, (fy - 0.5) * V, 0.12]));
      }
      g.add(vox(2, 4, 1, 0x7f4f24, [0, 1.0, 0.02]));
      // stepped roof: shrinking layers
      for (let k = 1; k <= 3; k++) g.add(vox(nx - k * 2, 1, nz - k * 2, k === 3 ? 0x9d0208 : 0xd00000, [0, ny * V + (k - 0.5) * V, -(nz * V) / 2]));
      return g;
    },
    tree(seed) {
      const r = rnd(seed);
      const g = grp(vox(1, 5, 1, 0x7f5539, [0, 1.25, 0]));
      const leaf = [0x55a630, 0x80b918, 0x2b9348];
      for (const [x, y, z, n] of [[0, 3.25, 0, 5], [0, 4.25, 0, 3], [0, 2.75, 0, 3]] as const) g.add(vox(n, 2, n, pick(r, leaf), [x, y, z]));
      g.add(vox(1, 1, 1, 0x80b918, [0, 5.0, 0]));
      return g;
    },
    lamp: () => grp(vox(0.5, 9, 0.5, 0x495057, [0, 2.25, 0]), vox(1, 1, 1, 0xffe66d, [0, 4.75, 0])),
    car(colour) {
      const g = grp(vox(4, 2, 8, colour, [0, 0.9, 0]), vox(4, 1.5, 4, 0xa9d6e5, [0, 1.75, -0.25]), vox(4, 0.5, 4, colour, [0, 2.2, -0.25]));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(vox(1, 1.6, 1.6, 0x212529, [sx * 0.85, 0.4, sz * 1.25]));
      for (const sx of [-1, 1]) g.add(vox(1, 0.6, 0.3, 0xffe66d, [sx * 0.6, 0.95, 2.02]));
      return g;
    },
    barrier: () => {
      const g = new THREE.Group();
      for (let i = 0; i < 6; i++) g.add(vox(1, 1, 0.6, i % 2 ? 0xf8f9fa : 0xe5383b, [(i - 2.5) * V, 1.0, 0]));
      for (const sx of [-1, 1]) g.add(vox(0.6, 2.4, 0.6, 0x495057, [sx * 1.35, 0.6, 0]));
      return g;
    },
    pickup: () => grp(vox(1, 1, 1, 0xffb703, [0, 0, 0]), vox(1.2, 0.4, 1.2, 0x9c6644, [0, 0.3, 0])),
    runner() {
      const part = (len: number, thick: number, colour: number): THREE.Object3D => mesh(box(thick * 1.25, len, thick * 1.25), mat(colour), [0, -len / 2, 0]);
      return figure(
        part,
        () => grp(mesh(box(0.5, 0.5, 0.5), mat(0xe0ac8b)), mesh(box(0.54, 0.16, 0.54), mat(0x1d5fd1), [0, 0.2, 0]), mesh(box(0.54, 0.06, 0.2), mat(0x1d5fd1), [0, 0.14, -0.36])),
        () => mesh(box(0.56, 0.62, 0.32), mat(0xf3722c), [0, 0.31, 0]),
        { skin: 0xe0ac8b, top: 0xf3722c, shorts: 0x14213d, shoe: 0xf8f9fa },
      );
    },
  };
}

// --- The shared scene ----------------------------------------------------------------------------

const KITS: Record<string, () => Kit> = { juguete, papel, barrio, minimo, voxel };

function build(kit: Kit, canvas: HTMLCanvasElement): void {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = kit.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = kit.exposure;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(kit.fog[0], kit.fog[1], kit.fog[2]);
  scene.add(gradientSky(kit.sky[0], kit.sky[1]));
  scene.add(new THREE.HemisphereLight(kit.ambient.sky, kit.ambient.ground, kit.ambient.intensity));
  const sun = new THREE.DirectionalLight(kit.sun.colour, kit.sun.intensity);
  sun.position.set(kit.sun.dir[0] * 120, kit.sun.dir[1] * 120, kit.sun.dir[2] * 120 - 35);
  sun.target.position.set(0, 0, -35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = -55;
  sc.right = 55;
  sc.top = 70;
  sc.bottom = -70;
  sc.near = 1;
  sc.far = 400;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = kit.softShadows ? 5 : 1;
  scene.add(sun, sun.target);

  kit.ground(scene);

  // the street: buildings both sides, trees and lamps along the pavements
  const r = rnd(11);
  for (const side of [-1, 1]) {
    let z = 14;
    let n = 0;
    while (z > -150) {
      const w = 9 + Math.round(r() * 7);
      const h = 9 + Math.round(r() * 3) * 3.2;
      const b = kit.building(w, 11, h, 100 + n * 7 + (side > 0 ? 3 : 0));
      b.position.set(side * (ROAD_HALF + WALK), 0, z - w / 2);
      b.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(b);
      z -= w + (r() > 0.8 ? 2.5 : 0.15);
      n++;
    }
    for (let k = 0; k < 14; k++) {
      const t = kit.tree(k * 13 + (side > 0 ? 5 : 0));
      t.position.set(side * (ROAD_HALF + 1.1), 0.16, 3 - k * 11 - (side > 0 ? 5 : 0));
      scene.add(t);
      if (k % 2 === 0) {
        const l = kit.lamp();
        l.position.set(side * (ROAD_HALF + 0.9), 0.16, -2 - k * 11 - (side > 0 ? 0 : 5));
        if (side > 0) l.rotation.y = Math.PI;
        scene.add(l);
      }
    }
  }

  // the moment of play
  const runner = kit.runner();
  runner.position.set(0, 0, 0);
  runner.rotation.y = Math.PI;
  scene.add(runner);
  const car = kit.car(0xe63946);
  car.position.set(-LANE, 0, -19);
  scene.add(car);
  const car2 = kit.car(0x2a9d8f);
  car2.position.set(-LANE, 0, -58);
  scene.add(car2);
  const barrier = kit.barrier();
  barrier.position.set(0, 0, -30);
  scene.add(barrier);
  for (let i = 0; i < 8; i++) {
    const p = kit.pickup();
    p.position.set(LANE, 1.0 + (i > 2 && i < 6 ? Math.sin(((i - 2) / 4) * Math.PI) * 1.3 : 0), -6 - i * 2.6);
    p.rotation.y = i * 0.5;
    scene.add(p);
  }
  const far = kit.barrier();
  far.position.set(LANE, 0, -16.5);
  scene.add(far);
  kit.extras?.(scene);

  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 2000);
  camera.position.set(0.9, 3.0, 6.0);
  camera.lookAt(0.2, 1.5, -12);

  const label = document.getElementById("name");
  if (label) label.innerHTML = `${kit.name}<small>${kit.blurb}</small>`;

  let frames = 0;
  const tick = (): void => {
    renderer.render(scene, camera);
    if (++frames === 4) (globalThis as { __shotReady?: boolean }).__shotReady = true;
    else if (frames < 4) requestAnimationFrame(tick);
  };
  tick();
  window.addEventListener("resize", () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  });
}

const canvas = document.getElementById("c");
const id = new URLSearchParams(location.search).get("style") ?? "barrio";
if (canvas instanceof HTMLCanvasElement) build((KITS[id] ?? barrio)(), canvas);

/**
 * Designed low-poly models for the postcard draft (`?look=postal`): Kenney's CC0 kits in
 * public/kit (each folder keeps its License.txt). The game's art is built synchronously, so the
 * models it needs are loaded once before the game starts (`preloadKit`) and handed out as plain
 * vertex-coloured geometry: the kits colour their faces from a small palette image, which is read
 * back here so every model fits the game's own flat materials and draw-call budget.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** The models the draft uses (kit folder / file name without extension). */
const NEEDED = [
  "car-kit/sedan", "car-kit/taxi", "car-kit/hatchback-sports", "car-kit/suv", "car-kit/suv-luxury", "car-kit/police",
  "car-kit/van", "car-kit/delivery", "car-kit/ambulance", "car-kit/cone",
  "nature-kit/tree_palmDetailedTall", "nature-kit/tree_palmTall", "nature-kit/tree_palmDetailedShort",
] as const;
export type KitModel = (typeof NEEDED)[number];

export interface KitPart {
  /** Non-indexed positions, y up, standing on y = 0, centred in x and z, in the model's own units. */
  geometry: THREE.BufferGeometry;
  color: THREE.Color;
}
interface Loaded {
  parts: KitPart[];
  size: THREE.Vector3;
}
const models = new Map<string, Loaded>();

/** True once the kit is in memory (never in the shipped look, never in tests). */
export const kitReady = (): boolean => models.size > 0;

function pixels(tex: THREE.Texture | null): { data: Uint8ClampedArray; w: number; h: number } | null {
  const img = tex?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!img) return null;
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  return { data: ctx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}

function convert(root: THREE.Object3D): Loaded {
  root.updateMatrixWorld(true);
  const byColour = new Map<number, number[]>();
  const v = new THREE.Vector3();
  const box = new THREE.Box3();
  root.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    const px = pixels(mat.map);
    const g = (m.geometry as THREE.BufferGeometry).index ? (m.geometry as THREE.BufferGeometry).toNonIndexed() : (m.geometry as THREE.BufferGeometry);
    const pos = g.getAttribute("position");
    const uv = g.getAttribute("uv");
    for (let i = 0; i + 2 < pos.count; i += 3) {
      // one colour per face: the palette cell under its first corner
      let hex = mat.color.getHex();
      if (px && uv) {
        const u = ((uv.getX(i) % 1) + 1) % 1;
        const w = ((uv.getY(i) % 1) + 1) % 1;
        const x = Math.min(px.w - 1, Math.floor(u * px.w));
        const y = Math.min(px.h - 1, Math.floor((mat.map?.flipY ? 1 - w : w) * px.h));
        const k = (y * px.w + x) * 4;
        hex = (px.data[k]! << 16) | (px.data[k + 1]! << 8) | px.data[k + 2]!;
      }
      const list = byColour.get(hex) ?? [];
      for (let c = 0; c < 3; c++) {
        v.fromBufferAttribute(pos, i + c).applyMatrix4(m.matrixWorld);
        list.push(v.x, v.y, v.z);
        box.expandByPoint(v);
      }
      byColour.set(hex, list);
    }
  });
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  const parts: KitPart[] = [];
  for (const [hex, list] of byColour) {
    for (let i = 0; i < list.length; i += 3) {
      list[i] = list[i]! - cx;
      list[i + 1] = list[i + 1]! - box.min.y;
      list[i + 2] = list[i + 2]! - cz;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(list, 3));
    geometry.computeVertexNormals();
    parts.push({ geometry, color: new THREE.Color().setHex(hex, THREE.SRGBColorSpace) });
  }
  return { parts, size: box.getSize(new THREE.Vector3()) };
}

/** Load the kit's models (call once, before the game is created). */
export async function preloadKit(): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all(
    NEEDED.map(async (name) => {
      const g = await loader.loadAsync(`./kit/${name}.glb`);
      models.set(name, convert(g.scene));
    }),
  );
}

/** A model's coloured parts and its size (x, y, z) in its own units. */
export function kitModel(name: KitModel): Loaded | null {
  return models.get(name) ?? null;
}

/** One vertex-coloured geometry of a model, scaled to (width, height, length) m; `turn` spins it about y first. */
export function kitGeometry(name: KitModel, width: number, height: number, length: number, turn = 0): THREE.BufferGeometry | null {
  const m = models.get(name);
  if (!m) return null;
  const pos: number[] = [];
  const col: number[] = [];
  const c = Math.cos(turn), s = Math.sin(turn);
  const quarter = Math.abs(s) > 0.7;
  const sx = width / (quarter ? m.size.z : m.size.x);
  const sz = length / (quarter ? m.size.x : m.size.z);
  const sy = height / m.size.y;
  for (const p of m.parts) {
    const a = p.geometry.getAttribute("position");
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), z = a.getZ(i);
      pos.push((x * c + z * s) * sx, a.getY(i) * sy, (-x * s + z * c) * sz);
      col.push(p.color.r, p.color.g, p.color.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

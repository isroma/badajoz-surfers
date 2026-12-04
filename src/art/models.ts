/**
 * Landmark models made in Blender (tools/blender/*.py → public/models/*.glb): designed low-poly
 * meshes with their colours and corner shade baked per vertex. The city is built synchronously,
 * so they are loaded once before the game starts (`preloadModels`) and handed out as plain
 * triangles; a landmark whose model is missing (tests, a failed download) is built by the code
 * that drew it before.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const NAMES = ["puerta-palmas"] as const;
export type ModelName = (typeof NAMES)[number];

export interface Model {
  /** Three vertices per triangle (x, y, z; y up, metres), and one linear colour per triangle. */
  positions: Float32Array;
  colours: Float32Array;
}
const models = new Map<string, Model>();

function convert(root: THREE.Object3D): Model {
  root.updateMatrixWorld(true);
  const pos: number[] = [];
  const col: number[] = [];
  const v = new THREE.Vector3();
  root.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const src = m.geometry as THREE.BufferGeometry;
    const g = src.index ? src.toNonIndexed() : src;
    const p = g.getAttribute("position");
    const c = g.getAttribute("color");
    for (let i = 0; i + 2 < p.count; i += 3) {
      let r = 0, gg = 0, b = 0;
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(p, i + k).applyMatrix4(m.matrixWorld);
        pos.push(v.x, v.y, v.z);
        if (c) {
          r += c.getX(i + k) / 3;
          gg += c.getY(i + k) / 3;
          b += c.getZ(i + k) / 3;
        }
      }
      if (c) col.push(r, gg, b);
      else col.push(0.8, 0.8, 0.8);
    }
  });
  return { positions: new Float32Array(pos), colours: new Float32Array(col) };
}

/** Load the models (call once, before the game is created). A model that fails to load is left out. */
export async function preloadModels(): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all(
    NAMES.map(async (name) => {
      try {
        models.set(name, convert((await loader.loadAsync(`./models/${name}.glb`)).scene));
      } catch {
        // the landmark falls back to its coded shape
      }
    }),
  );
}

export function model(name: ModelName): Model | null {
  return models.get(name) ?? null;
}

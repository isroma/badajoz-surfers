/**
 * Art-style prototypes for the proposal of issue #46, switchable in the gallery only:
 *   /gallery.html?view=city&style=<name>&place=bridge|sinforiano|plaza-alta[&lap=2][&cam=close]
 *   /gallery.html?view=citystats&style=<name>
 * Nothing here is imported by the game; the game's look is unchanged.
 */
import * as THREE from "three";
import type { Atmosphere } from "../../contracts";
import { windowsMaterial } from "../city/cmats";
import { Restyler, setStyleLights, styleUniforms, type Look } from "./kit";
import { maqueta } from "./maqueta";
import { pintado } from "./pintado";
import { plano } from "./plano";
import { Composite } from "./post";
import { toon } from "./toon";

export { placeS, stageActors, isPlace, PLACES, type PlaceName, type StagedActors } from "./places";

const current: Look = { name: "current", atmosphere: (a) => a };

export const LOOKS: Record<string, Look> = { current, plano, toon, maqueta, pintado };
export const STYLE_NAMES = Object.keys(LOOKS);

export interface StyleSession {
  name: string;
  /** Number of full-screen passes after the scene (0 or 1). */
  postPasses: number;
  shadows: boolean;
  atmosphere(a: Atmosphere, night: boolean): Atmosphere;
  /** Restyle everything new under `root` (call after chunks stream in). */
  restyle(root: THREE.Object3D): void;
  /** Ground height round the camera. */
  setGround(y: number): void;
  render(night: boolean, time: number): void;
}

export function createStyleSession(name: string, renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, sun: THREE.DirectionalLight): StyleSession | null {
  const look = LOOKS[name];
  if (!look) return null;
  const restyler = new Restyler(look);
  const composite = look.post ? new Composite(look.post) : null;
  renderer.toneMapping = look.toneMapping ?? THREE.NoToneMapping;
  renderer.toneMappingExposure = look.exposure ?? 1;
  renderer.shadowMap.enabled = look.shadows === true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.castShadow = look.shadows === true;
  if (look.shadows) {
    const sc = sun.shadow.camera;
    sc.left = -48; sc.right = 48; sc.top = 48; sc.bottom = -48; sc.near = 1; sc.far = 420;
    sc.updateProjectionMatrix();
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.05;
    sun.shadow.radius = 3;
  }
  const sunDir = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  if (look.window) redrawWindows(look);
  if (look.tiles) {
    styleUniforms.uTile0.value.setHex(look.tiles[0]);
    styleUniforms.uTile1.value.setHex(look.tiles[1]);
  }
  return {
    name,
    postPasses: composite ? 1 : 0,
    shadows: look.shadows === true,
    atmosphere(a, night) {
      const out = look.atmosphere(a, night);
      setStyleLights(out, night);
      return out;
    },
    restyle: (root) => restyler.apply(root),
    setGround: (y) => {
      styleUniforms.uGroundY.value = y;
    },
    render(night, time) {
      styleUniforms.uTime.value = time;
      if (look.shadows) {
        // centre the shadow cascade ahead of the camera, where the chase view looks
        const dir = sunDir.copy(sun.position).sub(sun.target.position).normalize();
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        fwd.normalize();
        sun.target.position.copy(camera.position).addScaledVector(fwd, 26);
        sun.target.position.y = styleUniforms.uGroundY.value;
        sun.target.updateMatrixWorld();
        sun.position.copy(sun.target.position).addScaledVector(dir, 200);
      }
      if (composite) composite.render(renderer, scene, camera, night ? 1 : 0, time);
      else renderer.render(scene, camera);
    },
  };
}

/** The lit pattern of the city's window texture (cmats.ts): about 40 % of the cells. */
const ON = [1, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1];

/** Replace the shared window texture (day map and night emissive map) with the look's drawing. */
function redrawWindows(look: Look): void {
  const m = windowsMaterial();
  const make = (lit: boolean): THREE.CanvasTexture => {
    const S = 256;
    const c = document.createElement("canvas");
    c.width = S;
    c.height = S;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.fillStyle = lit ? "#000" : "#fff";
      ctx.fillRect(0, 0, S, S);
      const w = S / 4;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) look.window?.(ctx, x * w, y * w, w, w, y * 4 + x, lit, ON[y * 4 + x] === 1);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  m.map = make(false);
  m.emissiveMap = make(true);
  m.needsUpdate = true;
}

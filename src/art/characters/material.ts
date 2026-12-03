/**
 * The one material every character, the stork and the patinete share: the city's toon Lambert
 * (../toon/shading.ts) with the rim light, so figures are drawn in the same two tones and ink as
 * the streets they run through and still separate from busy backgrounds by day and by night. One
 * program per variant (skinned, morphed). The geometry's per-vertex `rough` attribute is unused
 * in this style.
 */
import * as THREE from "three";
import { withRim } from "../toon/shading";

function make(): THREE.MeshLambertMaterial {
  const m = withRim(new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.userData["cast"] = true;
  return m;
}

export const CHAR = make();

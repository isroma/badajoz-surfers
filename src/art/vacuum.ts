/**
 * The vacuum cleaner ("Aspiradora", the power-up that was the magnet, #47): a red cordless stick
 * vacuum, a crossbar at the top for both hands, the motor and a see-through dust cup with bellotas
 * in it under the hands, and the long wand down to a floor nozzle skimming the street ahead of the
 * runner's feet (so it shows from the chase camera). Origin at the middle of the crossbar, where
 * the runner's hands hold it; nozzle forward (-Z). One Builder, one material.
 */
import type * as THREE from "three";
import { T, xf, type Builder } from "./geom";

const RED = 0xe2352b;
const DARK = 0x2b2e33;
const GREY = 0xa3aab3;
const CUP = 0xb9dbe8;
const GOLD = 0xffc93a;

/** The nozzle's mouth relative to the crossbar (metres, -Z forward). */
export const VACUUM_MOUTH = [0, -0.835, -1.63] as const;

/** A point `t` (0..1) of the way from a to b. */
const at = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [
  (a[0] ?? 0) + ((b[0] ?? 0) - (a[0] ?? 0)) * t, (a[1] ?? 0) + ((b[1] ?? 0) - (a[1] ?? 0)) * t, (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * t,
];

export function buildVacuum(b: Builder, mat: THREE.Material): void {
  // the axis from the hands to the nozzle; the motor and cup sit on it under the hands
  const top: [number, number, number] = [0, -0.03, -0.03];
  const end: [number, number, number] = [0, -0.8, -1.5];
  // the crossbar the hands hold, on a short stem
  b.add(T.cyl(8), xf(0, 0, 0, 0.022, 0.32, 0.022, 0, 0, Math.PI / 2), DARK, mat);
  b.beam([0, 0, 0], top, 0.04, DARK, mat, 6);
  // motor (red, a dark vent cap behind), the see-through dust cup with bellotas, a red collar
  b.beam(at(top, end, -0.02), at(top, end, 0.03), 0.06, DARK, mat, 10);
  b.beam(at(top, end, 0.03), at(top, end, 0.14), 0.095, RED, mat, 10);
  b.beam(at(top, end, 0.14), at(top, end, 0.25), 0.09, CUP, mat, 10);
  b.beam(at(top, end, 0.25), at(top, end, 0.28), 0.1, RED, mat, 10);
  for (const [t, dx, r] of [[0.17, -0.035, 0.026], [0.21, 0.03, 0.028], [0.23, -0.01, 0.024]] as const) {
    const p = at(top, end, t);
    b.add(T.sphere(6, 4), xf(p[0] + dx, p[1] - 0.04, p[2], r, r * 1.2, r), GOLD, mat);
  }
  // the long wand down to the floor nozzle
  b.beam(at(top, end, 0.28), end, 0.03, GREY, mat, 8);
  // floor nozzle: flat and wide just off the street, red stripe, dark mouth facing forward
  b.add(T.box, xf(0, -0.83, -1.53, 0.5, 0.09, 0.19), DARK, mat);
  b.add(T.box, xf(0, -0.79, -1.53, 0.51, 0.025, 0.195), RED, mat);
  b.add(T.box, xf(0, -0.835, -1.627, 0.42, 0.055, 0.01), 0x0d0e10, mat);
}

const YELLOW = 0xffd23a;

/**
 * The vacuum's back unit as the runner wears it (#47, round 4: it must read from behind): a big
 * red canister upright on the back with yellow bands, a dark lid, a see-through window full of
 * bellotas, shoulder straps and the hose outlet low on the right. Chest-bone space: +Z is behind
 * the runner, y = 0 at the chest bone.
 */
export function buildVacuumPack(b: Builder, mat: THREE.Material): void {
  const z = 0.27;
  b.add(T.capsule(1.5, 4, 12), xf(0, -0.05, z, 0.15, 0.15, 0.15), RED, mat);
  for (const y of [-0.21, 0.1]) b.add(T.cyl(12), xf(0, y, z, 0.155, 0.045, 0.155), YELLOW, mat);
  b.add(T.cyl(12), xf(0, 0.2, z, 0.12, 0.06, 0.12), DARK, mat);
  b.add(T.cyl(8), xf(0, 0.25, z, 0.04, 0.05, 0.04), DARK, mat);
  // the window on its back with bellotas in it
  b.add(T.box, xf(0, -0.06, z + 0.135, 0.13, 0.17, 0.04), CUP, mat);
  for (const [x, y] of [[-0.03, -0.1], [0.035, -0.08], [0, -0.03]] as const) b.add(T.sphere(6, 4), xf(x, y, z + 0.16, 0.026, 0.032, 0.015), GOLD, mat);
  // shoulder straps over the top to the front and the waist strap
  for (const sx of [-1, 1]) {
    b.beam([sx * 0.09, 0.12, z - 0.1], [sx * 0.1, 0.22, 0.0], 0.04, DARK, mat);
    b.beam([sx * 0.1, 0.22, 0.0], [sx * 0.11, 0.12, -0.13], 0.04, DARK, mat);
  }
  // the hose outlet, low on the right
  b.beam([0.1, -0.24, z], [0.17, -0.28, z - 0.02], 0.07, DARK, mat, 8);
}

/** Where the hose leaves the pack (chest-bone space). */
export const PACK_OUTLET = [0.18, -0.29, 0.25] as const;

/**
 * The wand the runner holds in the right hand: a grip, the wand down and forward to the floor
 * nozzle. Origin at the grip; it points along -Z and down; the hose joins at the grip's back end.
 */
export function buildWand(b: Builder, mat: THREE.Material): void {
  const end: [number, number, number] = [0, -0.82, -1.05];
  b.beam([0, 0.06, 0.06], [0, -0.04, -0.06], 0.05, DARK, mat, 8);
  b.beam([0, -0.04, -0.06], end, 0.032, GREY, mat, 8);
  b.add(T.box, xf(0, end[1] - 0.04, end[2] - 0.04, 0.48, 0.09, 0.19), DARK, mat);
  b.add(T.box, xf(0, end[1], end[2] - 0.04, 0.49, 0.025, 0.195), RED, mat);
  b.add(T.box, xf(0, end[1] - 0.045, end[2] - 0.137, 0.4, 0.055, 0.01), 0x0d0e10, mat);
}

/** The wand's mouth relative to its grip. */
export const WAND_MOUTH = [0, -0.865, -1.19] as const;

/** A little white wing (the zapatillas): feathers fanning back and up from the origin (+Z back). */
export function buildWing(b: Builder, mat: THREE.Material): void {
  for (let k = 0; k < 4; k++) {
    const a = 0.25 + k * 0.32;
    const len = 0.17 - k * 0.025;
    b.tri([0, 0, 0], [0, Math.sin(a) * len, Math.cos(a) * len], [0, Math.sin(a + 0.3) * len * 0.85, Math.cos(a + 0.3) * len * 0.85], k % 2 ? 0xffffff : 0xbff3ff, mat);
  }
}

/** A ham leg (the jamón) to carry on the shoulder: plump end, shank and the black hoof along +Y. */
export function buildHam(b: Builder, mat: THREE.Material): void {
  b.add(T.sphere(10, 7), xf(0, -0.06, 0, 0.13, 0.2, 0.11), 0x8a3320, mat);
  b.add(T.sphere(8, 5), xf(0, -0.1, 0.075, 0.09, 0.13, 0.05), 0xd8574a, mat);
  b.beam([0, 0.1, 0], [0, 0.3, 0], 0.045, 0x9a4630, mat, 8);
  b.add(T.cone(6), xf(0, 0.35, 0, 0.04, 0.09, 0.035), 0x1a1a1a, mat);
  b.add(T.torus(Math.PI * 2, 0.2, 4, 10), xf(0, 0.24, 0, 0.055, 0.055, 0.055, Math.PI / 2, 0, 0), 0xf4e3c0, mat);
}

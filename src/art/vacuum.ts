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

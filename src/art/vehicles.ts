/**
 * Vehicles: cars (incl. Badajoz taxis), scooters with riders (some of them Glovo couriers),
 * delivery vans, Tubasa city buses and the ramp truck. Their names and colours are the real ones.
 * All are modelled with their FRONT towards -Z (parked: the runner comes up behind and sees the
 * rear). Moving vehicles are turned around by the obstacle factory so their lit front faces +Z.
 *
 * Every vehicle of a type has the same flat roof at its type's walkable height (OBSTACLE_DEFS:
 * cars 1.45 m, vans 2.6 m, buses and the ramp truck's deck 3.1 m), and the roof runs over most of
 * its length, so a line of them reads as one level walkway under the runner's feet (#47).
 */
import type * as THREE from "three";
import { OBSTACLE_DEFS } from "../contracts";
import { Builder, T, xf, type V3 } from "./geom";
import { GLASS, GLOW, HAZARD_UV, PAINT, SOLID } from "./materials";
import { makeRng } from "./rng";

const TYRE = 0x1e1e22;
const TRIM = 0x2b2d31;
const CHROME = 0xc9ccd1;
const GLASS_TINT = 0x5d7287;
const HEAD_ON = 0xfff6d8;
const HEAD_OFF = 0x9aa0a8; // unlit lamp glass (kept in the GLOW bucket so parked/moving share geometry)
const TAIL = 0xe0141e;
const INDICATOR = 0xff9a1a;

/** When set (obstacle templates), wheels are collected here instead of merged into the body. */
export const wheelSink: { list: { x: number; z: number; r: number; w: number }[] | null } = { list: null };

/** One wheel at the origin of `b` (axis along X). */
export function wheelAt(b: Builder, x: number, y: number, z: number, r: number, w: number): void {
  b.add(T.cyl(10), xf(x, y, z, r, w, r, 0, 0, Math.PI / 2), TYRE, SOLID);
  b.add(T.cyl(8), xf(x + Math.sign(x) * 0.01, y, z, r * 0.55, w + 0.02, r * 0.55, 0, 0, Math.PI / 2), CHROME, SOLID);
  // hub spokes so the spin reads
  b.add(T.box, xf(x + Math.sign(x) * (w / 2 + 0.012), y, z, 0.01, r * 1.0, r * 0.14), 0x8a8d91, SOLID);
}

function wheel(b: Builder, x: number, z: number, r: number, w: number): void {
  if (wheelSink.list) {
    wheelSink.list.push({ x, z, r, w });
    return;
  }
  b.add(T.cyl(10), xf(x, r, z, r, w, r, 0, 0, Math.PI / 2), TYRE, SOLID);
  b.add(T.cyl(8), xf(x + Math.sign(x) * 0.01, r, z, r * 0.55, w + 0.02, r * 0.55, 0, 0, Math.PI / 2), CHROME, SOLID);
}

/** Symmetric hexahedron helper: bottom half-width/z-range and top half-width/z-range. */
function prism(b: Builder, y0: number, y1: number, hw0: number, z0a: number, z0b: number, hw1: number, z1a: number, z1b: number, color: THREE.ColorRepresentation, mat: THREE.Material): void {
  // z?a is the front (-Z) edge, z?b the rear (+Z) edge
  const c: V3[] = [
    [-hw0, y0, z0b], [hw0, y0, z0b], [hw0, y0, z0a], [-hw0, y0, z0a],
    [-hw1, y1, z1b], [hw1, y1, z1b], [hw1, y1, z1a], [-hw1, y1, z1a],
  ];
  b.hexa(c, color, mat);
}

// a bright toy-car spread: white and silver are common on the real streets, but a street of them
// reads as unpainted models
const CAR_COLOURS = [0xffffff, 0xe5484d, 0x3e7bd6, 0xf2b632, 0x2a9d8f, 0xf08a3c, 0x3a3f4b, 0xc9ccd1, 0x7bb661, 0xd64f8c, 0x3e7bd6, 0xe5484d];

export type CarShape = "mpv" | "estate" | "suv";

/** Every car's roof: the car's walkable top (taxis included), flat from the windscreen to the tailgate. */
export const CAR_ROOF = OBSTACLE_DEFS.coche.yMax;

/**
 * Cabin extents (front, rear z) at the belt (f0, r0) and at the roof (f1, r1): boxy, short-nosed
 * cartoon cars (an MPV, an estate, a small SUV), the roof about three quarters of the length.
 */
export const CAR_CABS: Record<CarShape, { f0: number; r0: number; f1: number; r1: number }> = {
  mpv: { f0: -1.85, r0: 2.06, f1: -1.35, r1: 1.98 },
  estate: { f0: -1.82, r0: 2.05, f1: -1.3, r1: 1.95 },
  suv: { f0: -1.9, r0: 2.08, f1: -1.42, r1: 2.02 },
};

/**
 * How a vehicle standing in a lane shows why it is stopped (#47): "hazard" blinks its four
 * indicators (front and rear, both sides, wrapped round the corners so they read from the front,
 * the back and the side); "broken" adds the bonnet up and steam; "crashed" a crumpled front with
 * the bumper hanging off, a front wheel off lying on the road, the car skewed and sagging onto
 * that corner, and smoke. "none": parked, or waiting at a light (its brake lights).
 */
export type StoppedLook = "none" | "hazard" | "broken" | "crashed";

const HAZARD_AMBER = 0xff8f0a;

/** One blinking hazard lamp (SOLID flagged with HAZARD_UV: all of them blink on one uniform). */
function hazardLamp(b: Builder, x: number, y: number, z: number, w: number, h: number, d: number): void {
  b.add(T.box, xf(x, y, z, w, h, d), HAZARD_AMBER, SOLID, HAZARD_UV);
}

/** The four hazard lamps at the corners of a body `hw` half-wide from `front` (-Z) to `rear`. */
function hazardCorners(b: Builder, hw: number, front: number, rear: number, yFront: number, yRear: number, size = 1): void {
  const s = size;
  for (const sx of [-1, 1]) {
    hazardLamp(b, sx * (hw - 0.07 * s), yFront, front + 0.06 * s, 0.2 * s, 0.13 * s, 0.18 * s);
    hazardLamp(b, sx * (hw - 0.07 * s), yRear, rear - 0.06 * s, 0.2 * s, 0.13 * s, 0.18 * s);
  }
}

/** A triangle facing up (its winding put right whichever way the corners come). */
function upTri(b: Builder, p: V3, q: V3, r: V3, colour: number): void {
  const ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
  if (ny >= 0) b.tri(p, q, r, colour, PAINT);
  else b.tri(p, r, q, colour, PAINT);
}

/** Faceted puffs of steam (white) or smoke (grey) rising from (x, y, z), drifting back (+Z). */
function puffs(b: Builder, x: number, y: number, z: number, smoke: boolean): void {
  const cols = smoke ? [0x55595e, 0x8a8e93, 0xbcbfc3] : [0xf4f6f8, 0xebeef2, 0xe1e6eb];
  const spread = [[0, 0, 0, 0.17], [-0.12, 0.42, 0.12, 0.25], [0.1, 0.92, 0.3, 0.34]] as const;
  spread.forEach(([dx, dy, dz, s], i) => {
    b.blob(x + dx, y + dy, z + dz, s * 1.2, s * 0.8, s, cols[i] ?? 0xffffff, SOLID, i * 0.9);
  });
}

export function buildCar(b: Builder, seed: number, lit: boolean, look: StoppedLook = "none"): void {
  const r = makeRng(seed * 7919 + 17);
  const taxi = seed % 6 === 3;
  const shape: CarShape = taxi ? "estate" : r.pick(["mpv", "estate", "suv"] as const);
  const colour = taxi ? 0xf7f7f2 : r.pick(CAR_COLOURS);
  const L = 4.3;
  const half = L / 2;
  const hw = 0.9;
  const beltY = shape === "suv" ? 1.0 : 0.95;
  const roofY = CAR_ROOF;
  const baseY = 0.3;
  const cab = CAR_CABS[shape];
  const crashed = look === "crashed";
  // a crashed car's front is pushed in this far
  const crush = crashed ? 0.28 : 0;
  const nose = -half + crush;
  if (look === "broken") brokenCarExtras(b, colour, cab.f0, beltY - 0.06);
  const wr = shape === "suv" ? 0.36 : 0.32;
  if (crashed) {
    // the front-left wheel came off: it lies on the road by the crumpled corner
    b.add(T.cyl(10), xf(-0.52, 0.12, -1.78, wr, 0.24, wr, 0.12, 0, 0.1), TYRE, SOLID);
    b.add(T.cyl(8), xf(-0.52, 0.13, -1.78, wr * 0.55, 0.25, wr * 0.55, 0.12, 0, 0.1), CHROME, SOLID);
    b.sign("plate", 0.3, 0.06, -1.95, 0.11, Math.PI, 0.52);
    // skewed across the lane, sagging onto the wheel-less corner, nose down
    b.push(xf(0, 0, 0, 1, 1, 1, -0.03, 0.05, 0.035));
    puffs(b, 0.1, beltY + 0.3, nose + 0.4, true);
  }
  if (look === "broken") puffs(b, 0.05, beltY + 0.2, cab.f0 - 0.8, false);
  if (look !== "none") hazardCorners(b, hw + 0.01, nose, half, beltY - 0.3, beltY - 0.17);
  // wheels and arches
  for (const z of [-1.35, 1.35]) {
    for (const x of [-0.8, 0.8]) if (!(crashed && z < 0 && x < 0)) wheel(b, x, z, wr, 0.24);
    b.box(0, wr + 0.04, z, 1.84, 0.2, 0.9, TRIM, SOLID);
  }
  if (crashed) b.cyl(-0.8, wr - 0.05, -1.35, 0.07, 0.12, 0x3a3d42, 6, SOLID); // the bare hub
  // lower body: hood slopes down to the front, boot slightly at the rear
  const hoodFront = beltY - (shape === "suv" ? 0.08 : 0.16);
  prism(b, baseY, beltY, hw, nose + 0.05, half - 0.05, hw - 0.03, nose + 0.12, half - 0.08, colour, PAINT);
  if (crashed) {
    // the crumpled bonnet: folded up into a tent at a crease, the bumper hanging off one side
    const zc = cab.f0 - 0.45;
    for (const sx of [-1, 1]) {
      upTri(b, [sx * (hw - 0.04), beltY, cab.f0], [0, beltY + 0.34, zc], [sx * (hw - 0.04), beltY - 0.04, nose + 0.08], colour);
      upTri(b, [sx * (hw - 0.04), beltY - 0.04, nose + 0.08], [0, beltY + 0.34, zc], [0, beltY + 0.06, nose + 0.06], colour);
      // the crease's shaded underside, seen from the front
      upTri(b, [sx * (hw - 0.04), beltY - 0.04, nose + 0.08], [0, beltY + 0.06, nose + 0.06], [0, beltY - 0.06, nose + 0.1], 0x2a2d31);
      // the folded sides down to the wings
      b.tri([sx * (hw - 0.04), beltY - 0.04, nose + 0.08], [sx * (hw - 0.04), baseY + 0.25, nose + 0.1], [sx * (hw - 0.04), beltY, cab.f0], colour, PAINT);
      b.tri([sx * (hw - 0.04), beltY, cab.f0], [sx * (hw - 0.04), baseY + 0.25, nose + 0.1], [sx * (hw - 0.04), beltY - 0.04, nose + 0.08], colour, PAINT);
    }
    // the stove-in front: the panel pushed in, a torn grille across it
    b.span(-hw + 0.04, hw - 0.04, baseY + 0.2, beltY - 0.06, nose + 0.04, nose + 0.1, colour, PAINT);
    b.add(T.box, xf(-0.1, hoodFront - 0.16, nose + 0.02, 0.9, 0.12, 0.03, 0, 0, -0.12), 0x2a2d31, SOLID);
    b.add(T.box, xf(0.12, 0.27, nose - 0.02, 1.7, 0.18, 0.12, 0, 0.14, 0.2), TRIM, SOLID);
    b.box(-0.62, hoodFront - 0.18, nose - 0.01, 0.3, 0.1, 0.04, 0x2a2d31, SOLID); // the smashed headlight
    b.box(0.62, hoodFront - 0.2, nose - 0.01, 0.3, 0.1, 0.04, HEAD_OFF, SOLID);
  } else prism(b, baseY + 0.25, hoodFront, hw - 0.005, -half, half - 0.06, hw - 0.04, -half + 0.05, half - 0.1, colour, PAINT);
  // greenhouse
  prism(b, beltY, roofY - 0.07, hw - 0.04, cab.f0, cab.r0, hw - 0.17, cab.f1, cab.r1, GLASS_TINT, GLASS);
  // roof slab and pillars
  prism(b, roofY - 0.08, roofY, hw - 0.16, cab.f1 - 0.02, cab.r1 + 0.02, hw - 0.2, cab.f1 + 0.05, cab.r1 - 0.03, colour, PAINT);
  for (const sx of [-1, 1]) {
    // B pillar (between the front and rear doors) and the rear pillar
    b.beam([sx * (hw - 0.05), beltY, -0.25], [sx * (hw - 0.15), roofY - 0.05, -0.2], 0.08, colour, PAINT);
    b.beam([sx * (hw - 0.04), beltY, cab.r0 - 0.08], [sx * (hw - 0.17), roofY - 0.05, cab.r1 - 0.02], 0.12, colour, PAINT);
    // mirrors
    b.box(sx * (hw + 0.05), beltY + 0.06, cab.f0 + 0.2, 0.1, 0.09, 0.14, colour, PAINT);
    // door lines and handles
    b.box(sx * (hw + 0.002), (baseY + beltY) / 2, 0.15, 0.01, beltY - baseY - 0.1, 0.02, TRIM, SOLID);
    b.box(sx * (hw + 0.01), beltY - 0.1, -0.15, 0.02, 0.03, 0.12, CHROME, SOLID);
    b.box(sx * (hw + 0.01), beltY - 0.1, 0.9, 0.02, 0.03, 0.12, CHROME, SOLID);
  }
  // bumpers
  b.box(0, baseY + 0.08, half - 0.02, 1.82, 0.2, 0.12, TRIM, SOLID);
  if (!crashed) {
    b.box(0, baseY + 0.08, -half + 0.02, 1.82, 0.2, 0.12, TRIM, SOLID);
    // front: grille, headlights, plate
    b.box(0, hoodFront - 0.17, -half - 0.005, 0.7, 0.14, 0.02, TRIM, SOLID);
    for (const sx of [-1, 1]) {
      b.box(sx * 0.62, hoodFront - 0.14, -half - 0.01, 0.34, 0.12, 0.04, lit ? HEAD_ON : HEAD_OFF, GLOW);
      b.box(sx * 0.82, hoodFront - 0.14, -half + 0.02, 0.06, 0.08, 0.04, INDICATOR, GLOW);
    }
    b.sign("plate", 0, baseY + 0.2, -half - 0.045, 0.11, Math.PI);
  }
  // rear lights
  for (const sx of [-1, 1]) b.box(sx * 0.68, beltY - 0.17, half + 0.0, 0.34, 0.14, 0.04, TAIL, GLOW);
  b.sign("plate", 0, baseY + 0.2, half + 0.045, 0.11);
  // a darker strip along the foot of the tailgate window; the SUV's roof bars lie flat on the roof
  b.box(0, beltY + 0.02, half - 0.06, 1.2, 0.04, 0.04, TRIM, SOLID);
  if (shape === "suv") for (const sx of [-1, 1]) b.box(sx * (hw - 0.26), roofY - 0.01, (cab.f1 + cab.r1) / 2, 0.05, 0.03, cab.r1 - cab.f1 - 0.3, TRIM, SOLID);
  if (taxi) {
    // A Badajoz taxi: all white, the city's arms on the front doors, the TAXI roof sign with its
    // green "libre" lamp (kept low: the runner's feet pass over it)
    b.boxB(0, roofY, 0.35, 0.62, 0.1, 0.24, 0xffffff, SOLID);
    b.box(0.22, roofY + 0.105, 0.35, 0.08, 0.03, 0.08, 0x3cff6a, GLOW);
    b.with(null, () => {
      b.sign("taxi", 0, roofY + 0.05, 0.35 + 0.125, 0.085, 0, 0.52);
      b.sign("taxi", 0, roofY + 0.05, 0.35 - 0.125, 0.085, Math.PI, 0.52);
      for (const sx of [-1, 1]) b.sign("taxi-escudo", sx * (hw + 0.006), (baseY + beltY) / 2 + 0.02, -0.25, 0.36, sx * Math.PI / 2);
    });
  }
  if (crashed) b.pop();
}

/**
 * A broken-down car's bonnet, up (front, -Z; hinged at the foot of the windscreen, `hingeZ`,
 * `hingeY`), over a dark engine bay. The warning triangle is the engine's: it stands on the road
 * some metres off, on the runner's side (#47), never under the car.
 */
export function brokenCarExtras(b: Builder, colour: number, hingeZ = -0.95, hingeY = 0.92): void {
  b.push(xf(0, hingeY, hingeZ, 1, 1, 1, 0.95, 0, 0));
  b.box(0, 0.0, -0.36, 1.6, 0.04, 0.72, colour, PAINT);
  b.pop();
  b.box(0, hingeY - 0.1, hingeZ - 0.45, 1.3, 0.04, 0.7, 0x2a2d31, SOLID);
}

/** Glovo's yellow (its couriers' boxes and jackets). */
const GLOVO_YELLOW = 0xffc244;
const MOTO_COLOURS =[0xd62828, 0x2a9d8f, 0xf4a261, 0x3a86ff, 0xe9c46a, 0xffffff, 0x6a4c93];

export function buildMoto(b: Builder, seed: number, lit: boolean, hazard = false): void {
  const r = makeRng(seed * 4241 + 3);
  const c = r.pick(MOTO_COLOURS);
  // even seeds: a Glovo courier (the engine gives every scooter coming towards the runner one)
  const delivery = seed % 2 === 0;
  // wheels
  for (const z of [-0.65, 0.65]) {
    b.add(T.cyl(10), xf(0, 0.24, z, 0.24, 0.13, 0.24, 0, 0, Math.PI / 2), TYRE, SOLID);
    b.add(T.cyl(8), xf(0, 0.24, z, 0.12, 0.15, 0.12, 0, 0, Math.PI / 2), CHROME, SOLID);
  }
  // body: rear cowl, footboard, front shield
  prism(b, 0.3, 0.78, 0.17, 0.05, 0.85, 0.2, 0.15, 0.75, c, PAINT);
  b.boxB(0, 0.28, -0.12, 0.3, 0.1, 0.62, TRIM, SOLID);
  prism(b, 0.3, 1.0, 0.2, -0.62, -0.45, 0.17, -0.55, -0.4, c, PAINT);
  b.box(0, 0.4, -0.66, 0.1, 0.3, 0.2, c, PAINT); // front mudguard
  // seat
  b.boxB(0, 0.78, 0.35, 0.3, 0.09, 0.6, 0x1b1b1b, SOLID);
  // steering column + handlebar + headlight
  b.beam([0, 0.95, -0.5], [0, 1.08, -0.47], 0.08, c, PAINT);
  b.beam([-0.36, 1.08, -0.45], [0.36, 1.08, -0.45], 0.04, TRIM, SOLID);
  b.box(0, 1.0, -0.56, 0.14, 0.1, 0.06, lit ? HEAD_ON : HEAD_OFF, GLOW);
  b.box(0, 0.7, 0.86, 0.14, 0.06, 0.04, TAIL, GLOW);
  if (hazard) {
    // a scooter's four indicators: either side of the front shield and of the tail
    for (const sx of [-1, 1]) {
      hazardLamp(b, sx * 0.17, 0.92, -0.6, 0.08, 0.06, 0.08);
      hazardLamp(b, sx * 0.14, 0.7, 0.86, 0.08, 0.06, 0.08);
    }
  }
  b.sign("plate", 0, 0.52, 0.87, 0.08, 0, 0.22);
  // rider: legs, torso, arms, helmet (a Glovo courier wears the company's yellow)
  const jacket = delivery ? GLOVO_YELLOW : r.pick([0x2b2d42, 0x6b705c, 0x9d0208, 0x264653]);
  const trousers = 0x283044;
  for (const sx of [-1, 1]) {
    b.beam([sx * 0.13, 0.9, 0.3], [sx * 0.15, 0.82, -0.08], 0.14, trousers, SOLID);
    b.beam([sx * 0.15, 0.82, -0.08], [sx * 0.16, 0.42, -0.12], 0.12, trousers, SOLID);
    b.box(sx * 0.16, 0.4, -0.18, 0.1, 0.08, 0.22, 0x111111, SOLID);
  }
  b.add(T.capsule(0.8, 3, 8), xf(0, 1.0, 0.22, 0.2, 0.22, 0.15, -0.2, 0, 0), jacket, SOLID);
  for (const sx of [-1, 1]) {
    b.beam([sx * 0.2, 1.1, 0.15], [sx * 0.3, 1.04, -0.42], 0.09, jacket, SOLID);
    b.sphere(sx * 0.32, 1.06, -0.45, 0.05, 0.05, 0.05, 0x111111, SOLID, 6, 4);
  }
  const helmet = r.pick([0xffffff, 0xd62828, 0x111111, 0xf4d35e, 0x3a86ff]);
  b.sphere(0, 1.17, 0.12, 0.15, 0.13, 0.16, helmet, PAINT, 10, 7);
  b.box(0, 1.15, -0.03, 0.2, 0.08, 0.03, 0x222831, GLASS);
  if (delivery) {
    // the Glovo box on the rack: yellow, the green wordmark on every side (above the rider's
    // shoulders on the front one, so it reads coming towards you)
    b.boxB(0, 0.86, 0.68, 0.56, 0.44, 0.5, GLOVO_YELLOW, SOLID);
    b.with(null, () => {
      b.sign("glovo", 0, 1.08, 0.935, 0.2, 0, 0.48);
      b.sign("glovo", 0, 1.2, 0.425, 0.16, Math.PI, 0.4);
      for (const sx of [-1, 1]) b.sign("glovo", sx * 0.285, 1.08, 0.68, 0.18, sx * Math.PI / 2, 0.43);
    });
  }
}

const LIVERIES = ["l-jamones", "l-frutas", "l-mensajeria", ""] as const;
const LIVERY_BODY: Record<string, number> = {
  "l-jamones": 0xf4ead5,
  "l-frutas": 0xffffff,
  "l-mensajeria": 0xffd23f,
  "": 0xf5f5f5,
};

export function buildVan(b: Builder, seed: number, lit: boolean, hazard = false): void {
  const livery = LIVERIES[seed % LIVERIES.length] ?? "";
  const body = LIVERY_BODY[livery] ?? 0xf5f5f5;
  const L = 5.4;
  const half = L / 2;
  const hw = 1.0;
  const top = 2.6;
  for (const z of [-1.7, 1.75]) {
    for (const x of [-0.85, 0.85]) wheel(b, x, z, 0.36, 0.26);
    b.box(0, 0.42, z, 2.0, 0.24, 0.95, TRIM, SOLID);
  }
  // cargo box + cab
  b.span(-hw, hw, 0.36, top, -1.15, half, body, PAINT);
  prism(b, 0.36, 1.25, hw, -half, -1.15, hw, -half + 0.05, -1.15, body, PAINT);
  prism(b, 1.25, top - 0.12, hw, -half + 0.05, -1.15, hw - 0.06, -1.95, -1.15, GLASS_TINT, GLASS);
  // the cab roof flush with the cargo box: one level roof from the windscreen to the back doors
  prism(b, top - 0.12, top, hw - 0.05, -1.95, -1.15, hw - 0.08, -1.9, -1.15, body, PAINT);
  for (const sx of [-1, 1]) {
    b.beam([sx * (hw - 0.02), 1.25, -half + 0.1], [sx * (hw - 0.07), top - 0.1, -1.95], 0.1, body, PAINT);
    // cab door window
    b.box(sx * (hw + 0.005), 1.75, -1.55, 0.01, 0.6, 0.6, GLASS_TINT, GLASS);
    b.box(sx * (hw + 0.07), 1.55, -2.05, 0.1, 0.22, 0.1, TRIM, SOLID);
    // sliding door line
    b.box(sx * (hw + 0.004), 1.35, -0.95, 0.01, 1.7, 0.03, 0xbbbbbb, SOLID);
    // vertical tail light cluster
    b.box(sx * 0.9, 1.0, half + 0.02, 0.14, 0.5, 0.04, TAIL, GLOW);
    b.box(sx * 0.9, 0.7, half + 0.02, 0.14, 0.1, 0.04, INDICATOR, GLOW);
    b.box(sx * 0.68, 1.38, -half - 0.01, 0.34, 0.14, 0.04, lit ? HEAD_ON : HEAD_OFF, GLOW);
  }
  if (hazard) hazardCorners(b, hw + 0.01, -half, half, 0.95, 0.7, 1.15);
  // rear doors split, bumpers, plates, grille
  b.box(0, 1.5, half + 0.01, 0.03, 2.1, 0.02, 0x999999, SOLID);
  b.box(0, 0.45, half + 0.05, 2.0, 0.22, 0.12, TRIM, SOLID);
  b.box(0, 0.45, -half - 0.03, 2.0, 0.24, 0.12, TRIM, SOLID);
  b.box(0, 1.0, -half - 0.01, 1.0, 0.2, 0.03, TRIM, SOLID);
  b.sign("plate", 0, 0.68, half + 0.03, 0.11);
  b.sign("plate", 0, 0.75, -half - 0.03, 0.11, Math.PI);
  b.box(0, top + 0.0, 0.8, 1.6, 0.02, 2.8, 0xdddddd, SOLID); // roof rib
  if (livery) {
    for (const sx of [-1, 1]) b.sign(livery, sx * (hw + 0.012), 1.55, 0.75, 1.0, sx * Math.PI / 2, 3.4);
    b.sign(livery, 0, 1.75, half + 0.025, 0.55, 0, 1.75);
    b.sign(livery, 0, 1.0, -half - 0.035, 0.3, Math.PI, 0.9);
  }
}

/** Tubasa's pistachio green (the livery since 2009) and the black of its glazing band and front. */
const TUBASA_GREEN = 0xb3d234;
const TUBASA_BLACK = 0x1a1d21;
/** Real Tubasa lines (front display, rear number). */
const BUS_LINES = [["led-5", "led-n5"], ["led-3", "led-n3"], ["led-6", "led-n6"], ["led-2", "led-n2"]] as const;

/** A Tubasa city bus (a low-floor MAN Lion's City as Badajoz runs them). */
export function buildBus(b: Builder, seed: number, lit: boolean, look: "none" | "hazard" | "doors-open" = "none"): void {
  const doorsOpen = look === "doors-open";
  const L = 11;
  const half = L / 2;
  const hw = 1.25;
  const top = OBSTACLE_DEFS.bus.yMax;
  const green = TUBASA_GREEN;
  const black = TUBASA_BLACK;
  const [line, lineNo] = BUS_LINES[seed % BUS_LINES.length] ?? BUS_LINES[0];
  for (const z of [-3.3, 3.0]) {
    for (const x of [-1.05, 1.05]) wheel(b, x, z, 0.48, 0.3);
    b.box(0, 0.55, z, 2.52, 0.24, 1.2, TRIM, SOLID);
  }
  // body: green all over, a black band through the windows
  b.span(-hw, hw, 0.32, 1.15, -half, half, green, PAINT);
  b.span(-hw, hw, 1.15, top - 0.2, -half, half, black, PAINT);
  // (the roof sits on the band: no coplanar tops for the runner to stand on)
  b.span(-hw, hw, top - 0.2, top, -half, half, green, PAINT);
  // side window band (dark glass) with pillars
  for (const sx of [-1, 1]) {
    b.box(sx * (hw + 0.01), 1.95, 0.4, 0.02, 1.0, L - 2.4, 0x26323f, GLASS);
    for (let k = 0; k < 7; k++) b.box(sx * (hw + 0.02), 1.95, -4.4 + k * 1.55 + 0.6, 0.02, 1.0, 0.1, black, PAINT);
    // the operator's name on the green below the windows, and the line number by the front door
    b.with(null, () => {
      b.sign("tubasa", sx * (hw + 0.025), 0.8, 1.6, 0.5, sx * Math.PI / 2, 2.0);
      b.sign(lineNo, sx * (hw + 0.025), 2.3, -3.3, 0.42, sx * Math.PI / 2);
    });
  }
  // doors on the right side (+X): dark glass panels
  for (const z of [-4.5, -0.5]) {
    if (doorsOpen) {
      // folded-open door leaves and the lit interior step
      b.box(hw + 0.02, 1.4, z, 0.02, 2.1, 1.1, 0x0b0f14, SOLID);
      for (const dz of [-0.62, 0.62]) b.box(hw + 0.08, 1.4, z + dz, 0.04, 2.0, 0.12, 0x1b2733, GLASS);
      b.box(hw - 0.2, 0.42, z, 0.45, 0.06, 1.0, 0xffe9b0, GLOW);
    } else b.box(hw + 0.03, 1.4, z, 0.02, 2.1, 1.1, 0x1b2733, GLASS);
  }
  // front: big windscreen in a black mask, LED display, lights
  b.span(-hw + 0.08, hw - 0.08, 1.2, top - 0.42, -half - 0.02, -half, 0x26323f, GLASS);
  b.span(-hw + 0.1, hw - 0.1, top - 0.4, top - 0.04, -half - 0.02, -half, 0x111111, SOLID);
  b.with(null, () => b.sign(line, 0, top - 0.22, -half - 0.025, 0.34, Math.PI, 2.3));
  for (const sx of [-1, 1]) {
    b.box(sx * 0.95, 0.75, -half - 0.01, 0.4, 0.16, 0.04, lit ? HEAD_ON : HEAD_OFF, GLOW);
    b.box(sx * 1.0, 1.0, half + 0.01, 0.18, 0.5, 0.04, TAIL, GLOW);
    b.box(sx * 1.0, 0.68, half + 0.01, 0.18, 0.12, 0.04, INDICATOR, GLOW);
  }
  b.sign("plate", 0, 0.55, -half - 0.03, 0.11, Math.PI);
  // at its stop (or broken down) the bus blinks its hazard lights, front and rear
  if (look !== "none") hazardCorners(b, hw + 0.01, -half, half, 0.95, 0.68, 1.3);
  // rear: small window, engine grille, display, plate
  b.box(0, 2.25, half + 0.01, 2.0, 0.7, 0.02, 0x26323f, GLASS);
  b.with(null, () => b.sign(lineNo, 0, top - 0.25, half + 0.02, 0.4));
  for (let k = 0; k < 5; k++) b.box(0, 1.2 + k * 0.1, half + 0.015, 1.4, 0.04, 0.02, 0x555555, SOLID);
  b.sign("plate", 0, 0.62, half + 0.03, 0.11);
  b.box(0, 0.42, half + 0.05, 2.5, 0.18, 0.1, TRIM, SOLID);
  b.box(0, 0.42, -half - 0.05, 2.5, 0.18, 0.1, TRIM, SOLID);
  // roof: A/C units and hatch, flush panels (the runner's feet stay on the roof plane)
  b.span(-0.8, 0.8, top, top + 0.025, -2.6, -0.4, 0xd9dadc, SOLID);
  b.span(-0.6, 0.6, top, top + 0.025, 1.6, 2.8, 0xd9dadc, SOLID);
  for (let k = 0; k < 4; k++) b.span(-0.7, 0.7, top + 0.025, top + 0.03, -2.4 + k * 0.5, -2.25 + k * 0.5, 0x8a8d91, SOLID);
  b.span(-0.35, 0.35, top, top + 0.02, 3.6, 4.3, 0x3c4650, GLASS);
}

export function buildRampTruck(b: Builder, seed: number): void {
  const L = 7;
  const half = L / 2;
  const H = 3.1;
  const W = 2.4;
  const slope = Math.atan2(H, L);
  const cabColour = [0xe76f51, 0x2a9d8f, 0x3a86ff, 0xe63946][seed % 4] ?? 0xe76f51;
  const rampY = (z: number): number => (H * (half - z)) / L;
  // wheels: two rear axles and the cab axle
  for (const z of [1.0, -0.1, -2.7]) for (const x of [-0.95, 0.95]) wheel(b, x, z, 0.45, 0.34);
  // chassis
  b.span(-0.6, 0.6, 0.5, 0.85, -3.4, 1.0, TRIM, SOLID);
  // cab at the -Z end, under the top of the ramp
  b.span(-1.15, 1.15, 0.55, 2.05, -half + 0.05, -1.7, cabColour, PAINT);
  b.span(-1.1, 1.1, 1.3, 1.95, -half + 0.03, -half + 0.07, 0x2c3e50, GLASS);
  for (const sx of [-1, 1]) {
    b.box(sx * 1.16, 1.6, -2.65, 0.02, 0.6, 0.9, 0x2c3e50, GLASS);
    b.box(sx * 0.75, 0.85, -half - 0.0, 0.36, 0.16, 0.06, HEAD_OFF, SOLID);
    b.box(sx * 1.16, 1.6, -3.0, 0.06, 0.3, 0.08, TRIM, SOLID);
  }
  b.box(0, 0.62, -half + 0.02, 2.3, 0.2, 0.1, TRIM, SOLID);
  b.sign("plate", 0, 0.62, -half - 0.01, 0.11, Math.PI);
  // ramp deck: a thick slab from the ground (+Z end) up to H (-Z end)
  const t = 0.14;
  const hw = W / 2 - 0.08;
  const deck: V3[] = [
    [-hw, -t, half], [hw, -t, half], [hw, H - t, -half], [-hw, H - t, -half],
    [-hw, 0.0, half], [hw, 0.0, half], [hw, H, -half], [-hw, H, -half],
  ];
  b.hexa(deck, 0xffcf1a, SOLID, false);
  // bold black chevrons on the yellow deck pointing uphill (towards -Z): "go up here", read from
  // two seconds away. Flat-colour quads in the deck's plane (no texture, no extra draw call).
  const len = Math.hypot(H, L);
  b.push(xf(0, H / 2 + 0.012 * Math.cos(slope), 0.012 * Math.sin(slope), 1, 1, 1, -(Math.PI / 2 - slope), 0, 0));
  const arm = hw - 0.12;
  for (let k = 0; k < 4; k++) {
    // apex at y (local +y is uphill), arms down to the deck's edges
    const y = -len / 2 + 1.9 + k * 1.75;
    for (const sx of [-1, 1]) b.quad(xf(sx * (arm / 2 - 0.15), y - arm / 2 + 0.15, 0, 0.42, arm * Math.SQRT2, 1, 0, 0, (sx * Math.PI) / 4), 0x161616, SOLID);
  }
  b.pop();
  // side rails along the ramp + support posts
  for (const sx of [-1, 1]) {
    b.beam([sx * (W / 2 - 0.04), 0.05, half - 0.2], [sx * (W / 2 - 0.04), H - 0.07, -half + 0.05], 0.1, 0xe63946, SOLID);
    for (const z of [-1.4, 0.0, 1.4]) {
      b.beam([sx * 0.95, 0.8, z], [sx * 0.95, rampY(z) - 0.1, z], 0.12, 0x6c757d, SOLID);
    }
    // amber beacons on the cab front
    // (it always stands in the lane: they blink with every stopped vehicle's hazard lights)
    hazardLamp(b, sx * 0.95, 1.95, -half, 0.14, 0.12, 0.06);
    // tail lights low at the ramp foot
    b.box(sx * 1.05, 0.16, half - 0.05, 0.2, 0.08, 0.04, TAIL, GLOW);
  }
  // steel lip at the foot of the ramp
  b.span(-hw, hw, 0.0, 0.03, half - 0.05, half, 0x9aa0a6, SOLID);
  // hydraulic rams
  for (const sx of [-0.5, 0.5]) b.beam([sx, 0.85, -0.6], [sx, rampY(-0.6) - 0.12, -1.1], 0.1, 0xb0b0b0, SOLID);
}

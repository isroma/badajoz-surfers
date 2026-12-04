/**
 * Plain data produced by the track generator and consumed by the simulation and the scene, and
 * the trajectories of moving vehicles. Pure.
 *
 * Traffic lives in track space and is a function of the runner's distance `p`, not of time: a
 * vehicle's centre is `d0 + k * (d0 - p)` (k > 0 drives towards the runner at k times the
 * runner's speed, k < 0 drives away from it at |k| times its speed). This makes every meeting
 * point exact whatever the runner's real speed (patinete, stumbles, slow-mo), keeps the solver and
 * the bots deterministic, and means a vehicle is, for collisions, equivalent to a static
 * obstacle occupying a fixed stretch of the runner's distance (its "footprint").
 */
import { OBSTACLE_DEFS, type ObstacleKind, type ObstacleVariant, type PickupKind } from "../contracts";

/** Visual flavour of a vehicle that is not driving (the art may read it from `userData.role`). */
export type VehicleRole = "parked" | "lights" | "bus-stop" | "broken";

/**
 * The stopped look the art draws for a spawn, never for one that moves: a broken-down (or crashed)
 * "coche", a "bus" at its stop, and every other vehicle standing in a lane on its hazard lights
 * (#47: none may look parked). Undefined: not a vehicle, or giving way at a zebra (brake lights).
 */
export function obstacleVariant(spawn: Pick<ObstacleSpawn, "kind" | "k" | "role">, yielding = false): ObstacleVariant | undefined {
  // Every vehicle standing in a lane shows why (hazard lamps, a breakdown, open doors): one that
  // just sits there with brake lights reads as a parked car in the road.
  if (spawn.k !== 0 || !OBSTACLE_DEFS[spawn.kind].vehicle) return undefined;
  if (spawn.role === "broken" && spawn.kind === "coche") return "broken";
  if (spawn.role === "bus-stop" && spawn.kind === "bus") return "doors-open";
  // The one stopped vehicle with no hazard lamps: waiting at a zebra for someone who is crossing
  // (`yielding`: the world puts that person at the crossing; playtest of 4 December 2026).
  if (yielding && spawn.role === "lights") return undefined;
  return "hazard";
}

export interface ObstacleSpawn {
  id: number;
  kind: ObstacleKind;
  /** Lane index in the layout at `d` (full-width obstacles: the lane nearest the road centre). */
  lane: number;
  /** Lateral centre of the box (track space, metres). */
  x: number;
  /** Full-width obstacles: the width they cover (all lanes). Others use OBSTACLE_DEFS. */
  span?: number;
  /**
   * Distance where the runner's centre meets the box centre (the meeting point). Static
   * obstacles: their centre. Used for sorting and windowing.
   */
  d: number;
  /** Moving vehicles: see the module comment (0 = static). */
  k: number;
  /** Moving vehicles: free-flow meeting distance (defaults to `d`; differs when it stops). */
  d0?: number;
  /**
   * Same-direction vehicles: centre distance where they brake to a halt (a traffic light, the
   * back of a queue). They decelerate smoothly over the last BRAKE_DISTANCE metres.
   */
  stop?: number;
  /** Same-direction vehicles that stop: the stop line (signal, crossing, zone light) they queue at. */
  stopLine?: number;
  /** Variant seed for the art. */
  seed: number;
  /** Parked vehicles may face away from the runner (visual only, the box is symmetric). */
  flipped: boolean;
  /** Not driving: why (visual only). */
  role?: VehicleRole;
  /**
   * Moving vehicles on a lane that changes flow at a boundary (an oncoming lane that becomes a
   * ring lane): the vehicle exists only while its centre is short of this distance; it comes out
   * of (or turns off at) that boundary, behind the splitter island, never through it.
   */
  beyond?: number;
}

export interface PickupSpawn {
  id: number;
  /** For "letra" the engine decides which letter to show when it appears. */
  kind: PickupKind;
  lane: number;
  /** Lateral position (track space). */
  x: number;
  /** Where the runner meets it (its position, or where it is when met if it rides a vehicle). */
  d: number;
  /** Height of the pickup centre above the road. */
  y: number;
  /** Rides on a moving vehicle's roof: `off` metres from its centre. */
  ride?: { spawn: Trajectory; off: number };
}

/** Metres of free-flow travel over which a stopping vehicle brakes (it covers half of it). */
export const BRAKE_DISTANCE = 7;

/** Centre distance of an obstacle when the runner is at `p`. */
export function obstacleCentre(spawn: Trajectory, p: number): number {
  const k = spawn.k;
  if (k === 0) return spawn.d;
  const base = spawn.d0 ?? spawn.d;
  const free = base + k * (base - p);
  const stop = spawn.stop;
  if (stop === undefined || k > 0) return free;
  // Smooth halt: C1 quadratic blend from free flow to standing at `stop`.
  const L = BRAKE_DISTANCE / 2;
  const e = stop - free;
  if (e >= L) return free;
  if (e <= -L) return stop;
  return stop - ((e + L) * (e + L)) / (4 * L);
}

/** d(centre)/d(runner distance): the vehicle's world speed as a fraction of the runner's (signed, +forward). */
export function obstacleRate(spawn: Trajectory, p: number): number {
  if (spawn.k === 0) return 0;
  const h = 0.05;
  return (obstacleCentre(spawn, p + h) - obstacleCentre(spawn, p - h)) / (2 * h);
}

/**
 * Runner distance at which the runner's centre meets the vehicle's centre. `c(p) - p` is
 * strictly decreasing (vehicles are slower than the runner), so bisection is exact.
 */
export function meetingPoint(spawn: Trajectory): number {
  if (spawn.k === 0) return spawn.d;
  const base = spawn.d0 ?? spawn.d;
  let lo = base - 4000;
  let hi = base + 4000;
  for (let i = 0; i < 64; i++) {
    const mid = (lo + hi) / 2;
    if (obstacleCentre(spawn, mid) - mid > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Runner distance at which the vehicle centre is `ahead` metres ahead of the runner (negative = behind). */
export function whenAhead(spawn: Trajectory, ahead: number): number {
  const base = spawn.d0 ?? spawn.d;
  let lo = base - 4000;
  let hi = base + 4000;
  for (let i = 0; i < 64; i++) {
    const mid = (lo + hi) / 2;
    if (obstacleCentre(spawn, mid) - mid > ahead) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The fields that define where an obstacle is. */
export type Trajectory = Pick<ObstacleSpawn, "d" | "k" | "d0" | "stop"> & { beyond?: number };

/** Runner distance at which the vehicle's centre is at `c` (monotonic in p for a moving vehicle). */
export function whenCentre(spawn: Trajectory, c: number): number {
  const base = spawn.d0 ?? spawn.d;
  let lo = base - 4000;
  let hi = base + 4000;
  // k > 0 comes towards the runner (centre falls as p grows); k < 0 drives on (centre grows).
  const falling = spawn.k > 0;
  for (let i = 0; i < 64; i++) {
    const mid = (lo + hi) / 2;
    const at = obstacleCentre(spawn, mid);
    if (falling ? at > c : at < c) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Distance of a pickup when the runner is at `p`. */
export function pickupD(pk: PickupSpawn, p: number): number {
  return pk.ride ? obstacleCentre(pk.ride.spawn, p) + pk.ride.off : pk.d;
}

/**
 * The stretch of runner distance where the runner's box overlaps the obstacle lengthwise, shrunk
 * by the runner's half depth on both sides so a static obstacle's footprint is its own length.
 */
export function footprint(spawn: Trajectory, length: number, halfDepth: number): [number, number] {
  const half = length / 2;
  if (spawn.k === 0) return [spawn.d - half, spawn.d + half];
  if (spawn.stop === undefined) {
    // Free flow: closed form (exact).
    const base = spawn.d0 ?? spawn.d;
    const e = (half + halfDepth) / (1 + spawn.k) - halfDepth;
    return [base - e, base + e];
  }
  return [whenAhead(spawn, half + halfDepth) + halfDepth, whenAhead(spawn, -(half + halfDepth)) - halfDepth];
}

/** Bellotas always come in a line or an arc of at least this many (#47: never a stray one or two). */
export const MIN_BELLOTAS = 3;
/** Two bellotas belong to the same line when this close along the run (m)... */
const LINE_GAP = 4.5;
/** ...and laterally (m: the same lane). */
const LINE_SIDE = 1;

/** Do two bellotas belong to the same line or arc (same lane, close, riding the same vehicle or none)? */
function sameLine(a: PickupSpawn, b: PickupSpawn): boolean {
  if (a.ride?.spawn !== b.ride?.spawn) return false;
  const along = a.ride && b.ride ? Math.abs(a.ride.off - b.ride.off) : Math.abs(a.d - b.d);
  return along <= LINE_GAP && Math.abs(a.x - b.x) <= LINE_SIDE;
}

/**
 * The bellotas of `batch` that would stand in a group of fewer than MIN_BELLOTAS, counting the
 * bellotas already placed (`placed`, sorted by d but maybe with a short unsorted tail) that line
 * up with them. Pure.
 */
export function strayBellotas(placed: readonly PickupSpawn[], batch: readonly PickupSpawn[]): Set<PickupSpawn> {
  const fresh = batch.filter((p) => p.kind === "bellota");
  if (fresh.length === 0) return new Set();
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of fresh) {
    lo = Math.min(lo, p.d);
    hi = Math.max(hi, p.d);
  }
  const near: PickupSpawn[] = [];
  for (let i = placed.length - 1, seen = 0; i >= 0 && seen < 400; i--, seen++) {
    const p = placed[i];
    if (p && p.kind === "bellota" && (p.ride !== undefined || (p.d >= lo - 2 * LINE_GAP && p.d <= hi + 2 * LINE_GAP))) near.push(p);
  }
  const all = [...fresh, ...near];
  const root = all.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (root[r] !== r) r = root[r] ?? r;
    return r;
  };
  for (let i = 0; i < all.length; i++) {
    const a = all[i];
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j];
      if (a && b && sameLine(a, b)) root[find(i)] = find(j);
    }
  }
  const size = new Map<number, number>();
  for (let i = 0; i < all.length; i++) size.set(find(i), (size.get(find(i)) ?? 0) + 1);
  const out = new Set<PickupSpawn>();
  fresh.forEach((p, i) => {
    if ((size.get(find(i)) ?? 0) < MIN_BELLOTAS) out.add(p);
  });
  return out;
}

/** A line of bellotas on the ground is at most this long (playtest of 4 December 2026: min 3, max 9 in a row). */
export const MAX_BELLOTAS = 9;
/**
 * The bellotas of `batch` that would make a ground line longer than MAX_BELLOTAS, counting the
 * bellotas already placed around them: once a line is full, the next fresh ones are left out
 * until the gap is wide enough to start a new line. Pure.
 */
export function overlongBellotas(placed: readonly PickupSpawn[], batch: readonly PickupSpawn[]): Set<PickupSpawn> {
  const out = new Set<PickupSpawn>();
  const fresh = batch.filter((p) => p.kind === "bellota" && p.ride === undefined);
  if (fresh.length === 0) return out;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of fresh) {
    lo = Math.min(lo, p.d);
    hi = Math.max(hi, p.d);
  }
  const reach = (MAX_BELLOTAS + 2) * LINE_GAP;
  const isFresh = new Set<PickupSpawn>(fresh);
  const all: PickupSpawn[] = [...fresh];
  for (let i = placed.length - 1, seen = 0; i >= 0 && seen < 600; i--, seen++) {
    const p = placed[i];
    if (p && p.kind === "bellota" && p.ride === undefined && p.d >= lo - reach && p.d <= hi + reach) all.push(p);
  }
  // lines and arcs: chains of neighbours (a trail may drift from one lane to the next)
  all.sort((x, y) => x.d - y.d);
  const root = all.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (root[r] !== r) r = root[r] ?? r;
    return r;
  };
  for (let i = 0; i < all.length; i++) {
    const p = all[i];
    for (let j = i + 1; j < all.length; j++) {
      const q = all[j];
      if (!p || !q || q.d - p.d > LINE_GAP) break;
      if (sameLine(p, q)) root[find(i)] = find(j);
    }
  }
  const groups = new Map<number, PickupSpawn[]>();
  all.forEach((p, i) => {
    const k = find(i);
    const g = groups.get(k);
    if (g) g.push(p);
    else groups.set(k, [p]);
  });
  for (const g of groups.values()) {
    const already = g.filter((p) => !isFresh.has(p)).length;
    if (already > 0) {
      // joining bellotas that are already down: only as many as still fit in their line
      let room = Math.max(0, MAX_BELLOTAS - already);
      for (const p of g) {
        if (!isFresh.has(p)) continue;
        if (room > 0) room--;
        else out.add(p);
      }
      continue;
    }
    // a fresh line: MAX_BELLOTAS, a gap, MAX_BELLOTAS...
    let run = 0;
    let last = -Infinity;
    for (const p of g) {
      if (p.d - last > LINE_GAP) run = 0;
      if (run >= MAX_BELLOTAS) {
        out.add(p);
        continue;
      }
      run++;
      last = p.d;
    }
  }
  return out;
}

/** `batch` without its stray bellotas and without what would make a line too long. Pure. */
export function withoutStrays<T extends PickupSpawn>(placed: readonly PickupSpawn[], batch: readonly T[], cap = true): T[] {
  // (`cap` off: the lines in the air on a stork flight, which are one long ribbon to follow)
  const long = cap ? overlongBellotas(placed, batch) : new Set<PickupSpawn>();
  const capped = long.size === 0 ? [...batch] : batch.filter((p) => !long.has(p));
  const stray = strayBellotas(placed, capped);
  return stray.size === 0 ? capped : capped.filter((p) => !stray.has(p));
}

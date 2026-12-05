/**
 * Gameplay tuning constants and the deterministic speed/difficulty curves, plus the zone schedule.
 * Pure: no three.js. Distances are metres along the run (distance = -z), times seconds.
 */
import { ZONES, type ZoneDef } from "../contracts";
import { onCourse, tableAt, type Course } from "./course";

// --- Simulation -------------------------------------------------------------------------------
export const TICK_RATE = 120;
export const TICK = 1 / TICK_RATE;

// --- Runner physics ---------------------------------------------------------------------------
// Target feel (verified in player.test.ts):
// - jump: snappy rise, a slightly floaty ~80 ms apex, a faster fall; feet ≈ 1.75 m (zapatillas
//   ≈ 3.6 m) with ≈ 0.63 s of airtime (≈ 0.88 s super). No hold-to-jump-higher.
// - lane change 0.22-0.24 s on a 3-3.3 m lane (0.34 s across a 5 m median), ease-in-out.
// - roll 0.65 s, the hitbox is low from the first tick.
/** Gravity while rising. */
export const GRAVITY = 32;
/** Gravity scale in the apex band (|vy| < APEX_BAND) and while falling. */
export const APEX_GRAVITY_SCALE = 0.55;
export const FALL_GRAVITY_SCALE = 1.75;
/** Seconds spent in the floaty apex band. */
export const APEX_TIME = 0.08;
export const APEX_BAND = (GRAVITY * APEX_GRAVITY_SCALE * APEX_TIME) / 2;
export const JUMP_HEIGHT = 1.75;
export const SUPER_JUMP_HEIGHT = 3.6;
/** Take-off speed that peaks at `height` with the asymmetric gravity. */
export function jumpVelocityFor(height: number): number {
  const a = APEX_BAND;
  const apexGain = (a * a) / (2 * GRAVITY * APEX_GRAVITY_SCALE);
  return Math.sqrt(2 * GRAVITY * (height - apexGain) + a * a);
}
export const JUMP_VELOCITY = jumpVelocityFor(JUMP_HEIGHT); // ≈ 10.56 m/s
export const SUPER_JUMP_VELOCITY = jumpVelocityFor(SUPER_JUMP_HEIGHT); // ≈ 15.17 m/s
/** Gravity for a vertical speed (asymmetric jump). */
export function gravityFor(vy: number): number {
  if (vy > APEX_BAND) return GRAVITY;
  if (vy > -APEX_BAND) return GRAVITY * APEX_GRAVITY_SCALE;
  return GRAVITY * FALL_GRAVITY_SCALE;
}
/** Height of a jump from the ground `t` seconds after take-off (closed form, may go negative). */
export function jumpHeightAt(t: number, v0 = JUMP_VELOCITY): number {
  const a = APEX_BAND;
  const g1 = GRAVITY;
  const g2 = GRAVITY * APEX_GRAVITY_SCALE;
  const g3 = GRAVITY * FALL_GRAVITY_SCALE;
  const t1 = (v0 - a) / g1;
  if (t <= t1) return v0 * t - 0.5 * g1 * t * t;
  const h1 = v0 * t1 - 0.5 * g1 * t1 * t1;
  const t2 = (2 * a) / g2;
  if (t <= t1 + t2) {
    const u = t - t1;
    return h1 + a * u - 0.5 * g2 * u * u;
  }
  const u = t - t1 - t2;
  return h1 - a * u - 0.5 * g3 * u * u;
}
/** Seconds from take-off to the apex. */
export function jumpApexTime(v0 = JUMP_VELOCITY): number {
  return (v0 - APEX_BAND) / GRAVITY + APEX_TIME / 2;
}
/** Seconds in the air for a jump from and back to the same height. */
export function jumpAirtime(v0 = JUMP_VELOCITY): number {
  const a = APEX_BAND;
  const g3 = GRAVITY * FALL_GRAVITY_SCALE;
  const t1 = (v0 - a) / GRAVITY;
  const t2 = (2 * a) / (GRAVITY * APEX_GRAVITY_SCALE);
  const h = jumpHeightAt(t1 + t2, v0);
  return t1 + t2 + (-a + Math.sqrt(a * a + 2 * g3 * h)) / g3;
}
export const MAX_FALL_SPEED = 30;
export const FAST_FALL_SPEED = 22;
/** Lane change over a normal lane (≤ 3 m); longer across wider gaps (see laneChangeTime). */
export const LANE_CHANGE_TIME = 0.22;
export const ROLL_TIME = 0.65;
export const COYOTE_TIME = 0.1;
export const JUMP_BUFFER_TIME = 0.15;
/** Landing or running onto a walkable top this far above the feet still snaps up. */
export const STEP_UP = 0.35;

// Runner hitbox (slightly smaller than the visual body: forgiving).
export const RUNNER_HALF_WIDTH = 0.3;
export const RUNNER_HALF_DEPTH = 0.2;
export const STAND_HEIGHT = 1.75;
export const ROLL_HEIGHT = 0.75;
// Obstacle boxes are shrunk a little too.
export const OBSTACLE_SHRINK_X = 0.1;
export const OBSTACLE_SHRINK_TOP = 0.05;
/** Clipping an obstacle by less than this (feet below its top, or head above its bottom) is a stumble, not a crash. */
export const MARGINAL_CLIP = 0.3;

// --- Run: the difficulty curve ----------------------------------------------------------------
// The run gets harder mostly by what stands in the way, not by speed (the owner, 5 December 2026:
// "difficulty doesnt go with speed but objects"): the speed rises gently, the density quickly.
// Everything that makes the run harder is driven by distance (never reset at a new lap) through
// these knobs: the planned speed, and a 0..1 difficulty that sets the row and pattern gaps, the
// reaction window, how often a row forces a jump or a roll, and the number of rows per pattern.

/** Planned speed (m/s) by distance before the plateau: a ramp felt within the first minute. */
export const SPEED_RAMP: readonly (readonly [number, number])[] = [[0, 12], [1000, 14.5], [3000, 17]];
export const START_SPEED = 12;
/**
 * Past the ramp the speed approaches SPEED_PLATEAU over SPEED_PLATEAU_SCALE m. (Lap 4's speed
 * sizes the lane blends, lanes.ts GEOMETRY_LAP: 23.5 + 3 × LAP_SPEED_BONUS keeps it.)
 */
export const SPEED_PLATEAU = 19;
export const SPEED_PLATEAU_SCALE = 4000;
/** Each completed lap adds this much (eased in over LAP_BONUS_EASE m)... */
export const LAP_SPEED_BONUS = 1;
/** ...up to a cap that rises by lap: SPEED_CAP + SPEED_CAP_PER_LAP × laps, never over SPEED_MAX. */
export const SPEED_CAP = 20;
export const SPEED_CAP_PER_LAP = 1.5;
export const SPEED_MAX = 34;

/** Difficulty (0..1) by distance: a quarter from the start (#47), rising into lap 2, 1 from 10 km. */
export const DIFFICULTY_RAMP: readonly (readonly [number, number])[] = [[0, 0.3], [400, 0.5], [1500, 0.75], [3500, 0.92], [6000, 1]];
/** Rows that force a jump or a roll (street-wide barriers, blocked neighbours) from this difficulty (from the start, after the opening)... */
export const FORCED_FROM = 0.2;
/** ...and two forced actions in sequence (a fair gap apart) from this one (≈ 1.6 km). */
export const DOUBLE_FORCED_FROM = 0.5;
/**
 * Where the route turns faster than this (rad/s of heading at the planned speed: a bend, a
 * roundabout arc) no row forces a jump or a roll, nor within a reaction's running of it
 * (track.ts nearBend): on a turn the runner only steers (#47, playtest of 4 December).
 */
export const BEND_YAW = 0.25;
/**
 * A roof route may wall every ground lane (the ramp onto the roofs is the way through, #42) with
 * chance ROOF_ONLY_GAIN × difficulty, from FORCED_FROM and once the run has shown a roof route
 * with an open lane beside it.
 */
export const ROOF_ONLY_GAIN = 0.6;
/** Patterns that force a jump or a roll weigh 1 + FORCED_WEIGHT_GAIN × difficulty times more... */
export const FORCED_WEIGHT_GAIN = 4;
/** ...and single-obstacle filler 1 − FILLER_WEIGHT_DROP × difficulty times as much. */
export const FILLER_WEIGHT_DROP = 0.8;
/** Seconds between forced actions on the intended line, at difficulty 0 and 1. */
export const REACTION_EASY = 0.65;
export const REACTION_HARD = 0.5;
/** Extra seconds between rows at difficulty 0 (none at 1: rows come down to the reaction window). */
export const ROW_BREATH = 0.3;
/**
 * A breathing pause of PATTERN_BREATH s after a pattern longer than LONG_PATTERN s (a hard run of
 * rows), and a random extra up to PATTERN_JITTER s after every pattern (both shrink to a third at
 * difficulty 1).
 */
export const PATTERN_BREATH = 0.35;
export const LONG_PATTERN = 2.5;
export const PATTERN_JITTER = 0.2;

/**
 * No lane goes longer than this (s, at the cursor) without something standing in it: the next
 * pattern must use it (track.ts), so a runner who keeps to one lane still meets things.
 */
export const LANE_QUIET = 2;
export const PATINETE_SPEED_FACTOR = 1.25;
export const STUMBLE_SLOWDOWN = 0.65; // speed factor right after a stumble, recovers over ~1 s
/**
 * A second stumble within this many seconds = caught. It matches what the screen shows: the
 * waiter is in frame at the runner's heels for this long (see the chaser constants below).
 */
export const STUMBLE_WINDOW = 4.5;
/**
 * The waiter after a stumble (chaser.ts). From far behind he starts just out of sight (behind the
 * camera) and runs in with a cubic ease-out, planned so he comes into frame ENTER_TIME s after the
 * stumble at ENTER_SPEED m/s faster than the runner (in wide and narrow streets alike), then slows
 * to the heels. He stays at the heels until STUMBLE_WINDOW ends, then falls back over
 * FALL_BACK_TIME with a cubic ease-in (slowly at first: he leaves the frame about 1.1 s later).
 * On screen about 5 s in all. ENTRY caps where he starts after a crash or a grab.
 */
export const CHASER_ENTER_TIME = 0.55;
export const CHASER_ENTER_SPEED = 3.3;
export const CHASER_ENTRY = 7.6;
export const CHASER_FALL_BACK_TIME = 2.4;
/**
 * The catch (a second stumble): the waiter closes the last gap in at least CATCH_REACH_TIME (more
 * from further back) while the runner stumbles to a stop, his hand lands on the runner's shoulder
 * as the runner stops, and the camera holds on the two for CATCH_HOLD before the game-over screen.
 */
export const CATCH_REACH_TIME = 0.45;
export const CATCH_HOLD = 1.4;
/**
 * The start of a run: the waiter, out of the bar, chases right behind the runner (CHASER_START_GAP
 * m back, a little to the side) for CHASER_START_TIME s after "¡Ya!", then drops back out of
 * frame over CHASER_START_FALL_BACK s (eased in and out): the escape reads as an escape (#47).
 */
export const CHASER_START_GAP = 3.0;
export const CHASER_START_TIME = 4.5;
export const CHASER_START_FALL_BACK = 3;
/** Metres behind the heels the HUD chase meter covers: full at the heels, "hot" (0.6) about where he enters the frame. */
export const CHASER_METER_RANGE = 4.4;
/** Metres the waiter runs to one side of the runner's path at the heels (a third of a lane), so he never hides the runner. */
export const CHASER_SIDE_OFFSET = 0.9;
export const SHIELD_INVULNERABLE_TIME = 1.2;
export const MAGNET_RADIUS = 6;
/**
 * Where the "iman" (the vacuum cleaner, #47) pulls bellotas to: its floor nozzle on the street
 * ahead of the runner and a little to its right (metres ahead of, to the right of and above the
 * feet, as the art holds it), taken when they get within `swallow` of it.
 */
export const VACUUM_PULL = { ahead: 1.5, side: 0.82, up: 0.1, swallow: 0.25 } as const;

// Stork flight ("ciguena").
export const FLIGHT_SPEED_FACTOR = 1.15;
/** Seconds to rise to FLIGHT_HEIGHT, and to glide back down at the end of the flight. */
export const FLIGHT_RISE_TIME = 0.6;
export const FLIGHT_DESCENT_TIME = 1.2;
/** No stork before this distance. */
export const FLIGHT_MIN_DISTANCE = 400;

// --- Course: lap length and zone limits (the real route's once a course is installed) ---------
/** Length of one lap ("vuelta"). Live binding: the real route's once `setCourse` ran. */
export let LAP_LENGTH = ZONES.reduce((sum, zone) => sum + zone.length, 0);
/** Zone limits within a lap, in ZONES order. */
let ZONE_STARTS: number[] = [];
let ZONE_ENDS: number[] = [];
function useZones(lapLength: number, limits: readonly { id: string; fromS: number; toS: number }[] | null): void {
  LAP_LENGTH = lapLength;
  ZONE_STARTS = [];
  ZONE_ENDS = [];
  let acc = 0;
  for (const zone of ZONES) {
    const real = limits?.find((z) => z.id === zone.id);
    ZONE_STARTS.push(real ? real.fromS : acc);
    ZONE_ENDS.push(real ? real.toS : acc + zone.length);
    acc += zone.length;
  }
}
useZones(LAP_LENGTH, null);
/** The installed course (for the pace through bends). */
let paceCourse: Course | null = null;
onCourse((c) => (paceCourse = c));
onCourse((c) => useZones(c ? c.lapLength : ZONES.reduce((sum, zone) => sum + zone.length, 0), c ? c.zones : null));

/** Lap ("vuelta", 1-based) at a distance. */
export function lapAt(distance: number): number {
  return Math.max(1, Math.floor(distance / LAP_LENGTH) + 1);
}

/** Piecewise-linear lookup in a sorted [x, y] table (clamped at both ends). */
function lookup(table: readonly (readonly [number, number])[], x: number): number {
  const first = table[0];
  if (!first || x <= first[0]) return first ? first[1] : 0;
  for (let i = 1; i < table.length; i++) {
    const a = table[i - 1]!;
    const b = table[i]!;
    if (x <= b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  }
  return table[table.length - 1]![1];
}

/**
 * Planned running speed (without power-ups) at a distance: 12 m/s at the start, 18 by 1 km, 22
 * by 3 km, then towards SPEED_PLATEAU; each later lap starts faster (LAP_SPEED_BONUS) and caps
 * higher.
 */
export function speedAt(distance: number): number {
  const d = Math.max(0, distance);
  const lap = lapAt(d);
  const w = d - (lap - 1) * LAP_LENGTH;
  // Laps completed, with the new lap's bonus eased in over its first LAP_BONUS_EASE metres (no
  // step in speed at the lap seam).
  const e = Math.min(1, w / LAP_BONUS_EASE);
  const laps = lap - 1 - (lap > 1 ? 1 - e * e * (3 - 2 * e) : 0);
  const cap = Math.min(SPEED_MAX, SPEED_CAP + SPEED_CAP_PER_LAP * laps);
  const rampEnd = SPEED_RAMP[SPEED_RAMP.length - 1]!;
  const base =
    d <= rampEnd[0] ? lookup(SPEED_RAMP, d) : rampEnd[1] + (SPEED_PLATEAU - rampEnd[1]) * (1 - Math.exp(-(d - rampEnd[0]) / SPEED_PLATEAU_SCALE));
  return Math.min(Math.min(cap, base + LAP_SPEED_BONUS * laps) * paceAt(d), bendCapAt(d));
}

/** Speed cap through bends so the camera's yaw stays under its cap (course.ts `Bends.cap`). */
export function bendCapAt(distance: number): number {
  const c = paceCourse;
  return c ? tableAt(c.bends().cap, c.lapLength, distance) : Infinity;
}

/** Speed factor through bends: 85% at a 12 m radius, 100% from 35 m, eased (course.ts). */
export function paceAt(distance: number): number {
  const c = paceCourse;
  return c ? tableAt(c.bends().pace, c.lapLength, distance) : 1;
}

/** Metres over which a new lap's speed bonus eases in. */
export const LAP_BONUS_EASE = 400;

/** A fixed difficulty for every distance (debug `?difficulty=<0..1>`), or null for the curve. */
let difficultyOverride: number | null = null;
export function setDifficultyOverride(value: number | null): void {
  difficultyOverride = value === null || !Number.isFinite(value) ? null : Math.min(1, Math.max(0, value));
}

/** 0..1 difficulty at a distance (DIFFICULTY_RAMP: full difficulty from 10 km, early in lap 2). */
export function difficultyAt(distance: number): number {
  return difficultyOverride ?? lookup(DIFFICULTY_RAMP, Math.max(0, distance));
}

/** Minimum time between two forced actions on the intended line. */
export function reactionWindow(difficulty: number): number {
  return REACTION_EASY - (REACTION_EASY - REACTION_HARD) * difficulty;
}

/**
 * Seconds between two rows of a pattern (from the end of one row's footprint to the front of
 * the next): the reaction window, more after an action on the line (landing, getting up), a lane
 * change, and ROW_BREATH that shrinks to nothing as the difficulty grows.
 */
export function rowGapTime(difficulty: number, action: boolean): number {
  return reactionWindow(difficulty) + (action ? 0.35 : 0.05) + 0.12 + ROW_BREATH * (1 - difficulty);
}

// --- Zone schedule ----------------------------------------------------------------------------
export interface ZoneSpan {
  /** Global zone counter since the start of the run (0 = first Puente Real). */
  serial: number;
  /** Index into ZONES. */
  index: number;
  zone: ZoneDef;
  lap: number;
  start: number;
  end: number;
}

export function zoneAt(distance: number): ZoneSpan {
  const lapIndex = Math.floor(distance / LAP_LENGTH);
  const within = distance - lapIndex * LAP_LENGTH;
  let index = ZONES.length - 1;
  for (let i = 0; i < ZONES.length; i++) {
    if (within >= (ZONE_STARTS[i] ?? 0) && within < (ZONE_ENDS[i] ?? 0)) {
      index = i;
      break;
    }
  }
  const base = ZONES[index] ?? ZONES[0]!;
  const start = lapIndex * LAP_LENGTH + (ZONE_STARTS[index] ?? 0);
  const end = lapIndex * LAP_LENGTH + (ZONE_ENDS[index] ?? 0);
  const zone: ZoneDef = base.length === end - start ? base : { ...base, length: end - start };
  return { serial: lapIndex * ZONES.length + index, index, zone, lap: Math.max(1, lapIndex + 1), start, end };
}

/** Start distance of the zone with this ZONES index in a given lap (1-based). */
export function zoneStartDistance(index: number, lap: number): number {
  return (lap - 1) * LAP_LENGTH + (ZONE_STARTS[index] ?? 0);
}

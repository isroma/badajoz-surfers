/**
 * Pacing of a generated track, as a lazy runner meets it: one who stays in their lane until
 * something in it must be dealt with, then jumps or rolls a plain obstacle, or changes to the
 * lane that stays clear longest as far as they can see. Each of those is a required action. Used
 * by the pacing study and tests (how soon the first action comes, the longest run with nothing
 * to react to). Pure.
 */
import { PLAIN_JUMP, PLAIN_ROLL, type FairnessOptions } from "./fairness";
import { laneOffset, laneOffsetAt } from "./lanes";
import type { ObstacleSpawn } from "./spawns";
import { footprintOf, widthOf } from "./traffic";
import { RUNNER_HALF_WIDTH } from "./tuning";

type Spawnish = Omit<ObstacleSpawn, "id">;

export interface Encounter {
  /** Where the obstacle that asked for the action begins (runner distance). */
  d: number;
  action: "dodge" | "jump" | "roll";
  /** The runner's lane after it. */
  lane: number;
}

interface Item {
  a: number;
  b: number;
  x: number;
  half: number;
  plain: "jump" | "roll" | null;
}

const STEP = 0.5;
/** Seconds of road a runner weighs when picking a lane to dodge into. */
const LOOK = 2.5;

/** The required actions of a lazy runner starting in `lane` at `from`, up to `to`. */
export function lazyRunner(obstacles: readonly Spawnish[], from: number, to: number, opts: FairnessOptions, lane = 1): Encounter[] {
  const items: Item[] = obstacles
    .map((o): Item => {
      const [a, b] = footprintOf(o);
      return { a, b, x: o.x, half: widthOf(o) / 2 + RUNNER_HALF_WIDTH, plain: PLAIN_JUMP.has(o.kind) ? "jump" : PLAIN_ROLL.has(o.kind) ? "roll" : null };
    })
    .filter((it) => it.b >= from && it.a <= to)
    .sort((p, q) => p.a - q.a);
  const xOf = (l: number, d: number): number => (opts.track ? laneOffsetAt(opts.track, l, d) : laneOffset(opts.layout(d), l));
  const lanes = (d: number): number => opts.layout(d).offsets.length;
  const handled = new Set<Item>();
  const out: Encounter[] = [];
  let first = 0;
  let l = lane;
  /** Items overlapping lane m somewhere in [d0, d1] (not handled). */
  const inLane = (m: number, d0: number, d1: number, hardOnly: boolean): Item[] => {
    const hit: Item[] = [];
    for (let i = first; i < items.length; i++) {
      const it = items[i]!;
      if (it.a > d1) break;
      if (it.b < d0 || handled.has(it) || (hardOnly && it.plain)) continue;
      if (Math.abs(xOf(m, Math.max(d0, it.a)) - it.x) < it.half) hit.push(it);
    }
    return hit;
  };
  for (let d = from; d <= to; d += STEP) {
    while (first < items.length && items[first]!.b < d - 30) first++;
    // (the step's whole width: thin things like a banner fit between two samples)
    const block = inLane(l, d, d + STEP - 1e-6, false);
    if (block.length === 0) continue;
    const end = Math.max(...block.map((it) => it.b));
    const plain = block.every((it) => it.plain === "jump") ? "jump" : block.every((it) => it.plain === "roll") ? "roll" : null;
    if (plain) {
      out.push({ d, action: plain, lane: l });
      for (const it of inLane(l, d, end, false)) if (it.plain === plain) handled.add(it);
      continue;
    }
    // A dodge: the lane (one or two over) clear of anything solid the longest as far as a runner
    // looks ahead (LOOK s), the nearer and the more central on a tie.
    let best = -1;
    let bestRun = -Infinity;
    const look = end + LOOK * opts.speed(d);
    for (const m of [l - 1, l + 1, l - 2, l + 2]) {
      if (m < 0 || m >= lanes(d)) continue;
      if (inLane(m, d - 3, end + 1, true).length > 0) continue;
      const next = inLane(m, end + 1, look, true)[0];
      const run = (next ? next.a : look) - Math.abs(m - l) * 3 - Math.abs(m - 1) * 0.5;
      if (run > bestRun) {
        bestRun = run;
        best = m;
      }
    }
    for (const it of block) handled.add(it);
    if (best >= 0) {
      l = best;
      for (const it of inLane(l, d - 3, d, false)) handled.add(it);
    }
    out.push({ d, action: "dodge", lane: l });
  }
  return out;
}

/** Running time between two distances at the planned speed. */
export function secondsBetween(a: number, b: number, speed: (d: number) => number): number {
  let t = 0;
  for (let d = a; d < b; d += 1) t += Math.min(1, b - d) / Math.max(1, speed(d));
  return t;
}

/** Longest time (s) between consecutive required actions in [from, to] (and from `from` to the first). */
export function longestQuiet(enc: readonly Encounter[], from: number, to: number, speed: (d: number) => number): { gap: number; at: number } {
  let prev = from;
  let worst = { gap: 0, at: from };
  for (const d of [...enc.filter((x) => x.d > from && x.d <= to).map((x) => x.d), to]) {
    const t = secondsBetween(prev, d, speed);
    if (t > worst.gap) worst = { gap: t, at: prev };
    prev = d;
  }
  return worst;
}

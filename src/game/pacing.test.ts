/**
 * Pacing of the generated lap (#47): the opening asks for something within seconds, no stretch
 * stays quiet for long, and nothing forces a jump or a roll on a bend.
 */
import { describe, expect, it } from "vitest";
import { forcedSpans, unfairPoints } from "./fairness";
import { layoutAt } from "./lanes";
import { lazyRunner, longestQuiet, secondsBetween } from "./pacing";
import { TrackGenerator, nearBend } from "./track";
import { speedAt } from "./tuning";
import { useRealCourse } from "./test-course";

const course = useRealCourse();
const L = course.lapLength;
const opts = { layout: layoutAt, track: course.track, speed: speedAt };
/** The opening (its three teaching rows) is over by here. */
const OPENING_END = 130;
/**
 * Longest quiet stretch (s) a lazy runner (pacing.ts: one who only moves when something is in
 * their lane, into the lane clear longest) may meet past the opening. The aim is ~4 s; this
 * guards the measured worst case (about 13 s over 30 seeds; 37 s before #47).
 */
const QUIET_LIMIT = 16;
/** Share of running time inside stretches with nothing to do for over 4 s (about 0.5 before #47). */
const QUIET_SHARE = 0.35;

describe("pacing", () => {
  it("a fresh run: the first required action 40-60 m in; a dodge, a jump and a roll, each with a lane open", () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const gen = new TrackGenerator(seed * 7717);
      gen.generateUntil(400);
      const first = lazyRunner(gen.obstacles, 0, 300, opts)[0];
      if (!first || first.d < 40 || first.d > 60) bad.push(`seed ${seed}: first action at ${first?.d.toFixed(0)}`);
      const kinds = new Set(gen.obstacles.filter((o) => o.d < OPENING_END).map((o) => o.kind));
      for (const k of ["coche", "valla", "andamio"] as const) if (!kinds.has(k)) bad.push(`seed ${seed}: no ${k} in the opening`);
      for (const v of unfairPoints(gen.obstacles, 0, 300, opts, 3)) bad.push(`seed ${seed}: unfair at ${v.d.toFixed(0)}`);
    }
    expect(bad).toEqual([]);
  }, 60_000);

  it("laps 1 and 2: no long stretch without something to react to, wherever the runner keeps to", () => {
    const bad: string[] = [];
    let quiet = 0;
    let total = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const gen = new TrackGenerator(seed * 4241);
      gen.generateUntil(2 * L + 300);
      const enc = lazyRunner(gen.obstacles, 0, 2 * L + 200, opts);
      const worst = longestQuiet(enc, OPENING_END, 2 * L, speedAt);
      if (worst.gap > QUIET_LIMIT) bad.push(`seed ${seed}: ${worst.gap.toFixed(1)} s quiet from ${worst.at.toFixed(0)} m`);
      let prev = OPENING_END;
      for (const e of [...enc.filter((x) => x.d > OPENING_END && x.d < 2 * L), { d: 2 * L }]) {
        const t = secondsBetween(prev, e.d, speedAt);
        total += t;
        if (t > 4) quiet += t;
        prev = e.d;
      }
    }
    expect(bad).toEqual([]);
    expect(quiet / total).toBeLessThan(QUIET_SHARE);
  }, 120_000);

  it("laps 1 and 2: no row forces a jump or a roll on a bend or a roundabout arc, nor a reaction's running either side", () => {
    const bad: string[] = [];
    let rows = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const gen = new TrackGenerator(seed * 977);
      gen.generateUntil(2 * L + 300);
      for (const [a, b] of forcedSpans(gen.obstacles, OPENING_END, 2 * L, opts)) {
        rows++;
        if (nearBend(a, b)) bad.push(`seed ${seed}: lap ${Math.floor(a / L) + 1} s ${(a % L).toFixed(0)}`);
      }
    }
    expect(rows).toBeGreaterThan(100);
    expect(bad.slice(0, 8)).toEqual([]);
  }, 120_000);
});

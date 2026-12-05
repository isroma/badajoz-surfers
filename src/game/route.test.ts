/**
 * The real lap's passages and guidance: nothing is placed under an arch, the runner's lane index
 * always matches the street (three lanes everywhere), turn events are true and one at a time.
 */
import { describe, expect, it } from "vitest";
import { OBSTACLE_DEFS, POWERUPS, type GameEvent, type ObstacleKind } from "../contracts";
import { PASSAGE_AFTER, PASSAGE_BEFORE } from "./course";
import { laneOffsetAt, layoutAt } from "./lanes";
import { tableAt } from "./course";
import { Run } from "./run";
import { obstacleCentre } from "./spawns";
import { BLEND_MARGIN, CALM_CURVATURE, TrackGenerator } from "./track";
import { copyPlayer, createPlayer } from "./player";
import { footprintOf } from "./traffic";
import { LAP_BONUS_EASE, TICK, speedAt } from "./tuning";
import { useRealCourse } from "./test-course";

const course = useRealCourse();
const track = course.track;
const L = course.lapLength;

describe("passages and guides on the real lap", () => {
  it("nothing under the arches (20 seeds × 2 laps)", () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const gen = new TrackGenerator(seed * 101);
      gen.generateUntil(2 * L + 200);
      for (const lap of [0, 1]) {
        const base = lap * L;
        for (const [a0, b0] of course.passages) {
          const a = base + a0 - PASSAGE_BEFORE;
          const b = base + b0 + PASSAGE_AFTER;
          for (const o of gen.obstacles) {
            const [fa, fb] = footprintOf(o);
            const c = obstacleCentre(o, fa);
            if ((fb > a && fa < b) || (c > a && c < b)) bad.push(`seed ${seed}: ${o.kind} under the arch at ${a0.toFixed(0)}`);
          }
          for (const p of gen.pickups) if (p.d > a && p.d < b && p.y > 1.2) bad.push(`seed ${seed}: high ${p.kind} under the arch at ${a0.toFixed(0)}`);
        }
      }
      if (bad.length > 10) break;
    }
    expect(course.passages.length).toBeGreaterThanOrEqual(2);
    expect(bad).toEqual([]);
  }, 120_000);

  it("the runner kept to the right-hand lane stays in lane 2 of three all round the lap, on its real line", () => {
    const run = new Run({ seed: 5, powerupDuration: (k) => POWERUPS[k].baseDuration, baseMultiplier: () => 1, fx: () => {}, emit: () => {} });
    run.invincible = true;
    run.begin();
    const bad: string[] = [];
    for (let i = 0; i < 2 / TICK; i++) run.tick(TICK);
    while (run.player.p < L) {
      if (run.player.laneT >= 1 && run.player.lane < 2) run.push("right");
      run.tick(TICK);
      const now = layoutAt(run.player.p);
      if (now.offsets.length !== 3) bad.push(`${now.offsets.length} lanes at ${run.player.p.toFixed(1)}`);
      if (run.player.laneT >= 1 && run.player.lane !== 2) bad.push(`lane ${run.player.lane} at ${run.player.p.toFixed(1)}`);
    }
    expect(bad.slice(0, 5)).toEqual([]);
  }, 120_000);

  it("turn events: one at a time, the next one only after the previous turn's end, with its end distance", () => {
    const events: { e: GameEvent; p: number }[] = [];
    let run: Run | null = null;
    run = new Run({ seed: 9, powerupDuration: (k) => POWERUPS[k].baseDuration, baseMultiplier: () => 1, fx: () => {}, emit: (e) => events.push({ e, p: run?.player.p ?? 0 }) });
    run.invincible = true;
    run.begin();
    while (run.player.p < L + 300) run.tick(TICK);
    const turns = events.filter((x) => x.e.type === "turn");
    expect(turns.length).toBeGreaterThan(20);
    let prevEnd = -Infinity;
    for (const x of turns) {
      if (x.e.type !== "turn") continue;
      expect(x.e.endDistance).toBeDefined();
      expect(x.e.endDistance!).toBeGreaterThanOrEqual(x.e.distance);
      expect(x.e.distance).toBeLessThanOrEqual(120);
      expect(x.p).toBeGreaterThanOrEqual(prevEnd - 0.6); // (distances are rounded to metres)
      prevEnd = x.p + x.e.endDistance!;
    }
  }, 120_000);

  it("no speed step at the lap seam: the new lap's bonus eases in", () => {
    expect(Math.abs(speedAt(L + 0.01) - speedAt(L - 0.01))).toBeLessThan(0.01);
    let prev = speedAt(L - 1);
    for (let d = L; d < L + LAP_BONUS_EASE + 50; d += 1) {
      const v = speedAt(d);
      expect(v - prev).toBeLessThan(0.02);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
    expect(speedAt(L + LAP_BONUS_EASE + 10) - speedAt(L - 1)).toBeGreaterThan(0.8);
  });
});

describe("oncoming warnings", () => {
  it("only motor vehicles in a traffic lane honk and flash: never a pedestrian, never in a pedestrian street", () => {
    const scene = (at: number, laneId: string, kinds: ObstacleKind[]): string[] => {
      const horns: string[] = [];
      const run = new Run({
        seed: 21, powerupDuration: (k) => POWERUPS[k].baseDuration, baseMultiplier: () => 1, fx: () => {},
        emit: (e) => {
          if (e.type === "horn") horns.push(e.obstacle);
        },
      });
      run.invincible = true;
      run.begin(undefined, at);
      for (let i = 0; i < 1.6 / TICK; i++) run.tick(TICK);
      const p = run.player.p;
      const lay = layoutAt(p) as ReturnType<typeof layoutAt> & { ids: readonly string[] };
      const lane = lay.ids.indexOf(laneId);
      copyPlayer(run.player, { ...createPlayer(p, lane, lay), speed: run.player.speed });
      run.gen.obstacles.length = 0;
      run.gen.pickups.length = 0;
      kinds.forEach((kind, n) => run.gen.obstacles.push({ id: 7000 + n, kind, lane, x: lay.offsets[lane]!, d: p + 45 + n * 25, k: 0.4, seed: 1, flipped: false }));
      for (let i = 0; i < 9 / TICK; i++) run.tick(TICK);
      return horns;
    };
    // Puente Real, in the runner's own (oncoming) lane: the car honks, the pedestrian does not.
    expect(scene(track.marks.pylon - 40, "own-1", ["peaton", "coche"])).toEqual(["coche"]);
    // A shared pedestrian street (no traffic flow): neither a pedestrian nor a scooter honks.
    const shared = track.stretches.find((st) => st.layout.kinds.every((k) => k === "pedestrian") && st.section.highway === "residential" && st.toS - st.fromS > 150)!;
    expect(scene(shared.fromS + 20, "ped-1", ["peaton", "moto"])).toEqual([]);
  }, 120_000);
});

describe("placement regressions", () => {
  it("every bellota sits on its lane's real line", () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      const gen = new TrackGenerator(seed * 211);
      gen.generateUntil(L + 300);
      for (const p of gen.pickups) {
        if (p.ride || p.y > 2) continue;
        // On (within 0.35 m of) the real line of a lane there.
        const lay = layoutAt(p.d);
        const ok = lay.offsets.some((_, l) => Math.abs(laneOffsetAt(track, l, p.d) - p.x) < 0.35);
        if (!ok) bad.push(`seed ${seed}: ${p.kind} at ${(p.d % L).toFixed(1)} x ${p.x.toFixed(2)} off every lane`);
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  }, 120_000);

  it("nothing on a layout boundary; standing obstacles on their lane's blended line; nothing within a reaction's running after a tight bend", () => {
    const bad: string[] = [];
    const bends = course.bends().curvature;
    for (let seed = 1; seed <= 10; seed++) {
      const gen = new TrackGenerator(seed * 307);
      gen.generateUntil(2 * L);
      for (const o of gen.obstacles) {
        if (OBSTACLE_DEFS[o.kind].lanes === 3) continue;
        const [a] = footprintOf(o);
        const w = a % L;
        const [, b] = footprintOf(o);
        for (const t of track.transitions) if ((b % L) > t.s - BLEND_MARGIN && w < t.s + BLEND_MARGIN && b - a < 60) bad.push(`seed ${seed}: ${o.kind} on the boundary at ${t.s.toFixed(0)}`);
        if (o.k === 0 && Math.abs(o.x - laneOffsetAt(track, o.lane, o.d)) > 0.05) bad.push(`seed ${seed}: ${o.kind} off its lane line at ${w.toFixed(0)}`);
        const back = speedAt(a) * 0.5;
        for (let d = a - back; d < a; d += 1) {
          if (tableAt(bends, L, d) > CALM_CURVATURE) {
            bad.push(`seed ${seed}: ${o.kind} ${(a - d).toFixed(1)} m after a tight bend at ${w.toFixed(0)}`);
            break;
          }
        }
      }
    }
    expect(bad.slice(0, 6)).toEqual([]);
  }, 120_000);
});

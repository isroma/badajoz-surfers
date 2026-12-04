/**
 * Target feel parameters, checked numerically (the owner wants it to feel like a top mobile
 * runner, and nobody here can play it).
 */
import { describe, expect, it } from "vitest";
import { LANE_WIDTH } from "../contracts";
import { clearOfSolids, springStep } from "./camera";
import { BoxSet } from "./collision";
import { createEvents, createPlayer, laneChangeTime, laneEase, stepPlayer, type PlayerAction, type PlayerState } from "./player";
import { FOUR_LANES } from "./lanes";
import { fadeTarget, segmentHitsBox } from "./world";
import {
  APEX_BAND,
  COYOTE_TIME,
  FALL_GRAVITY_SCALE,
  GRAVITY,
  JUMP_BUFFER_TIME,
  JUMP_VELOCITY,
  LANE_CHANGE_TIME,
  ROLL_HEIGHT,
  ROLL_TIME,
  SUPER_JUMP_VELOCITY,
  TICK,
  jumpAirtime,
  jumpApexTime,
  jumpHeightAt,
} from "./tuning";

const empty = new BoxSet([]);

function simulate(s: PlayerState, seconds: number, actions: Record<number, PlayerAction> = {}, each?: (s: PlayerState, t: number) => void): void {
  const ev = createEvents();
  for (let i = 0; i < Math.round(seconds / TICK); i++) {
    s.speed = 12;
    const a = actions[i];
    stepPlayer(s, a ? [a] : [], TICK, empty, ev);
    each?.(s, (i + 1) * TICK);
  }
}

describe("game feel targets", () => {
  it("jump: snappy rise, ~80 ms floaty apex, faster fall; same clearances, 0.60-0.66 s airtime", () => {
    expect(jumpAirtime()).toBeGreaterThan(0.6);
    expect(jumpAirtime()).toBeLessThan(0.66);
    // Rise takes longer than the fall (fall gravity ×1.75): it reads as a pop, then a drop.
    const apex = jumpApexTime();
    expect(apex).toBeGreaterThan(jumpAirtime() - apex);
    expect(FALL_GRAVITY_SCALE).toBeGreaterThanOrEqual(1.6);
    expect(FALL_GRAVITY_SCALE).toBeLessThanOrEqual(1.9);
    // Apex band: about 80 ms within 4 cm of the top.
    let near = 0;
    for (let t = 0; t < jumpAirtime(); t += 0.001) if (jumpHeightAt(t) > 1.75 - 0.04) near += 0.001;
    expect(near).toBeGreaterThan(0.07);
    expect(near).toBeLessThan(0.14);
    // The simulation matches the closed form within a centimetre.
    const s = createPlayer();
    let peak = 0;
    let landed = -1;
    simulate(s, 1, { 0: "jump" }, (st, t) => {
      peak = Math.max(peak, st.y);
      if (landed < 0 && t > 0.1 && st.grounded) landed = t;
    });
    expect(Math.abs(peak - 1.75)).toBeLessThan(0.01);
    expect(Math.abs(landed - jumpAirtime())).toBeLessThan(2 * TICK);
    // Zapatillas: 3.6 m, under a second of air.
    expect(Math.abs(jumpHeightAt(jumpApexTime(SUPER_JUMP_VELOCITY), SUPER_JUMP_VELOCITY) - 3.6)).toBeLessThan(0.01);
    expect(jumpAirtime(SUPER_JUMP_VELOCITY)).toBeLessThan(0.95);
    expect(APEX_BAND).toBeGreaterThan(0);
    expect(JUMP_VELOCITY).toBeGreaterThan(Math.sqrt(2 * GRAVITY * 1.7));
  });

  it("lane change: 0.22-0.26 s on a real lane, ~0.34 s across the 5 m median, ease-in-out, settles exactly", () => {
    expect(laneChangeTime(3.3)).toBeGreaterThanOrEqual(0.22);
    expect(laneChangeTime(3.3)).toBeLessThanOrEqual(0.26);
    expect(laneChangeTime(5.0)).toBeCloseTo(0.34, 2);
    expect(laneChangeTime(6.3)).toBeLessThanOrEqual(0.35);
    expect(LANE_CHANGE_TIME).toBeGreaterThanOrEqual(0.22);
    // Ease in and out: slow start, fastest in the middle, no overshoot.
    expect(laneEase(0.5)).toBeCloseTo(0.5, 9);
    expect(laneEase(0.15)).toBeLessThan(0.05);
    let max = 0;
    for (let t = 0; t <= 1; t += 0.001) max = Math.max(max, laneEase(t));
    expect(max).toBeLessThanOrEqual(1 + 1e-9);
    expect(laneEase(1)).toBeCloseTo(1, 9);
    const s = createPlayer();
    simulate(s, laneChangeTime(LANE_WIDTH) + TICK, { 0: "right" });
    expect(s.x).toBeCloseTo(LANE_WIDTH, 9);
  });

  /** Lateral positions per tick for presses at the given ticks (from the middle lane). */
  function track(presses: Record<number, PlayerAction>, seconds = 0.6): number[] {
    const s = createPlayer();
    const xs: number[] = [];
    const ev = createEvents();
    for (let i = 0; i < Math.round(seconds / TICK); i++) {
      s.speed = 12;
      const a = presses[i];
      stepPlayer(s, a ? [a] : [], TICK, empty, ev);
      xs.push(s.x);
    }
    return xs;
  }
  /** Largest change of lateral speed between two ticks (m/s): a snap shows as a jump in speed. */
  function maxJerk(xs: readonly number[]): number {
    let worst = 0;
    for (let i = 2; i < xs.length; i++) {
      const v1 = ((xs[i - 1] ?? 0) - (xs[i - 2] ?? 0)) / TICK;
      const v2 = ((xs[i] ?? 0) - (xs[i - 1] ?? 0)) / TICK;
      worst = Math.max(worst, Math.abs(v2 - v1));
    }
    return worst;
  }

  it("lane change reverses at once mid-switch, from where the runner is (no snap)", () => {
    const at = Math.round(0.1 / TICK);
    const xs = track({ 0: "right", [at]: "left" });
    const atPress = xs[at - 1] ?? 0;
    expect(atPress).toBeGreaterThan(0.5);
    // Turns round within a few ticks (only REVERSE_CARRY of the speed carries on), never past
    // where it was by more than a few centimetres.
    const peak = Math.max(...xs);
    expect(peak - atPress).toBeLessThan(0.15);
    const turned = xs.findIndex((x, i) => i > at && x < atPress);
    expect((turned - at) * TICK).toBeLessThan(0.05);
    // Back in the original lane, exactly, well before a full change there and back would end.
    const home = xs.findIndex((x, i) => i > at && Math.abs(x) < 1e-6);
    expect(home).toBeGreaterThan(0);
    expect(home * TICK).toBeLessThan(0.1 + laneChangeTime(LANE_WIDTH) + 0.02);
    expect(xs[xs.length - 1]).toBeCloseTo(0, 9);
    // Speed changes by at most the reverse itself (no teleport, no other snaps).
    const fresh = maxJerk(track({ 0: "right" }));
    expect(maxJerk(xs)).toBeLessThan(fresh + (3 * LANE_WIDTH) / laneChangeTime(LANE_WIDTH));
  });

  it("a double tap goes two lanes in one smooth move", () => {
    const s = createPlayer(0, 0);
    const ev = createEvents();
    const xs: number[] = [];
    for (let i = 0; i < Math.round(0.7 / TICK); i++) {
      s.speed = 12;
      stepPlayer(s, i === 0 || i === Math.round(0.08 / TICK) ? ["right"] : [], TICK, empty, ev);
      xs.push(s.x);
    }
    expect(s.lane).toBe(2);
    expect(xs[xs.length - 1]).toBeCloseTo(createPlayer(0, 0).x + 2 * LANE_WIDTH, 6);
    // Never backwards, never past the far lane, and no snap in speed.
    for (let i = 1; i < xs.length; i++) expect((xs[i] ?? 0) - (xs[i - 1] ?? 0)).toBeGreaterThanOrEqual(-1e-9);
    expect(Math.max(...xs)).toBeLessThanOrEqual((xs[xs.length - 1] ?? 0) + 1e-6);
    expect(maxJerk(xs)).toBeLessThan(maxJerk(track({ 0: "right" })) * 1.5);
    // Two lanes take less than two changes one after the other.
    const done = xs.findIndex((x) => Math.abs(x - (xs[xs.length - 1] ?? 0)) < 1e-6);
    expect(done * TICK).toBeLessThan(2 * laneChangeTime(LANE_WIDTH));
  });

  it("presses are never dropped: one further press is buffered while two lanes away", () => {
    // Three quick rights from the left lane of four: two act at once, the third waits until the
    // runner is within a lane of the target, then goes on to the fourth lane.
    const world = new BoxSet([], null, 26, () => FOUR_LANES);
    const s = createPlayer(0, 0, FOUR_LANES);
    const ev = createEvents();
    let queued = false;
    for (let i = 0; i < Math.round(0.9 / TICK); i++) {
      s.speed = 12;
      stepPlayer(s, i === 0 || i === 4 || i === 8 ? ["right"] : [], TICK, world, ev);
      if (i === 8) queued = s.queuedDir === 1;
    }
    expect(queued).toBe(true);
    expect(s.lane).toBe(3);
    expect(s.x).toBeCloseTo(FOUR_LANES.offsets[3] ?? 0, 6);
    // Right, left, right, quickly (three lanes): ends one lane right, having turned round twice.
    const xs = track({ 0: "right", 8: "left", 16: "right" }, 0.8);
    expect(xs[xs.length - 1]).toBeCloseTo(LANE_WIDTH, 6);
  });

  it("lane changes in the air are the same as on the ground", () => {
    const ground = track({ 0: "right", 12: "left" });
    const s = createPlayer();
    const ev = createEvents();
    const air: number[] = [];
    for (let i = 0; i < ground.length; i++) {
      s.speed = 12;
      const acts: PlayerAction[] = i === 0 ? ["jump", "right"] : i === 12 ? ["left"] : [];
      stepPlayer(s, acts, TICK, empty, ev);
      air.push(s.x);
    }
    for (let i = 0; i < ground.length; i++) expect(air[i]).toBeCloseTo(ground[i] ?? 0, 9);
  });

  it("roll: 0.6-0.7 s and the hitbox is low from the first tick (within 50 ms)", () => {
    expect(ROLL_TIME).toBeGreaterThanOrEqual(0.6);
    expect(ROLL_TIME).toBeLessThanOrEqual(0.7);
    const s = createPlayer();
    const ev = createEvents();
    s.speed = 12;
    stepPlayer(s, ["roll"], TICK, empty, ev);
    expect(s.roll).toBeGreaterThan(0);
    expect(ROLL_HEIGHT).toBeLessThan(0.8);
  });

  it("jump buffer 0.15 s and coyote 0.1 s", () => {
    expect(JUMP_BUFFER_TIME).toBeCloseTo(0.15, 6);
    expect(COYOTE_TIME).toBeCloseTo(0.1, 6);
  });

  it("camera springs are critically damped and frame-rate independent", () => {
    const run = (hz: number): number[] => {
      const s = { x: 0, v: 0 };
      const out: number[] = [];
      for (let i = 0; i < hz; i++) {
        springStep(s, 1, 9, 1 / hz);
        if ((i + 1) % (hz / 4) === 0) out.push(s.x);
      }
      return out;
    };
    const a = run(60);
    const b = run(120);
    const c = run(144);
    for (let i = 0; i < a.length; i++) {
      expect(Math.abs((a[i] ?? 0) - (c[i] ?? 0))).toBeLessThan(0.03);
      expect(Math.abs((b[i] ?? 0) - (c[i] ?? 0))).toBeLessThan(0.02);
      // No overshoot.
      expect(a[i]).toBeLessThanOrEqual(1);
    }
    expect(c[3]).toBeGreaterThan(0.99);
  });

  it("the lens never sits inside a vehicle: lifted over a roof, or slid forward along the boom", () => {
    const bus = { xMin: -1.25, xMax: 1.25, yMin: 0, yMax: 3.1, zMin: -5.5, zMax: 5.5 };
    const pos = { x: 0, y: 2.9, z: 0 };
    clearOfSolids(pos, { x: 0, y: 1.2, z: -6.5 }, [bus]);
    expect(pos.y).toBeGreaterThan(3.1);
    const low = { x: 0, y: 1.0, z: 0 };
    clearOfSolids(low, { x: 0, y: 1.2, z: -8 }, [bus]);
    expect(low.z).toBeLessThan(-5.5);
  });

  it("fades: an object near the lens or hiding the runner goes see-through, others stay solid", () => {
    expect(fadeTarget(5, false)).toBe(1);
    expect(fadeTarget(0.2, false)).toBe(0);
    expect(fadeTarget(5, true)).toBeLessThan(0.4);
    expect(segmentHitsBox(0, 3, 6, 0, 1, 0, -1, 1, 0, 3.1, 1, 4)).toBe(true);
    expect(segmentHitsBox(0, 3, 6, 0, 1, 0, 2, 3, 0, 3.1, 1, 4)).toBe(false);
  });
});

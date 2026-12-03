/**
 * The owner's complaint, numerically: through every roundabout, a runner who presses nothing stays
 * in its lane (lane i of three before, on and after the ring: no lane ends or begins any more,
 * issue #47) and is never moved sideways faster than 2.5 m/s.
 */
import { describe, expect, it } from "vitest";
import { BoxSet } from "./collision";
import { laneOffsetAt, layoutAt } from "./lanes";
import { createEvents, createPlayer, stepPlayer } from "./player";
import { TICK, speedAt } from "./tuning";
import { useRealCourse } from "./test-course";

const course = useRealCourse();
const track = course.track;
const L = track.lapLength;

export interface Pass {
  ring: number;
  lane: string;
  /** The runner's lane index before, on and after the ring. */
  lanes: number[];
  vmax: number;
}

/** Every approach lane through every ring with no input, at the planned speed of `lap`. */
export function ringPasses(lap: number): Pass[] {
  const world = new BoxSet([]);
  const out: Pass[] = [];
  for (const rb of track.roundabouts) {
    const from = rb.arcFromS - 60;
    const lay = layoutAt(from) as ReturnType<typeof layoutAt> & { ids: readonly string[] };
    for (let lane = 0; lane < lay.offsets.length; lane++) {
      const base = (lap - 1) * L;
      const s = createPlayer(base + from, lane, lay);
      const ev = createEvents();
      const lanes: number[] = [];
      let vmax = 0;
      let x0 = s.x;
      for (const at of [rb.arcFromS - 5, (rb.arcFromS + rb.arcToS) / 2, rb.arcToS + 40]) {
        while (s.p < base + at) {
          s.speed = speedAt(s.p);
          stepPlayer(s, [], TICK, world, ev);
          vmax = Math.max(vmax, Math.abs(s.x - x0) / TICK);
          x0 = s.x;
          expect(Math.abs(s.x - laneOffsetAt(track, s.lane, s.p))).toBeLessThan(1e-6);
        }
        lanes.push(s.lane);
      }
      out.push({ ring: rb.arcFromS, lane: lay.ids[lane] ?? String(lane), lanes, vmax });
    }
  }
  return out;
}

describe("through the roundabouts with no input", () => {
  it("the runner keeps its lane before, on and after every ring, carried at most 2.5 m/s", () => {
    for (const lap of [1, 4]) {
      const passes = ringPasses(lap);
      expect(passes.length).toBe(3 * track.roundabouts.length);
      for (const p of passes) {
        const what = `lap ${lap} ring ${p.ring.toFixed(0)} from ${p.lane}`;
        expect(p.vmax, what).toBeLessThanOrEqual(2.5);
        expect(new Set(p.lanes).size, `${what}: lanes ${p.lanes.join(" → ")}`).toBe(1);
      }
    }
  }, 120_000);
});

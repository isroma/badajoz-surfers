import { describe, expect, it } from "vitest";
import { ambientLanes } from "./ambient";
import { getCourse } from "./course";
import { useRealCourse } from "./test-course";

describe("ambient traffic", () => {
  useRealCourse();
  it("finds free driving lanes on the dual avenues and never on the runner's lanes", () => {
    const course = getCourse()!;
    let withLanes = 0;
    let n = 0;
    for (let s = 0; s < course.track.lapLength; s += 25) {
      const lay = course.track.layoutAt(s);
      const lanes = ambientLanes(lay);
      n++;
      if (lanes.length > 0) withLanes++;
      for (const l of lanes) {
        expect(l.lat < lay.left || l.lat > lay.right, `s ${s}`).toBe(true);
        expect(lay.carriageways.some((c) => l.lat > c.from && l.lat < c.to && c.flow === l.flow), `s ${s}`).toBe(true);
      }
    }
    // the bridge and the avenues are dual carriageways: a good part of the lap has ambient lanes
    expect(withLanes / n).toBeGreaterThan(0.3);
  });
});

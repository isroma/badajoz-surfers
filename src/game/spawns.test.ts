import { describe, expect, it } from "vitest";
import { obstacleVariant } from "./spawns";
import { TrackGenerator } from "./track";
import { useRealCourse } from "./test-course";

const course = useRealCourse();

describe("stopped-vehicle looks (#42)", () => {
  it("no moving obstacle is ever given a variant; broken cars and buses at the stop are", () => {
    const bad: string[] = [];
    const seen = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      const gen = new TrackGenerator(seed * 7717);
      gen.generateUntil(2 * course.lapLength);
      for (const o of gen.obstacles) {
        const v = obstacleVariant(o);
        if (v) seen.add(v);
        if (o.k !== 0 && v !== undefined) bad.push(`seed ${seed}: moving ${o.kind} (${o.role ?? "driving"}) as ${v} at ${o.d.toFixed(0)}`);
      }
    }
    expect(bad).toEqual([]);
    expect([...seen].sort()).toEqual(["broken", "doors-open"]);
  }, 120_000);

  it("the variant follows the kind, role and motion only (the art draws it)", () => {
    expect(obstacleVariant({ kind: "coche", k: 0.5, role: "broken" })).toBeUndefined();
    expect(obstacleVariant({ kind: "bus", k: -0.4, role: "bus-stop" })).toBeUndefined();
    expect(obstacleVariant({ kind: "coche", k: 0, role: "lights" })).toBeUndefined();
    expect(obstacleVariant({ kind: "coche", k: 0 })).toBeUndefined();
    expect(obstacleVariant({ kind: "furgoneta", k: 0, role: "broken" })).toBeUndefined();
    expect(obstacleVariant({ kind: "bus", k: 0, role: "broken" })).toBeUndefined();
    expect(obstacleVariant({ kind: "coche", k: 0, role: "broken" })).toBe("broken");
    expect(obstacleVariant({ kind: "bus", k: 0, role: "bus-stop" })).toBe("doors-open");
  });
});

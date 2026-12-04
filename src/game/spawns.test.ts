import { describe, expect, it } from "vitest";
import { OBSTACLE_DEFS } from "../contracts";
import { obstacleVariant } from "./spawns";
import { TrackGenerator } from "./track";
import { useRealCourse } from "./test-course";

const course = useRealCourse();

describe("stopped-vehicle looks (#42, #47)", () => {
  it("no moving obstacle is ever given a variant; broken cars, buses at the stop and other stopped vehicles are", () => {
    const bad: string[] = [];
    const seen = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      const gen = new TrackGenerator(seed * 7717);
      gen.generateUntil(2 * course.lapLength);
      for (const o of gen.obstacles) {
        const v = obstacleVariant(o);
        if (v) seen.add(v);
        if (o.k !== 0 && v !== undefined) bad.push(`seed ${seed}: moving ${o.kind} (${o.role ?? "driving"}) as ${v} at ${o.d.toFixed(0)}`);
        // a stopped vehicle in a lane shows why it stopped: a look, or waiting at a light
        if (o.k === 0 && OBSTACLE_DEFS[o.kind].vehicle && v === undefined && o.role !== "lights") bad.push(`seed ${seed}: stopped ${o.kind} (${o.role ?? "-"}) looks parked`);
      }
    }
    expect(bad).toEqual([]);
    expect([...seen].sort()).toEqual(["broken", "doors-open", "hazard"]);
  }, 120_000);

  it("the variant follows the kind, role and motion only (the art draws it)", () => {
    expect(obstacleVariant({ kind: "coche", k: 0.5, role: "broken" })).toBeUndefined();
    expect(obstacleVariant({ kind: "bus", k: -0.4, role: "bus-stop" })).toBeUndefined();
    expect(obstacleVariant({ kind: "coche", k: 0, role: "lights" })).toBeUndefined();
    expect(obstacleVariant({ kind: "conos", k: 0 })).toBeUndefined();
    expect(obstacleVariant({ kind: "coche", k: 0 })).toBe("hazard");
    expect(obstacleVariant({ kind: "coche", k: 0, role: "parked" })).toBe("hazard");
    expect(obstacleVariant({ kind: "furgoneta", k: 0, role: "broken" })).toBe("hazard");
    expect(obstacleVariant({ kind: "bus", k: 0, role: "broken" })).toBe("hazard");
    expect(obstacleVariant({ kind: "coche", k: 0, role: "broken" })).toBe("broken");
    expect(obstacleVariant({ kind: "bus", k: 0, role: "bus-stop" })).toBe("doors-open");
  });
});

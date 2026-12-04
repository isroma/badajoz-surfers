import { describe, expect, it } from "vitest";
import { OBSTACLE_DEFS } from "../contracts";
import { MAX_BELLOTAS, MIN_BELLOTAS, obstacleVariant, strayBellotas, type PickupSpawn } from "./spawns";
import { createPlayer } from "./player";
import { reachesPickup } from "./run";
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
    // stopped at a light too: every standing vehicle shows its hazard lamps
    expect(obstacleVariant({ kind: "coche", k: 0, role: "lights" })).toBe("hazard");
    expect(obstacleVariant({ kind: "conos", k: 0 })).toBeUndefined();
    expect(obstacleVariant({ kind: "coche", k: 0 })).toBe("hazard");
    expect(obstacleVariant({ kind: "coche", k: 0, role: "parked" })).toBe("hazard");
    expect(obstacleVariant({ kind: "furgoneta", k: 0, role: "broken" })).toBe("hazard");
    expect(obstacleVariant({ kind: "bus", k: 0, role: "broken" })).toBe("hazard");
    expect(obstacleVariant({ kind: "coche", k: 0, role: "broken" })).toBe("broken");
    expect(obstacleVariant({ kind: "bus", k: 0, role: "bus-stop" })).toBe("doors-open");
  });
});

describe("bellotas come in lines and arcs of three or more (#47)", () => {
  const b = (id: number, d: number, x = 0, y = 0.9): PickupSpawn => ({ id, kind: "bellota", lane: 1, x, d, y });

  it("a single bellota or a pair is a stray; three in a line, or a pair continuing a placed line, are not", () => {
    expect(strayBellotas([], [b(1, 10)]).size).toBe(1);
    expect(strayBellotas([], [b(1, 10), b(2, 12.4)]).size).toBe(2);
    expect(strayBellotas([], [b(1, 10), b(2, 12.4), b(3, 14.8)]).size).toBe(0);
    // The next lane over is another line.
    expect(strayBellotas([], [b(1, 10), b(2, 12.4), b(3, 14.8, 3)]).size).toBe(3);
    // A pair that continues a line already placed.
    expect(strayBellotas([b(1, 5), b(2, 7.4)], [b(3, 9.8), b(4, 12.2)]).size).toBe(0);
    // Power-ups and letters are never strays.
    expect(strayBellotas([], [{ ...b(1, 10), kind: "iman" }]).size).toBe(0);
  });

  it("no generated bellota stands in a group of fewer than three, over many seeds and two laps", () => {
    const bad: string[] = [];
    let total = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const gen = new TrackGenerator(seed * 3301);
      gen.generateUntil(2 * course.lapLength);
      const bellotas = gen.pickups.filter((p) => p.kind === "bellota");
      total += bellotas.length;
      // Independent check: same lane (within 1 m), chained no more than 4.5 m apart.
      const plain = bellotas.filter((p) => !p.ride).sort((a, c) => a.d - c.d);
      for (const p of plain) {
        const seen = new Set<PickupSpawn>([p]);
        const todo = [p];
        while (todo.length > 0) {
          const q = todo.pop()!;
          for (const r of plain) {
            if (r.d > q.d + 4.5) break;
            if (!seen.has(r) && r.d >= q.d - 4.5 && Math.abs(r.x - q.x) <= 1) {
              seen.add(r);
              todo.push(r);
            }
          }
        }
        if (seen.size < MIN_BELLOTAS) bad.push(`seed ${seed}: ${seen.size} at ${p.d.toFixed(1)} (lap ${p.d < course.lapLength ? 1 : 2})`);
        // ...and never more than MAX_BELLOTAS in a row
        if (seen.size > MAX_BELLOTAS) bad.push(`seed ${seed}: line of ${seen.size} at ${p.d.toFixed(1)}`);
      }
      const riding = bellotas.filter((p) => p.ride);
      const bySpawn = new Map<unknown, number>();
      for (const p of riding) bySpawn.set(p.ride?.spawn, (bySpawn.get(p.ride?.spawn) ?? 0) + 1);
      for (const n of bySpawn.values()) if (n < MIN_BELLOTAS) bad.push(`seed ${seed}: ${n} riding a vehicle`);
    }
    expect(total).toBeGreaterThan(2000);
    expect(bad).toEqual([]);
  }, 180_000);
});

describe("jumping over a pickup takes it (#47)", () => {
  it("a bellota, a power-up or a letter on the ground in the runner's lane, at any jump height", () => {
    for (const height of [0.6, 1.75, 3.6]) {
      const s = createPlayer(100);
      s.grounded = false;
      s.y = height;
      s.pp = 99.5;
      s.p = 100.2;
      expect(reachesPickup(s, "bellota", s.x, 0.9 - 0.45, 100)).toBe(true);
      expect(reachesPickup(s, "iman", s.x, 1, 100)).toBe(true);
      expect(reachesPickup(s, "letra", s.x, 1, 100)).toBe(true);
      // Not in the next lane, not when running past it on a roof, not flying with the stork.
      expect(reachesPickup(s, "bellota", s.x + 3, 0.9, 100)).toBe(false);
      s.grounded = true;
      expect(reachesPickup(s, "bellota", s.x, 0.9 - height, 100)).toBe(height < 1);
      s.grounded = false;
      s.carried = true;
      expect(reachesPickup(s, "bellota", s.x, 0.9, 100)).toBe(height < 1);
    }
  });
});

describe("giving way at a zebra", () => {
  it("a vehicle waiting for someone to cross shows no hazard lamps; every other stopped one still does", () => {
    expect(obstacleVariant({ kind: "coche", k: 0, role: "lights" }, true)).toBeUndefined();
    expect(obstacleVariant({ kind: "coche", k: 0, role: "lights" })).toBe("hazard");
    expect(obstacleVariant({ kind: "coche", k: 0, role: "broken" }, true)).toBe("broken");
    expect(obstacleVariant({ kind: "furgoneta", k: 0, role: "parked" }, true)).toBe("hazard");
  });
});

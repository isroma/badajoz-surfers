import { describe, expect, it } from "vitest";
import { FLIGHT_HEIGHT, LANE_WIDTH, OBSTACLE_DEFS, POWERUPS, ZONES, type GameEvent, type ObstacleKind } from "../contracts";
import { Bot } from "./bot";
import { COUNTDOWN_TIME, ENDING_TIME, Run, reachesPickup, type RunFx } from "./run";
import { CHASER_GRAB, CHASER_HEELS, HUD_HOT } from "./chaser";
import { CATCH_HOLD, CATCH_REACH_TIME, TICK } from "./tuning";

/** Node global (the project has no @types/node). */
declare const process: { env: Record<string, string | undefined> };

function makeRun(seed: number, tutorial = false): { run: Run; events: GameEvent[]; fx: RunFx[] } {
  const events: GameEvent[] = [];
  const fx: RunFx[] = [];
  const run = new Run({
    seed,
    powerupDuration: (k) => POWERUPS[k].baseDuration,
    baseMultiplier: () => 1,
    emit: (e) => events.push(e),
    fx: (f) => fx.push(f),
    tutorial,
  });
  run.begin();
  return { run, events, fx };
}

function startRunning(seed: number): { run: Run; events: GameEvent[]; fx: RunFx[] } {
  const r = makeRun(seed);
  for (let i = 0; i < 1.6 / TICK; i++) r.run.tick(TICK);
  // Clear the generated track so the test controls what is ahead.
  r.run.gen.obstacles.length = 0;
  r.run.gen.pickups.length = 0;
  return r;
}

let ids = 100000;
/** `lane` is relative to the centre lane (-1 left, 0 centre, 1 right). */
function put(run: Run, kind: ObstacleKind, lane: -1 | 0 | 1, front: number): void {
  const x = OBSTACLE_DEFS[kind].lanes === 3 ? 0 : lane * LANE_WIDTH;
  run.gen.obstacles.push({ id: ids++, kind, lane: lane + 1, x, d: front + OBSTACLE_DEFS[kind].length / 2, k: 0, seed: 1, flipped: false });
  run.gen.obstacles.sort((a, b) => a.d - b.d);
}

function ticks(run: Run, seconds: number): void {
  for (let i = 0; i < seconds / TICK && run.phase !== "over"; i++) run.tick(TICK);
}

describe("run", () => {
  it("counts down 3-2-1-0 then runs", () => {
    const { run, events } = makeRun(1);
    for (let i = 0; i < 2 / TICK; i++) run.tick(TICK);
    const counts = events.filter((e) => e.type === "countdown").map((e) => (e.type === "countdown" ? e.value : -1));
    expect(counts).toEqual([3, 2, 1, 0]);
    expect(events[0]).toMatchObject({ type: "zone", first: true });
    expect(run.phase).toBe("running");
    expect(run.player.p).toBeGreaterThan(3);
  });

  it("without input the runner eventually crashes and the run ends", () => {
    const { run, events } = makeRun(2);
    for (let i = 0; i < 120 / TICK && run.phase !== "over"; i++) run.tick(TICK);
    expect(run.phase).toBe("over");
    const over = events.find((e) => e.type === "gameover");
    expect(over).toBeDefined();
    expect(events.some((e) => e.type === "crash" || e.type === "caught")).toBe(true);
  });

  it("the autopilot gets far and collects things", () => {
    let best = 0;
    // One seed on CI: the hosted runners are several times slower than a laptop.
    for (const seed of process.env["CI"] ? [11] : [11, 12, 13]) {
      const { run, events } = makeRun(seed);
      const bot = new Bot();
      let maxPlan = 0;
      for (let i = 0; i < 150 / TICK && run.phase !== "over"; i++) {
        bot.update(run);
        maxPlan = Math.max(maxPlan, bot.lastPlanMs);
        run.tick(TICK);
      }
      best = Math.max(best, run.player.p);
      const summary = run.summary();
      // eslint-disable-next-line no-console
      console.info(`seed ${seed}: ${summary.distance} m, score ${summary.score}, bellotas ${summary.bellotas}, powerups ${summary.powerups}, jumps ${summary.jumps}, rolls ${summary.rolls}, near ${summary.nearMisses}, roof ${summary.roofMetres} m, zones ${summary.zonesCompleted}, ${run.phase === "over" ? summary.cause : "alive"}, stumbles ${events.filter((e) => e.type === "stumble").length}, max plan ${maxPlan.toFixed(1)} ms`);
      expect(summary.bellotas).toBeGreaterThan(20);
    }
    expect(best).toBeGreaterThan(1500);
  }, 120_000);

  it("a side stumble bounces back; a second one soon after gets you caught", () => {
    const { run, events } = startRunning(3);
    const p = run.player.p;
    put(run, "bus", -1, p - 2);
    run.push("left");
    ticks(run, 0.3);
    expect(events.some((e) => e.type === "stumble")).toBe(true);
    expect(run.player.lane).toBe(1);
    // He is still catching up (out of frame), but a second stumble already catches you.
    expect(run.chaser.close).toBe(true);
    put(run, "bus", 1, run.player.p - 2);
    run.push("right");
    ticks(run, 2);
    expect(events.some((e) => e.type === "caught")).toBe(true);
    const over = events.find((e) => e.type === "gameover");
    expect(over?.type === "gameover" && over.summary.cause).toBe("caught");
  });

  it("a catch: the runner stumbles to a stop as the waiter's hand lands, then a hold before game over", () => {
    const { run, events } = startRunning(3);
    put(run, "bus", -1, run.player.p - 2);
    run.push("left");
    ticks(run, 0.3);
    ticks(run, 1.5);
    put(run, "bus", 1, run.player.p - 2);
    run.push("right");
    for (let i = 0; i < 60 && run.phase === "running"; i++) run.tick(TICK);
    expect(run.cause).toBe("caught");
    const speed = run.player.speed;
    expect(speed).toBeGreaterThan(5);
    expect(run.catchTime).toBeGreaterThanOrEqual(CATCH_REACH_TIME);
    ticks(run, run.catchTime + TICK);
    expect(run.player.speed).toBe(0);
    expect(run.chaser.gap).toBeCloseTo(CHASER_GRAB, 6);
    expect(run.chaser.grabbed).toBe(1);
    // The camera holds on the two before the game-over screen.
    expect(events.some((e) => e.type === "gameover")).toBe(false);
    ticks(run, CATCH_HOLD);
    expect(run.phase).toBe("over");
    expect(events.some((e) => e.type === "gameover")).toBe(true);
  });

  it("the patinete absorbs one crash", () => {
    const { run, events } = startRunning(4);
    run.powerups.push({ kind: "patinete", remaining: 10, duration: 10 });
    put(run, "coche", 0, run.player.p + 8);
    ticks(run, 1.5);
    expect(events.some((e) => e.type === "shield-break")).toBe(true);
    expect(events.some((e) => e.type === "crash")).toBe(false);
    expect(run.active("patinete")).toBeUndefined();
    put(run, "coche", 0, run.player.p + 10);
    ticks(run, 2);
    expect(events.some((e) => e.type === "crash")).toBe(true);
  });

  it("bellotas: collected only where the body reaches them, with a burst where they were", () => {
    const { run, events, fx } = startRunning(6);
    const p = run.player.p;
    const x0 = run.player.x;
    const bell = (id: number, dx: number, d: number, y: number): void => {
      run.gen.pickups.push({ id, kind: "bellota", lane: 1, x: x0 + dx, d, y });
    };
    // A trail in the next lane, one in the runner's own lane, one above the head.
    for (let i = 0; i < 5; i++) bell(300000 + i, LANE_WIDTH, p + 10 + i * 2.4, 0.9);
    bell(300010, 0, p + 25, 0.9);
    bell(300011, 0, p + 35, 2.3);
    run.gen.pickups.sort((a, b) => a.d - b.d);
    ticks(run, 3);
    expect([...run.taken].sort()).toEqual([300010]);
    expect(run.bellotas).toBe(1);
    expect(events.filter((e) => e.type === "pickup")).toEqual([{ type: "pickup", kind: "bellota" }]);
    const burst = fx.find((f) => f.type === "burst");
    expect(burst).toMatchObject({ type: "burst", kind: "bellota", x: x0, y: 0.9, d: p + 25 });
  });

  it("bellotas: the collection volume is the body plus the bellota's size", () => {
    const { run } = startRunning(6);
    const s = run.player;
    const top = s.y + 1.75;
    expect(reachesPickup(s, "bellota", s.x + 0.55, s.y + 1, s.p)).toBe(true);
    // Half a lane over (beside the runner): not collected, a power-up's halo still is.
    expect(reachesPickup(s, "bellota", s.x + 0.8, s.y + 1, s.p)).toBe(false);
    expect(reachesPickup(s, "iman", s.x + 0.8, s.y + 1, s.p)).toBe(true);
    expect(reachesPickup(s, "bellota", s.x, top + 0.25, s.p)).toBe(true);
    expect(reachesPickup(s, "bellota", s.x, top + 0.4, s.p)).toBe(false);
    expect(reachesPickup(s, "bellota", s.x, s.y + 1, s.p + 1)).toBe(false);
  });

  it("bellotas: without the imán nothing moves; one flying when it runs out is still collected", () => {
    const { run, events } = startRunning(7);
    const p = run.player.p;
    run.gen.pickups.push({ id: 310000, kind: "bellota", lane: 1, x: run.player.x + LANE_WIDTH, d: p + 4, y: 0.9 });
    ticks(run, 0.05);
    expect(run.magnet.size).toBe(0);
    run.powerups.push({ kind: "iman", remaining: 2 * TICK, duration: 10 });
    ticks(run, 3 * TICK);
    expect(run.active("iman")).toBeUndefined();
    expect(run.magnet.has(310000)).toBe(true);
    ticks(run, 0.5);
    expect(run.taken.has(310000)).toBe(true);
    expect(events.some((e) => e.type === "pickup" && e.kind === "bellota")).toBe(true);
  });

  it("a roll on the patinete is a crouch; spamming roll is one roll", () => {
    const { run, events } = startRunning(8);
    for (let i = 0; i < 6; i++) {
      run.push("roll");
      ticks(run, 0.05);
    }
    run.powerups.push({ kind: "patinete", remaining: 10, duration: 10 });
    ticks(run, 1);
    run.push("roll");
    ticks(run, 0.05);
    expect(events.filter((e) => e.type === "roll")).toEqual([{ type: "roll" }, { type: "roll", crouch: true }]);
  });

  it("collecting the seven letters completes the word", () => {
    const { run, events } = startRunning(5);
    const p = run.player.p;
    for (let i = 0; i < 7; i++) run.gen.pickups.push({ id: 200000 + i, kind: "letra", lane: 1, x: 0, d: p + 10 + i * 6, y: 1 });
    ticks(run, 5);
    const letters = events.flatMap((e) => (e.type === "pickup" && e.kind === "letra" ? [e.letterIndex] : []));
    expect(letters).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(events.some((e) => e.type === "word-complete")).toBe(true);
    expect(run.lettersCollected).toBe(0);
    expect(run.summary().wordsCompleted).toBe(1);
  });

  it("tutorial: prompts each step, forgives mistakes and hands over to normal play", () => {
    const { run, events } = makeRun(8, true);
    let slowed = false;
    const end = run.gen.tutorialEnd;
    for (let i = 0; i < 40 / TICK && run.phase !== "over" && run.player.p < end + 3; i++) {
      run.tick(TICK);
      if (run.timeScale < 0.7) slowed = true;
    }
    // No input at all: every obstacle is stumbled through, the run goes on.
    expect(run.phase).toBe("running");
    expect(run.player.p).toBeGreaterThan(end);
    expect(slowed).toBe(true);
    const hints = events.flatMap((e) => (e.type === "hint" ? [e.action] : []));
    expect(hints.slice(1)).toEqual(["done", "jump", "done", "roll", "done", "jump", "done", "complete"]);
    expect(events.some((e) => e.type === "stumble" || e.type === "crash" || e.type === "caught")).toBe(false);
    expect(run.timeScale).toBe(1);
  });

  it("tutorial: the autopilot performs each prompted action", () => {
    const { run, events } = makeRun(9, true);
    const bot = new Bot();
    for (let i = 0; i < 40 / TICK && run.phase !== "over" && run.player.p < 260; i++) {
      bot.update(run);
      run.tick(TICK);
    }
    expect(run.player.p).toBeGreaterThan(250);
    expect(events.some((e) => e.type === "hint" && e.action === "complete")).toBe(true);
    expect(run.jumps).toBeGreaterThanOrEqual(2);
    expect(run.rolls).toBeGreaterThanOrEqual(1);
  });

  it("after pause and resume (3-2-1) the run continues at the speed it had", () => {
    const { run } = startRunning(17);
    ticks(run, 3);
    const before = run.player.speed;
    const p = run.player.p;
    expect(before).toBeGreaterThan(10);
    run.startCountdown(false, true);
    let first = -1;
    for (let i = 0; i < 2 / TICK; i++) {
      run.tick(TICK);
      // Through the countdown the runner keeps its speed (the world just waits).
      if (run.countdown > 0) expect(run.player.speed).toBe(before);
      else if (first < 0) first = run.player.speed;
    }
    expect(Math.abs(first - before)).toBeLessThan(0.2);
    expect(run.player.p).toBeGreaterThan(p);
  });

  it("resume countdowns are flagged", () => {
    const { run, events } = startRunning(10);
    run.startCountdown(false, true);
    ticks(run, 2);
    const resumed = events.filter((e) => e.type === "countdown" && e.resume === true).length;
    expect(resumed).toBe(4);
  });

  it("stork flight: rises, flies over traffic, collects air bellotas, lands safely", () => {
    const { run, events } = startRunning(12);
    const s = run.player;
    run.gen.pickups.push({ id: 300000, kind: "ciguena", lane: 1, x: 0, d: s.p + 6, y: 1 });
    ticks(run, 0.6);
    expect(events.some((e) => e.type === "powerup-start" && e.kind === "ciguena")).toBe(true);
    expect(s.carried).toBe(true);
    ticks(run, 0.7);
    expect(s.y).toBeCloseTo(FLIGHT_HEIGHT, 1);
    // A wall of buses below is harmless, and lanes still work.
    for (const lane of [-1, 0, 1] as const) put(run, "bus", lane, s.p + 15);
    run.push("left");
    ticks(run, 0.5);
    expect(s.lane).toBe(0);
    const before = run.bellotas;
    // Put obstacles right where it will land: they must be cleared away.
    const landAt = s.p + s.speed * (POWERUPS.ciguena.baseDuration - 1.8);
    for (const lane of [-1, 0, 1] as const) put(run, "coche", lane, landAt);
    ticks(run, POWERUPS.ciguena.baseDuration);
    expect(s.carried).toBe(false);
    expect(run.phase).toBe("running");
    expect(run.removed.size).toBeGreaterThanOrEqual(3);
    expect(events.some((e) => e.type === "powerup-end" && e.kind === "ciguena")).toBe(true);
    expect(events.some((e) => e.type === "crash" || e.type === "stumble")).toBe(false);
    ticks(run, 0.5);
    expect(s.grounded).toBe(true);
    expect(s.y).toBe(0);
    expect(run.bellotas).toBeGreaterThanOrEqual(before);
  });

  it("stork flight: the autopilot steers into the air bellota lines", () => {
    const { run } = startRunning(13);
    const bot = new Bot();
    run.gen.pickups.push({ id: 300001, kind: "ciguena", lane: 1, x: 0, d: run.player.p + 6, y: 1 });
    const before = run.bellotas;
    for (let i = 0; i < 0.7 / TICK; i++) {
      bot.update(run);
      run.tick(TICK);
    }
    const air = run.gen.pickups.filter((p) => p.y > FLIGHT_HEIGHT).length;
    const length = run.player.speed * (POWERUPS.ciguena.baseDuration - 1.8);
    // About 3 bellotas per 10 m of cruise.
    expect(air).toBeGreaterThan((length / 10) * 2.4);
    for (let i = 0; i < 7 / TICK; i++) {
      bot.update(run);
      run.tick(TICK);
    }
    expect(run.bellotas - before).toBeGreaterThan(air * 0.7);
  });

  it("debug start zone: one consistent zone event and zone count", () => {
    const events: GameEvent[] = [];
    const run = new Run({
      seed: 5, powerupDuration: (k) => POWERUPS[k].baseDuration, baseMultiplier: () => 1,
      emit: (e) => events.push(e), fx: () => {},
    });
    run.begin("casco-antiguo");
    const zones = events.filter((e) => e.type === "zone");
    expect(zones).toHaveLength(1);
    expect(zones[0]).toMatchObject({ type: "zone", first: true, zone: { id: "casco-antiguo" } });
    expect(ZONES[run.zonesCompleted % ZONES.length]?.id).toBe("casco-antiguo");
  });

  it("two letters on screen at once keep their own letters", () => {
    const { run, events } = startRunning(14);
    const p = run.player.p;
    run.gen.pickups.push({ id: 400000, kind: "letra", lane: 1, x: 0, d: p + 10, y: 1 });
    run.gen.pickups.push({ id: 400001, kind: "letra", lane: 1, x: 0, d: p + 30, y: 1 });
    // Both become visible (assigned) before the first is taken.
    expect(run.letterFor(400000)).toBe(0);
    expect(run.letterFor(400001)).toBe(1);
    ticks(run, 1.2);
    expect(run.letterFor(400001)).toBe(1);
    ticks(run, 2);
    const letters = events.flatMap((e) => (e.type === "pickup" && e.kind === "letra" ? [e.letterIndex] : []));
    expect(letters).toEqual([0, 1]);
    expect(run.summary().letters).toBe(2);
  });

  it("a missed letter hands its letter to the next one", () => {
    const { run, events } = startRunning(15);
    const p = run.player.p;
    run.gen.pickups.push({ id: 400010, kind: "letra", lane: 2, x: LANE_WIDTH, d: p + 10, y: 1 });
    run.gen.pickups.push({ id: 400011, kind: "letra", lane: 1, x: 0, d: p + 30, y: 1 });
    expect(run.letterFor(400010)).toBe(0);
    expect(run.letterFor(400011)).toBe(1);
    ticks(run, 3);
    const letters = events.flatMap((e) => (e.type === "pickup" && e.kind === "letra" ? [e.letterIndex] : []));
    expect(letters).toEqual([0]);
  });

  it("the start: the waiter chases right behind for 4-5 s, then drops back out of frame; the HUD follows him, never hot", () => {
    const { run } = makeRun(16);
    // (the opening now meets a parked car 30-40 m in: this test is about the chase, not dodging)
    run.invincible = true;
    for (let i = 0; i < COUNTDOWN_TIME / TICK + 1; i++) run.tick(TICK);
    let close = 0;
    let gone = -1;
    let worstHud = 0;
    for (let t = 0; t < 9; t += TICK) {
      run.tick(TICK);
      // In frame and close: within the wide street camera's frame edge (≈ 4.7 m).
      if (run.chaser.gap <= 4) close += TICK;
      if (gone < 0 && run.chaser.gap > 8) gone = t;
      expect(run.chaser.gap).toBeGreaterThanOrEqual(CHASER_HEELS);
      worstHud = Math.max(worstHud, run.chaser.hudValue);
    }
    expect(close).toBeGreaterThan(4);
    expect(close).toBeLessThan(6);
    // Drops back gradually (not a pop): out of frame well after the close chase ends.
    expect(gone).toBeGreaterThan(close + 0.8);
    expect(worstHud).toBeLessThan(HUD_HOT);
    expect(run.chaser.hudValue).toBeLessThan(0.05);
  });

  it("a crash ends in a catch: the runner reels, the waiter runs in and grabs him, a hold, then game over (about 2 s)", () => {
    const { run, events } = startRunning(5);
    run.chaser.far();
    put(run, "coche", 0, run.player.p + 6);
    for (let i = 0; i < 2 / TICK && run.phase === "running"; i++) run.tick(TICK);
    expect(run.phase).toBe("ending");
    expect(run.cause).toBe("crash");
    expect(events.some((e) => e.type === "crash")).toBe(true);
    const crashedAt = run.player.p;
    let grabbedAt = -1;
    let t = 0;
    while (run.phase === "ending") {
      run.tick(TICK);
      t += TICK;
      if (grabbedAt < 0 && run.chaser.grabbed >= 1) grabbedAt = t;
    }
    expect(run.player.p).toBeCloseTo(crashedAt, 6);
    expect(grabbedAt).toBeGreaterThan(0.3);
    expect(run.chaser.gap).toBeCloseTo(CHASER_GRAB, 6);
    expect(t).toBeGreaterThan(1.6);
    expect(t).toBeLessThanOrEqual(ENDING_TIME + TICK);
    const over = events.find((e) => e.type === "gameover");
    expect(over?.type === "gameover" && over.summary.cause).toBe("crash");
  });

});

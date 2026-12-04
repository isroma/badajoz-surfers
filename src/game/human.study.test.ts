/**
 * Human-like autopilot study (skipped by default: about a minute per lap). Run with
 * `STUDY=1 npx vitest run src/game/human.study.test.ts` to print, for lap 1 and lap 2, the
 * distribution of death distances, the death causes, zones and patterns, and how the perfect bot
 * fares (vitest swallows console output of passing tests, so it writes to stdout).
 * `STUDY_SEEDS=<n>` sets the number of seeds (30 by default), `STUDY_ONLY=1|2` runs one lap's study.
 */
import { expect, it } from "vitest";
import { OBSTACLE_DEFS, POWERUPS, type GameEvent, type ObstacleKind } from "../contracts";
import { Bot, HUMAN } from "./bot";
import { PLAIN_JUMP, PLAIN_ROLL } from "./fairness";
import { Run } from "./run";
import { LAP_LENGTH, TICK, zoneAt } from "./tuning";
import { useRealCourse } from "./test-course";

useRealCourse();
/** Node globals (the project has no @types/node). */
declare const process: { env: Record<string, string | undefined>; stdout: { write(s: string): boolean } };
const study = typeof process !== "undefined" && process.env["STUDY"] === "1";
const seeds = Number(process?.env?.["STUDY_SEEDS"] ?? 30) || 30;
const out = (line: string): void => void process.stdout.write(`${line}\n`);

function makeRun(seed: number, events: GameEvent[]): Run {
  return new Run({ seed: seed * 4241, powerupDuration: (k) => POWERUPS[k].baseDuration, baseMultiplier: () => 1, emit: (e) => events.push(e), fx: () => {} });
}

/** What a death was on: a vehicle, low clutter (a jump), something to roll under, or caught. */
function causeOf(run: Run): string {
  if (run.cause !== "crash") return run.cause;
  const kind: ObstacleKind | undefined = run.crashedOn;
  if (!kind) return "crash";
  if (PLAIN_JUMP.has(kind)) return "jump";
  if (PLAIN_ROLL.has(kind)) return "roll";
  return OBSTACLE_DEFS[kind].vehicle ? "vehicle" : "other";
}

function studyLap(lap: number): void {
  const rows: string[] = [];
  const dists: number[] = [];
  const byPat = new Map<string, number>();
  const byZone = new Map<string, number>();
  const byCause = new Map<string, number>();
  const start = (lap - 1) * LAP_LENGTH;
  for (let seed = 1; seed <= seeds; seed++) {
    const events: GameEvent[] = [];
    const run = makeRun(seed, events);
    // (later laps: from 400 m before the seam, so the first rows are not met cold at full speed;
    // a death before the seam shows as a negative distance)
    run.begin(undefined, start > 0 ? start - 400 : undefined);
    const bot = new Bot({ ...HUMAN, seed });
    for (let i = 0; i < 420 / TICK; i++) { if (run.phase === "ending" || run.phase === "over") break; bot.update(run); run.tick(TICK); }
    const s = run.player;
    dists.push(s.p - start);
    if (run.phase === "running") { rows.push(`seed ${seed}: ALIVE ${(s.p - start).toFixed(0)}`); continue; }
    const pat = run.gen.placed.filter((p) => p.start < s.p + 2 && p.end > s.p - 15).map((p) => p.name).join("+") || "gap";
    const zone = zoneAt(s.p).zone.id;
    const cause = causeOf(run);
    byPat.set(pat, (byPat.get(pat) ?? 0) + 1);
    byZone.set(zone, (byZone.get(zone) ?? 0) + 1);
    byCause.set(cause, (byCause.get(cause) ?? 0) + 1);
    const st = events.filter((e) => e.type === "stumble").length;
    rows.push(`seed ${seed}: ${(s.p - start).toFixed(0)} m ${cause}${run.crashedOn ? ":" + run.crashedOn : ""} ${zone} pat=${pat} st ${st} v ${s.speed.toFixed(1)}`);
  }
  dists.sort((a, b) => a - b);
  const q = (f: number): string => (dists[Math.floor(f * (dists.length - 1))] ?? 0).toFixed(0);
  out(`--- LAP ${lap} (human-like bot, ${seeds} seeds, metres from the lap start)`);
  out(rows.join("\n"));
  out(`MEDIAN ${q(0.5)} Q1 ${q(0.25)} Q3 ${q(0.75)}`);
  out(`CAUSES ${[...byCause].sort((a, b) => b[1] - a[1]).join(" | ")}`);
  out(`ZONES ${[...byZone].join(" | ")}`);
  out(`PATS ${[...byPat].sort((a, b) => b[1] - a[1]).join(" | ")}`);
}

/** `STUDY_ONLY=1` or `2`: just that lap's human-like study. */
const only = process?.env?.["STUDY_ONLY"];
it.skipIf(!study || only === "2")("human-like bot study, lap 1", () => studyLap(1), 3_600_000);
it.skipIf(!study || only === "1")("human-like bot study, lap 2", () => studyLap(2), 3_600_000);

it.skipIf(!study || only !== undefined)("perfect bot: 180 s on laps 1 and 2", () => {
  for (const lap of [1, 2]) {
    const res: string[] = [];
    for (let seed = 1; seed <= Math.min(seeds, 10); seed++) {
      const run = makeRun(seed, []);
      const start = (lap - 1) * LAP_LENGTH;
      run.begin(undefined, start > 0 ? start - 400 : undefined);
      const bot = new Bot();
      for (let i = 0; i < 180 / TICK; i++) { if (run.phase === "ending" || run.phase === "over") break; bot.update(run); run.tick(TICK); }
      res.push(run.phase === "running" ? "alive" : `${(run.player.p - start).toFixed(0)}:${causeOf(run)}:${run.crashedOn ?? ""}`);
    }
    out(`PERFECT lap ${lap}: ${res.join(" ")}`);
  }
}, 3_600_000);

it("a human-like player gets well past the opening, and the run gets hard enough to end it", () => {
  // (the study above measures it properly: a lap-1 median of about 0.9-1.3 km is the target, #47;
  // the bot misses 3% of its presses, each fatal at the last moment, so a few die early)
  const dists: number[] = [];
  let ended = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    const run = makeRun(seed, []);
    run.begin();
    const bot = new Bot({ ...HUMAN, seed });
    for (let i = 0; i < 150 / TICK; i++) {
      if (run.phase === "ending" || run.phase === "over") break;
      bot.update(run);
      run.tick(TICK);
    }
    if (run.phase !== "running") ended++;
    dists.push(run.player.p);
  }
  dists.sort((a, b) => a - b);
  expect(dists[6], `distances ${dists.map((d) => d.toFixed(0)).join(", ")}`).toBeGreaterThan(600);
  // (on the old route, before the difficulty curve, none of these ended within 150 s)
  expect(ended, `distances ${dists.map((d) => d.toFixed(0)).join(", ")}`).toBeGreaterThanOrEqual(6);
}, 240000);

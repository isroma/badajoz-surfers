/**
 * Pacing study (skipped by default: about a minute). Run with
 * `STUDY=1 npx vitest run src/game/pacing.study.test.ts` to print, for laps 1 and 2 over
 * `STUDY_SEEDS` seeds (30 by default), per 100 m of the lap: the obstacle rows, the forced rows
 * (no lane free: a jump or a roll for everyone), the required actions of a lazy runner (see
 * pacing.ts), the mean time between them and the longest quiet stretch; then the same by zone,
 * and what the generator was doing over the quiet stretches longer than QUIET s.
 * (vitest swallows console output of passing tests, so it writes to stdout)
 */
import { it } from "vitest";
import { CALM_CURVATURE, TrackGenerator, ZONE_MARGIN, lightFor } from "./track";
import { tableAt } from "./course";
import { forcedRows, type FairnessOptions } from "./fairness";
import { lazyRunner, secondsBetween, type Encounter } from "./pacing";
import type { ObstacleSpawn } from "./spawns";
import { footprintOf } from "./traffic";
import { LAP_LENGTH, speedAt, zoneAt } from "./tuning";
import { useRealCourse } from "./test-course";

const course = useRealCourse();
declare const process: { env: Record<string, string | undefined>; stdout: { write(s: string): boolean } };
const study = typeof process !== "undefined" && process.env["STUDY"] === "1";
const seeds = Number(process?.env?.["STUDY_SEEDS"] ?? 30) || 30;
const out = (line: string): void => void process.stdout.write(`${line}\n`);
/** Quiet stretches longer than this (s) are listed with their causes. */
const QUIET = 4;
/** The scripted opening of a fresh run ends about here (its quiet stretches are listed apart). */
const OPENING_END = 120;
const BIN = 100;

const opts: FairnessOptions = { layout: (d) => course.layoutAt(d), track: course.track, speed: speedAt };

/** Starts of rows: obstacles side by side (footprints within 2 m) are one row. */
function rowStarts(obstacles: readonly ObstacleSpawn[]): number[] {
  const spans = obstacles.map((o) => footprintOf(o)).sort((a, b) => a[0] - b[0]);
  const starts: number[] = [];
  let reach = -Infinity;
  for (const [a, b] of spans) {
    if (a > reach + 2) starts.push(a);
    reach = Math.max(reach, b);
  }
  return starts;
}

const kindsAt = (d: number): string => (course.layoutAt(d).kinds ?? []).map((k) => k[0]).join("");

/** What holds the generator back at d (the rules that leave the road empty). */
function causesAt(d: number, flights: TrackGenerator["flights"]): string[] {
  const w = ((d % LAP_LENGTH) + LAP_LENGTH) % LAP_LENGTH;
  const c: string[] = [];
  const span = zoneAt(d);
  if (d < OPENING_END) c.push("opening");
  if (d - span.start < ZONE_MARGIN || span.end - d < ZONE_MARGIN) c.push("zone-edge");
  if (Math.abs(d - lightFor(span)) < 60) c.push("finale");
  if (course.track.roundabouts.some((r) => w > r.arcFromS - 10 && w < r.arcToS + 10)) c.push("ring");
  const bends = course.bends().curvature;
  let calm = false;
  for (let x = d - 15; x <= d + 2 && !calm; x++) calm = tableAt(bends, course.lapLength, x) > CALM_CURVATURE;
  if (calm) c.push("bend");
  if (course.track.transitions.some((t) => w > t.s - 25 && w < t.s + 40)) c.push("layout-change");
  if (course.passages.some(([a, b]) => w > a - 15 && w < b + 10)) c.push("passage");
  if (flights.some((f) => d >= f.clearFrom && d <= f.clearTo)) c.push("stork");
  const k = kindsAt(d);
  if (k.includes("p")) c.push("pedestrian");
  return c.length > 0 ? c : ["pattern-gap"];
}

interface Lap {
  rows: number[];
  forced: number[];
  actions: number[];
  /** Per bin: sum of gaps (s) ending there, their count, and the longest quiet stretch overlapping it per seed. */
  gapSum: number[];
  gapN: number[];
  longest: number[][];
  firstAction: number[];
  quiet: { from: number; to: number; secs: number; seed: number; causes: Map<string, number>; rows: number; lane: string }[];
}

function newLap(bins: number): Lap {
  return {
    rows: new Array<number>(bins).fill(0),
    forced: new Array<number>(bins).fill(0),
    actions: new Array<number>(bins).fill(0),
    gapSum: new Array<number>(bins).fill(0),
    gapN: new Array<number>(bins).fill(0),
    longest: Array.from({ length: bins }, () => []),
    firstAction: [],
    quiet: [],
  };
}

function measure(lap: Lap, gen: TrackGenerator, enc: readonly Encounter[], base: number, seed: number): void {
  const bins = lap.rows.length;
  const bin = (d: number): number => Math.floor((d - base) / BIN);
  const inLap = (d: number): boolean => d >= base && d < base + LAP_LENGTH;
  for (const r of rowStarts(gen.obstacles)) if (inLap(r)) lap.rows[bin(r)]!++;
  for (const f of forcedRows(gen.obstacles, base, base + LAP_LENGTH, opts)) if (inLap(f)) lap.forced[bin(f)]!++;
  const mine = enc.filter((e) => inLap(e.d));
  lap.firstAction.push((mine[0]?.d ?? base + LAP_LENGTH) - base);
  const worst = new Array<number>(bins).fill(0);
  let prev = base;
  let lane = enc.filter((e) => e.d < base).pop()?.lane ?? 1;
  for (const e of [...mine, { d: base + LAP_LENGTH, action: "dodge" as const, lane: 1 }]) {
    lap.actions[Math.min(bins - 1, bin(e.d))]! += e.d < base + LAP_LENGTH ? 1 : 0;
    const t = secondsBetween(prev, e.d, speedAt);
    if (prev > base) {
      lap.gapSum[Math.min(bins - 1, bin(e.d))]! += t;
      lap.gapN[Math.min(bins - 1, bin(e.d))]!++;
    }
    for (let b = bin(prev); b <= Math.min(bins - 1, bin(e.d)); b++) worst[b] = Math.max(worst[b]!, t);
    if (t > QUIET) {
      const causes = new Map<string, number>();
      for (let d = prev + 0.5; d < e.d; d += 1) for (const c of causesAt(d, gen.flights)) causes.set(c, (causes.get(c) ?? 0) + 1);
      const rows = rowStarts(gen.obstacles).filter((r) => r > prev + 1 && r < e.d - 1).length;
      const kind = course.layoutAt((prev + e.d) / 2).kinds?.[lane] ?? "road";
      lap.quiet.push({ from: prev - base, to: e.d - base, secs: t, seed, causes, rows, lane: `${lane}:${kind}` });
    }
    prev = e.d;
    lane = e.lane;
  }
  worst.forEach((w, b) => lap.longest[b]!.push(w));
}

const med = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)] ?? 0;
};
const pad = (s: string | number, n: number): string => String(s).padStart(n);

function report(name: string, lap: Lap): void {
  const bins = lap.rows.length;
  const n = seeds;
  out(`--- ${name}: per ${BIN} m (means over ${n} seeds; quiet = longest stretch with no required action, median / worst seed)`);
  out("     m  zone             street                     lanes  rows forced% acts  gap s  quiet med/max");
  for (let b = 0; b < bins; b++) {
    const d = b * BIN;
    const w = d + BIN / 2;
    const zone = zoneAt(w).zone.id.slice(0, 15);
    const street = (course.streetNameAt(w) ?? "-").slice(0, 26);
    const rows = lap.rows[b]! / n;
    const forced = lap.rows[b]! > 0 ? (100 * lap.forced[b]!) / lap.rows[b]! : 0;
    const gap = lap.gapN[b]! > 0 ? lap.gapSum[b]! / lap.gapN[b]! : NaN;
    const longest = lap.longest[b]!;
    out(
      `${pad(d, 6)}  ${zone.padEnd(15)}  ${street.padEnd(26)} ${kindsAt(w).padEnd(5)} ${pad(rows.toFixed(1), 5)} ${pad(forced.toFixed(0), 6)} ${pad((lap.actions[b]! / n).toFixed(1), 5)} ${pad(Number.isNaN(gap) ? "-" : gap.toFixed(1), 6)}  ${pad(med(longest).toFixed(1), 5)}/${Math.max(...longest).toFixed(1)}`,
    );
  }
  out(`--- ${name}: by zone (per km; quiet = share of running time inside stretches longer than ${QUIET} s)`);
  for (const z of course.zones) {
    const b0 = Math.floor(z.fromS / BIN);
    const b1 = Math.ceil(z.toS / BIN);
    let rows = 0;
    let forced = 0;
    let acts = 0;
    let gs = 0;
    let gn = 0;
    let worst = 0;
    for (let b = b0; b < Math.min(bins, b1); b++) {
      rows += lap.rows[b]!;
      forced += lap.forced[b]!;
      acts += lap.actions[b]!;
      gs += lap.gapSum[b]!;
      gn += lap.gapN[b]!;
      worst = Math.max(worst, ...lap.longest[b]!);
    }
    const km = (z.toS - z.fromS) / 1000;
    const zoneTime = secondsBetween(z.fromS, z.toS, speedAt) * n;
    let quietT = 0;
    for (const q of lap.quiet) {
      const a = Math.max(q.from, z.fromS);
      const c = Math.min(q.to, z.toS);
      if (c > a) quietT += secondsBetween(a, c, speedAt);
    }
    out(
      `${z.id.padEnd(16)} rows/km ${pad((rows / n / km).toFixed(1), 5)}  forced ${pad(((100 * forced) / Math.max(1, rows)).toFixed(0), 3)}%  acts/km ${pad((acts / n / km).toFixed(1), 5)}  mean gap ${pad((gs / Math.max(1, gn)).toFixed(2), 5)} s  worst ${pad(worst.toFixed(1), 5)} s  quiet ${pad(((100 * quietT) / zoneTime).toFixed(0), 3)}%`,
    );
  }
  const causes = new Map<string, number>();
  let noRows = 0;
  for (const q of lap.quiet) {
    if (q.from < OPENING_END) continue;
    if (q.rows === 0) noRows++;
    for (const [c, m] of q.causes) causes.set(c, (causes.get(c) ?? 0) + m);
  }
  const quiet = lap.quiet.filter((q) => q.from >= OPENING_END);
  const byLane = new Map<string, number>();
  for (const q of quiet) byLane.set(q.lane, (byLane.get(q.lane) ?? 0) + 1);
  out(`--- ${name}: ${quiet.length} quiet stretches > ${QUIET} s past ${OPENING_END} m (${(quiet.length / n).toFixed(1)} per lap), ${noRows} with no row at all on the road`);
  out(`runner's lane in them: ${[...byLane].sort((a, b) => b[1] - a[1]).map(([c, m]) => `${c} ${m}`).join(" | ")}`);
  out(`causes (metres, a metre may have several): ${[...causes].sort((a, b) => b[1] - a[1]).map(([c, m]) => `${c} ${m}`).join(" | ")}`);
  const longest = [...quiet].sort((a, b) => b.secs - a.secs).slice(0, 12);
  for (const q of longest) {
    out(`  seed ${q.seed}: ${q.from.toFixed(0)}-${q.to.toFixed(0)} m ${q.secs.toFixed(1)} s rows ${q.rows} lane ${q.lane} ${zoneAt(q.from).zone.id} ${course.streetNameAt(q.from) ?? "-"}: ${[...q.causes].map(([c, m]) => `${c} ${m}`).join(", ")}`);
  }
  const fa = lap.firstAction;
  out(`first action at (m): median ${med(fa).toFixed(0)}, max ${Math.max(...fa).toFixed(0)}`);
}

it.skipIf(!study)("pacing study, laps 1 and 2", () => {
  const bins = Math.ceil(LAP_LENGTH / BIN);
  const laps = [newLap(bins), newLap(bins)];
  for (let seed = 1; seed <= seeds; seed++) {
    const gen = new TrackGenerator(seed * 4241, 0, {});
    gen.generateUntil(2 * LAP_LENGTH + 300);
    const enc = lazyRunner(gen.obstacles, 0, 2 * LAP_LENGTH + 200, opts);
    measure(laps[0]!, gen, enc, 0, seed);
    measure(laps[1]!, gen, enc, LAP_LENGTH, seed);
  }
  report("LAP 1", laps[0]!);
  report("LAP 2", laps[1]!);
}, 3_600_000);

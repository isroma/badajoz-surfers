/**
 * The obvious-way invariant over whole generated laps, and calm in tight bends and rings.
 */
import { describe, expect, it } from "vitest";
import { OBSTACLE_DEFS } from "../contracts";
import { PACE_MIN, tableAt } from "./course";
import { HEADROOM, PLAIN_JUMP, PLAIN_ROLL, ROOF_LANDING, forcedRows, narrowPoints, roofOnlyRows, roofRoutes, unfairPoints } from "./fairness";
import { createPlayer, type PlayerAction, type PlayerState } from "./player";
import { simulate } from "./solver";
import { BoxSet } from "./collision";
import { laneOffsetAt, laneOpenAt, layoutAt, merges, nearestLane } from "./lanes";
import { sweep, footprintOf } from "./traffic";
import { CALM_CURVATURE, TrackGenerator } from "./track";
import { WELCOME_GAP, WELCOME_UNTIL, paceAt, speedAt } from "./tuning";
import { useRealCourse } from "./test-course";

const course = useRealCourse();
const track = course.track;
const L = course.lapLength;

describe("an obvious way through, everywhere", () => {
  it("30 seeds × laps 1-3: from every lane with a free run-up, a plainly passable lane is reachable in time (0.5 s to spare)", () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const gen = new TrackGenerator(seed * 7717);
      gen.generateUntil(3 * L + 300);
      for (const v of unfairPoints(gen.obstacles, 60, 3 * L, { layout: layoutAt, track, speed: speedAt }, 5)) {
        bad.push(`seed ${seed}: lap ${Math.floor(v.d / L) + 1} s ${(v.d % L).toFixed(0)} lane ${v.lane}`);
      }
      if (bad.length > 10) break;
    }
    expect(bad).toEqual([]);
  }, 300_000);

  it("the opening: a short warm-up (no jump or roll in a road lane, oncoming only on the far side, two lanes open, rows WELCOME_GAP s apart)", () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const gen = new TrackGenerator(seed * 7717);
      gen.generateUntil(WELCOME_UNTIL + 400);
      const early = gen.obstacles.filter((o) => footprintOf(o)[0] < WELCOME_UNTIL);
      for (const o of early) {
        const lay = layoutAt(o.d);
        const road = (lay.kinds?.[nearestLane(lay, o.x)] ?? "road") === "road";
        // Oncoming traffic only in the oncoming lanes: a runner who stays on our side (own lanes,
        // walk-R) is never asked to act by it.
        if (o.k > 0) {
          const ids = (lay as { ids?: readonly string[] }).ids ?? [];
          const lane = nearestLane(lay, o.x);
          if ((lay.flow[lane] ?? 0) !== -1) bad.push(`seed ${seed}: oncoming ${o.kind} in ${ids[lane]} at ${o.d.toFixed(0)}`);
          const half = OBSTACLE_DEFS[o.kind].width / 2 + 0.3;
          lay.offsets.forEach((x, i) => {
            if ((ids[i] ?? "").startsWith("own-") || ids[i] === "walk-R") if (Math.abs(x - o.x) < half) bad.push(`seed ${seed}: oncoming ${o.kind} reaches ${ids[i]} at ${o.d.toFixed(0)}`);
          });
        }
        if (OBSTACLE_DEFS[o.kind].lanes === 3) bad.push(`seed ${seed}: ${o.kind} across the street at ${o.d.toFixed(0)}`);
        if (road && (PLAIN_JUMP.has(o.kind) || PLAIN_ROLL.has(o.kind))) bad.push(`seed ${seed}: ${o.kind} in a road lane at ${o.d.toFixed(0)}`);
      }
      const spans = early.map((o) => footprintOf(o)).sort((x, y) => x[0] - y[0]);
      let reach = -Infinity;
      for (const [a, b] of spans) {
        const gap = a - reach;
        const need = WELCOME_GAP * speedAt(a);
        if (gap > 2 && gap < need - 1e-6) bad.push(`seed ${seed}: rows ${gap.toFixed(1)} m apart at ${a.toFixed(0)}`);
        reach = Math.max(reach, b);
      }
      // The first obstacle is met 30-40 m in.
      const first = Math.min(...gen.obstacles.map((o) => footprintOf(o)[0]));
      if (first < 30 || first > 40) bad.push(`seed ${seed}: first obstacle at ${first.toFixed(1)}`);
      for (const d of narrowPoints(early, 60, WELCOME_UNTIL, { layout: layoutAt, track, speed: speedAt }, 3)) bad.push(`seed ${seed}: one lane open at ${d.toFixed(0)}`);
      if (bad.length > 10) break;
    }
    expect(bad).toEqual([]);
  }, 120_000);

  it("the difficulty is felt: no forced row in the warm-up, forced rows (no empty lane) from ~500 m, denser and more forced later and on lap 2, two in sequence after 2 km", () => {
    // Bands of run distance: [from, to).
    const bands = { warm: [60, WELCOME_UNTIL], early: [500, 2000], late: [2000, L], lap2: [L, 2 * L] } as const;
    const forced = { warm: 0, early: 0, late: 0, lap2: 0 };
    const rows = { warm: 0, early: 0, late: 0, lap2: 0 };
    let doubles = 0;
    const seeds = 8;
    const opts = { layout: layoutAt, track, speed: speedAt };
    const band = (d: number): keyof typeof bands | null => {
      for (const k of Object.keys(bands) as (keyof typeof bands)[]) if (d >= bands[k][0] && d < bands[k][1]) return k;
      return null;
    };
    for (let seed = 1; seed <= seeds; seed++) {
      const gen = new TrackGenerator(seed * 7717);
      gen.generateUntil(2 * L + 300);
      const f = forcedRows(gen.obstacles, 0, 2 * L, opts);
      f.forEach((d, i) => {
        const k = band(d);
        if (k) forced[k]++;
        const prev = f[i - 1];
        // Two forced actions in sequence: the second within 2.5 s of the first.
        if (d >= bands.late[0] && prev !== undefined && (d - prev) / speedAt(d) < 2.5) doubles++;
      });
      // Rows: obstacle fronts more than 2 m apart.
      let last = -Infinity;
      for (const a of gen.obstacles.map((o) => footprintOf(o)[0]).sort((x, y) => x - y)) {
        if (a - last > 2) {
          const k = band(a);
          if (k) rows[k]++;
        }
        last = a;
      }
    }
    // Per minute of running at the planned speed.
    const minutes = (k: keyof typeof bands): number => {
      let t = 0;
      for (let d = bands[k][0]; d < bands[k][1]; d += 10) t += 10 / speedAt(d);
      return (t * seeds) / 60;
    };
    const rate = (n: Record<keyof typeof bands, number>, k: keyof typeof bands): number => n[k] / minutes(k);
    expect(forced.warm).toBe(0);
    expect(rate(forced, "early")).toBeGreaterThan(0.2);
    expect(rate(forced, "late")).toBeGreaterThan(rate(forced, "early") * 1.2);
    expect(rate(forced, "lap2")).toBeGreaterThan(rate(forced, "early") * 1.2);
    expect(rate(rows, "late")).toBeGreaterThan(rate(rows, "early"));
    expect(rate(rows, "lap2")).toBeGreaterThan(rate(rows, "early"));
    expect(doubles).toBeGreaterThan(seeds);
  }, 120_000);

  it("no vehicle drives through a boundary where its lane changes flow (it comes out of / turns off at it)", () => {
    // Each boundary with the lateral lines of the lanes that change flow there.
    // (a scooter coming towards the runner may ride on from a pedestrian street into an oncoming
    // lane or back: both carry it, so that change does not stop it)
    const carries = (kind: string, k: number, flow: number): boolean => (k > 0 ? flow === -1 || (flow === 0 && kind === "moto") : flow === 1);
    const bounds = track.transitions
      .filter((t) => t.flowChanges.length > 0)
      .map((t) => {
        const a = track.stretches[t.fromIndex]!.layout;
        const b = track.stretches[t.toIndex]!.layout;
        return { s: t.s, lanes: t.flowChanges.map((i) => ({ x: a.offsets[i]!, from: a.flow[i]!, to: b.flow[t.map[i]!]! })) };
      });
    expect(bounds.length).toBeGreaterThan(3);
    const bad: string[] = [];
    let cut = 0;
    // (30 seeds: with more forced rows there is less oncoming traffic, so the vehicles cut short
    // at a boundary, which the last check wants to see, are rarer)
    for (let seed = 1; seed <= 30; seed++) {
      const gen = new TrackGenerator(seed * 131);
      gen.generateUntil(2 * L);
      for (const o of gen.obstacles) {
        if (o.k === 0) continue;
        if (o.beyond !== undefined) cut++;
        const [s0, s1] = sweep(o);
        const top = Math.min(s1, o.beyond ?? Infinity);
        for (const b of bounds) {
          if (!b.lanes.some((l) => Math.abs(l.x - o.x) < 0.3 && !(carries(o.kind, o.k, l.from) && carries(o.kind, o.k, l.to)))) continue;
          for (const base of [0, L, 2 * L]) {
            const at = base + b.s;
            if (s0 < at - 3 && top > at + 3) bad.push(`seed ${seed}: ${o.kind} k ${o.k.toFixed(2)} drives through ${b.s.toFixed(0)}`);
          }
        }
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
    expect(cut).toBeGreaterThan(0);
  }, 120_000);

  it("every stopped bus (#42) leaves another lane plainly passable or on a roof route all along it, or has a ramp onto its roof", () => {
    const bad: string[] = [];
    let stopped = 0;
    let roofs = 0;
    const RUNNER = 0.3;
    for (let seed = 1; seed <= 40; seed++) {
      const gen = new TrackGenerator(seed * 977);
      gen.generateUntil(L + 300);
      const all = gen.obstacles;
      const routes = roofRoutes(all);
      const bits = (x: number, d: number): number => {
        let b = 0;
        for (const o of all) {
          const [a, e] = footprintOf(o);
          if (d < a - 0.2 || d > e + 0.2 || Math.abs(o.x - x) >= (o.span ?? OBSTACLE_DEFS[o.kind].width) / 2 + RUNNER) continue;
          b |= PLAIN_JUMP.has(o.kind) ? 1 : PLAIN_ROLL.has(o.kind) ? 2 : 4;
        }
        return b;
      };
      for (const bus of all) {
        if (bus.kind !== "bus" || (bus.k !== 0 && bus.stop === undefined) || bus.d > L) continue;
        stopped++;
        const [a, e] = footprintOf(bus);
        // A roof route: the ramp truck stands just behind it in its lane.
        const ramp = all.some((r) => r.kind === "camion-rampa" && Math.abs(r.x - bus.x) < 0.3 && footprintOf(r)[1] <= a + 0.5 && footprintOf(r)[1] > a - 30);
        if (ramp) {
          roofs++;
          continue;
        }
        for (let d = a; d <= e; d += 0.5) {
          const lay = layoutAt(d);
          let open = false;
          for (let l = 0; l < lay.offsets.length && !open; l++) {
            const x = laneOffsetAt(track, l, d);
            if (Math.abs(x - bus.x) < 0.3 || !laneOpenAt(track, l, d)) continue;
            const b = bits(x, d);
            open = ((b & 4) === 0 && b !== 3) || routes.some((r) => Math.abs(r.x - x) < 0.5 && d >= r.from - 0.2 && d <= r.to + 0.2);
          }
          if (!open) {
            bad.push(`seed ${seed}: bus at ${bus.d.toFixed(0)} (${bus.role ?? "driving"}) blocks every lane at ${d.toFixed(0)}`);
            break;
          }
        }
      }
      if (bad.length > 10) break;
    }
    expect(bad).toEqual([]);
    // (the check is not vacuous: stopped buses at real stops and on roof routes are common)
    // (about 17 per seed's lap, a third of them on a ramp's roof route)
    expect(stopped).toBeGreaterThan(400);
    expect(roofs).toBeGreaterThan(100);
  }, 300_000);

  it("roofs are a main way to play (#42): a two-minute run offers at least two roof routes", () => {
    // Distance covered in two minutes at the planned speed.
    let d2 = 0;
    for (let t = 0; t < 120; t += 0.05) d2 += speedAt(d2) * 0.05;
    const ROOF_ROUTES = new Set(["rampRoof", "carHop", "trafficJam"]);
    const short: string[] = [];
    const seeds = 30;
    for (let seed = 1; seed <= seeds; seed++) {
      const gen = new TrackGenerator(seed * 4241);
      gen.generateUntil(d2 + 200);
      const n = gen.placed.filter((p) => p.start < d2 && ROOF_ROUTES.has(p.name)).length;
      if (n < 2) short.push(`seed ${seed}: ${n}`);
    }
    // "Typical": nine runs in ten.
    expect(short.length, short.join(", ")).toBeLessThanOrEqual(seeds / 10);
  });

  it("roof-only rows (#42): none before the run's first roof route (an open lane beside it); a scripted player reaches the ramp from every lane and survives the roofs", () => {
    const bad: string[] = [];
    let rows = 0;
    let starts = 0;
    const opts = { layout: layoutAt, track, speed: speedAt };
    for (let seed = 1; seed <= 40; seed++) {
      const gen = new TrackGenerator(seed * 4241);
      gen.generateUntil(2 * L + 300);
      const found = roofOnlyRows(gen.obstacles, 0, 2 * L, opts);
      const first = gen.placed.find((p) => p.name === "rampRoof");
      const routes = roofRoutes(gen.obstacles);

      for (const d of found) {
        rows++;
        if (!first || d < first.end) bad.push(`seed ${seed}: roof-only row at ${d.toFixed(0)} before the first roof route`);
        const r = routes.find((q) => d >= q.from - 1 && d <= q.to + 1);
        if (!r) {
          bad.push(`seed ${seed}: roof-only row at ${d.toFixed(0)} without a roof route`);
          continue;
        }
        // From every lane the runner can be in within HEADROOM s of the ramp: react (0.3 s),
        // press towards the ramp's lane every 0.25 s until in it (jumping or rolling what is
        // plainly jumpable or roll-under on the way, 0.2 s ahead), then just run: up the ramp,
        // along the roofs, down to the road. As late as a human could (in the ramp's lane 0.3 s
        // before its foot), or earlier when something is in the lane on the way.
        const v = speedAt(r.from);
        const target = nearestLane(layoutAt(r.from), r.x);
        const end = r.to + ROOF_LANDING * speedAt(r.to) + 5;
        const plain = gen.obstacles.filter((o) => (PLAIN_JUMP.has(o.kind) || PLAIN_ROLL.has(o.kind)) && o.d > r.from - 3 * v && o.d < r.from);
        const run = (start: number, l: number): PlayerState => {
          const s = createPlayer(start, l, layoutAt(start));
          const world = new BoxSet(gen.obstacles, null, 60, layoutAt);
          let t = 0;
          let next = 0.3;
          while (s.p < end) {
            const off = r.x - laneOffsetAt(track, s.lane, s.p);
            const ahead = plain.find((o) => Math.abs(o.x - s.x) < (o.span ?? OBSTACLE_DEFS[o.kind].width) / 2 + 0.3 && footprintOf(o)[0] > s.p && footprintOf(o)[0] < s.p + 0.2 * v);
            let action: PlayerAction | null = null;
            if (ahead && s.grounded && s.roll <= 0 && t >= 0.3) action = PLAIN_JUMP.has(ahead.kind) ? "jump" : "roll";
            else if (Math.abs(off) > 0.5 && t >= next) {
              action = off < 0 ? "left" : "right";
              next = t + 0.25;
            }
            if (!simulate(s, action, 1, 1 / 120, world, speedAt)) break;
            t += 1 / 120;
          }
          return s;
        };
        for (let l = 0; l < layoutAt(r.from).offsets.length; l++) {
          const latest = 0.3 + 0.3 * Math.abs(target - l) + 0.3;
          if (latest > HEADROOM) bad.push(`seed ${seed}: roof-only row at ${d.toFixed(0)}: lane ${l} is too far from the ramp`);
          let last: PlayerState | null = null;
          for (let lead = latest; lead <= HEADROOM + 1e-6 && !(last && last.p >= end); lead += 0.1) {
            const start = r.from - v * lead;
            // (a lane the runner can be in then: open and settled, and nothing in it until it
            // leaves it, or until the ramp if it is the ramp's lane: anything earlier is the
            // previous row's business, which the fairness check covers)
            const x = laneOffsetAt(track, l, start);
            const leaves = l === target ? r.from : start + 0.6 * v + 1;
            const busy = gen.obstacles.some((o) => !r.members.includes(o) && Math.abs(o.x - x) < (o.span ?? OBSTACLE_DEFS[o.kind].width) / 2 + 0.3 && footprintOf(o)[1] > start && footprintOf(o)[0] < leaves);
            if (!laneOpenAt(track, l, start) || Math.abs(x - laneOffsetAt(track, l, r.from)) > 0.5 || busy) continue;
            const s = run(start, l);
            if (!last || s.p >= end) last = s;
          }
          if (!last) continue;
          starts++;
          if (last.p < end) {
            const s = last;
            const hit = gen.obstacles.filter((o) => Math.abs(o.x - s.x) < 1.6 && footprintOf(o)[0] < s.p + 1 && footprintOf(o)[1] > s.p - 1).map((o) => o.kind);
            bad.push(`seed ${seed}: roof-only row at ${d.toFixed(0)}: from lane ${l} the runner hits ${hit.join("+")} at ${s.p.toFixed(1)} (from ${s.pp.toFixed(1)}, y ${s.y.toFixed(2)}, ramp ${r.from.toFixed(1)}-${r.to.toFixed(1)})`);
          }
        }
      }
      if (bad.length > 10) break;
    }
    expect(bad).toEqual([]);
    // (not vacuous: a few per seed over two laps)
    expect(rows).toBeGreaterThan(40);
    expect(starts).toBeGreaterThan(2 * rows);
  }, 300_000);

  it("a ramp onto a bus roof is a way through on its own, entered from the ramp only (the check itself)", () => {
    const at = track.marks.pylon - 30;
    const lay = layoutAt(at);
    const ramp = { kind: "camion-rampa" as const, lane: 2, x: lay.offsets[2]!, d: at, k: 0, seed: 0, flipped: false };
    const bus = { ...ramp, kind: "bus" as const, d: at + 3.5 + 0.6 + 5.5 };
    const walls = lay.offsets.flatMap((x, i) => (i === 2 ? [] : [0, 1].map((j) => ({ kind: "bus" as const, lane: i, x, d: at + 3 + 11.3 * j, k: 0, seed: 0, flipped: false }))));
    const o = { layout: layoutAt, track, speed: speedAt };
    expect(unfairPoints([...walls, ramp, bus], at - 80, at + 80, o)).toEqual([]);
    expect(roofOnlyRows([...walls, ramp, bus], at - 80, at + 80, o).length).toBe(1);
    // Without the ramp the bus is a wall like the others.
    expect(unfairPoints([...walls, bus], at - 80, at + 80, o).length).toBeGreaterThan(0);
    // Something on the roof, or nowhere to come down, and it is no way through.
    expect(unfairPoints([...walls, ramp, bus, { ...ramp, kind: "andamio" as const, d: bus.d }], at - 80, at + 80, o).length).toBeGreaterThan(0);
    expect(unfairPoints([...walls, ramp, bus, { ...ramp, kind: "valla" as const, d: bus.d + 7 }], at - 80, at + 80, o).length).toBeGreaterThan(0);
  });

  it("a wall of parked cars across every lane is caught (the check itself)", () => {
    const at = track.marks.pylon - 30;
    const lay = layoutAt(at);
    const wall = lay.offsets.map((x, i) => ({ kind: "coche" as const, lane: i, x, d: at, k: 0, seed: 0, flipped: false }));
    expect(unfairPoints(wall, at - 80, at + 60, { layout: layoutAt, track, speed: speedAt }).length).toBeGreaterThan(0);
    // The same row with the middle lane left open is fine (reachable from every lane in time).
    expect(unfairPoints(wall.filter((_, i) => i !== 2), at - 80, at + 60, { layout: layoutAt, track, speed: speedAt })).toEqual([]);
    // A street-wide barrier is plainly jumpable.
    expect(unfairPoints([{ kind: "valla-larga", lane: 1, x: 0, span: 30, d: at, k: 0, seed: 0, flipped: false }], at - 80, at + 60, { layout: layoutAt, track, speed: speedAt })).toEqual([]);
  });

  it("calm in tight bends and rings: nothing to dodge there, only ring lanes' own short tapers in a ring, the pace eases", () => {
    const bends = course.bends();
    let min = 1;
    for (let s = 0; s < L; s += 1) min = Math.min(min, paceAt(s));
    expect(min).toBeGreaterThanOrEqual(PACE_MIN - 1e-6);
    for (const m of merges(track).filter((x) => !x.opens)) {
      // A taper inside a ring is only a ring lane's own short closing (sized by sideways speed),
      // never an approach lane's taper running on into the ring.
      for (const st of track.stretches) {
        if (st.section.roundabout === null || m.s1 <= st.fromS + 0.5 || m.s0 >= st.toS) continue;
        expect(track.stretches[m.fromStretch], `taper ${m.s0.toFixed(0)}-${m.s1.toFixed(0)} in the ring ${st.fromS.toFixed(0)}`).toBe(st);
        expect(m.s1 - m.s0).toBeLessThan(st.toS - st.fromS);
      }
    }
    const rings = track.stretches.filter((st) => st.section.roundabout !== null);
    let circulating = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const gen = new TrackGenerator(seed * 31);
      gen.generateUntil(2 * L);
      for (const o of gen.obstacles) {
        const [a, b] = footprintOf(o);
        for (let d = Math.floor(a); d <= b; d++) expect(tableAt(bends.curvature, L, d), `${o.kind} at ${(d % L).toFixed(0)}`).toBeLessThanOrEqual(CALM_CURVATURE);
        if (o.k === 0 || !OBSTACLE_DEFS[o.kind].vehicle) continue;
        // On a ring traffic only circulates the ring's way, in its own lane: towards the runner,
        // who goes round against it.
        const [s0, s1] = sweep(o);
        for (const st of rings) {
          for (const base of [0, L]) {
            if (s1 > base + st.fromS && s0 < base + st.toS) {
              expect(o.k, `${o.kind} on the ring at ${st.fromS.toFixed(0)}`).toBeGreaterThan(0);
              circulating++;
            }
          }
        }
      }
    }
    // Traffic does circulate on the rings.
    expect(circulating).toBeGreaterThan(8);
  }, 120_000);
});

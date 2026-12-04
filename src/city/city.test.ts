import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateCity, CityDataError, type CityData } from "./data";
import { createTrack, createFrame, smoothPassesFor, wallClearance } from "./track";
import { LANES, LANE_MIN, sectionLayout, type LaneLayout } from "./lanes";
import { formatLayoutTable } from "./print-layouts";
import { SPLIT_MIN } from "./walls";
import {
  bucketByChunk,
  createGridIndex,
  indexBuildings,
  indexTrees,
  offsetRing,
  pointInPolygon,
  ringArea,
  ringCentroid,
  signedArea,
  triangulate,
  triangulatedArea,
  withWinding,
} from "./spatial";

const city: CityData = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
const track = createTrack(city);
const lap = track.lapLength;
const marks = track.marks;
/** Middle of the longest section with this name (positions move when the data is re-anchored). */
const sOf = (name: string, pick: (x: (typeof city.sections)[number]) => boolean = () => true): number => {
  const secs = city.sections.filter((x) => x.name === name && pick(x)).sort((a, b) => b.toS - b.fromS - (a.toS - a.fromS));
  const x = secs[0];
  if (!x) throw new Error(`no section ${name}`);
  return (x.fromS + x.toS) / 2;
};
const ringEdge = (t: { fromIndex: number; toIndex: number }): boolean =>
  track.roundabouts.some((rb) => rb.stretchIndices.includes(t.fromIndex) || rb.stretchIndices.includes(t.toIndex));

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
if (env?.["PRINT_LAYOUTS"]) console.log(`\n${formatLayoutTable(track)}\n`);

describe("data", () => {
  it("validates", () => {
    expect(city.meta.lapLength).toBeGreaterThan(7800);
    expect(() => validateCity({})).toThrow(CityDataError);
    expect(() => validateCity({ ...city, sections: [] })).toThrow(/sections/);
  });
});

describe("frames", () => {
  it("is continuous around the lap, including the seam", () => {
    const f = createFrame();
    const g = createFrame();
    const step = 0.25;
    let maxJump = 0;
    let maxTurn = 0;
    for (let s = -5; s < lap + 5; s += step) {
      track.frameAt(s, f);
      track.frameAt(s + step, g);
      maxJump = Math.max(maxJump, Math.hypot(g.x - f.x, g.z - f.z, g.h - f.h) / step);
      maxTurn = Math.max(maxTurn, Math.abs(g.heading - f.heading) / step);
      // Tangent agrees with the heading.
      expect(Math.abs(Math.sin(f.heading) - f.tx) + Math.abs(Math.cos(f.heading) - f.tz)).toBeLessThan(1e-9);
    }
    expect(maxJump).toBeLessThan(1.1); // |dP/ds| ≈ 1 (route.s is chord length of 0.1 m-quantised points)
    expect(maxTurn).toBeLessThan(1 / 9); // tightest radius in the data ≈ 9.6 m (s 4251.5)
  });

  it("wraps s and unwraps heading across laps", () => {
    const a = track.frameAt(100);
    const b = track.frameAt(100 + lap);
    const c = track.frameAt(100 - lap);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(1e-6);
    expect(Math.hypot(a.x - c.x, a.z - c.z)).toBeLessThan(1e-6);
    const turn = b.heading - a.heading;
    expect(Math.abs(Math.abs(turn) - 2 * Math.PI)).toBeLessThan(1e-6);
    expect(track.frameAt(lap - 1e-9).heading).toBeCloseTo(track.frameAt(lap).heading, 4);
  });

  it("has the normal on the runner's right (Puente Real start)", () => {
    const f = track.frameAt(50);
    // Heading south-east: +x (east) and +z (south).
    expect(f.tx).toBeGreaterThan(0.3);
    expect(f.tz).toBeGreaterThan(0.3);
    // Right of a south-east heading is south-west: -x, +z.
    expect(f.nx).toBeLessThan(0);
    expect(f.nz).toBeGreaterThan(0);
    // The runner runs against the traffic: the other carriageway (offset +8.2, right) is towards
    // the south-west.
    const p = { x: 0, y: 0, z: 0 };
    track.toWorld(50, 8.2, 0, p);
    expect(p.x - f.x).toBeLessThan(0);
    expect(p.z - f.z).toBeGreaterThan(0);
    // On the bridge deck, +8.2 m lands on the other deck's line and 0 on ours.
    const decks = city.landmarks.find((l) => l.id === "puente-real")?.decks ?? [];
    expect(decks.length).toBe(2);
    const distToDecks = (x: number, z: number): number[] =>
      decks.map((d) => {
        const [ax, az, bx, bz] = d.line as [number, number, number, number];
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
        return Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z);
      });
    const deck = marks.pylon - 100;
    track.toWorld(deck, 8.2, 0, p);
    const right = distToDecks(p.x, p.z);
    track.toWorld(deck, 0, 0, p);
    const ours = distToDecks(p.x, p.z);
    const ourDeck = ours[0]! < ours[1]! ? 0 : 1;
    expect(ours[ourDeck]!).toBeLessThan(1);
    expect(right[1 - ourDeck]!).toBeLessThan(1);
    // Ours is the north-west-bound deck: its traffic comes towards the runner.
    const ourWay = decks[ourDeck]!;
    expect(ourWay.oneway).toBe("yes");
    const [ax, az, bx, bz] = ourWay.line as [number, number, number, number];
    expect((bx - ax) * f.tx + (bz - az) * f.tz).toBeLessThan(0);
  });

  it("curvature sign: + when turning right", () => {
    // Roundabouts are run clockwise on the map (against the ring traffic) = turning right =
    // positive curvature.
    const ring = city.sections.find((s) => s.roundabout && s.toS - s.fromS > 60)!;
    const f = track.frameAt((ring.fromS + ring.toS) / 2);
    expect(f.curvature).toBeGreaterThan(1 / 60);
  });

  it("toWorld / project round trip", () => {
    const p = { x: 0, y: 0, z: 0 };
    let maxErrStraight = 0;
    let maxErrAll = 0;
    for (let s = 1; s < lap; s += 7.3) {
      const f = track.frameAt(s);
      let kNear = 0;
      for (let d = -25; d <= 25; d += 2.5) kNear = Math.max(kNear, Math.abs(track.frameAt(s + d).curvature));
      const straight = kNear <= 1 / 300;
      for (const lat of [-12, -6, -2, 0, 3, 8, 12]) {
        // Skip points beyond the local centre of curvature (nearest point is then ambiguous).
        if (!straight && Math.abs(lat) * kNear > 0.5) continue;
        track.toWorld(s, lat, 1.5, p);
        expect(p.y).toBeCloseTo(f.h + 1.5, 9);
        const r = track.project(p.x, p.z, s + 3);
        const err = Math.hypot(r.s - s, r.lateral - lat);
        if (straight) maxErrStraight = Math.max(maxErrStraight, err);
        // On curves the foot point can be ambiguous (several perpendiculars); what must hold is
        // that project() returns a point that maps back to p and is no farther than the input.
        const q = { x: 0, y: 0, z: 0 };
        track.toWorld(r.s, r.lateral, 0, q);
        maxErrAll = Math.max(maxErrAll, Math.hypot(q.x - p.x, q.z - p.z));
        expect(Math.abs(r.lateral)).toBeLessThanOrEqual(Math.abs(lat) + 0.01);
      }
    }
    expect(maxErrStraight).toBeLessThan(0.05);
    expect(maxErrAll).toBeLessThan(0.05);
    const g = track.project(track.frameAt(4321).x, track.frameAt(4321).z);
    expect(g.s).toBeCloseTo(4321, 1);
  });

  it("frameAt is fast and allocation-free with out", () => {
    const f = createFrame();
    const N = 200_000;
    const t0 = performance.now();
    let acc = 0;
    for (let i = 0; i < N; i++) acc += track.frameAt((i * 0.41) % lap, f).x;
    const us = ((performance.now() - t0) * 1000) / N;
    expect(acc).not.toBeNaN();
    if (env?.["PRINT_LAYOUTS"]) console.log(`frameAt: ${(us * 1000).toFixed(0)} ns/call`);
    expect(us).toBeLessThan(2);
  });
});

describe("zones and sections", () => {
  it("marks are in lap order; the start is not the frame origin", () => {
    const order = ["start", "bridgeDeckStart", "pylon", "bridgeDeckEnd", "firstRoundaboutEntry", "firstRoundaboutExit", "sinforianoStart", "sinforianoEnd", "sanFranciscoStart", "plazaMinayo", "plazaEspana", "plazaAlta", "arcoDelPeso", "puertaPalmas", "puentePalmasStart", "puentePalmasEnd", "elvasRoundabout"] as const;
    const at = (k: (typeof order)[number]): number => {
      const v = marks[k];
      return Array.isArray(v) ? v[0] : v;
    };
    for (let i = 1; i < order.length; i++) expect(at(order[i]!), order[i]).toBeGreaterThan(at(order[i - 1]!));
    expect(marks.start).toBe(0);
    const f0 = track.frameAt(0);
    expect(Math.hypot(f0.x - track.start.x, f0.z - track.start.z)).toBeLessThan(0.2);
    expect(Math.hypot(track.start.x, track.start.z)).toBeGreaterThan(100);
    // meta.start.bearing is the compass bearing of travel (clockwise from north = −z).
    const bearing = ((Math.atan2(f0.tx, -f0.tz) * 180) / Math.PI + 360) % 360;
    expect(Math.abs(((bearing - track.start.bearing + 540) % 360) - 180)).toBeLessThan(5);
    expect(track.layoutAt(marks.firstRoundaboutEntry + 1)).toBe(track.stretches[track.roundabouts.find((r) => r.entryS === marks.firstRoundaboutEntry)!.stretchIndices[0]!]!.layout);
  });

  it("zones cover the lap in order", () => {
    expect(track.zones.map((z) => z.id)).toEqual(["puente-real", "valdepasillas", "san-francisco", "casco-antiguo", "alcazaba-palmas", "margen-derecha"]);
    expect(track.zones[0]!.fromS).toBe(0);
    for (let i = 1; i < track.zones.length; i++) expect(track.zones[i]!.fromS).toBeCloseTo(track.zones[i - 1]!.toS, 6);
    expect(track.zones[track.zones.length - 1]!.toS).toBeCloseTo(lap, 6);
    expect(track.zoneAt(-1).id).toBe("margen-derecha");
    expect(track.zoneAt(lap + 1).index).toBe(0);
    expect(track.streetNameAt(marks.pylon)).toBe("Puente Real");
    expect(track.sectionAt((marks.puentePalmasStart + marks.puentePalmasEnd) / 2).bridge).toBe("Puente de Palmas");
  });
});

const KNOWN_IDS = new Set(["own-1", "own-2", "own-3", "opp-1", "opp-2", "median", "walk-L", "walk-L2", "walk-R", "ped-1", "ped-2", "ped-3", "ring-2"]);

const checkLayout = (l: LaneLayout, where: string, withTraffic = false): void => {
  const n = l.offsets.length;
  // Always three lanes (issue #47).
  expect(n, where).toBe(LANES);
  expect(l.widths.length).toBe(n);
  expect(l.flow.length).toBe(n);
  expect(l.kinds.length).toBe(n);
  // Pavement only to make up three lanes.
  const road = l.kinds.filter((k) => k === "road").length;
  if (road >= 3) expect(l.kinds.includes("sidewalk"), where).toBe(false);
  for (let i = 0; i < n; i++) {
    expect(l.widths[i]!, `${where} lane ${i} width`).toBeGreaterThanOrEqual(LANE_MIN - 0.01);
    if (l.kinds[i] === "road") expect(l.flow[i], where).not.toBe(0);
    else expect(l.flow[i], where).toBe(0);
    if (i > 0) {
      const gap = l.offsets[i]! - l.offsets[i - 1]!;
      expect(gap, where).toBeGreaterThanOrEqual((l.widths[i]! + l.widths[i - 1]!) / 2 - 0.02);
    }
  }
  expect(l.gaps.length).toBe(n - 1);
  for (let i = 1; i < n; i++) expect(l.gaps[i - 1]!).toBeCloseTo(l.offsets[i]! - l.offsets[i - 1]!, 1);
  // Runnable lanes sit on a median strip exactly when they are median lanes.
  for (let i = 0; i < n; i++) {
    const onMedian = l.median.some((m) => l.offsets[i]! > m.from && l.offsets[i]! < m.to);
    expect(onMedian, where).toBe(l.kinds[i] === "median");
  }
  expect(new Set(l.ids).size, where).toBe(n);
  for (const id of l.ids) expect(KNOWN_IDS.has(id), `${where} ${id}`).toBe(true);
  // Kinds and flows follow from the ids: our carriageway and the ring come towards the runner
  // (except on a one-way street the lap follows with the traffic), the other direction goes its way.
  const ours = withTraffic ? 1 : -1;
  l.ids.forEach((id, i) => {
    const kind = id.startsWith("own-") || id.startsWith("opp-") || id.startsWith("ring-") ? "road" : id === "median" ? "median" : id.startsWith("walk-") ? "sidewalk" : "pedestrian";
    expect(l.kinds[i], where).toBe(kind);
    expect(l.flow[i], `${where} ${id}`).toBe(id.startsWith("own-") || id.startsWith("ring-") ? ours : id.startsWith("opp-") ? -ours : 0);
  });
  expect(l.left).toBeCloseTo(l.offsets[0]! - l.widths[0]! / 2, 1);
  expect(l.right).toBeCloseTo(l.offsets[n - 1]! + l.widths[n - 1]! / 2, 1);
  // Road lanes lie on a carriageway of their direction.
  for (let i = 0; i < n; i++) {
    if (l.kinds[i] !== "road") continue;
    const o = l.offsets[i]!;
    const cw = l.carriageways.find((c) => o > c.from && o < c.to);
    expect(cw, where).toBeDefined();
    if (cw!.flow !== 0) expect(cw!.flow, where).toBe(l.flow[i]);
  }
};

describe("lane layouts: always three lanes (issue #47)", () => {
  it("stretches are consecutive, cover the lap and are valid", () => {
    const st = track.stretches;
    expect(st[0]!.fromS).toBe(0);
    expect(st[st.length - 1]!.toS).toBeCloseTo(lap, 6);
    for (let i = 0; i < st.length; i++) {
      if (i > 0) expect(st[i]!.fromS).toBeCloseTo(st[i - 1]!.toS, 6);
      checkLayout(st[i]!.layout, `stretch ${st[i]!.fromS}`, st[i]!.section.traffic === 1 && !st[i]!.section.roundabout);
      expect(track.layoutAt((st[i]!.fromS + st[i]!.toS) / 2)).toBe(st[i]!.layout);
    }
    // Every raw section layout is valid too, and follows the pipeline's composition.
    for (const sec of city.sections) {
      const l = sectionLayout(sec);
      checkLayout(l, `section ${sec.fromS}`, sec.traffic === 1);
      if (!sec.roundabout) expect(l.kinds, `section ${sec.fromS}`).toEqual(sec.runLanes);
      // Off the rings our kerb lane is on the centreline (before any wall fitting).
      const own1 = l.ids.indexOf("own-1");
      if (own1 >= 0) expect(l.offsets[own1]!, `section ${sec.fromS}`).toBe(0);
    }
  });

  it("three lanes at every metre of the lap and through every roundabout", () => {
    for (let s = 0; s < lap; s += 1) expect(track.layoutAt(s).offsets.length, `s ${s}`).toBe(LANES);
    for (const rb of track.roundabouts) {
      for (let s = rb.arcFromS; s <= rb.arcToS; s += 0.5) expect(track.layoutAt(s).offsets.length, `${rb.id} at ${s}`).toBe(LANES);
    }
  });

  it("the composition: one car lane gets two pavement lanes, two get one, pedestrian ways three", () => {
    const at = (name: string, pick?: (x: (typeof city.sections)[number]) => boolean): LaneLayout => track.layoutAt(sOf(name, pick));
    // Two car lanes + the kerb-side pavement.
    expect(at("Avenida de Elvas").kinds).toEqual(["sidewalk", "road", "road"]);
    expect(at("Avenida Miguel Ángel Celdrán Matute").ids).toEqual(["walk-L", "own-1", "opp-1"]);
    // One car lane: a pavement either side (Avenida de Huelva's corner, issue #47's funnel).
    expect(at("Avenida Enrique Segura Otaño").ids).toEqual(["walk-L", "own-1", "walk-R"]);
    // A one-lane carriageway of a dual avenue: the median strip is the second pavement lane.
    expect(at("Avenida Adolfo Díaz Ambrona", (x) => x.dual && x.lanes === 1).ids).toEqual(["walk-L", "own-1", "median"]);
    // Pedestrian streets and the footbridge: three pedestrian lanes.
    for (const s of [sOf("Paseo San Francisco"), sOf("Calle San Juan"), (marks.puentePalmasStart + marks.puentePalmasEnd) / 2]) {
      expect(track.layoutAt(s).kinds, `s ${s}`).toEqual(["pedestrian", "pedestrian", "pedestrian"]);
    }
  });

  it("stabilises: only rings (or stretches boxed in by rings) are short, neighbours differ", () => {
    const st = track.stretches;
    for (let i = 0; i < st.length; i++) {
      const a = st[i]!;
      const len = a.toS - a.fromS;
      const seam = a.fromS === 0 || a.toS === lap;
      // (or a street cut where its walls stand further apart: walls.ts SPLIT_MIN, less the easing)
      const cut = len >= SPLIT_MIN / 2 && (st[i - 1]?.section === a.section || st[i + 1]?.section === a.section);
      if (len < 120 && !seam) expect(a.section.roundabout !== null || a.layout.ids.includes("ring-2") || cut, `short stretch at ${a.fromS}`).toBe(true);
      if (i > 0) expect(st[i - 1]!.layout.id, `same layout at ${a.fromS}`).not.toBe(a.layout.id);
    }
    const byId = new Map<string, LaneLayout>();
    for (const x of st) {
      const prev = byId.get(x.layout.id);
      if (prev) expect(prev).toBe(x.layout);
      byId.set(x.layout.id, x.layout);
    }
  });

  it("Puente Real: the real footpath and the 2 oncoming lanes; the other carriageway is drawn, not runnable", () => {
    for (const s of [10, marks.bridgeDeckStart + 50, marks.pylon, marks.bridgeDeckEnd + 20, lap - 100]) {
      const l = track.layoutAt(s);
      expect(l.ids, `s ${s}`).toEqual(["walk-L", "own-1", "own-2"]);
      expect(l.flow).toEqual([0, -1, -1]);
      expect(l.kinds).toEqual(["sidewalk", "road", "road"]);
      // Two carriageways: ours (towards the runner) and, beyond the median on the right, the other
      // one (the runner's way), which has no lane.
      expect(l.carriageways.map((c) => c.flow)).toEqual([-1, 1]);
      expect(l.median.length).toBe(1);
      const other = l.carriageways[1]!;
      expect(other.from).toBeGreaterThan(l.right);
      expect(l.offsets.every((o) => o < other.from)).toBe(true);
      // walk-L is the pavement on the deck's outer edge (OSM maps it 4 m left of our carriageway's axis).
      const walk = l.sidewalks.find((w) => w.to <= l.carriageways[0]!.from + 0.01)!;
      expect(walk.from).toBeLessThan(-3.5);
      expect(walk.from).toBeGreaterThan(-5.5);
      expect(Math.max(...l.gaps), `s ${s}`).toBeLessThanOrEqual(3.5);
    }
  });

  it("medians: the other carriageway never offers lanes; only a one-lane carriageway's median carries one", () => {
    const sin = city.sections.filter((x) => x.name === "Avenida Sinforiano Madroñero" && x.dual).map((x) => (x.fromS + x.toS) / 2);
    const adolfo22 = sOf("Avenida Adolfo Díaz Ambrona", (x) => x.dual && x.lanes === 2);
    for (const s of [...sin, sOf("Avenida María Auxiliadora"), sOf("Avenida de Elvas"), adolfo22]) {
      const l = track.layoutAt(s);
      expect(l.ids, `s ${s}`).toEqual(["walk-L", "own-1", "own-2"]);
      expect(l.flow, `s ${s}`).toEqual([0, -1, -1]);
      expect(l.median.length, `s ${s}`).toBe(1); // still drawn
      expect(l.carriageways.some((c) => c.flow === 1 && c.from > l.right), `s ${s}`).toBe(true);
    }
    const one = track.layoutAt(sOf("Avenida Adolfo Díaz Ambrona", (x) => x.dual && x.lanes === 1));
    const med = one.median[0]!;
    const k = one.ids.indexOf("median");
    // On the median, clear of both kerbs.
    expect(one.offsets[k]! - one.widths[k]! / 2).toBeGreaterThanOrEqual(med.from + 0.29);
    expect(one.offsets[k]! + one.widths[k]! / 2).toBeLessThanOrEqual(med.to - 0.29);
    const base = city.sections.find((x) => x.name === "Avenida de Elvas" && x.dual)!;
    expect(sectionLayout({ ...base, medianKind: "barrier" }).ids).toEqual(["walk-L", "own-1", "own-2"]);
    // Even a narrow crossable median: the other carriageway never offers lanes.
    const narrow = sectionLayout({ ...base, medianKind: "kerb", medianWidth: 1.5 });
    expect(narrow.ids).toEqual(["walk-L", "own-1", "own-2"]);
    expect(narrow.median[0]!.to - narrow.median[0]!.from).toBeCloseTo(1.5, 2);
    for (const st of track.stretches) if (st.layout.ids.includes("median")) expect(st.section.lanes, `median lane at ${st.fromS}`).toBe(1);
  });

  it("lane i continues as lane i across every boundary; traffic flips only where the lap meets a one-way street run with its traffic", () => {
    let checked = 0;
    let maxShift = 0;
    for (const t of track.transitions) {
      const a = track.stretches[t.fromIndex]!.layout;
      const b = track.stretches[t.toIndex]!.layout;
      expect(t.flowChanges).toEqual(a.flow.flatMap((f, i) => (b.flow[i] !== f ? [i] : [])));
      for (let i = 0; i < LANES; i++) {
        maxShift = Math.max(maxShift, Math.abs(b.offsets[i]! - a.offsets[i]!));
        // Off the rings a road lane only swaps traffic direction where the lap goes from a two-way
        // street onto a one-way street it follows with the traffic (or back).
        if (!ringEdge(t) && a.flow[i] !== 0 && b.flow[i] !== 0 && a.flow[i] !== b.flow[i]) {
          const sa = track.stretches[t.fromIndex]!.section;
          const sb = track.stretches[t.toIndex]!.section;
          expect(sa.traffic === 1 || sb.traffic === 1, `lane ${i} swaps traffic direction at ${t.s}`).toBe(true);
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(30);
    // (a car lane turning into a pavement lane, a street shifted off its wall: a few metres at most;
    // the engine blends it, lanes.test.ts checks the runner's sideways speed)
    expect(maxShift).toBeLessThan(3.2);
  });

  it("rings: the pavement and two ring lanes, all coming towards the runner, clear of the island", () => {
    expect(track.roundabouts.length).toBe(city.roundabouts.length);
    const f = createFrame();
    const p = { x: 0, y: 0, z: 0 };
    for (const rb of track.roundabouts) {
      expect(rb.stretchIndices.length, rb.id).toBeGreaterThan(0);
      const on = track.layoutAt((rb.entryS + rb.exitS) / 2);
      // (Plaza de Minayo is only clipped, 12 m: the next street's lanes, moved clear of its island)
      if (rb.exitS - rb.entryS < 15 && !on.ids.includes("ring-2")) continue;
      expect(on.ids, rb.id).toEqual(["walk-L", "own-1", "ring-2"]);
      // Clockwise, against the ring traffic: every ring lane comes towards the runner.
      expect(on.flow, rb.id).toEqual([0, -1, -1]);
      expect(rb.sweep, rb.id).toBeLessThan(0);
      // No ring lane inside the island (+0.3 m) anywhere on the arc.
      for (let s = rb.entryS + 0.5; s < rb.exitS; s += 2) {
        track.frameAt(s, f);
        const l = track.layoutAt(s);
        l.ids.forEach((id, i) => {
          track.toWorld(s, l.offsets[i]! + l.widths[i]! / 2, 0, p);
          expect(Math.hypot(p.x - rb.cx, p.z - rb.cz), `${rb.id} ${id} at ${s}`).toBeGreaterThanOrEqual(rb.rInner + 0.3 - 0.05);
        });
      }
    }
  });

  it("lanes fit between the real walls, except in short listed pinches", () => {
    const w = track.walls;
    expect(wallClearance(city, track)).toBe(w);
    expect(w.left.length).toBe(Math.ceil(lap));
    const inPinch = (i: number, side: "left" | "right"): boolean => track.pinches.some((p) => p.side === side && i >= p.fromS && i < p.toS);
    let bad = 0;
    for (const st of track.stretches) {
      for (let i = Math.floor(st.fromS); i < Math.ceil(st.toS) && i < w.left.length; i++) {
        const l = st.layout;
        if (l.left < w.left[i]! + 0.2 && !inPinch(i, "left")) bad++;
        if (l.right > w.right[i]! - 0.2 && !inPinch(i, "right")) bad++;
      }
    }
    expect(bad).toBe(0);
    const total = track.pinches.reduce((a, p) => a + p.toS - p.fromS, 0);
    if (env?.["PRINT_LAYOUTS"]) console.log(`pinches (${total} m):`, JSON.stringify(track.pinches));
    // Pinches caused by buildings the pipeline itself flags as reaching into the carriageway
    // (corner cuts, data errors) cannot be solved by the layout; the rest stays short.
    const unflagged = track.pinches.filter((p) => !p.flagged).reduce((a, p) => a + p.toS - p.fromS, 0);
    // (the old town is narrower than three LANE_MIN lanes in places: Calle San Juan 3995-4039 m is
    // 3.6-3.8 m between the OSM walls; its lanes reach up to 0.45 m past them, the runner does not)
    expect(unflagged).toBeLessThanOrEqual(130);
    for (const p of track.pinches) if (!p.flagged && p.toS - p.fromS >= 6) expect(p.intrusion, `pinch at ${p.fromS}`).toBeLessThanOrEqual(0.5);
    for (const p of track.pinches) if (p.flagged) expect(p.toS - p.fromS).toBeLessThan(25);
  });

  it("turns: every roundabout pass is one turn; turnAhead looks 150 m ahead", () => {
    for (const rb of city.roundabouts) {
      const t = track.turns.filter((x) => x.roundabout && x.entryS === rb.entryS);
      expect(t.length, rb.id).toBe(1);
      expect(t[0]!.sweep).toBe(rb.sweep);
      if (t[0]!.angle < 20) expect(t[0]!.direction).toBe("straight");
      else expect(t[0]!.direction).not.toBe("straight");
      const exitArm = rb.arms.find((a) => a.onRoute === "exit" || a.onRoute === "entry-exit");
      if (exitArm?.name) expect(t[0]!.exitName).toBe(exitArm.name);
    }
    for (const t of track.turns) {
      expect(t.endS).toBeGreaterThan(t.s);
      if (!t.roundabout) expect(t.angle >= 25 || t.radius < 60).toBe(true);
      expect(track.turnAhead(t.s - 100)).not.toBeNull();
      expect(track.turnAhead((t.s + t.endS) / 2)).toBe(t);
    }
    expect(track.turnAhead(marks.bridgeDeckStart + 80)).toBeNull();
  });

  it("smoothing adapts to the route noise", () => {
    expect(track.smoothing.passes).toBe(smoothPassesFor(track.smoothing.chordNoise));
    if (env?.["PRINT_LAYOUTS"]) console.log(`smoothing: noise ${track.smoothing.chordNoise.toFixed(4)}, ${track.smoothing.passes} passes`);
    expect(smoothPassesFor(0.0015)).toBe(0);
    expect(smoothPassesFor(0.003)).toBe(1);
    expect(smoothPassesFor(0.05)).toBe(10);
  });

  it("the pedestrian stretches have no traffic", () => {
    // Paseo de San Francisco, the old town, Puente de Palmas.
    for (const s of [sOf("Paseo San Francisco"), sOf("Calle San Juan"), marks.plazaAlta - 20, marks.puentePalmasStart + 100, marks.puentePalmasEnd - 100]) {
      const l = track.layoutAt(s);
      expect(l.flow.every((f) => f === 0), `s ${s}`).toBe(true);
      expect(l.kinds.every((k) => k === "pedestrian"), `s ${s}`).toBe(true);
      expect(l.carriageways.length).toBe(0);
    }
    const palmas = track.layoutAt((marks.puentePalmasStart + marks.puentePalmasEnd) / 2);
    expect(palmas.offsets.length).toBe(3);
    expect(palmas.right - palmas.left).toBeLessThanOrEqual(7.1);
  });

  it("two-way and one-way rules", () => {
    const base = city.sections.find((x) => x.name === "Avenida de Europa" && !x.oneway)!;
    // Two-way: the runner in the left-hand lane, its traffic coming towards it; the other lane on the right.
    const two = sectionLayout(base);
    expect(two.ids).toEqual(["walk-L", "own-1", "opp-1"]);
    expect(two.flow).toEqual([0, -1, 1]);
    const one: typeof base = { ...base, oneway: true, traffic: -1, lanes: 1, width: 3, runLanes: ["sidewalk", "road", "sidewalk"] };
    expect(sectionLayout(one).ids).toEqual(["walk-L", "own-1", "walk-R"]);
    expect(sectionLayout({ ...one, lanes: 2, width: 6, runLanes: ["sidewalk", "road", "road"] }).ids).toEqual(["walk-L", "own-1", "own-2"]);
    // A one-way street the lap follows with the traffic.
    expect(sectionLayout({ ...one, traffic: 1 }).flow).toEqual([0, 1, 0]);
    // Three car lanes or more: three car lanes.
    expect(sectionLayout({ ...base, lanes: 4, width: 13, runLanes: ["road", "road", "road"] }).ids).toEqual(["own-1", "own-2", "opp-1"]);
    expect(sectionLayout({ ...base, oneway: true, lanes: 3, width: 9.75, runLanes: ["road", "road", "road"] }).ids).toEqual(["own-1", "own-2", "own-3"]);
    // A narrow pedestrian street: three narrow lanes, never fewer.
    const narrowPed = sectionLayout({ ...base, pedestrian: true, lanes: 0, clearance: 3.8, facadeWidth: 4.4, width: 3, runLanes: ["pedestrian", "pedestrian", "pedestrian"] });
    expect(narrowPed.ids).toEqual(["ped-1", "ped-2", "ped-3"]);
    expect(narrowPed.widths[0]!).toBeGreaterThanOrEqual(LANE_MIN);
  });
});

describe("spatial", () => {
  it("triangulates every building within 1% of its area, facing up", () => {
    let worst = 0;
    for (const b of city.buildings) {
      const t = triangulate(b.ring);
      const a = ringArea(b.ring);
      const err = Math.abs(triangulatedArea(t) - a) / Math.max(a, 1e-9);
      worst = Math.max(worst, err);
      const v = t.vertices;
      for (let i = 0; i < t.indices.length; i += 3) {
        const p = t.indices[i]!;
        const q = t.indices[i + 1]!;
        const r = t.indices[i + 2]!;
        // y of (q - p) × (r - p) must be ≥ 0 (faces +Y).
        const y = (v[2 * q + 1]! - v[2 * p + 1]!) * (v[2 * r]! - v[2 * p]!) - (v[2 * q]! - v[2 * p]!) * (v[2 * r + 1]! - v[2 * p + 1]!);
        expect(y).toBeGreaterThanOrEqual(-1e-9);
      }
    }
    expect(city.buildings.length).toBeGreaterThan(1500);
    expect(worst).toBeLessThan(0.01);
  });

  it("triangulates water/green/squares/parking with holes", () => {
    let worst = 0;
    for (const area of [...city.water, ...city.green, ...city.squares, ...city.parking]) {
      const t = triangulate(area.ring, area.holes);
      const a = ringArea(area.ring) - (area.holes ?? []).reduce((acc, h) => acc + ringArea(h), 0);
      worst = Math.max(worst, Math.abs(triangulatedArea(t) - a) / Math.max(a, 1e-9));
    }
    expect(worst).toBeLessThan(0.01);
    const sq = [0, 0, 10, 0, 10, 10, 0, 10];
    const hole = [3, 3, 7, 3, 7, 7, 3, 7];
    expect(triangulatedArea(triangulate(sq, [hole]))).toBeCloseTo(84, 6);
  });

  it("polygon helpers", () => {
    const sq = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(signedArea(sq)).toBe(100);
    expect(signedArea(withWinding(sq, -1))).toBe(-100);
    expect(pointInPolygon(5, 5, sq)).toBe(true);
    expect(pointInPolygon(5, 5, sq, [[4, 4, 6, 4, 6, 6, 4, 6]])).toBe(false);
    expect(pointInPolygon(11, 5, sq)).toBe(false);
    expect(ringArea(offsetRing(sq, 1))).toBeCloseTo(144, 6);
    expect(ringArea(offsetRing(withWinding(sq, -1), -1))).toBeCloseTo(64, 6);
    expect(ringCentroid(sq)).toEqual({ x: 5, z: 5 });
  });

  it("grid index and chunk bucketing", () => {
    const grid = indexBuildings(city);
    const b = city.buildings[100]!;
    const c = ringCentroid(b.ring);
    expect(grid.queryRadius(c.x, c.z, 1)).toContain(100);
    const trees = indexTrees(city);
    const near = trees.queryRadius(city.trees[0]!, city.trees[1]!, 0.5);
    expect(near).toContain(0);
    const pts = [0, 0, 100, 0, 0, 100];
    const g = createGridIndex(3, (i, o) => {
      o.minX = o.maxX = pts[2 * i]!;
      o.minZ = o.maxZ = pts[2 * i + 1]!;
    }, 10);
    expect(g.query(-1, -1, 101, 1).sort()).toEqual([0, 1]);

    const chunks = bucketByChunk(track, city.pois.length, (i, o) => {
      o.x = city.pois[i]!.x;
      o.z = city.pois[i]!.z;
    }, { hintS: (i) => city.pois[i]!.s });
    let total = 0;
    let agree = 0;
    chunks.chunks.forEach((list, ci) => {
      for (const p of list) {
        total++;
        expect(chunks.chunkAt(p.s)).toBe(ci);
        if (p.side === city.pois[p.index]!.side) agree++;
      }
    });
    expect(total).toBe(city.pois.length);
    expect(agree / total).toBeGreaterThan(0.9);
  });
});

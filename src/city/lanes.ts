/**
 * Lane layouts: turns the real street sections of city.json into the runner's lanes.
 *
 * Design rule (docs/design.md, "The road and the route"; issue #47): there are always exactly
 * THREE lanes, index 0..2 from the left, and lane i of one stretch continues as lane i of the next.
 * What changes between streets is only what each lane runs on (a car lane, a pavement, the median,
 * a pedestrian street) and where its centre lies; the engine blends the centres across each
 * boundary (src/game/lanes.ts), so no lane ever ends or begins.
 *
 * Offsets are metres from the route centreline, + to the runner's RIGHT. The runner runs AGAINST
 * the traffic (issue #40): on every dual carriageway it is on the carriageway whose traffic comes
 * towards it (the left-hand one), on two-way streets in the left-hand lane, and it goes round every
 * ring clockwise. Off the rings the KERB lane of our carriageway ("own-1") is centred on the
 * centreline (offset 0); its kerb is on the runner's LEFT, further own lanes are added towards the
 * RIGHT (own-2 at about +w).
 *
 * The composition comes from the pipeline (`section.runLanes`, tools/city/build.py): car lanes the
 * runner may use (ours, and on a two-way street the other direction's next to ours), pavement making
 * up the rest: 3+ car lanes → 3 car lanes; 2 → the kerb-side pavement + 2; 1 → a pavement either
 * side (on a dual road the median strip is the right-hand one); pedestrian ways → 3 pedestrian
 * lanes; rings → the pavement + 2 ring lanes.
 *
 * Lane ids (for drawing and debugging): "own-1".."own-3" (ours, from the kerb rightwards), "opp-1",
 * "opp-2" (the other direction's lanes of a two-way street, on the right), "walk-L", "walk-L2"
 * (kerb-side pavement), "walk-R" (pavement on the right of a one-way street), "median" (a strip on
 * the median beside our kerb), "ped-1".."ped-3", "ring-2" (the ring lane inside own-1).
 *
 * Rules (numbers are the constants below):
 * - Road lane width w = carriageway width / lanes, clamped ROAD_LANE_MIN..ROAD_LANE_MAX.
 * - Pavement lanes are SIDEWALK_* wide (from the facades); a median lane is up to SIDEWALK_MAX wide,
 *   MEDIAN_KERB_MARGIN from our kerb.
 * - Pedestrian streets / plazas / footbridges: three lanes centred, spacing
 *   clamp(U / 3, LANE_MIN, PED_MAX_SPACING).
 * - Roundabout rings (the arc entryS..exitS), run clockwise: the pavement outside the outer kerb,
 *   own-1 on the outer ring lane and ring-2 inside it, every ring lane flowing towards the runner.
 *   ring-2 sits where the approach's and the exit's third lanes are (on average), kept
 *   ISLAND_MARGIN clear of the island; when there is no room for it (RING_LANE_MIN), own-1 and
 *   ring-2 share the carriageway from the outer kerb to the island margin.
 * - Narrow streets: walls.ts narrows lanes between the real walls (down to LANE_MIN), never drops one.
 *
 * Stabilisation (`buildStretches`, circular over the lap): consecutive non-ring sections with
 * compatible layouts (same lane ids, offsets within MERGE_TOLERANCE) merge (length-weighted);
 * non-ring stretches shorter than MIN_STRETCH are absorbed (shortest first) into a non-ring
 * neighbour (same class pedestrian/road first, then longer); rings then get their layout from their
 * neighbours, and neighbours with identical layouts merge. Opposite offsets and median widths are
 * the length-weighted median over runs of like dual sections.
 */
import type { CitySection } from "./data";

export type LaneKind = "road" | "sidewalk" | "pedestrian" | "median";
export type Flow = 1 | -1 | 0;

export interface Strip {
  from: number;
  to: number;
}

export interface LaneLayout {
  /** Stable key; same id = same layout (built from ids and rounded numbers). */
  id: string;
  /** Lane ids (see header), aligned with offsets. Always LANES of them. */
  ids: readonly string[];
  /** Lane centres, metres from the route centreline, + to the runner's right, ascending. */
  offsets: readonly number[];
  /** Usable width of each lane. */
  widths: readonly number[];
  /** +1 traffic drives the runner's way, -1 oncoming (towards the runner), 0 no vehicles. */
  flow: readonly Flow[];
  kinds: readonly LaneKind[];
  /** Centre-to-centre distance between consecutive lanes (length = lanes − 1). */
  gaps: readonly number[];
  /** Outer limits of the runnable surface (outer edges of the outermost lanes). */
  left: number;
  right: number;
  /** Asphalt strips (kerb to kerb) for drawing; gaps between them are medians. */
  carriageways: readonly { from: number; to: number; flow: Flow }[];
  /** Paved pedestrian strips beside the carriageways (runnable or not). */
  sidewalks: readonly Strip[];
  /** Drawing info: the whole gap between carriageways, whether or not a median lane runs on it. */
  median: readonly Strip[];
}

/** The runner always has this many lanes (issue #47). */
export const LANES = 3;
export const ROAD_LANE_MIN = 2.9;
export const ROAD_LANE_MAX = 3.5;
export const SIDEWALK_MIN = 2.0;
export const SIDEWALK_MAX = 2.6;
export const SIDEWALK_DEFAULT = 2.2;
export const SIDEWALK_FACADE_MARGIN = 0.5;
/** No lane is narrower than this (the runner is 0.6 m wide): the narrowest old-town streets. */
export const LANE_MIN = 1.2;
export const PED_MAX_SPACING = 2.6;
export const PED_DECK_MARGIN = 0.6;
/** Usable width assumed for a pedestrian way with no measured width at all (OSM default 3 m). */
export const PED_DEFAULT_WIDTH = 6;
/** Drawn paved width of pedestrian streets is clamped to this (open plazas would be huge). */
export const PED_MAX_PAVED = 14;
export const MAX_DUAL_OFFSET = 30;
/** A median lane keeps this far from our kerb (and from the far one). */
export const MEDIAN_KERB_MARGIN = 0.3;
/** Non-ring stretches shorter than this are absorbed into a neighbour. */
export const MIN_STRETCH = 120;
export const MERGE_TOLERANCE = 0.75;
/** Suggested blend length for drawing after a stretch boundary. */
export const TRANSITION_LENGTH = 12;

const PED_HIGHWAYS = new Set(["pedestrian", "footway", "living_street", "cycleway", "steps", "path"]);

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const r2 = (v: number): number => Math.round(v * 100) / 100 + 0; // + 0 turns -0 into 0

export function isPedestrianSection(sec: CitySection): boolean {
  return sec.pedestrian || sec.lanes === 0 || PED_HIGHWAYS.has(sec.highway);
}

export const isRingSection = (sec: CitySection): boolean => sec.roundabout !== null && !isPedestrianSection(sec);

interface DraftLane {
  id: string;
  offset: number;
  width: number;
  flow: Flow;
  kind: LaneKind;
}

interface Draft {
  lanes: DraftLane[];
  carriageways: { from: number; to: number; flow: Flow }[];
  sidewalks: Strip[];
  median: Strip[];
}

function layoutId(d: Draft): string {
  const f = (v: number): string => (Math.round(v * 10) / 10).toFixed(1);
  const lanes = d.lanes.map((l) => `${l.id}@${f(l.offset)}/${f(l.width)}`).join(",");
  const strips = (x: Strip[]): string => x.map((c) => `${f(c.from)}:${f(c.to)}`).join(",");
  return `${lanes}|c${d.carriageways.map((c) => `${f(c.from)}:${f(c.to)}:${c.flow}`).join(",")}|s${strips(d.sidewalks)}|m${strips(d.median)}`;
}

function finish(d: Draft): LaneLayout {
  if (d.lanes.length !== LANES) throw new Error(`lane layout with ${d.lanes.length} lanes (always ${LANES})`);
  const sorted: Draft = {
    lanes: [...d.lanes].sort((a, b) => a.offset - b.offset).map((l) => ({ ...l, offset: r2(l.offset), width: r2(l.width) })),
    carriageways: [...d.carriageways].sort((a, b) => a.from - b.from).map((c) => ({ from: r2(c.from), to: r2(c.to), flow: c.flow })),
    sidewalks: [...d.sidewalks].sort((a, b) => a.from - b.from).map((c) => ({ from: r2(c.from), to: r2(c.to) })),
    median: [...d.median].sort((a, b) => a.from - b.from).map((c) => ({ from: r2(c.from), to: r2(c.to) })),
  };
  const ls = sorted.lanes;
  const first = ls[0]!;
  const last = ls[ls.length - 1]!;
  return {
    id: layoutId(sorted),
    ids: ls.map((l) => l.id),
    offsets: ls.map((l) => l.offset),
    widths: ls.map((l) => l.width),
    flow: ls.map((l) => l.flow),
    kinds: ls.map((l) => l.kind),
    gaps: ls.slice(1).map((l, i) => r2(l.offset - ls[i]!.offset)),
    left: r2(first.offset - first.width / 2),
    right: r2(last.offset + last.width / 2),
    carriageways: sorted.carriageways,
    sidewalks: sorted.sidewalks,
    median: sorted.median,
  };
}

function toDraft(l: LaneLayout): Draft {
  return {
    lanes: l.ids.map((id, i) => ({ id, offset: l.offsets[i]!, width: l.widths[i]!, flow: l.flow[i]!, kind: l.kinds[i]! })),
    carriageways: l.carriageways.map((c) => ({ ...c })),
    sidewalks: l.sidewalks.map((c) => ({ ...c })),
    median: l.median.map((c) => ({ ...c })),
  };
}

/** Sidewalk width beside a road whose paved surface (kerb to kerb, all carriageways) is `road` wide. */
export function sidewalkWidth(sec: CitySection, road: number): number {
  if (sec.sidewalk === "no" || sec.sidewalk === "none") return SIDEWALK_MIN;
  if (sec.facadeWidth !== null && sec.facadeWidth > road) {
    return clamp((sec.facadeWidth - road) / 2 - SIDEWALK_FACADE_MARGIN, SIDEWALK_MIN, SIDEWALK_MAX);
  }
  return SIDEWALK_DEFAULT;
}

/** Usable width between walls / parapets of a pedestrian section. */
export function pedestrianUsableWidth(sec: CitySection): number {
  if (sec.deckWidth !== null && sec.bridge !== null) return sec.deckWidth - PED_DECK_MARGIN;
  if (sec.clearance === null && sec.facadeWidth === null && sec.widthSource === "default") return PED_DEFAULT_WIDTH;
  return sec.clearance ?? sec.facadeWidth ?? sec.width;
}

/** Three equal lanes without vehicles over [from, to] (each at most `max` wide, centred in the span). */
function pedestrianLanes(from: number, to: number, max: number): DraftLane[] {
  const sp = clamp((to - from) / LANES, LANE_MIN, max);
  const mid = (from + to) / 2;
  return [0, 1, 2].map((i) => ({ id: `ped-${i + 1}`, offset: mid + (i - 1) * sp, width: sp, flow: 0 as Flow, kind: "pedestrian" as LaneKind }));
}

function pedestrianDraft(sec: CitySection): Draft {
  const u = pedestrianUsableWidth(sec);
  const lanes = pedestrianLanes(-u / 2, u / 2, PED_MAX_SPACING);
  const paved = clamp(u, LANES * lanes[0]!.width, PED_MAX_PAVED);
  return { lanes, carriageways: [], sidewalks: [{ from: -paved / 2, to: paved / 2 }], median: [] };
}

/** Flow of our carriageway's lanes: towards the runner unless the data says the lap follows a
 *  single one-way street with its traffic. */
export const ownFlow = (sec: CitySection): Flow => (sec.traffic === 1 ? 1 : -1);

/** Layout of one non-ring section on its own (rings: see ringLayoutFromData). */
export function sectionLayout(sec: CitySection): LaneLayout {
  return finish(sectionDraft(sec));
}

function sectionDraft(sec: CitySection): Draft {
  const run = sec.runLanes;
  if (isPedestrianSection(sec) || run.every((k) => k === "pedestrian")) return pedestrianDraft(sec);
  const d: Draft = { lanes: [], carriageways: [], sidewalks: [], median: [] };
  const lanes = Math.max(1, sec.lanes);
  const opp = sec.opposite;
  const f = ownFlow(sec);
  const other: Flow = f === 1 ? -1 : 1;
  const cars = run.filter((k) => k === "road").length;

  const twoWay = !sec.oneway && !sec.dual && !sec.roundabout;
  const nTotal = twoWay ? clamp(lanes, 2, 4) : Math.min(lanes, LANES);
  const k = twoWay ? Math.ceil(nTotal / 2) : nTotal;
  const w = clamp(sec.width / nTotal, ROAD_LANE_MIN, ROAD_LANE_MAX);
  const kerbL = -w / 2;
  // Our carriageway: k lanes from the kerb lane at 0 rightwards (the runner's first `cars`).
  for (let j = 0; j < k; j++) if (j < cars) d.lanes.push({ id: `own-${j + 1}`, offset: j * w, width: w, flow: f, kind: "road" });
  const kerbR = k * w - w / 2;
  let rightEdge = kerbR; // outer right edge of all carriageways
  if (twoWay) {
    // The other direction's lanes, on the runner's right (it runs in the left-hand lane).
    const m = nTotal - k;
    for (let j = 0; j < m; j++) {
      if (k + j < cars) d.lanes.push({ id: `opp-${j + 1}`, offset: kerbR + (j + 0.5) * w, width: w, flow: other, kind: "road" });
    }
    rightEdge = kerbR + m * w;
    d.carriageways.push({ from: kerbL, to: rightEdge, flow: 0 });
  } else {
    d.carriageways.push({ from: kerbL, to: kerbR, flow: f });
    if (sec.dual && opp && Math.abs(opp.offset) <= MAX_DUAL_OFFSET && opp.offset > 0) {
      const m = Math.max(1, Math.min(opp.lanes, 2));
      // Kerb-to-kerb gap: the data's medianWidth, else from the centre-to-centre offset.
      const gap = sec.medianWidth !== null && sec.medianWidth > 0 ? sec.medianWidth : Math.max(0.5, opp.offset - (k * w) / 2 - (m * w) / 2);
      const oppL = kerbR + gap;
      const oppR = oppL + m * w;
      // The other carriageway (traffic the runner's way) is drawn, never runnable.
      d.carriageways.push({ from: oppL, to: oppR, flow: other });
      d.median.push({ from: kerbR, to: oppL });
      rightEdge = oppR;
    }
  }

  const sw = sidewalkWidth(sec, rightEdge - kerbL);
  // Pavement makes up the three lanes: on the kerb side first (as the composition says), then on
  // the right (the median strip of a dual road, else the pavement of a one-way street), and on the
  // kerb side again when there is nothing on the right.
  const need = LANES - d.lanes.length;
  const right = run[LANES - 1] !== "road" && need > 0 && (run[LANES - 1] !== "median" || d.median[0] !== undefined) && (!twoWay && (!sec.dual || d.median[0] !== undefined));
  const leftWalks = need - (right ? 1 : 0);
  d.sidewalks.push({ from: kerbL - Math.max(1, leftWalks) * sw, to: kerbL }, { from: rightEdge, to: rightEdge + sw });
  for (let j = 0; j < leftWalks; j++) d.lanes.push({ id: j === 0 ? "walk-L" : "walk-L2", offset: kerbL - (j + 0.5) * sw, width: sw, flow: 0, kind: "sidewalk" });
  if (right && d.median[0]) {
    const med = d.median[0];
    const mw = clamp(med.to - med.from - 2 * MEDIAN_KERB_MARGIN, LANE_MIN, SIDEWALK_MAX);
    d.lanes.push({ id: "median", offset: med.from + MEDIAN_KERB_MARGIN + mw / 2, width: mw, flow: 0, kind: "median" });
  } else if (right) {
    d.lanes.push({ id: "walk-R", offset: kerbR + sw / 2, width: sw, flow: 0, kind: "sidewalk" });
  }
  return d;
}

/** Ring geometry for `ringLayoutFromData` (radii from city.roundabouts, d = route distance to the centre on the arc). */
export interface RingGeometry {
  lanes: number;
  rInner: number;
  rOuter: number;
  /** Smallest and mean distance of the route from the ring centre along the arc. */
  dMin: number;
  dMean: number;
}

/** Island clearance: no ring lane comes closer than this to the island kerb. */
export const ISLAND_MARGIN = 0.3;
/** Ring lanes are at least this wide; on a ring without room for two, they share its carriageway. */
export const RING_LANE_MIN = 2.6;

/**
 * A ring's layout from the roundabout data. The runner goes round clockwise, against the ring
 * traffic: the outer kerb is on its left, the island on its right, and every ring lane flows
 * towards it (−1). Lanes, from the outside in: "walk-L" on the pavement outside the outer kerb,
 * "own-1" on the outer ring lane (offset 0, the route's line) and "ring-2" inside it, where the
 * approach's and the exit's third lanes are (their mean, so each end shifts by half their
 * difference), moved out or narrowed to stay ISLAND_MARGIN clear of the island at the route's
 * closest point. When ring-2 would be narrower than RING_LANE_MIN (one-lane rings), own-1 and
 * ring-2 share the carriageway from the outer kerb to the island margin.
 */
export function ringLayoutFromData(g: RingGeometry, approach: LaneLayout, exit: LaneLayout = approach): LaneLayout {
  const n = Math.max(1, Math.round(g.lanes));
  const lw = (g.rOuter - g.rInner) / n;
  const maxEdge = g.dMin - (g.rInner + ISLAND_MARGIN); // lane right (island-side) edges stay ≤ this
  const kerbOut = -Math.max(g.rOuter - g.dMean, 0.5);
  let w1 = Math.min(lw, Math.max(RING_LANE_MIN, 2 * maxEdge));
  let o1 = 0;
  // ring-2: nominal width, at the mean of the neighbours' third lanes, clear of own-1 and the island.
  let w2 = Math.min(lw, ROAD_LANE_MAX);
  let o2 = Math.max((approach.offsets[2]! + exit.offsets[2]!) / 2, w1 / 2 + w2 / 2);
  if (o2 + w2 / 2 > maxEdge) {
    // move inward as far as own-1 allows, then narrow
    w2 = Math.min(w2, maxEdge - w1 / 2);
    o2 = maxEdge - w2 / 2;
  }
  if (w2 < RING_LANE_MIN) {
    // No room for a second lane beside own-1: both share the carriageway (outer kerb to island margin).
    // (laid from the island margin outward: on the tightest ring clip they reach past the outer kerb)
    const band = maxEdge - kerbOut;
    w1 = w2 = Math.max(LANE_MIN, band / 2);
    o2 = maxEdge - w2 / 2;
    o1 = o2 - w1;
  }
  const kerbL = Math.min(kerbOut, o1 - w1 / 2);
  const ws = [approach, exit].flatMap((l) => (l.kinds[0] === "sidewalk" ? [l.widths[0]!] : []));
  const walkW = ws.length > 0 ? ws.reduce((x, y) => x + y, 0) / ws.length : SIDEWALK_DEFAULT;
  const kerbIn = Math.max(g.dMean - g.rInner, o2 + w2 / 2);
  return finish({
    lanes: [
      { id: "walk-L", offset: kerbL - walkW / 2, width: walkW, flow: 0, kind: "sidewalk" },
      { id: "own-1", offset: o1, width: w1, flow: -1, kind: "road" },
      { id: "ring-2", offset: o2, width: w2, flow: -1, kind: "road" },
    ],
    carriageways: [{ from: kerbL, to: kerbIn, flow: -1 }],
    sidewalks: [{ from: kerbL - walkW, to: kerbL }],
    median: [],
  });
}

/** A ring's layout without roundabout data: the approach's lanes, road lanes coming towards the runner. */
export function ringLayout(approach: LaneLayout): LaneLayout {
  const a = toDraft(approach);
  return finish({ ...a, lanes: a.lanes.map((l) => (l.kind === "road" ? { ...l, flow: -1 as Flow } : l)), carriageways: a.carriageways.map((c) => ({ ...c, flow: -1 as Flow })) });
}

// ---------------------------------------------------------------------------
// Stabilisation
// ---------------------------------------------------------------------------

export function compatible(a: LaneLayout, b: LaneLayout, tol = MERGE_TOLERANCE): boolean {
  if (a.ids.some((x, i) => x !== b.ids[i])) return false;
  if (a.carriageways.length !== b.carriageways.length || a.sidewalks.length !== b.sidewalks.length || a.median.length !== b.median.length) return false;
  for (let i = 0; i < a.offsets.length; i++) {
    if (Math.abs(a.offsets[i]! - b.offsets[i]!) > tol || Math.abs(a.widths[i]! - b.widths[i]!) > tol) return false;
  }
  const strips = (x: readonly Strip[], y: readonly Strip[]): boolean =>
    x.every((s, i) => Math.abs(s.from - y[i]!.from) <= 2 * tol && Math.abs(s.to - y[i]!.to) <= 2 * tol);
  return strips(a.carriageways, b.carriageways) && strips(a.sidewalks, b.sidewalks) && strips(a.median, b.median) &&
    a.carriageways.every((c, i) => c.flow === b.carriageways[i]!.flow);
}

/** Length-weighted average of two compatible layouts. */
function blend(a: LaneLayout, wa: number, b: LaneLayout, wb: number): LaneLayout {
  const t = wb / (wa + wb);
  const mix = (x: number, y: number): number => x + (y - x) * t;
  const da = toDraft(a);
  const db = toDraft(b);
  const mixStrips = (x: Strip[], y: Strip[]): Strip[] => x.map((s, i) => ({ from: mix(s.from, y[i]!.from), to: mix(s.to, y[i]!.to) }));
  return finish({
    lanes: da.lanes.map((l, i) => ({ ...l, offset: mix(l.offset, db.lanes[i]!.offset), width: mix(l.width, db.lanes[i]!.width) })),
    carriageways: da.carriageways.map((c, i) => ({ from: mix(c.from, db.carriageways[i]!.from), to: mix(c.to, db.carriageways[i]!.to), flow: c.flow })),
    sidewalks: mixStrips(da.sidewalks, db.sidewalks),
    median: mixStrips(da.median, db.median),
  });
}

export interface Stretch {
  fromS: number;
  toS: number;
  layout: LaneLayout;
  /** The longest city section inside the stretch. */
  section: CitySection;
}

interface Group {
  secs: number[];
  len: number;
  /** null for rings until their neighbours are known. */
  layout: LaneLayout | null;
  ring: boolean;
  ped: boolean;
}

function weightedMedian(run: { off: number; len: number }[]): number {
  const sorted = [...run].sort((a, b) => a.off - b.off);
  const total = sorted.reduce((acc, r) => acc + r.len, 0);
  let acc = 0;
  for (const r of sorted) {
    acc += r.len;
    if (acc >= total / 2) return r.off;
  }
  return sorted[sorted.length - 1]?.off ?? 0;
}

/** Replaces opposite offsets / median widths by their run medians (see header). */
function steadySections(sections: readonly CitySection[]): CitySection[] {
  const n = sections.length;
  const steady = sections.map((x) => x);
  const runKey = (x: CitySection): string | null =>
    x.dual && x.opposite && !x.roundabout ? `${x.name ?? ""}|${x.lanes}|${x.opposite.lanes}|${x.medianKind === "barrier"}` : null;
  for (let i = 0; i < n; ) {
    const key = runKey(sections[i]!);
    let j = i + 1;
    while (key !== null && j < n && runKey(sections[j]!) === key) j++;
    if (key !== null && j - i > 1) {
      const slice = sections.slice(i, j);
      const med = weightedMedian(slice.map((x) => ({ off: x.opposite!.offset, len: x.toS - x.fromS })));
      const mws = slice.filter((x) => x.medianWidth !== null).map((x) => ({ off: x.medianWidth!, len: x.toS - x.fromS }));
      const mw = mws.length > 0 ? weightedMedian(mws) : null;
      for (let k = i; k < j; k++) {
        const x = sections[k]!;
        steady[k] = { ...x, opposite: { ...x.opposite!, offset: med }, medianWidth: x.medianWidth === null ? null : mw };
      }
    }
    i = j;
  }
  return steady;
}

/**
 * Builds the stabilised stretches over the lap from the sections (contiguous, covering
 * 0..lapLength). Returns stretches split at s = 0 / lapLength, in order.
 */
export function buildStretches(
  sections: readonly CitySection[],
  lapLength: number,
  /** Ring layout from the roundabout data (track.ts), else null → the approach's lanes. */
  ringFor?: (ring: CitySection, approach: LaneLayout, exit: LaneLayout) => LaneLayout | null,
): Stretch[] {
  const n = sections.length;
  if (n === 0) throw new Error("buildStretches: no sections");
  const secLen = (i: number): number => sections[i]!.toS - sections[i]!.fromS;
  const steady = steadySections(sections);

  let groups: Group[] = sections.map((sec, i) => ({
    secs: [i],
    len: secLen(i),
    layout: isRingSection(sec) ? null : sectionLayout(steady[i]!),
    ring: isRingSection(sec),
    ped: isPedestrianSection(sec),
  }));

  const replacePair = (i: number, j: number, g: Group): void => {
    if (j === 0) {
      groups.splice(i, 1, g);
      groups.shift();
    } else groups.splice(i, 2, g);
  };
  const join = (a: Group, b: Group, layout: LaneLayout | null, like: Group): Group => ({
    secs: [...a.secs, ...b.secs],
    len: a.len + b.len,
    layout,
    ring: like.ring,
    ped: like.ped,
  });

  /** Merges neighbours: compatible non-ring ones (blended), or identical ones of any kind. */
  const mergeNeighbours = (identicalOnly: boolean): void => {
    let changed = true;
    while (changed && groups.length > 1) {
      changed = false;
      for (let i = 0; i < groups.length && groups.length > 1; i++) {
        const j = (i + 1) % groups.length;
        const a = groups[i]!;
        const b = groups[j]!;
        if (!a.layout || !b.layout) continue;
        if (a.layout.id === b.layout.id) {
          replacePair(i, j, join(a, b, a.layout, a.len >= b.len ? a : b));
        } else if (!identicalOnly && !a.ring && !b.ring && a.ped === b.ped && compatible(a.layout, b.layout)) {
          replacePair(i, j, join(a, b, blend(a.layout, a.len, b.layout, b.len), a));
        } else continue;
        changed = true;
        i--;
      }
    }
  };

  mergeNeighbours(false);

  // Absorb short non-ring stretches into a non-ring neighbour.
  const frozen = new Set<Group>();
  for (;;) {
    if (groups.length <= 1) break;
    let best = -1;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]!;
      if (g.ring || g.len >= MIN_STRETCH || frozen.has(g)) continue;
      if (best < 0 || g.len < groups[best]!.len) best = i;
    }
    if (best < 0) break;
    const g = groups[best]!;
    const L = groups.length;
    const prev = (best - 1 + L) % L;
    const next = (best + 1) % L;
    const cands = [prev, next].filter((k, idx, arr) => arr.indexOf(k) === idx && k !== best && !groups[k]!.ring);
    if (cands.length === 0) {
      frozen.add(g);
      continue;
    }
    const score = (k: number): number => {
      const o = groups[k]!;
      return (o.ped === g.ped ? 8 : 0) + o.len / 1e6;
    };
    cands.sort((x, y) => score(y) - score(x));
    const k = cands[0]!;
    const o = groups[k]!;
    if (k === prev) replacePair(prev, best, join(o, g, o.layout, o));
    else replacePair(best, next, join(g, o, o.layout, o));
    mergeNeighbours(false);
  }

  // Rings are laid out from their neighbours (the street before, or after it when that one is pedestrian).
  for (let pass = 0; pass < groups.length; pass++) {
    let pending = false;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]!;
      if (g.layout) continue;
      const L = groups.length;
      const before = groups[(i - 1 + L) % L]!;
      const after = groups[(i + 1) % L]!;
      const road = (x: Group): LaneLayout | null => (x.layout && !x.ped ? x.layout : null);
      const approach = road(before) ?? road(after);
      if (approach) {
        const ap = before.layout ?? approach;
        const ex = after.layout ?? approach;
        g.layout = ringFor?.(sections[g.secs[0]!]!, ap, ex) ?? ringLayout(approach);
      } else pending = true;
    }
    if (!pending) break;
  }
  for (const g of groups) if (!g.layout) g.layout = finish(sectionDraft({ ...sections[g.secs[0]!]!, roundabout: null, oneway: true }));
  mergeNeighbours(true);

  // Deduplicate layouts by id, then emit stretches split at the seam.
  const byId = new Map<string, LaneLayout>();
  const out: Stretch[] = [];
  const emit = (secs: number[], layout: LaneLayout, fromS: number, toS: number): void => {
    let longest = secs[0]!;
    for (const i of secs) if (secLen(i) > secLen(longest)) longest = i;
    out.push({ fromS, toS, layout, section: sections[longest]! });
  };
  for (const g of groups) {
    const layout = byId.get(g.layout!.id) ?? g.layout!;
    byId.set(layout.id, layout);
    let piece: number[] = [];
    for (const i of g.secs) {
      const prev = piece[piece.length - 1];
      if (prev !== undefined && i < prev) {
        emit(piece, layout, sections[piece[0]!]!.fromS, lapLength);
        piece = [];
      }
      piece.push(i);
    }
    emit(piece, layout, sections[piece[0]!]!.fromS, sections[piece[piece.length - 1]!]!.toS);
  }
  out.sort((x, y) => x.fromS - y.fromS);
  return out;
}

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

/** A boundary between two stretches with different layouts: lane i continues as lane i. */
export interface LaneTransition {
  /** Where the next stretch starts (0 for the lap seam). */
  s: number;
  fromIndex: number;
  toIndex: number;
  /** Lanes whose traffic direction changes there (e.g. a two-way street's other-direction lane
   *  continuing onto a ring): the engine keeps vehicles apart there. */
  flowChanges: readonly number[];
}

/**
 * Copy of `l` with lane k moved/narrowed to (newOffset, width), and the pavement strips on that
 * side clamped to the wall line `wall` (a lateral; + right, − left). Used by the wall fitting.
 */
export function relayout(l: LaneLayout, k: number, newOffset: number, width: number, wall: number): LaneLayout {
  const d = toDraft(l);
  d.lanes[k] = { ...d.lanes[k]!, offset: newOffset, width };
  d.sidewalks = clampStrips(d.sidewalks, wall);
  return finish(d);
}

/** Copy of `l` with everything (lanes and strips) moved `d` m sideways (+ right). Used by the wall fitting. */
export function shiftLayout(l: LaneLayout, d: number): LaneLayout {
  const x = toDraft(l);
  const mv = (s: Strip): Strip => ({ from: s.from + d, to: s.to + d });
  return finish({
    lanes: x.lanes.map((ln) => ({ ...ln, offset: ln.offset + d })),
    carriageways: x.carriageways.map((c) => ({ ...mv(c), flow: c.flow })),
    sidewalks: x.sidewalks.map(mv),
    median: x.median.map(mv),
  });
}

function clampStrips(strips: Strip[], wall: number): Strip[] {
  return strips
    .map((s) => (wall > 0 ? { from: s.from, to: s.to > wall && s.from < wall ? wall : s.to } : { from: s.from < wall && s.to > wall ? wall : s.from, to: s.to }))
    .filter((s) => s.to - s.from > 0.05);
}

/**
 * Shared street between walls at laterals wallL < 0 < wallR (walls.ts fallback for streets too
 * narrow for their car lane and pavements, and for narrow pedestrian streets): three pedestrian
 * lanes without vehicles, each at most `max` wide, spread evenly over [wallL + margin,
 * wallR − margin], paved from wall to wall.
 */
export function sharedStreet(wallL: number, wallR: number, margin: number, max: number): LaneLayout {
  return finish({
    lanes: pedestrianLanes(wallL + margin, wallR - margin, max),
    carriageways: [],
    sidewalks: [{ from: Math.max(wallL, -PED_MAX_PAVED / 2), to: Math.min(wallR, PED_MAX_PAVED / 2) }],
    median: [],
  });
}

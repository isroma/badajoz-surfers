/**
 * Ambient traffic: cars, vans and buses driving on the carriageways the runner does not use (the
 * far side of a dual avenue, the lanes beyond the runner's three). They are scenery only: no
 * collision, never on a runner's lane, and they leave as soon as their lane ends or the runner's
 * lanes take it. Without them the city reads as closed to traffic.
 */
import * as THREE from "three";
import type { ObstacleKind } from "../contracts";
import type { LaneLayout } from "../city/lanes";
import type { TrackSpace } from "./space";

/** Vehicles kept alive at once. */
export const AMBIENT_MAX = 7;
/** They appear this far ahead of the runner and are dropped this far behind (m). */
export const AMBIENT_AHEAD = 190;
export const AMBIENT_BEHIND = 34;
/** Gap kept between two vehicles in one lane (m, centre to centre). */
export const AMBIENT_GAP = 32;
/** A driving lane on a carriageway is about this wide (m). */
const LANE = 3.2;
/** Clear of the runner's outer lanes by this much (m). */
const CLEAR = 0.4;
const KINDS: readonly ObstacleKind[] = ["coche", "coche", "coche", "furgoneta", "coche", "bus"];
const FADE = 0.5;
/** A vehicle is only put on a lane that goes on at least this far (m). */
const CLEAR_RUN = 150;
/** What ambient traffic drives at (m/s, about 50 km/h). */
export const TOWN_SPEED = 13.5;
/** Above this runner speed, traffic going the runner's way is met from behind it, not passed by it. */
const CATCH_SPEED = 18;
/** A vehicle holds this far behind the one ahead in its lane (m). */
const FOLLOW = 14;

interface Car {
  obj: THREE.Object3D;
  wheels: THREE.Object3D[];
  s: number;
  lat: number;
  flow: 1 | -1;
  speed: number;
  /** 0..1 grown in, counts down when leaving. */
  show: number;
  leaving: boolean;
  spin: number;
}

/** Lane centres at `layout` that ambient traffic may use: on a carriageway, outside the runner's lanes. */
export function ambientLanes(layout: LaneLayout | null): { lat: number; flow: 1 | -1 }[] {
  const out: { lat: number; flow: 1 | -1 }[] = [];
  if (!layout) return out;
  for (const c of layout.carriageways) {
    if (c.flow === 0) continue;
    const n = Math.max(1, Math.round((c.to - c.from) / LANE));
    const w = (c.to - c.from) / n;
    for (let i = 0; i < n; i++) {
      const lat = c.from + (i + 0.5) * w;
      if (lat + w / 2 > layout.left - CLEAR && lat - w / 2 < layout.right + CLEAR) continue;
      out.push({ lat, flow: c.flow });
    }
  }
  return out;
}

const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export class AmbientTraffic {
  private readonly cars: Car[] = [];
  private readonly pool = new Map<ObstacleKind, THREE.Object3D[]>();
  private seed = 1;
  private wait = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly space: TrackSpace,
    private readonly create: (kind: ObstacleKind, seed: number) => THREE.Object3D,
    private readonly layoutAt: (s: number) => LaneLayout | null,
    /** On a roundabout at s: its lanes curve round the island, which a lane drawn straight would cut across. */
    private readonly onRing: (s: number) => boolean = () => false,
  ) {}

  /** Number on the road (tests, stats). */
  get count(): number {
    return this.cars.length;
  }

  clear(): void {
    for (const c of this.cars) this.release(c);
    this.cars.length = 0;
    this.wait = 0;
  }

  private release(c: Car): void {
    this.scene.remove(c.obj);
    const kind = c.obj.userData["ambientKind"] as ObstacleKind;
    const list = this.pool.get(kind) ?? [];
    list.push(c.obj);
    this.pool.set(kind, list);
  }

  private take(kind: ObstacleKind, seed: number): THREE.Object3D {
    const obj = this.pool.get(kind)?.pop() ?? this.create(kind, seed);
    obj.userData["ambientKind"] = kind;
    // scenery: no blob shadow under it needs care, it rides with the object
    this.scene.add(obj);
    return obj;
  }

  /** Whether (s, lat) is still a free ambient lane. */
  private valid(s: number, lat: number, flow: number): boolean {
    // (never round a ring: scenery cars drove straight over its island, playtest of 5 December 2026)
    if (this.onRing(s)) return false;
    return ambientLanes(this.layoutAt(s)).some((l) => l.flow === flow && Math.abs(l.lat - lat) < 0.6);
  }

  /** Whether the lane goes on for CLEAR_RUN m the way the vehicle drives (so it does not end in view). */
  private clearRun(s: number, lat: number, flow: 1 | -1): boolean {
    for (let d = 0; d <= CLEAR_RUN; d += 20) if (!this.valid(s + flow * d, lat, flow)) return false;
    return true;
  }

  update(dt: number, runnerS: number, runnerSpeed: number): void {
    // move, retire
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i]!;
      // never into the back of the vehicle ahead in the lane
      let v = c.speed;
      for (const o of this.cars) {
        if (o === c || o.flow !== c.flow || Math.abs(o.lat - c.lat) > 0.6) continue;
        const gap = (o.s - c.s) * c.flow;
        if (gap > 0 && gap < FOLLOW) v = Math.min(v, o.speed);
      }
      c.s += c.flow * v * dt;
      const rel = c.s - runnerS;
      // Gone once out of sight (behind the camera, or far into the fog). Where its lane ends in
      // view it is taken away at once only if far off: a car shrinking away beside the runner
      // read as a vehicle vanishing (playtest of 4 December 2026), so near ones are never spawned
      // on a lane that ends soon (see `clearRun`).
      const ends = !this.valid(c.s + c.flow * 6, c.lat, c.flow);
      if (!c.leaving && (rel < -AMBIENT_BEHIND || rel > AMBIENT_AHEAD + 40 || (ends && Math.abs(rel) > 110))) c.leaving = true;
      if (ends && !c.leaving && Math.abs(rel) <= 110) c.speed = Math.max(0, c.speed - 14 * dt); // brakes at the end of its lane
      c.show = Math.min(1, Math.max(0, c.show + (c.leaving ? -dt : dt) / FADE));
      if (c.leaving && c.show <= 0) {
        this.release(c);
        this.cars.splice(i, 1);
        continue;
      }
      // models built "moving" face the runner (+Z); with the flow they face away
      this.space.place(c.obj, c.s, c.lat, 0, c.flow === 1 ? Math.PI : 0, 1);
      c.obj.scale.setScalar(0.001 + 0.999 * c.show);
      c.spin += (v / 0.4) * dt;
      for (const w of c.wheels) w.rotation.x = -c.spin;
    }
    // spawn ahead, one at a time
    this.wait -= dt;
    if (this.wait > 0 || this.cars.length >= AMBIENT_MAX) return;
    this.wait = 0.35;
    const n = this.seed++;
    // Traffic going the runner's way does a steady town speed: early in a run it is faster than
    // the runner and comes past from behind; once the runner outpaces it, the runner catches it
    // from the fog ahead. Oncoming traffic always comes out of the fog.
    const ahead = runnerS + AMBIENT_AHEAD;
    const behind = runnerS - AMBIENT_BEHIND + 4;
    const overtaking = runnerSpeed < CATCH_SPEED;
    const lanes = [
      ...ambientLanes(this.layoutAt(ahead)).filter((l) => l.flow === -1 || !overtaking).map((l) => ({ ...l, at: ahead })),
      ...(overtaking ? ambientLanes(this.layoutAt(behind)).filter((l) => l.flow === 1).map((l) => ({ ...l, at: behind })) : []),
    ];
    if (lanes.length === 0) return;
    const lane = lanes[Math.floor(hash(n) * lanes.length)]!;
    const at = lane.at;
    if (this.cars.some((c) => Math.abs(c.lat - lane.lat) < 0.6 && Math.abs(c.s - at) < AMBIENT_GAP)) return;
    if (!this.clearRun(at, lane.lat, lane.flow)) return;
    if (hash(n * 3.7) < 0.3) return; // irregular gaps
    const kind = KINDS[Math.floor(hash(n * 9.1) * KINDS.length)] ?? "coche";
    const obj = this.take(kind, Math.floor(hash(n * 5.3) * 1000));
    const wheels: THREE.Object3D[] = [];
    obj.traverse((o) => {
      if (/^wheel/i.test(o.name)) wheels.push(o);
    });
    // with the flow: clearly faster than the runner when it comes past from behind, town speed
    // when the runner catches it; oncoming: town speed
    const speed = lane.flow === 1 && overtaking ? runnerSpeed + 5 + 3 * hash(n * 1.3) : TOWN_SPEED + 2 * (hash(n * 2.1) - 0.5);
    this.cars.push({ obj, wheels, s: at, lat: lane.lat, flow: lane.flow, speed, show: 0, leaving: false, spin: 0 });
  }
}

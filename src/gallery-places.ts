/**
 * Gallery only: the three comparison places of the art-style proposal (issue #46), found from the
 * track's marks and roundabouts (never metres written here), plus the runner and a vehicle
 * standing on the route there, and the close camera that frames them.
 */
import * as THREE from "three";
import type { ArtApi, Actor, ObstacleKind } from "./contracts";
import type { Track } from "./city";

export type PlaceName = "bridge" | "sinforiano" | "plaza-alta";
export const PLACES: readonly PlaceName[] = ["bridge", "sinforiano", "plaza-alta"];

/** Where the runner stands relative to the feature of interest (m along the route). */
const OFFSET: Record<PlaceName, number> = { bridge: -45, sinforiano: -30, "plaza-alta": 16 };

/** s of a place: the runner stands a little before what the view is about. */
export function placeS(track: Track, place: PlaceName): number {
  const m = track.marks;
  if (place === "bridge") return m.pylon + OFFSET.bridge;
  // inside the square, the arcades and the red and white houses ahead
  if (place === "plaza-alta") return m.plazaAlta + OFFSET["plaza-alta"];
  // the last roundabout wholly on Avenida Sinforiano Madroñero (the owner's 28 November view)
  const rings = track.roundabouts.filter((r) => r.entryS > m.sinforianoStart && r.exitS < m.sinforianoEnd);
  const ring = rings[rings.length - 1];
  return (ring ? ring.entryS : (m.sinforianoStart + m.sinforianoEnd) / 2) + OFFSET.sinforiano;
}

export function isPlace(v: string | null): v is PlaceName {
  return v !== null && (PLACES as readonly string[]).includes(v);
}

export interface StagedActors {
  root: THREE.Group;
  runner: Actor;
  update(dt: number): void;
  /** Where the close camera stands and looks. */
  close: { eye: THREE.Vector3; target: THREE.Vector3 };
}

/**
 * The runner on the lane nearest the centreline and a vehicle a few metres ahead in the next lane
 * (a car on the road, a scooter where the route is a pedestrian street), with their blob shadows.
 */
export function stageActors(art: ArtApi, track: Track, s: number): StagedActors {
  const root = new THREE.Group();
  root.name = "style-actors";
  const lay = track.layoutAt(s);
  const offs = lay.offsets;
  let li = 0;
  for (let i = 1; i < offs.length; i++) if (Math.abs(offs[i] ?? 0) < Math.abs(offs[li] ?? 0)) li = i;
  const runnerOff = offs[li] ?? 0;
  // the vehicle goes in a neighbouring lane that carries traffic the runner's way if there is one
  const cands = offs.map((o, i) => ({ o, i })).filter((c) => c.i !== li);
  cands.sort((a, b) => (lay.flow[b.i] === 1 ? 1 : 0) - (lay.flow[a.i] === 1 ? 1 : 0) || Math.abs(a.o - runnerOff) - Math.abs(b.o - runnerOff));
  const vi = cands[0]?.i ?? li;
  const vehOff = offs[vi] ?? runnerOff + 3;
  const pedestrian = lay.flow.every((f) => f === 0);
  const kind: ObstacleKind = pedestrian ? "moto" : "coche";

  const at = (ss: number, off: number, o: THREE.Object3D, back = false): void => {
    const f = track.frameAt(ss);
    o.position.set(f.x + f.nx * off, f.h, f.z + f.nz * off);
    o.rotation.y = f.heading + (back ? Math.PI : 0);
  };
  const runner = art.createRunner();
  // the runner model faces -Z: turn it to run along the route, its back to the chase camera
  at(s, runnerOff, runner.root, true);
  const rBlob = art.createBlobShadow(0.9, 0.9);
  at(s, runnerOff, rBlob);
  rBlob.position.y += 0.02;
  const veh = art.createObstacle(kind, 3, true);
  const vehS = s + 2;
  at(vehS, vehOff, veh);
  const def = kind === "coche" ? [1.9, 4.3] : [0.9, 2.0];
  const vBlob = art.createBlobShadow(def[0] ?? 1, def[1] ?? 1);
  at(vehS, vehOff, vBlob);
  vBlob.position.y += 0.02;
  root.add(runner.root, rBlob, veh, vBlob);
  runner.update(0.4, "run", 9);

  // close camera: 5.5 m ahead of the runner and to the side away from the vehicle, at chest
  // height, looking back at both (a three-quarter front view)
  const side = Math.sign(runnerOff - vehOff) || 1;
  const f = track.frameAt(s + 5.5);
  const eyeOff = runnerOff + side * 1.6;
  const eye = new THREE.Vector3(f.x + f.nx * eyeOff, f.h + 1.55, f.z + f.nz * eyeOff);
  const g = track.frameAt(s + 1.2);
  const mid = runnerOff * 0.55 + vehOff * 0.45;
  const target = new THREE.Vector3(g.x + g.nx * mid, g.h + 0.95, g.z + g.nz * mid);
  return {
    root,
    runner,
    update: (dt) => runner.update(dt, "run", 9),
    close: { eye, target },
  };
}

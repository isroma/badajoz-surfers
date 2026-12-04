/**
 * Painted lane arrows (issue #47): every arrow on a carriageway points the way the vehicles in its
 * lane drive. The runner runs against the traffic, so in its own car lanes the arrows point at it;
 * round a ring they follow the ring's real circulation (anticlockwise on the map: traffic keeps
 * right in Spain). Arrows are permanent markings: white. Nothing is painted to guide the runner on
 * a carriageway (the chevron boards and the lane bands do that).
 *
 * The painters report every arrow they draw here, so a test can check the whole lap.
 */

/** Ring traffic in Spain goes round anticlockwise on the map: with X east and Z south, the angle
 *  atan2(z − cz, x − cx) decreases (−1). */
export const RING_CIRCULATION = -1 as const;

/** One painted arrow: its middle and the unit direction it points, in world x / z. */
export interface PaintedArrow {
  x: number;
  z: number;
  ux: number;
  uz: number;
  /** Which painter drew it. */
  what: "approach" | "ring-lane" | "ring";
}

let sink: PaintedArrow[] | null = null;

/** Collect every arrow painted from now on into `to` (null stops). For tests. */
export function collectArrows(to: PaintedArrow[] | null): void {
  sink = to;
}

/** Report a painted arrow (painters call this for each one they draw). */
export function reportArrow(a: PaintedArrow): void {
  if (!sink) return;
  const n = Math.hypot(a.ux, a.uz) || 1;
  sink.push({ ...a, ux: a.ux / n, uz: a.uz / n });
}

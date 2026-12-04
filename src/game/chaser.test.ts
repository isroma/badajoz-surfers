import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { boomFor, frameEdge } from "./camera";
import { CHASER_FAR, CHASER_GRAB, CHASER_HEELS, Chaser, FRAME_EDGE, HUD_HOT, grabTime, heelsSide, runIn, sideOffset } from "./chaser";
import { CATCH_REACH_TIME, CHASER_ENTRY, CHASER_FALL_BACK_TIME, STUMBLE_WINDOW, TICK } from "./tuning";

/** Where the wide-street chase camera (6.5 m back, 3.2 m up) stops showing him: his head leaves the frame (4.8 m measured in the game). */
const IN_FRAME = FRAME_EDGE;

interface Sample {
  t: number;
  gap: number;
  closing: number;
  close: boolean;
  value: number;
}

/** A stumble with the waiter far behind, sampled every tick for `seconds`. */
function stumbleTrace(seconds: number, edge = FRAME_EDGE): Sample[] {
  const c = new Chaser();
  c.frameEdge = edge;
  c.far();
  c.stumble();
  const out: Sample[] = [];
  for (let i = 1; i <= Math.round(seconds / TICK); i++) {
    c.update(TICK);
    out.push({ t: i * TICK, gap: c.gap, closing: c.closing, close: c.close, value: c.value });
  }
  return out;
}

const firstIn = (trace: Sample[]): Sample | undefined => trace.find((s) => s.gap < IN_FRAME);

describe("the waiter after a stumble", () => {
  const trace = stumbleTrace(STUMBLE_WINDOW + CHASER_FALL_BACK_TIME + 1);

  it("the camera geometry agrees with the game: he shows from about 4.7 m back in a wide street, 3.1 m in a narrow one", () => {
    expect(Math.abs(frameEdge(0, 62) - FRAME_EDGE)).toBeLessThan(0.15);
    expect(frameEdge(1, 62)).toBeGreaterThan(2.9);
    expect(frameEdge(1, 62)).toBeLessThan(3.4);
    // A wider lens (speed, patinete) shows him from further back.
    expect(frameEdge(0, 78)).toBeGreaterThan(frameEdge(0, 62));
  });

  it("starts running in from out of sight, behind the camera (no pop)", () => {
    expect(CHASER_ENTRY).toBeGreaterThan(boomFor(0).back + 0.8);
    for (const narrow of [0, 0.5, 1]) {
      for (const fov of [62, 72, 78]) {
        const plan = runIn(frameEdge(narrow, fov));
        expect(plan.start).toBeGreaterThan(boomFor(narrow).back + 0.5);
        expect(plan.start).toBeLessThan(9);
        expect(plan.time).toBeLessThan(STUMBLE_WINDOW - 0.5);
      }
    }
    expect(trace[0]?.gap ?? 0).toBeGreaterThan(runIn(FRAME_EDGE).start - 0.1);
  });

  for (const narrow of [0, 1]) {
    it(`comes into frame about 0.55 s after the stumble (0.6-0.7 s in the game), running in at about 3 m/s (narrow ${narrow})`, () => {
      const edge = frameEdge(narrow, 62);
      const t = stumbleTrace(2, edge);
      const entry = t.find((s) => s.gap < edge);
      expect(entry?.t ?? 9).toBeGreaterThan(0.5);
      expect(entry?.t ?? 9).toBeLessThan(0.6);
      expect(entry?.closing ?? 0).toBeGreaterThan(3);
      expect(entry?.closing ?? 9).toBeLessThan(3.6);
    });
  }

  it("comes into frame soon (0.5-0.7 s), still running in, not in a blink", () => {
    const entry = firstIn(trace);
    expect(entry).toBeDefined();
    // (was 0.33 s at 64 m/s faster than the runner, then 1.7 s)
    expect(entry?.t ?? 0).toBeGreaterThan(0.5);
    expect(entry?.t ?? 9).toBeLessThan(0.7);
    expect(entry?.closing ?? 0).toBeGreaterThan(2);
    expect(entry?.closing ?? 9).toBeLessThan(4.5);
  });

  it("slows down as he closes in on screen and never overshoots the heels", () => {
    for (const s of trace) {
      expect(s.gap).toBeGreaterThanOrEqual(CHASER_HEELS - 1e-9);
      if (s.gap < IN_FRAME && s.t < STUMBLE_WINDOW) expect(s.closing).toBeLessThan(4.5);
    }
    const onScreen = trace.filter((s) => s.gap < IN_FRAME && s.t < STUMBLE_WINDOW);
    for (let i = 1; i < onScreen.length; i++) expect(onScreen[i]?.closing ?? 0).toBeLessThanOrEqual((onScreen[i - 1]?.closing ?? 0) + 1e-9);
  });

  it("is at the heels once the run-in ends and stays there for the whole stumble window", () => {
    const arrive = runIn(FRAME_EDGE).time;
    for (const s of trace) {
      if (s.t >= arrive && s.t <= STUMBLE_WINDOW) expect(s.gap).toBeCloseTo(CHASER_HEELS, 6);
    }
  });

  it("falls back gradually once the window ends: about a second more on screen, gone by the end", () => {
    const leaves = trace.find((s) => s.t > STUMBLE_WINDOW && s.gap >= IN_FRAME);
    expect(leaves?.t ?? 0).toBeGreaterThan(STUMBLE_WINDOW + 0.8);
    // No pop: a small step per tick while he is in frame.
    for (let i = 1; i < trace.length; i++) {
      const a = trace[i - 1];
      const b = trace[i];
      if (a && b && Math.min(a.gap, b.gap) < IN_FRAME) expect(Math.abs(b.gap - a.gap)).toBeLessThan(0.1);
    }
    expect(trace[trace.length - 1]?.gap).toBe(CHASER_FAR);
  });

  it("is on screen for about 5 s in all (was 8.2 s, and 2.5 s before that)", () => {
    const seen = trace.filter((s) => s.gap < IN_FRAME).length * TICK;
    expect(seen).toBeGreaterThan(4.5);
    expect(seen).toBeLessThan(5.5);
  });

  it("keeps the rule: a second stumble catches you for exactly STUMBLE_WINDOW seconds", () => {
    for (const s of trace) expect(s.close).toBe(s.t < STUMBLE_WINDOW);
  });

  it("the window is what the screen shows: he is in frame for most of it", () => {
    const inWindow = trace.filter((s) => s.t < STUMBLE_WINDOW);
    const seen = inWindow.filter((s) => s.gap < IN_FRAME).length / inWindow.length;
    expect(seen).toBeGreaterThan(0.8);
  });

  it("the HUD meter agrees with the screen: hot (0.6) while he is in frame, gone once he is out of sight", () => {
    for (const s of trace) {
      if (s.gap < IN_FRAME) expect(s.value).toBeGreaterThan(0.6);
      if (s.gap > IN_FRAME + 0.5) expect(s.value).toBeLessThan(0.6);
      if (s.gap > 10) expect(s.value).toBeLessThan(0.3);
    }
  });

  it("the HUD meter is hot exactly while a second stumble would catch you", () => {
    const c = new Chaser();
    c.far();
    c.stumble();
    for (let i = 1; i <= (STUMBLE_WINDOW + CHASER_FALL_BACK_TIME) / TICK; i++) {
      c.update(TICK);
      expect(c.hudValue > HUD_HOT).toBe(c.close);
    }
  });

  it("a stumble while he falls back (still in frame) starts the run-in from where he is (no jump)", () => {
    const c = new Chaser();
    c.far();
    c.stumble();
    for (let i = 0; i < (STUMBLE_WINDOW + 0.8) / TICK; i++) c.update(TICK);
    const before = c.gap;
    expect(before).toBeLessThan(IN_FRAME);
    expect(c.close).toBe(false);
    c.stumble();
    c.update(TICK);
    expect(Math.abs(c.gap - before)).toBeLessThan(0.1);
    expect(c.close).toBe(true);
  });
});

describe("the catch", () => {
  it("closes the last gap and stops with his hand on the runner, never overshooting", () => {
    for (const ahead of [0.3, 1, 2.5]) {
      const c = new Chaser();
      c.far();
      c.stumble();
      for (let i = 0; i < ahead / TICK; i++) c.update(TICK);
      const from = c.gap;
      const t = c.grab();
      expect(t).toBeGreaterThanOrEqual(CATCH_REACH_TIME);
      expect(t).toBeCloseTo(grabTime(Math.min(from, CHASER_ENTRY)), 9);
      let last = c.gap;
      for (let i = 0; i < (t + 1) / TICK; i++) {
        c.update(TICK);
        expect(c.gap).toBeLessThanOrEqual(last + 1e-9);
        expect(c.gap).toBeGreaterThanOrEqual(CHASER_GRAB - 1e-9);
        last = c.gap;
      }
      expect(c.gap).toBeCloseTo(CHASER_GRAB, 9);
      expect(c.grabbed).toBe(1);
    }
  });

  it("from further back takes longer, at a believable sprint", () => {
    expect(grabTime(CHASER_HEELS)).toBe(CATCH_REACH_TIME);
    expect(grabTime(CHASER_ENTRY)).toBeGreaterThan(CATCH_REACH_TIME);
    expect((CHASER_ENTRY - CHASER_GRAB) / grabTime(CHASER_ENTRY)).toBeLessThan(10);
  });
});

describe("the waiter at the heels never hides the runner", () => {
  /** Screen rectangle (NDC) of a box at lateral x, `z` m behind the runner, from y0 to y1. */
  const rect = (cam: THREE.PerspectiveCamera, x: number, z: number, hw: number, y0: number, y1: number) => {
    const r = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const dx of [-hw, hw]) {
      for (const y of [y0, y1]) {
        for (const dz of [-0.25, 0.25]) {
          const v = new THREE.Vector3(x + dx, y, z + dz).project(cam);
          r.x0 = Math.min(r.x0, v.x);
          r.x1 = Math.max(r.x1, v.x);
          r.y0 = Math.min(r.y0, v.y);
          r.y1 = Math.max(r.y1, v.y);
        }
      }
    }
    return r;
  };

  // Wide-street and narrow-street chase camera (camera.ts boomFor), at the base FOV and widened
  // by speed (+10) and the patinete (+6).
  for (const narrow of [0, 1]) {
    for (const fov of [62, 72, 78]) {
      it(`does not overlap the runner's torso and head (narrow ${narrow}, fov ${fov})`, () => {
        const boom = boomFor(narrow);
        const cam = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 100);
        cam.position.set(0, boom.up, boom.back);
        cam.lookAt(0, 1 + boom.lookUp, -12);
        cam.updateMatrixWorld();
        // The runner's torso and head; the waiter's whole body with an arm raised.
        const runner = rect(cam, 0, 0, 0.3, 0.8, 1.85);
        for (const side of [-1, 1]) {
          const waiter = rect(cam, side * sideOffset(CHASER_HEELS), CHASER_HEELS, 0.4, 0, 2.1);
          const overlapX = Math.min(runner.x1, waiter.x1) - Math.max(runner.x0, waiter.x0);
          const overlapY = Math.min(runner.y1, waiter.y1) - Math.max(runner.y0, waiter.y0);
          expect(overlapX <= 0 || overlapY <= 0).toBe(true);
        }
      });
    }
  }

  it("the side offset closes for a grab and keeps to the middle of the street", () => {
    expect(sideOffset(CHASER_GRAB)).toBe(0);
    expect(sideOffset(CHASER_FAR)).toBe(sideOffset(CHASER_HEELS));
    // Lanes at -2.6, 0, 2.6: left lane -> right side, right lane -> left side, the middle keeps.
    expect(heelsSide(-2.6, -2.6, 2.6, -1)).toBe(1);
    expect(heelsSide(2.6, -2.6, 2.6, 1)).toBe(-1);
    expect(heelsSide(0, -2.6, 2.6, -1)).toBe(-1);
    // Within a lane's half width (1.3 m) of its centre: never off the runnable area.
    expect(sideOffset(CHASER_HEELS)).toBeLessThan(1.3);
  });
});

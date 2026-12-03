import { describe, expect, it } from "vitest";
import { CHASER_FAR, CHASER_HEELS, Chaser } from "./chaser";
import { CHASER_CATCH_UP_TIME, CHASER_FALL_BACK_TIME, STUMBLE_WINDOW, TICK } from "./tuning";

/** Roughly where the chase camera (6.5 m back, 3.2 m up) stops showing him: his head leaves the frame. */
const IN_FRAME = 4.7;

interface Sample {
  t: number;
  gap: number;
  closing: number;
  close: boolean;
  value: number;
}

/** A stumble with the waiter far behind, sampled every tick for `seconds`. */
function stumbleTrace(seconds: number): Sample[] {
  const c = new Chaser();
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

  it("comes into frame over a believable time, not in a blink", () => {
    const entry = firstIn(trace);
    expect(entry).toBeDefined();
    // (was 0.33 s at 64 m/s faster than the runner: a pop-in)
    expect(entry?.t ?? 0).toBeGreaterThan(1.2);
    expect(entry?.t ?? 9).toBeLessThan(2);
  });

  it("slows down as he closes in on screen and never overshoots the heels", () => {
    for (const s of trace) {
      expect(s.gap).toBeGreaterThanOrEqual(CHASER_HEELS - 1e-9);
      if (s.gap < IN_FRAME && s.t < STUMBLE_WINDOW) expect(s.closing).toBeLessThan(5);
    }
    const onScreen = trace.filter((s) => s.gap < IN_FRAME && s.t < STUMBLE_WINDOW);
    for (let i = 1; i < onScreen.length; i++) expect(onScreen[i]?.closing ?? 0).toBeLessThanOrEqual((onScreen[i - 1]?.closing ?? 0) + 1e-9);
  });

  it("is at the heels by CATCH_UP_TIME and stays there for the whole stumble window", () => {
    for (const s of trace) {
      if (s.t >= CHASER_CATCH_UP_TIME && s.t <= STUMBLE_WINDOW) expect(s.gap).toBeCloseTo(CHASER_HEELS, 6);
    }
  });

  it("falls back gradually: on screen for more than 1.5 s after the window, gone by the end", () => {
    const leaves = trace.find((s) => s.t > STUMBLE_WINDOW && s.gap >= IN_FRAME);
    expect(leaves?.t ?? 0).toBeGreaterThan(STUMBLE_WINDOW + 1.5);
    // No pop: a small step per tick while he is in frame.
    for (let i = 1; i < trace.length; i++) {
      const a = trace[i - 1];
      const b = trace[i];
      if (a && b && Math.min(a.gap, b.gap) < IN_FRAME) expect(Math.abs(b.gap - a.gap)).toBeLessThan(0.1);
    }
    expect(trace[trace.length - 1]?.gap).toBe(CHASER_FAR);
  });

  it("is on screen for several seconds in all (was 2.5 s)", () => {
    const seen = trace.filter((s) => s.gap < IN_FRAME).length * TICK;
    expect(seen).toBeGreaterThan(8);
  });

  it("keeps the rule: a second stumble catches you for exactly STUMBLE_WINDOW seconds", () => {
    for (const s of trace) expect(s.close).toBe(s.t < STUMBLE_WINDOW);
  });

  it("the HUD meter agrees with the screen: hot (0.6) while he is in frame, gone once he is out of sight", () => {
    for (const s of trace) {
      if (s.gap < IN_FRAME) expect(s.value).toBeGreaterThan(0.6);
      if (s.gap > IN_FRAME + 0.5) expect(s.value).toBeLessThan(0.6);
      if (s.gap > 10) expect(s.value).toBeLessThan(0.3);
    }
  });

  it("a stumble while he falls back starts the catch-up from where he is (no jump)", () => {
    const c = new Chaser();
    c.far();
    c.stumble();
    for (let i = 0; i < (STUMBLE_WINDOW + 1.5) / TICK; i++) c.update(TICK);
    const before = c.gap;
    expect(c.close).toBe(false);
    c.stumble();
    c.update(TICK);
    expect(Math.abs(c.gap - before)).toBeLessThan(0.1);
    expect(c.close).toBe(true);
  });
});

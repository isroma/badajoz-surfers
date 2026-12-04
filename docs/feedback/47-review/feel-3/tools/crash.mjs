// A head-on crash from impact to game over. node crash.mjs <base> <tag> [s]
import { mkdirSync } from "node:fs";
import { browser, tile } from "./cdp.mjs";

const [, , base, tag, s = "1330"] = process.argv;
const dir = new URL(`./out/${tag}-crash-${s}/`, import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const b = await browser();
await b.open(`${base}/?nopause=1&autostart=1&seed=7&s=${s}`);
await b.evaluate("__game.debug.frames(120, 60)");
// Clear what is ahead, then a parked car 14 m ahead in the runner's lane; the waiter far back.
await b.evaluate(`(() => { const run = __game.api.run; const p = run.player.p; run.chaser.far();
  for (const o of run.gen.obstacles) if (o.d > p - 5 && o.d < p + 60) run.ignore.add(o.id);
  run.gen.obstacles.push({ id: 990001, kind: "coche", lane: run.player.lane, x: run.player.x, d: p + 16, k: 0, seed: 3, flipped: false, role: "parked" });
  run.gen.obstacles.sort((a, c) => a.d - c.d); })()`);
const files = [];
let t0 = null;
let t = 0;
for (let f = 0; f < 400; f++) {
  await b.evaluate("__game.debug.frames(1, 60)");
  t += 1 / 60;
  const st = await b.evaluate("(() => { const r = __game.api.run; return { phase: r.phase, cause: r.cause, gap: r.chaser.gap, grab: r.chaser.grabbed, state: __game.debug.stats().state }; })()");
  if (t0 === null && st.phase !== "running") t0 = t;
  if (t0 !== null && (f % 8 === 0 || st.state === "gameover")) {
    const file = `${dir}f${String(f).padStart(3, "0")}.jpg`;
    await b.shot(file, `${tag} +${(t - t0).toFixed(2)} s  ${st.phase}  gap ${st.gap.toFixed(1)} m  grab ${st.grab.toFixed(2)}${st.state === "gameover" ? "  GAME OVER" : ""}`);
    files.push(file);
  }
  if (st.state === "gameover") {
    process.stdout.write(`impact->game over ${(t - t0).toFixed(2)} s (frame time, incl. hit-stop/slow-mo)\n`);
    for (let k = 0; k < 2; k++) { await b.evaluate("__game.debug.frames(20, 60)"); }
    const file = `${dir}zz-screen.jpg`;
    await b.shot(file, `${tag} game-over screen`);
    files.push(file);
    break;
  }
}
b.close();
tile(files.slice(0, 20), `${dir}strip.jpg`, 4, 400);

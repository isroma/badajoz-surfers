// Running through a lane-width transition: a frame every 0.5 s, FOV and boom logged every frame
// (to see that nothing pops). node transition.mjs <base> <tag> <s> <seconds>
import { mkdirSync, writeFileSync } from "node:fs";
import { browser, tile } from "./cdp.mjs";

const [, , base, tag, s0 = "3560", secs = "10"] = process.argv;
const dir = new URL(`./out/${tag}-transition-${s0}/`, import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const b = await browser();
await b.open(`${base}/?nopause=1&autostart=1&seed=7&invincible=1&s=${s0}`);
await b.evaluate("__game.debug.frames(30, 60)");
const files = [];
const rows = [];
let worstFov = 0;
let worstPos = 0;
let prev = null;
for (let f = 0; f < Number(secs) * 60; f++) {
  await b.evaluate("__game.debug.frames(1, 60)");
  const q = await b.evaluate(`(() => { const g = __game.api; const r = g.run; const s = r.player; const c = g.cam.camera;
    const n = r.layoutFn(s.p).offsets.length; let w = 99; for (let l = 1; l < n; l++) w = Math.min(w, Math.abs(r.boxes.laneX(l, s.p) - r.boxes.laneX(l - 1, s.p)));
    return { p: s.p, w, fov: c.fov, n: g.cam.narrowness, x: c.position.x, y: c.position.y, z: c.position.z, gx: g.cam.local.y, gz: g.cam.local.z + s.p }; })()`);
  if (prev) {
    worstFov = Math.max(worstFov, Math.abs(q.fov - prev.fov) * 60);
    // Boom (track space: height and distance behind) change per second.
    worstPos = Math.max(worstPos, Math.hypot(q.gx - prev.gx, q.gz - prev.gz) * 60);
  }
  prev = q;
  if (f % 6 === 0) rows.push(`${(f / 60).toFixed(2)}\t${q.p.toFixed(0)}\t${q.w.toFixed(2)}\t${q.fov.toFixed(1)}\t${q.n.toFixed(2)}\t${q.gx.toFixed(2)}\t${(-q.gz).toFixed(2)}`);
  if (f % 30 === 29) {
    const file = `${dir}f${String(f).padStart(3, "0")}.jpg`;
    await b.shot(file, `${tag} s=${q.p.toFixed(0)} lanes ${q.w.toFixed(1)} m  fov ${q.fov.toFixed(0)}  boom ${q.n.toFixed(2)}`);
    files.push(file);
  }
}
b.close();
writeFileSync(`${dir}camera.tsv`, `# ${tag}: t, runner s, narrowest lane at the runner (m), FOV, boom narrowness, lens height, lens distance behind (m)\n# worst FOV rate ${worstFov.toFixed(1)} deg/s, worst boom rate ${worstPos.toFixed(2)} m/s\n${rows.join("\n")}\n`);
process.stdout.write(`worst FOV rate ${worstFov.toFixed(1)} deg/s, worst boom rate ${worstPos.toFixed(2)} m/s\n`);
tile(files.slice(0, 20), `${dir}strip.jpg`, 4, 400);

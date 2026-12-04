// Narrow-street camera: frames with an obstacle row ahead, lane width on screen, how far ahead the
// runner's lane stays in frame. node narrow.mjs <base> <tag> [s,s,...]
import { mkdirSync, writeFileSync } from "node:fs";
import { browser, tile } from "./cdp.mjs";

const [, , base, tag, list = "1330,3700,4000,4180,3880,5060"] = process.argv;
const dir = new URL(`./out/${tag}-narrow/`, import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const b = await browser();
const metric = `(() => {
  const g = __game.api; const run = g.run; const s = run.player; const cam = g.cam.camera; cam.updateMatrixWorld();
  const V = cam.position.constructor; const v = new V(); const W = innerWidth;
  const n = run.layoutFn(s.p).offsets.length;
  const px = (d, l, y) => { g.space.point(d, run.boxes.laneX(l, d), y, v); v.project(cam); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * innerHeight, z: v.z }; };
  // Lane width on screen at the runner's feet and 15 m ahead (px, between neighbouring lane centres).
  const at = (d) => { let w = 1e9; for (let l = 1; l < n; l++) w = Math.min(w, Math.abs(px(d, l, 0).x - px(d, l - 1, 0).x)); return w; };
  // How far ahead the runner's lane stays in frame (an obstacle 1 m tall in it is on screen).
  let ahead = 0;
  for (let d = 4; d <= 150; d += 1) { const q = px(s.p + d, s.lane, 1); if (q.z < 1 && q.x > 0 && q.x < W && q.y > 0 && q.y < innerHeight) ahead = d; else break; }
  return { lanePx: at(s.p), lanePx15: at(s.p + 15), aheadM: ahead, speed: s.speed, fov: cam.fov, p: s.p, laneM: Math.abs(run.boxes.laneX(1, s.p) - run.boxes.laneX(0, s.p)), narrow: g.cam.narrowness };
})()`;
const rows = [];
const files = [];
for (const s0 of list.split(",").map(Number)) {
  await b.open(`${base}/?nopause=1&autostart=1&seed=7&invincible=1&s=${s0 - 40}`);
  await b.evaluate("__game.debug.frames(110, 60)");
  // A row 22 m ahead: barriers in two lanes, the third open.
  await b.evaluate(`(() => { const run = __game.api.run; const s = run.player; const p = s.p; const d = p + 22;
    const n = run.layoutFn(d).offsets.length; const open = s.lane > 0 ? s.lane - 1 : 1;
    for (let l = 0; l < n; l++) if (l !== open) run.gen.obstacles.push({ id: 970000 + l + Math.floor(p), kind: "valla", lane: l, x: run.boxes.laneX(l, d), d, k: 0, seed: 1, flipped: false });
    run.gen.obstacles.sort((a, c) => a.d - c.d); })()`);
  await b.evaluate("__game.debug.frames(6, 60)");
  const m = await b.evaluate(metric);
  const file = `${dir}s${s0}.jpg`;
  await b.shot(file, `${tag} s=${m.p.toFixed(0)}  lanes ${m.laneM.toFixed(1)} m = ${m.lanePx.toFixed(0)} px  fov ${m.fov.toFixed(0)}  lane in view ${m.aheadM} m (${(m.aheadM / m.speed).toFixed(1)} s)`);
  files.push(file);
  rows.push(`${s0}\t${m.p.toFixed(0)}\t${m.laneM.toFixed(2)}\t${m.lanePx.toFixed(0)}\t${m.lanePx15.toFixed(0)}\t${m.fov.toFixed(1)}\t${m.aheadM}\t${(m.aheadM / m.speed).toFixed(2)}\t${m.speed.toFixed(1)}\t${m.narrow.toFixed(2)}`);
  process.stdout.write(rows[rows.length - 1] + "\n");
}
b.close();
writeFileSync(`${dir}narrow.tsv`, `# ${tag}: 960x540 frames. lanePx = narrowest lane on screen at the runner (px); lanePx15 = 15 m ahead; aheadM = metres of the runner's lane in frame ahead (frustum only, buildings not counted)\ns\tp\tlane_m\tlanePx\tlanePx15\tfov\taheadM\taheadS\tspeed\tnarrowness\n${rows.join("\n")}\n`);
tile(files, `${dir}strip.jpg`, 3, 480);

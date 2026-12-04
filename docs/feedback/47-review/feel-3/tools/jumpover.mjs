// Jump over a line of ground bellotas (and a power-up): which are taken. node jumpover.mjs <base> <tag>
import { mkdirSync } from "node:fs";
import { browser, tile } from "./cdp.mjs";

const [, , base, tag] = process.argv;
const dir = new URL(`./out/${tag}-jumpover/`, import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const b = await browser();
await b.open(`${base}/?nopause=1&autostart=1&seed=7&invincible=1&s=1330`);
await b.evaluate("__game.debug.setSpeed(18)");
await b.evaluate("__game.debug.frames(90, 60)");
// Clear what is near, then 7 ground bellotas 16-30 m ahead in the runner's lane and an imán after them.
await b.evaluate(`(() => { const run = __game.api.run; const s = run.player; const p = s.p;
  for (const o of run.gen.obstacles) if (o.d > p - 5 && o.d < p + 60) run.ignore.add(o.id);
  run.gen.pickups = run.gen.pickups.filter((k) => k.d < p || k.d > p + 60);
  for (let i = 0; i < 7; i++) run.gen.pickups.push({ id: 980000 + i, kind: "bellota", lane: s.lane, x: s.x, d: p + 18 + i * 1.8, y: 0.9 });
  run.gen.pickups.push({ id: 980100, kind: "iman", lane: s.lane, x: s.x, d: p + 31, y: 1 });
  run.gen.pickups.sort((a, c) => a.d - c.d); window.__jp = p; })()`);
const files = [];
let jumped = false;
for (let f = 0; f < 110; f++) {
  const st = await b.evaluate("(() => { const r = __game.api.run; const s = r.player; return { d: s.p - window.__jp, y: s.y, taken: [...r.taken].filter((id) => id >= 980000 && id < 990000).length, iman: r.powerups.some((x) => x.kind === 'iman') }; })()");
  if (!jumped && st.d >= 14.8) { await b.evaluate("__game.debug.press('jump')"); jumped = true; }
  if (f % 6 === 0) {
    const file = `${dir}f${String(f).padStart(3, "0")}.jpg`;
    await b.shot(file, `${tag} feet ${st.y.toFixed(2)} m  taken ${st.taken}/8  imán ${st.iman ? "yes" : "no"}`);
    files.push(file);
  }
  await b.evaluate("__game.debug.frames(1, 60)");
}
const end = await b.evaluate("(() => { const r = __game.api.run; return [...r.taken].filter((id) => id >= 980000 && id < 990000).length + ' of 8 taken (7 bellotas + imán), imán active: ' + r.powerups.some((x) => x.kind === 'iman'); })()");
process.stdout.write(`${tag}: ${end}\n`);
b.close();
tile(files.slice(0, 16), `${dir}strip.jpg`, 4, 400);

// The start-of-run chase: every 0.5 s from "¡Ya!" to 9 s. node start.mjs <base> <tag>
import { mkdirSync, writeFileSync } from "node:fs";
import { browser, tile } from "./cdp.mjs";

const [, , base, tag] = process.argv;
const dir = new URL(`./out/${tag}-start/`, import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const b = await browser();
// A fresh run from the bar (no s=): the intro and countdown, invincible so it keeps running.
await b.evaluate("1");
await b.open(`${base}/?nopause=1&autostart=1&seed=7&invincible=1`);
// Wait for the countdown to end.
for (let i = 0; i < 400; i++) {
  const c = await b.evaluate("__game.api.run.countdown");
  if (c <= 0) break;
  await b.evaluate("__game.debug.frames(1, 60)");
}
const files = [];
const rows = [];
for (let f = 0; f <= 9 * 60; f++) {
  const st = await b.evaluate("(() => { const r = __game.api.run; return { gap: r.chaser.distance, hud: r.chaser.hudValue, p: r.player.p }; })()");
  if (f % 6 === 0) rows.push(`${(f / 60).toFixed(2)}\t${st.gap.toFixed(2)}\t${st.hud.toFixed(2)}\t${st.p.toFixed(1)}`);
  if (f % 30 === 0) {
    const file = `${dir}f${String(f).padStart(3, "0")}.jpg`;
    await b.shot(file, `${tag} +${(f / 60).toFixed(1)} s  waiter ${st.gap.toFixed(1)} m back  HUD ${st.hud.toFixed(2)}`);
    files.push(file);
  }
  await b.evaluate("__game.debug.frames(1, 60)");
}
b.close();
writeFileSync(`${dir}gap.tsv`, `# ${tag}: seconds after the countdown, waiter gap (m), HUD meter, runner distance\n${rows.join("\n")}\n`);
tile(files, `${dir}strip.jpg`, 4, 400);

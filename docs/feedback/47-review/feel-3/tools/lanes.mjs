// Quick right-left-right: lateral position per 60 Hz frame + a frame strip. node lanes.mjs <base> <tag>
import { mkdirSync, writeFileSync } from "node:fs";
import { browser, tile } from "./cdp.mjs";

const [, , base, tag, s = "1250"] = process.argv;
const dir = new URL(`./out/${tag}-lanes/`, import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const b = await browser();
await b.open(`${base}/?nopause=1&autostart=1&seed=7&invincible=1&s=${s}`);
await b.evaluate("__game.debug.frames(90, 60)");
const lane0 = await b.evaluate("__game.debug.stats().player.lane");
// Move to the middle lane first if needed, settle.
const rows = [];
const files = [];
const presses = { 0: "right", 5: "left", 10: "right" };
const x0 = await b.evaluate("__game.debug.stats().player.x");
for (let f = 0; f < 42; f++) {
  if (presses[f]) await b.evaluate(`__game.debug.press(${JSON.stringify(presses[f])})`);
  await b.evaluate("__game.debug.frames(1, 60)");
  const st = await b.evaluate("(() => { const p = __game.debug.stats().player; return { x: p.x, lane: p.lane, laneT: p.laneT }; })()");
  const t = ((f + 1) / 60).toFixed(3);
  rows.push(`${t}\t${(st.x - x0).toFixed(3)}\t${st.lane}\t${st.laneT}${presses[f] ? "\t<- " + presses[f] : ""}`);
  if (f % 3 === 2 && files.length < 12) {
    const file = `${dir}f${String(f).padStart(2, "0")}.jpg`;
    await b.shot(file, `${tag} t=${t}s  dx=${(st.x - x0).toFixed(2)} m  lane ${st.lane}`);
    files.push(file);
  }
}
b.close();
writeFileSync(`${dir}lateral.tsv`, `# ${tag}: presses R@0 L@5 R@10 frames (60 Hz), start lane ${lane0}, s=${s}\n# t(s)\tdx(m)\tlane\tlaneT\n${rows.join("\n")}\n`);
tile(files, `${dir}strip.jpg`, 4, 400);
process.stdout.write(rows.join("\n") + "\n");

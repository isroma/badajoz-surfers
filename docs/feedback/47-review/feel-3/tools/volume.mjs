// Fresh profile: the volume slider on the pause screen. node volume.mjs <base> <tag>
import { mkdirSync } from "node:fs";
import { browser } from "./cdp.mjs";

const [, , base, tag] = process.argv;
const dir = new URL(`./out/`, import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const b = await browser();
await b.open(`${base}/?autostart=1&seed=7&s=1330`);
await b.evaluate("__game.debug.frames(30, 60)");
await b.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))");
await b.evaluate("__game.debug.frames(5, 60)");
await new Promise((r) => setTimeout(r, 600));
const v = await b.evaluate("(() => { const i = document.querySelector('[data-bind=volume]'); return i ? i.value : 'no slider'; })()");
process.stdout.write(`${tag}: slider ${v}\n`);
await b.shot(`${dir}${tag}-volume.jpg`, `${tag}: fresh profile, volume slider ${v}`);
b.close();

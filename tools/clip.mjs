#!/usr/bin/env node
/**
 * Record a stretch of real play as numbered JPEG frames with a local headless Chrome (DevTools
 * protocol, no extra packages), stepping the game at 60 Hz so the clip does not depend on the
 * browser's frame rate. With the dev server running:
 *
 *   node tools/clip.mjs <base-url> <out-dir> "<game query>"
 *   node tools/clip.mjs http://localhost:5183 /tmp/run "seed=3&bot=1"
 *
 * The query is appended to `?nopause=1&autostart=1`. SECONDS is the length (default 30), EVERY the
 * game frames between shots (default 4, i.e. 15 fps), W x H the viewport (default 960 x 540).
 * PRESS="2.0:left,2.4:jump" presses actions at those seconds. The run goes on through the
 * game-over screen. Frames are <out-dir>/f00001.jpg...; a log.tsv lists time, state and distance.
 * Make a video with: ffmpeg -framerate 15 -i f%05d.jpg -pix_fmt yuv420p clip.mp4
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [, , base = "http://localhost:5183", outDir = "clip", query = "seed=1&bot=1"] = process.argv;
const W = Number(process.env.W ?? 960);
const H = Number(process.env.H ?? 540);
const SECONDS = Number(process.env.SECONDS ?? 30);
const EVERY = Number(process.env.EVERY ?? 4);
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const presses = (process.env.PRESS ?? "")
  .split(",")
  .filter(Boolean)
  .map((p) => ({ at: Number(p.slice(0, p.indexOf(":"))), action: p.slice(p.indexOf(":") + 1) }))
  .sort((a, b) => a.at - b.at);

mkdirSync(outDir, { recursive: true });
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "clip-"))}`, `--window-size=${W},${H}`,
  "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars", "--no-first-run", "--mute-audio", "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error("chrome did not start");
}

const ws = new WebSocket(await target());
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(String(ev.data));
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) => new Promise((resolve) => {
  const n = ++id;
  pending.set(n, resolve);
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

try {
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `${base}/?nopause=1&autostart=1&${query}` });
  for (let i = 0; i < 240; i++) {
    await sleep(250);
    if ((await evaluate("window.__game?.debug.stats().state")) === "playing") break;
  }
  await evaluate("window.__game.debug.manual(true)");
  const log = [];
  let next = 0;
  for (let f = 0, shot = 0; f < SECONDS * 60; f += EVERY) {
    const t = f / 60;
    while (next < presses.length && presses[next].at <= t) await evaluate(`window.__game.debug.press(${JSON.stringify(presses[next++].action)})`);
    const info = await evaluate(`(() => { const d = window.__game.debug; d.frames(${EVERY}, 60); const s = d.stats(); return s.state + '\\t' + (s.player ? s.player.distance : ''); })()`);
    const img = await send("Page.captureScreenshot", { format: "jpeg", quality: 82 });
    writeFileSync(join(outDir, `f${String(++shot).padStart(5, "0")}.jpg`), Buffer.from(img.result.data, "base64"));
    log.push(`${t.toFixed(2)}\t${info}`);
  }
  writeFileSync(join(outDir, "log.tsv"), log.join("\n") + "\n");
  process.stdout.write(`${log.length} frames, last: ${log.at(-1)}\n`);
} finally {
  ws.close();
  chrome.kill();
}

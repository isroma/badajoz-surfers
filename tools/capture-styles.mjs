#!/usr/bin/env node
/**
 * Capture gallery views to JPEG with a local headless Chrome over the DevTools protocol (no extra
 * packages). Usage, with the dev server running (npm run dev -- --port 5297):
 *
 *   node tools/capture-styles.mjs <base-url> <out-dir> <name>=<query> [<name>=<query> ...]
 *   node tools/capture-styles.mjs http://localhost:5297 docs/proposals/art-style toon-bridge-day="view=city&style=toon&place=bridge"
 *
 * Each page is captured once it sets `window.__shotReady` (the style views do after a few frames).
 * With no <name>=<query> pairs it captures the whole art-style proposal matrix (see MATRIX below).
 * CHROME=/path/to/chrome overrides the browser; W and H the viewport (default 1400 x 788); WAIT the
 * seconds to wait for a page (default 60); FULL=1 prints the whole gallery label (citystats).
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [, , base = "http://localhost:5297", outDir = "docs/proposals/art-style", ...pairs] = process.argv;
const W = Number(process.env.W ?? 1400);
const H = Number(process.env.H ?? 788);
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const STYLES = (process.env.STYLES ?? "current,plano,toon,maqueta,pintado").split(",");
const PLACES = ["bridge", "sinforiano", "plaza-alta"];
const SHOTS = { day: "", night: "&lap=2", close: "&cam=close" };
const MATRIX = STYLES.flatMap((st) => PLACES.flatMap((pl) => Object.entries(SHOTS).map(([k, q]) => [`${st}-${pl}-${k}`, `view=city&style=${st}&place=${pl}${q}`])));
const jobs = pairs.length ? pairs.map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]) : MATRIX;

mkdirSync(outDir, { recursive: true });
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "capture-styles-"));
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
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
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true })).result?.result?.value;

await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
for (const [name, query] of jobs) {
  await send("Page.navigate", { url: query.startsWith("/") ? `${base}${query}` : `${base}/gallery.html?${query}&shot=1` });
  let ok = false;
  for (let i = 0; i < Number(process.env.WAIT ?? 60) * 4 && !ok; i++) {
    await sleep(250);
    ok = (await evaluate("window.__shotReady === true")) === true;
  }
  const info = (await evaluate("document.getElementById('city-label')?.textContent ?? ''")) ?? "";
  const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
  writeFileSync(join(outDir, `${name}.jpg`), Buffer.from(shot.result.data, "base64"));
  process.stdout.write(`${ok ? "ok  " : "TIMEOUT"} ${name}  ${String(info).split("\n").slice(0, process.env.FULL ? 99 : 2).join(" | ")}\n`);
}
ws.close();
chrome.kill();

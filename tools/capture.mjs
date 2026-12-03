#!/usr/bin/env node
/**
 * Capture gallery views and game frames to JPEG with a local headless Chrome over the DevTools
 * protocol (no extra packages). Usage, with the dev server running (npm run dev -- --port 5297):
 *
 *   node tools/capture.mjs <base-url> <out-dir> [<name>=<query> ...]
 *   node tools/capture.mjs http://localhost:5297 docs/proposals/art-style/toon-applied bridge-day="view=city&place=bridge"
 *
 * A gallery job (`view=…`) is captured once the page sets `window.__shotReady`. A game job
 * (`game:<query>`, e.g. `game:s=1200&lap=2`) opens the game with `nopause=1&invincible=1&autostart=1`
 * plus the query, waits for the run, then steps STEP frames at 60 Hz with `__game.debug` (the
 * capture does not depend on the browser's real frame rate).
 *
 * With no <name>=<query> pairs it captures the lap matrix below (SET=lap|places|game picks one).
 * EXTRA is appended to every gallery query (e.g. EXTRA="&style=current" on the art-style proposal
 * branch, which is how the "before" images were made). CHROME=/path/to/chrome overrides the
 * browser; W and H the viewport (default 1400 x 788); WAIT the seconds to wait for a page (default
 * 60); FULL=1 prints the whole gallery label (citystats).
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [, , base = "http://localhost:5297", outDir = "docs/proposals/art-style/toon-applied", ...pairs] = process.argv;
const W = Number(process.env.W ?? 1400);
const H = Number(process.env.H ?? 788);
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const EXTRA = process.env.EXTRA ?? "";
const STEP = Number(process.env.STEP ?? 90);

/** Places along the lap (metres from the start; the named ones come from track.marks). */
const LAP = [
  ["bridge", "place=bridge"],
  ["first-roundabout", "s=540"],
  ["sinforiano-mid", "s=1250"],
  ["sinforiano", "place=sinforiano"],
  ["valdepasillas-end", "s=2200"],
  ["san-francisco", "s=2900"],
  ["plaza-minayo", "s=3640"],
  ["plaza-espana", "s=3840"],
  ["plaza-alta", "place=plaza-alta"],
  ["alcazaba", "s=4750"],
  ["puerta-palmas", "s=5105"],
  ["puente-palmas", "s=5430"],
  ["margen-derecha", "s=6500"],
  ["elvas-roundabout", "s=7350"],
];
const SETS = {
  lap: LAP.flatMap(([n, q]) => [[`${n}-day`, `view=city&${q}&actors=1`], [`${n}-night`, `view=city&${q}&lap=2&actors=1`]]),
  places: ["bridge", "sinforiano", "plaza-alta"].flatMap((p) => [
    [`${p}-close`, `view=city&place=${p}&cam=close`],
    [`${p}-close-night`, `view=city&place=${p}&cam=close&lap=2`],
    [`${p}-aerial`, `view=city&place=${p}&cam=aerial`],
  ]),
  game: [
    ["game-bridge", "game:s=300"],
    ["game-ring", "game:s=505"],
    ["game-sinforiano", "game:s=1500"],
    ["game-plaza-alta", "game:s=4180"],
    ["game-fence", "game:s=4850"],
    ["game-sinforiano-night", "game:s=1500&lap=2"],
    ["game-casco-night", "game:s=4000&lap=2"],
  ],
};
const sets = (process.env.SET ?? "lap,places,game").split(",");
const jobs = pairs.length
  ? pairs.map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)])
  : sets.flatMap((k) => SETS[k] ?? []);

mkdirSync(outDir, { recursive: true });
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "capture-"));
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
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });

/**
 * TOUR=<step>: the lap audit. Opens the gallery chase camera once (LAP=<n>, FROM/TO in metres) and
 * captures every runnable lane every <step> m as <out-dir>/s<metres>-l<lane>.jpg, lanes numbered
 * from the left; a lanes.tsv lists them. The pairs are ignored.
 */
if (process.env.TOUR) {
  const step = Number(process.env.TOUR);
  await send("Page.navigate", { url: `${base}/gallery.html?view=city&s=0&lap=${process.env.LAP ?? 1}&shot=1${EXTRA}` });
  for (let i = 0; i < Number(process.env.WAIT ?? 60) * 4; i++) {
    await sleep(250);
    if ((await evaluate("window.__shotReady === true && typeof window.__cityGo === 'function'")) === true) break;
  }
  const lapLength = Number(process.env.TO ?? 7950);
  const rows = [];
  for (let s = Number(process.env.FROM ?? 0); s < lapLength; s += step) {
    const lanes = await evaluate(`window.__cityLanes(${s})`);
    if (!Array.isArray(lanes)) break;
    for (const [li, lat] of lanes.entries()) {
      await evaluate(`window.__cityGo(${s}, ${lat})`);
      for (let i = 0; i < 200 && (await evaluate("window.__shotReady === true")) !== true; i++) await sleep(25);
      await evaluate(`(() => { let d = document.getElementById('tour-tag'); if (!d) { d = document.createElement('div'); d.id = 'tour-tag'; d.style.cssText = 'position:fixed;left:8px;top:8px;font:bold 26px sans-serif;color:#fff;background:#000a;padding:2px 8px;z-index:9'; document.body.append(d); } d.textContent = 's=${s} lane ${li} (${lat.toFixed(1)})'; })()`);
      const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 80 });
      const name = `s${String(s).padStart(4, "0")}-l${li}`;
      writeFileSync(join(outDir, `${name}.jpg`), Buffer.from(shot.result.data, "base64"));
      rows.push(`${s}\t${li}\t${lat.toFixed(2)}\t${name}.jpg`);
    }
    process.stdout.write(`s=${s} lanes ${lanes.length}\n`);
  }
  writeFileSync(join(outDir, "lanes.tsv"), rows.join("\n") + "\n");
  ws.close();
  chrome.kill();
  process.exit(0);
}

for (const [name, query] of jobs) {
  const game = query.startsWith("game:");
  const url = game
    ? `${base}/index.html?nopause=1&invincible=1&autostart=1&seed=7&${query.slice(5)}`
    : query.startsWith("/") ? `${base}${query}` : `${base}/gallery.html?${query}${EXTRA}&shot=1`;
  await send("Page.navigate", { url });
  let ok = false;
  let info = "";
  if (game) {
    for (let i = 0; i < Number(process.env.WAIT ?? 60) * 4 && !ok; i++) {
      await sleep(250);
      ok = (await evaluate("window.__game?.debug.stats().state === 'playing'")) === true;
    }
    info = await evaluate(`(() => { const d = window.__game.debug; d.manual(true); d.frames(${STEP}, 60); const s = d.stats(); return 'calls ' + s.drawCalls + ' tris ' + Math.round(s.triangles / 1000) + 'k programsSinceReady ' + s.programsSinceReady + ' quality ' + s.quality + ' p ' + (s.player ? s.player.distance : '-'); })()`);
    await sleep(300);
  } else {
    for (let i = 0; i < Number(process.env.WAIT ?? 60) * 4 && !ok; i++) {
      await sleep(250);
      ok = (await evaluate("window.__shotReady === true")) === true;
    }
    info = String((await evaluate("document.getElementById('city-label')?.textContent ?? ''")) ?? "").split("\n").slice(0, process.env.FULL ? 999 : 2).join(" | ");
  }
  const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
  writeFileSync(join(outDir, `${name}.jpg`), Buffer.from(shot.result.data, "base64"));
  process.stdout.write(`${ok ? "ok  " : "TIMEOUT"} ${name}  ${info}\n`);
}
ws.close();
chrome.kill();

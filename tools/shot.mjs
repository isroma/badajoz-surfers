#!/usr/bin/env node
/**
 * Screenshot any dev page that sets `window.__shotReady` (headless Chrome over the DevTools
 * protocol, no extra packages):  node tools/shot.mjs <out-dir> <name>=<url> [...]
 * W x H is the viewport (default 1600 x 900).
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [, , outDir = "shots", ...pairs] = process.argv;
const W = Number(process.env.W ?? 1600);
const H = Number(process.env.H ?? 900);
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(outDir, { recursive: true });
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "shot-"))}`, `--window-size=${W},${H}`,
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
try {
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  for (const pair of pairs) {
    const name = pair.slice(0, pair.indexOf("="));
    const url = pair.slice(pair.indexOf("=") + 1);
    await send("Page.navigate", { url });
    let ok = false;
    for (let i = 0; i < 120 && !ok; i++) {
      await sleep(250);
      ok = (await send("Runtime.evaluate", { expression: "window.__shotReady === true", returnByValue: true })).result?.result?.value === true;
    }
    await sleep(300);
    const img = await send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    writeFileSync(join(outDir, `${name}.jpg`), Buffer.from(img.result.data, "base64"));
    process.stdout.write(`${ok ? "ok  " : "slow"} ${name}\n`);
  }
} finally {
  ws.close();
  chrome.kill();
}

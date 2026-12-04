// Minimal headless Chrome driver over CDP (no packages). Frames are stepped with __game.debug.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function browser(W = 960, H = 540) {
  const port = 9800 + Math.floor(Math.random() * 400);
  const profile = mkdtempSync(join(tmpdir(), "feel3-"));
  const chrome = spawn(CHROME, [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
    "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars", "--no-first-run", "--mute-audio", "about:blank",
  ], { stdio: "ignore" });
  let wsUrl;
  for (let i = 0; i < 50 && !wsUrl; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      wsUrl = list.find((t) => t.type === "page")?.webSocketDebuggerUrl;
    } catch { /* not up */ }
    if (!wsUrl) await sleep(200);
  }
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const send = (method, params = {}) => new Promise((resolve) => { const n = ++id; pending.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
    return r.result?.result?.value;
  };
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  return {
    evaluate,
    async open(url) {
      await send("Page.navigate", { url });
      for (let i = 0; i < 240; i++) {
        await sleep(250);
        if ((await evaluate("window.__game?.debug.stats().state === 'playing'").catch(() => false)) === true) break;
      }
      await evaluate("window.__game.debug.manual(true)");
      await evaluate(`(() => { let d = document.getElementById('lbl'); if (!d) { d = document.createElement('div'); d.id = 'lbl'; d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;font:bold 20px/1.2 monospace;color:#fff;background:rgba(0,0,0,.65);padding:4px 8px;white-space:pre'; document.body.appendChild(d); } })()`);
    },
    async shot(file, label) {
      await evaluate(`document.getElementById('lbl').textContent = ${JSON.stringify(label ?? "")}`);
      if (process.env.HIDE_HINT) await evaluate(`for (const e of document.querySelectorAll('body *')) if (e.children.length === 0 && e.textContent.trim() === '¡Corre!') (e.parentElement ?? e).style.visibility = 'hidden'`);
      const r = await send("Page.captureScreenshot", { format: "jpeg", quality: 82 });
      writeFileSync(file, Buffer.from(r.result.data, "base64"));
    },
    close() { ws.close(); chrome.kill(); },
  };
}

/** Tile images into a grid jpeg (ffmpeg xstack), each scaled to width w. */
export function tile(files, out, cols, w = 480) {
  const n = files.length;
  const rows = Math.ceil(n / cols);
  const h = Math.round((w * 9) / 16);
  const inputs = files.flatMap((f) => ["-i", f]);
  const scaled = files.map((_, i) => `[${i}:v]scale=${w}:${h}[v${i}]`).join(";");
  const layout = files.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols) * h}`).join("|");
  const pads = files.map((_, i) => `[v${i}]`).join("");
  const filter = n === 1 ? `${scaled};[v0]null[out]` : `${scaled};${pads}xstack=inputs=${n}:layout=${layout}:fill=black[out]`;
  mkdirSync(join(out, ".."), { recursive: true });
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-filter_complex", filter, "-map", "[out]", "-q:v", "4", out]);
  void rows;
}

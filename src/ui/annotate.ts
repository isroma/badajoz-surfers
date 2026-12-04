/**
 * Playtest notes (dev server only). Press F at any time: the game freezes on the current frame,
 * you can drag a box round what you mean, type a comment and save. Each note goes to the dev
 * server (tools/annotations-plugin.mjs), which writes `playtest/<run>/NN.jpg` (the frame with the
 * box drawn on it) and appends the comment to `playtest/<run>/notes.md`. A run is one page load.
 */

interface DebugApi {
  manual(on: boolean): void;
  frames(count: number, hz?: number): void;
  stats(): Record<string, unknown>;
}

const pad = (n: number): string => String(n).padStart(2, "0");
const stamp = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;

export function installAnnotations(canvas: HTMLCanvasElement): void {
  const run = stamp(new Date());
  let count = 0;
  let open = false;

  const debug = (): DebugApi | null => (window as unknown as { __game?: { debug: DebugApi } }).__game?.debug ?? null;

  const toast = (text: string, bad = false): void => {
    const t = document.createElement("div");
    t.textContent = text;
    t.style.cssText = `position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:1001;padding:8px 14px;border-radius:10px;font:600 14px system-ui,sans-serif;color:#fff;background:${bad ? "#b3261e" : "#1c2230"};box-shadow:0 4px 16px #0006`;
    document.body.append(t);
    setTimeout(() => t.remove(), 2600);
  };

  function start(): void {
    const d = debug();
    if (!d || open) return;
    open = true;
    // freeze, then draw one more frame with no time passing so the canvas can be read back
    d.manual(true);
    d.frames(1, 1e7);
    const frame = canvas.toDataURL("image/jpeg", 0.9);
    const stats = d.stats();
    const player = (stats["player"] ?? null) as Record<string, unknown> | null;
    const meta: Record<string, string | number | boolean | null> = {
      time: new Date().toLocaleTimeString("es-ES"),
      state: String(stats["state"] ?? ""),
      distance: player && typeof player["distance"] === "number" ? Math.round(player["distance"]) : null,
      lane: player && typeof player["lane"] === "number" ? player["lane"] : null,
      score: player && typeof player["score"] === "number" ? player["score"] : null,
      quality: typeof stats["quality"] === "number" ? stats["quality"] : null,
      fps: typeof stats["fps"] === "number" ? stats["fps"] : null,
      url: location.search || "(none)",
    };

    const veil = document.createElement("div");
    veil.style.cssText = "position:fixed;inset:0;z-index:1000;cursor:crosshair;font:500 14px system-ui,sans-serif;color:#fff";
    const img = document.createElement("img");
    img.src = frame;
    img.draggable = false;
    img.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:fill;user-select:none;pointer-events:none";
    const boxEl = document.createElement("div");
    boxEl.style.cssText = "position:absolute;border:3px solid #ff2d55;background:#ff2d5522;border-radius:4px;display:none;pointer-events:none";
    const panel = document.createElement("div");
    panel.style.cssText = "position:absolute;left:50%;bottom:18px;transform:translateX(-50%);width:min(560px,92vw);background:#1c2230f2;border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:8px;cursor:default;box-shadow:0 8px 30px #0008";
    const hint = document.createElement("div");
    hint.textContent = `Nota ${count + 1} · arrastra para marcar una zona (opcional) · Intro guarda · Esc cancela`;
    hint.style.cssText = "opacity:.8;font-size:12px";
    const text = document.createElement("textarea");
    text.rows = 3;
    text.placeholder = "¿Qué has visto?";
    text.style.cssText = "width:100%;box-sizing:border-box;border-radius:8px;border:1px solid #fff3;background:#0c101a;color:#fff;padding:8px;font:inherit;resize:vertical";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px;justify-content:flex-end";
    const mk = (label: string, primary: boolean): HTMLButtonElement => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText = `border:0;border-radius:8px;padding:8px 14px;font:600 14px system-ui,sans-serif;cursor:pointer;${primary ? "background:#ffc53d;color:#1c2230" : "background:#ffffff22;color:#fff"}`;
      return b;
    };
    const cancel = mk("Cancelar", false);
    const save = mk("Guardar", true);
    row.append(cancel, save);
    panel.append(hint, text, row);
    veil.append(img, boxEl, panel);
    document.body.append(veil);
    setTimeout(() => text.focus(), 0);

    // drag a box (fractions of the frame, so it lands right on the saved image)
    let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
    let dragging = false;
    const frac = (e: PointerEvent): [number, number] => [e.clientX / window.innerWidth, e.clientY / window.innerHeight];
    const show = (): void => {
      if (!box) return;
      const x = Math.min(box.x0, box.x1);
      const y = Math.min(box.y0, box.y1);
      boxEl.style.display = "block";
      boxEl.style.left = `${x * 100}%`;
      boxEl.style.top = `${y * 100}%`;
      boxEl.style.width = `${Math.abs(box.x1 - box.x0) * 100}%`;
      boxEl.style.height = `${Math.abs(box.y1 - box.y0) * 100}%`;
    };
    veil.addEventListener("pointerdown", (e) => {
      if (e.target instanceof Node && panel.contains(e.target)) return;
      const [x, y] = frac(e);
      box = { x0: x, y0: y, x1: x, y1: y };
      dragging = true;
      show();
    });
    veil.addEventListener("pointermove", (e) => {
      if (!dragging || !box) return;
      [box.x1, box.y1] = frac(e);
      show();
    });
    veil.addEventListener("pointerup", () => {
      dragging = false;
      if (box && Math.abs(box.x1 - box.x0) < 0.01 && Math.abs(box.y1 - box.y0) < 0.01) {
        box = null;
        boxEl.style.display = "none";
      }
      text.focus();
    });

    const close = (): void => {
      veil.remove();
      window.removeEventListener("keydown", keys, true);
      open = false;
      d.manual(false);
    };
    const commit = async (): Promise<void> => {
      // the frame with the box drawn on it
      const out = document.createElement("canvas");
      const pic = new Image();
      pic.src = frame;
      await pic.decode();
      out.width = pic.naturalWidth;
      out.height = pic.naturalHeight;
      const ctx = out.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(pic, 0, 0);
      if (box) {
        const x = Math.min(box.x0, box.x1) * out.width;
        const y = Math.min(box.y0, box.y1) * out.height;
        const w = Math.abs(box.x1 - box.x0) * out.width;
        const h = Math.abs(box.y1 - box.y0) * out.height;
        ctx.lineWidth = Math.max(3, out.width / 320);
        ctx.strokeStyle = "#ff2d55";
        ctx.fillStyle = "#ff2d5522";
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
      }
      const n = count + 1;
      try {
        const res = await fetch("/__annotate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ run, n, comment: text.value, image: out.toDataURL("image/jpeg", 0.88), meta: { ...meta, box: box ? "yes" : "no" } }),
        });
        const body = (await res.json()) as { ok: boolean; path?: string; error?: string };
        if (!body.ok) throw new Error(body.error ?? "no se pudo guardar");
        count = n;
        close();
        toast(`Nota ${n} guardada en ${body.path ?? "playtest/"}`);
      } catch (error) {
        toast(`No se pudo guardar la nota: ${String(error)}`, true);
      }
    };
    // keys typed in the note must not reach the game
    function keys(e: KeyboardEvent): void {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        void commit();
      }
    }
    window.addEventListener("keydown", keys, true);
    cancel.addEventListener("click", close);
    save.addEventListener("click", () => void commit());
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (open || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        e.stopPropagation();
        start();
      }
    },
    true,
  );
  toast("Modo de pruebas: pulsa F para anotar lo que ves");
}

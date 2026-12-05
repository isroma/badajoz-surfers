import { createGame } from "./game";
import { createShell } from "./ui";
import { createTrack, loadCity } from "./city";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const root = document.getElementById("ui") as HTMLElement;

/** A full-screen Spanish message instead of a blank page. */
function showError(text: string, error: unknown): void {
  console.error("Badajoz Surfers:", text, error);
  document.getElementById("boot")?.remove();
  canvas.style.display = "none";
  const box = document.createElement("div");
  box.setAttribute("role", "alert");
  box.style.cssText =
    "position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0.8em;" +
    "padding:1.5em;text-align:center;background:#141f3f;color:#fff4dc;z-index:100;" +
    'font:600 clamp(15px,2.4vmin,26px) "Avenir Next","Segoe UI",system-ui,sans-serif;';
  const title = document.createElement("strong");
  title.textContent = "Badajoz Surfers";
  title.style.cssText = "color:#ffc53d;font-size:1.5em;";
  const message = document.createElement("span");
  message.textContent = text;
  message.style.maxWidth = "32em";
  box.append(title, message);
  root.replaceChildren(box);
}

const NO_WEBGL = "Tu navegador no puede mostrar gráficos 3D (WebGL). Prueba con otro navegador o actualiza los controladores.";
const NO_CITY = "No se ha podido cargar el mapa de Badajoz. Comprueba tu conexión y recarga la página.";

const shell = createShell(root);

// The real lap comes first: the loading screen (index.html #boot) stays until it is ready.
/** How far the loading has got, 0..100: the bar, the acorn on it and the number. */
function progress(percent: number): void {
  const boot = document.getElementById("boot");
  if (!boot) return;
  boot.style.setProperty("--p", String(Math.min(1, Math.max(0, percent / 100))));
  const label = document.getElementById("boot-pct");
  if (label) label.textContent = `${Math.round(percent)} %`;
}
/** Let the browser paint the loading screen before a long step holds the page. */
const paint = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));

async function boot(): Promise<void> {
  const t0 = performance.now();
  let world: { city: Awaited<ReturnType<typeof loadCity>>; track: ReturnType<typeof createTrack> };
  try {
    progress(8);
    const city = await loadCity();
    progress(38);
    await paint();
    world = { city, track: createTrack(city) };
    // The shell reuses the engine's track (no second build).
    shell.setCity?.(city, world.track);
  } catch (error) {
    showError(NO_CITY, error);
    return;
  }
  const cityMs = performance.now() - t0;
  try {
    progress(52);
    await paint();
    const game = createGame(canvas, shell.gameOptions, world);
    // Keep the loading screen until the menu scene is built and every shader compiled.
    progress(86);
    await paint();
    await (game as typeof game & { ready?: Promise<void> }).ready;
    progress(100);
    (window as Window & { __simpaLoad?: Record<string, number> }).__simpaLoad = { cityMs: Math.round(cityMs), menuMs: Math.round(performance.now() - t0) };
    shell.attach(game);
    // Dev server only: F freezes the frame for a playtest note (src/ui/annotate.ts).
    if (import.meta.env.DEV) void import("./ui/annotate").then((m) => m.installAnnotations(canvas));
  } catch (error) {
    showError(NO_WEBGL, error);
  }
}

void boot();

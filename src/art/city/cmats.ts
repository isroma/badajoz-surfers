/**
 * City materials in the faceted style of docs/design.md: a handful of shared Lambert materials
 * (faceted light from ../toon/shading.ts, per-face normals) coloured through vertex colours, the
 * ground ones with paving patterns (./paving.ts). No PBR, no environment maps. The only textures are the window sheet and the text atlas (signs, plaques).
 */
import * as THREE from "three";
import { ART, PAL } from "../palette";
import { setTerraceNight } from "../pedestrians";
import { LOD_VERTEX, LOD_VERTEX_PARS, SWAY_VERTEX, SWAY_VERTEX_PARS, U, tagMat } from "./shared";
import type { GroundName } from "./textures";
import { withPaving, withWallPattern } from "./paving";

const cache = new Map<string, THREE.Material>();
function cached<T extends THREE.Material>(key: string, make: () => T): T {
  let m = cache.get(key);
  if (!m) {
    m = make();
    cache.set(key, m);
  }
  return m as T;
}

/** Every material the city uses (for prewarm / compile). */
export function allCityMaterials(): THREE.Material[] {
  return [...cache.values()];
}

/** The one flat material: Lambert, vertex colours, faceted (per-face normals); casts the sun's shadow. */
export function flatMaterial(): THREE.MeshLambertMaterial {
  return cached("flat", () => tagMat(withPaving(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })), true));
}

/** Flat, drawn over the ground with a polygon offset (road paint, decals). */
export function paintMaterial(): THREE.MeshLambertMaterial {
  return cached("paint", () => tagMat(withPaving(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })), false));
}

/** Flat vertex-coloured material drawn over the ground with a polygon offset (level 1..3). */
export function decalMaterial(level: number): THREE.MeshLambertMaterial {
  return cached(`decal-${level}`, () => tagMat(withPaving(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, polygonOffset: true, polygonOffsetFactor: -level, polygonOffsetUnits: -level * 2 })), false));
}

/** Surface colours of the road-side strips (the old textured surfaces map onto the palette). */
export const SURFACE_COLOUR: Record<GroundName, number> = {
  asphalt: PAL.road,
  sett: PAL.runnable,
  paving: PAL.runnable,
  hydraulic: PAL.pavement,
  slabs: PAL.runnable,
  grass: PAL.grass,
  albero: PAL.runnable,
  granite: PAL.kerb,
  roofFlat: PAL.flatRoof,
  roofTile: PAL.terracotta,
  earth: PAL.land,
};

/**
 * Compatibility shim: a "ground material" is the flat material tinted by the surface colour
 * (material colour × vertex colour). Prefer flatMaterial() with colours in the vertices.
 */
export function groundMaterial(name: GroundName, decal = 0): THREE.MeshLambertMaterial {
  return cached(`ground-${name}-${decal}`, () => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, color: SURFACE_COLOUR[name] });
    if (decal !== 0) {
      m.polygonOffset = true;
      m.polygonOffsetFactor = -decal;
      m.polygonOffsetUnits = -decal * 2;
    }
    m.userData["surface"] = name;
    return tagMat(m, false);
  });
}
export const solidGroundMaterial = (name: GroundName): THREE.MeshLambertMaterial => groundMaterial(name);

/** Unlit vertex colour (lamp heads, lit signs). Brightened at night through the material colour. */
export function glowMaterial(): THREE.MeshBasicMaterial {
  return cached("glow", () => tagMat(new THREE.MeshBasicMaterial({ vertexColors: true }), false, false));
}

/** Soft warm light pools under lamps at night (additive). */
export function lightPoolMaterial(): THREE.MeshBasicMaterial {
  return cached("pool", () => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext("2d");
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    const t = new THREE.CanvasTexture(c);
    const m = new THREE.MeshBasicMaterial({ map: t, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
    m.visible = false;
    return tagMat(m, false, false);
  });
}

// ---------------------------------------------------------------------------------------------
// Windows: one shared texture, 4 x 4 cells (u = bays / 4, v = floors / 4; one bay x one floor
// each). It multiplies the wall colour, so white is the wall itself. Drawn crisply: a dark
// reveal (the ink line of the opening), dark glass with one light reflection, a white sill, and
// the persianas (roller blinds) every Badajoz block has, down to different heights; some cells
// are a balcony door with a forged rail, a few have green shutters. The emissive map lights about
// 40 % of the windows at night, below their blinds, in three warm tones.
// ---------------------------------------------------------------------------------------------

/** Which cells are lit at night (row-major, top row first) and in which tone (1..3). */
const LIT = [1, 0, 0, 2, 0, 1, 3, 0, 0, 0, 1, 0, 2, 0, 0, 1];
const LIT_TONES = ["#000", "#ffd27f", "#ffe7b5", "#ffb45e"];
/** Blind drop per cell (fraction of the opening), 0 = up. */
const BLIND = [0.55, 0, 0.3, 0.18, 0, 0.7, 0.25, 0, 0.4, 0.12, 0, 0.62, 0, 0.35, 0.5, 0];
/** Cell kinds: 0 window, 1 balcony door with a rail, 2 window with green shutters. */
const KIND = [0, 1, 0, 0, 2, 0, 0, 1, 0, 0, 1, 0, 1, 0, 2, 0];

const SHEET = 512;

/** The glass opening of cell i in sheet pixels (canvas y down). */
function cellOpening(i: number): { x0: number; y0: number; ww: number; hh: number } {
  const W = SHEET / 4;
  const kind = KIND[i] ?? 0;
  const cx = i % 4;
  const cy = Math.floor(i / 4);
  return {
    x0: cx * W + Math.round(W * (kind === 1 ? 0.31 : 0.3)),
    y0: cy * W + Math.round(W * (kind === 1 ? 0.14 : 0.2)),
    ww: Math.round(W * (kind === 1 ? 0.38 : 0.4)),
    hh: Math.round(W * (kind === 1 ? 0.86 : 0.56)),
  };
}

/**
 * The window drawn in one bay and floor of the sheet, for geometry that must sit on it (sills,
 * balconies): its kind (0 window, 1 balcony door, 2 window with shutters) and its opening as
 * fractions of the bay (x0..x1, left to right) and of the floor (y0..y1, up from the floor).
 * Bay k of a wall step and floor f (0 = the lowest drawn with the sheet) show cell (k mod 4,
 * 3 - f mod 4): the sheet repeats every 4 bays and 4 floors and its v runs up.
 */
export function windowCell(bay: number, floor: number): { kind: number; x0: number; x1: number; y0: number; y1: number } {
  const i = (3 - (((floor % 4) + 4) % 4)) * 4 + (((bay % 4) + 4) % 4);
  const W = SHEET / 4;
  const { x0, y0, ww, hh } = cellOpening(i);
  const cx = (i % 4) * W;
  const cy = Math.floor(i / 4) * W;
  return { kind: KIND[i] ?? 0, x0: (x0 - cx) / W, x1: (x0 + ww - cx) / W, y0: 1 - (y0 + hh - cy) / W, y1: 1 - (y0 - cy) / W };
}

/** A cell with no blind, lit at night in the warm tone: shop windows map their glass to it. */
const SHOP_CELL = 15;

/**
 * UV rect [u0, v0, u1, v1] of a lit, blind-free window's glass in the window sheet: shop fronts
 * draw their glass with windowsMaterial() and these UVs, so shops show dark glass with its
 * reflection by day and glow warm at night like the windows above them.
 */
export function shopGlassUv(): [number, number, number, number] {
  const { x0, y0, ww, hh } = cellOpening(SHOP_CELL);
  return [(x0 + 2) / SHEET, 1 - (y0 + hh - 2) / SHEET, (x0 + ww - 2) / SHEET, 1 - (y0 + 2) / SHEET];
}

function windowCanvas(lit: boolean): HTMLCanvasElement {
  const S = SHEET;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  ctx.fillStyle = lit ? "#000" : "#fff";
  ctx.fillRect(0, 0, S, S);
  const hex = (n: number): string => "#" + n.toString(16).padStart(6, "0");
  for (let cy = 0; cy < 4; cy++) {
    for (let cx = 0; cx < 4; cx++) {
      const i = cy * 4 + cx;
      const kind = KIND[i] ?? 0;
      const { x0, y0, ww, hh } = cellOpening(i);
      const blind = Math.round(hh * (BLIND[i] ?? 0));
      if (lit) {
        const tone = LIT[i] ?? 0;
        if (tone > 0 && blind < hh * 0.6) {
          ctx.fillStyle = LIT_TONES[tone] ?? "#fff";
          ctx.fillRect(x0, y0 + blind, ww, hh - blind);
        }
        continue;
      }
      if (ART !== "actual") {
        // the postcard draft: a bold window, a thick dark frame round plain bright glass, a deep sill
        ctx.fillStyle = "#44547a";
        ctx.fillRect(x0 - 7, y0 - 7, ww + 14, hh + 14);
        ctx.fillStyle = hex(PAL.window);
        ctx.fillRect(x0, y0, ww, hh);
        ctx.fillStyle = "#86b8e2";
        ctx.fillRect(x0, y0, ww, hh * 0.42);
        ctx.fillStyle = "#44547a";
        ctx.fillRect(x0 + ww / 2 - 2, y0, 4, hh);
        if (kind === 2) {
          ctx.fillStyle = hex(PAL.shutter);
          ctx.fillRect(x0 - 9 - ww * 0.4, y0 - 6, ww * 0.4, hh + 12);
          ctx.fillRect(x0 + ww + 9, y0 - 6, ww * 0.4, hh + 12);
        }
        ctx.fillStyle = "#f3ead6";
        ctx.fillRect(x0 - 14, y0 + hh + 9, ww + 28, 9);
        continue;
      }
      // reveal: the opening's dark ink frame
      ctx.fillStyle = "#3b3640";
      ctx.fillRect(x0 - 4, y0 - 4, ww + 8, hh + 8);
      // glass and one reflection
      ctx.fillStyle = hex(PAL.window);
      ctx.fillRect(x0, y0, ww, hh);
      ctx.fillStyle = "#86a6c2";
      ctx.beginPath();
      ctx.moveTo(x0 + ww * 0.12, y0 + hh);
      ctx.lineTo(x0 + ww * 0.34, y0 + hh);
      ctx.lineTo(x0 + ww * 0.86, y0 + hh * 0.18);
      ctx.lineTo(x0 + ww * 0.64, y0 + hh * 0.18);
      ctx.closePath();
      ctx.fill();
      // the frame's middle mullion
      ctx.fillStyle = "#e9e4da";
      ctx.fillRect(x0 + ww / 2 - 2, y0, 4, hh);
      // persiana: slats, and its box line at the bottom edge
      if (blind > 0) {
        ctx.fillStyle = hex(PAL.blind);
        ctx.fillRect(x0, y0, ww, blind);
        ctx.fillStyle = "#b5a283";
        for (let k = y0 + 5; k < y0 + blind - 2; k += 6) ctx.fillRect(x0, k, ww, 2);
        ctx.fillStyle = "#8c7b60";
        ctx.fillRect(x0, y0 + blind - 3, ww, 3);
      }
      if (kind === 2) {
        // green shutters either side
        ctx.fillStyle = hex(PAL.shutter);
        ctx.fillRect(x0 - 4 - ww * 0.42, y0 - 2, ww * 0.42, hh + 4);
        ctx.fillRect(x0 + ww + 4, y0 - 2, ww * 0.42, hh + 4);
        ctx.fillStyle = "#2c5a39";
        for (let k = y0 + 3; k < y0 + hh; k += 6) {
          ctx.fillRect(x0 - 4 - ww * 0.42, k, ww * 0.42, 2);
          ctx.fillRect(x0 + ww + 4, k, ww * 0.42, 2);
        }
      }
      if (kind === 1) {
        // a forged balcony rail across the lower part of the door, on a thin slab
        const ry = y0 + hh * 0.58;
        ctx.fillStyle = "#2b2a30";
        ctx.fillRect(x0 - 10, ry, ww + 20, 3);
        for (let k = x0 - 9; k < x0 + ww + 10; k += 7) ctx.fillRect(k, ry, 2, y0 + hh - ry);
        ctx.fillStyle = "#cfc8bc";
        ctx.fillRect(x0 - 12, y0 + hh, ww + 24, 5);
      } else {
        // white sill and its ink line
        ctx.fillStyle = "#fbfaf6";
        ctx.fillRect(x0 - 8, y0 + hh + 4, ww + 16, 5);
        ctx.fillStyle = "#4a4550";
        ctx.fillRect(x0 - 8, y0 + hh + 9, ww + 16, 2);
      }
    }
  }
  return c;
}

export function windowsMaterial(): THREE.MeshLambertMaterial {
  return cached("windows", () => {
    const map = new THREE.CanvasTexture(windowCanvas(false));
    const em = new THREE.CanvasTexture(windowCanvas(true));
    for (const t of [map, em]) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      // mipmapped and anisotropic: facades seen at a grazing angle stay calm, no shimmer
      t.anisotropy = 8;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
    }
    // (Plaza Alta's painted walls show through the sheet's wall part: withWallPattern)
    const m = withWallPattern(new THREE.MeshLambertMaterial({ map, vertexColors: true, flatShading: true, emissiveMap: em, emissive: 0x000000 }), "windows");
    // the upper floors of every block are drawn with the window sheet: they cast the block's shadow
    return tagMat(m, true);
  });
}

let poolsAllowed = true;
/** Quality: light pools off at low settings (ANDed with night). */
export function setPoolsAllowed(on: boolean): void {
  poolsAllowed = on;
}

/** Night: windows glow in their warm tones (the emissive map's colours), lamps brighten, light pools appear. */
export function setNightMaterials(night: boolean): void {
  setTerraceNight(night);
  const w = windowsMaterial();
  w.emissive.setHex(night ? 0xffffff : 0x000000);
  w.emissiveIntensity = night ? 1.0 : 0;
  glowMaterial().color.setScalar(night ? 1.6 : 0.85);
  lightPoolMaterial().visible = night && poolsAllowed;
}

/** Trees: faceted low-poly crowns (per-face normals) with a gentle wind sway; `lod` adds chunk masking. Cast the sun's shadow. */
export function foliageMaterial(lod: boolean): THREE.MeshLambertMaterial {
  return cached(`foliage-${lod}`, () => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    m.onBeforeCompile = (s) => {
      s.uniforms["uTime"] = U.uTime;
      s.uniforms["uChunkMask"] = U.uChunkMask;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", `#include <common>\n${SWAY_VERTEX_PARS}${lod ? LOD_VERTEX_PARS : ""}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${SWAY_VERTEX}`)
        .replace("#include <project_vertex>", `#include <project_vertex>\n${lod ? LOD_VERTEX : ""}`);
    };
    m.customProgramCacheKey = () => `city-faceted-foliage-${lod}`;
    return tagMat(m, true);
  });
}

/** The Guadiana: flat water blue with slow crisp glints (toon highlights, no gradients). */
export function waterMaterial(): THREE.MeshLambertMaterial {
  return cached("water", () => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true });
    m.onBeforeCompile = (s) => {
      s.uniforms["uTime"] = U.uTime;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vWXZ;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec2 vWXZ;")
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          float sh = sin(vWXZ.x * 0.21 + uTime * 0.6) * sin(vWXZ.y * 0.17 - uTime * 0.45) + sin((vWXZ.x + vWXZ.y) * 0.09 + uTime * 0.3);
          float gw = fwidth(sh) + 1e-3;
          totalEmissiveRadiance += vec3(0.16, 0.18, 0.2) * smoothstep(1.32 - gw, 1.32 + gw, sh);`,
        );
    };
    m.customProgramCacheKey = () => "city-flat-water";
    return tagMat(m, false);
  });
}

// ---------------------------------------------------------------------------------------------
// Text atlas: every sign, plaque and name in one 2048 x 2048 texture of 512 x 96 slots, drawn
// once (prewarm draws all the city's names at load). LRU reuse if it ever fills up.
// ---------------------------------------------------------------------------------------------

/** Slots are drawn at 512 x 96 design units, stored at half resolution: 336 slots, the whole lap fits. */
const SLOT_W = 256;
const SLOT_H = 48;
const ATLAS = 2048;
const COLS = ATLAS / SLOT_W;
const ROWS = Math.floor(ATLAS / SLOT_H);
let atlasCanvas: HTMLCanvasElement | null = null;
let atlasTex: THREE.CanvasTexture | null = null;
const slots = new Map<string, { i: number; used: number }>();
let useClock = 0;

function textAtlas(): { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture } {
  if (!atlasCanvas || !atlasTex) {
    atlasCanvas = document.createElement("canvas");
    atlasCanvas.width = ATLAS;
    atlasCanvas.height = ATLAS;
    atlasTex = new THREE.CanvasTexture(atlasCanvas);
    atlasTex.colorSpace = THREE.SRGBColorSpace;
    atlasTex.anisotropy = 4;
  }
  return { canvas: atlasCanvas, tex: atlasTex };
}

/** All text in one unlit material (signs read the same in any light): one draw call per chunk. */
export function signMaterial(_lit = false): THREE.Material {
  return cached("signs", () => {
    const { tex } = textAtlas();
    return tagMat(new THREE.MeshBasicMaterial({ map: tex, vertexColors: true }), false);
  });
}

/**
 * The uv rect of a text slot (drawn on first use with `draw(ctx, w, h)` into a 512 x 96 area).
 * Returns [u0, v0, u1, v1].
 */
export function signSlot(key: string, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): [number, number, number, number] {
  const { canvas, tex } = textAtlas();
  let s = slots.get(key);
  if (!s) {
    let i = slots.size;
    if (i >= COLS * ROWS) {
      // full (should not happen: the atlas holds the whole lap): reuse the least recently used slot
      console.warn("city text atlas full");
      let oldest: [string, { i: number; used: number }] | null = null;
      for (const e of slots) if (!oldest || e[1].used < oldest[1].used) oldest = e;
      if (oldest) {
        slots.delete(oldest[0]);
        i = oldest[1].i;
      }
    }
    s = { i, used: 0 };
    slots.set(key, s);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const x = (i % COLS) * SLOT_W;
      const y = Math.floor(i / COLS) * SLOT_H;
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.rect(0, 0, SLOT_W, SLOT_H);
      ctx.clip();
      ctx.clearRect(0, 0, SLOT_W, SLOT_H);
      ctx.scale(SLOT_W / 512, SLOT_H / 96);
      draw(ctx, 512, 96);
      ctx.restore();
      tex.needsUpdate = true;
    }
  }
  s.used = ++useClock;
  const x = (s.i % COLS) * SLOT_W;
  const y = Math.floor(s.i / COLS) * SLOT_H;
  return [(x + 2) / ATLAS, 1 - (y + SLOT_H - 2) / ATLAS, (x + SLOT_W - 2) / ATLAS, 1 - (y + 2) / ATLAS];
}

/** A flat sign panel: background colour, centred text in a colour (system font, bold). */
export function drawLabel(text: string, bg: string, fg: string, opts: { serif?: boolean; upper?: boolean; border?: string } = {}): (ctx: CanvasRenderingContext2D, w: number, h: number) => void {
  return (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (opts.border) {
      ctx.strokeStyle = opts.border;
      ctx.lineWidth = 6;
      ctx.strokeRect(6, 6, w - 12, h - 12);
    }
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const face = opts.serif ? "Georgia, serif" : "-apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
    const t = opts.upper ? text.toUpperCase() : text;
    const fit = (lines: string[], start: number, min: number): number => {
      let size = start;
      ctx.font = `800 ${size}px ${face}`;
      while (lines.some((l) => ctx.measureText(l).width > w - 36) && size > min) {
        size -= 2;
        ctx.font = `800 ${size}px ${face}`;
      }
      return size;
    };
    // a long name goes on two lines (split at the space nearest its middle) rather than shrinking
    // to an unreadable size or running off the board
    const one = fit([t], 56, 30);
    const cut = t.indexOf(" ") < 0 || ctx.measureText(t).width <= w - 36 ? -1 : [...t].reduce((best, ch, i) => (ch === " " && Math.abs(i - t.length / 2) < Math.abs(best - t.length / 2) ? i : best), -1);
    if (cut < 0) {
      fit([t], one, 18);
      ctx.fillText(t, w / 2, h / 2 + 3);
      return;
    }
    const lines = [t.slice(0, cut), t.slice(cut + 1)];
    const size = fit(lines, 40, 16);
    ctx.fillText(lines[0]!, w / 2, h / 2 + 2 - size * 0.55);
    ctx.fillText(lines[1]!, w / 2, h / 2 + 4 + size * 0.55);
  };
}

// ---------------------------------------------------------------------------------------------
// Compatibility names used across the city modules (all flat now)
// ---------------------------------------------------------------------------------------------
export const propMaterial = (_cast = true): THREE.MeshLambertMaterial => flatMaterial();
export const metalMaterial = (): THREE.MeshLambertMaterial => flatMaterial();
export const glassMaterial = (): THREE.MeshLambertMaterial => flatMaterial();
export const farMaterial = (): THREE.MeshLambertMaterial => flatMaterial();
export const terrainMaterial = (): THREE.MeshLambertMaterial => flatMaterial();
export const roofMaterial = (_k: "flat" | "tile"): THREE.MeshLambertMaterial => flatMaterial();

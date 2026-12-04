/**
 * Draft art looks for comparison (`?look=<id>` on the game or the gallery; the game ships
 * "actual"). Each is a grade of the final pass plus, for some, a different sun: they change how
 * the same models are lit, lined and coloured, not the models themselves.
 */
export interface Look {
  id: string;
  /** Edge lines: strength 0..1, 0 soft-darken .. 1 ink, darken factor, reach in pixels, fade distances (m). */
  lines: number;
  inkMix: number;
  darken: number;
  step: number;
  fade: [number, number];
  ink: number;
  /** Colour: saturation, contrast about mid grey, black lift. */
  sat: number;
  contrast: number;
  lift: number;
  /** Split toning: multiply the shadows and the lights (linear RGB). */
  shadowTint: [number, number, number];
  lightTint: [number, number, number];
  /** Posterise the light into this many bands (0 off). */
  poster: number;
  /** Halftone dots in the shade (0 off .. 1). */
  halftone: number;
  /** Aerial haze: colour low and high on the screen, density per metre, start (m), cap, how much of it the sky takes. */
  hazeLow: [number, number, number];
  hazeHigh: [number, number, number];
  hazeDensity: number;
  hazeStart: number;
  hazeMax: number;
  hazeSky: number;
  /** Vignette 0..1, paper grain 0..1, tilt-shift blur 0..1. */
  vignette: number;
  grain: number;
  tilt: number;
  /** Soft contact shade from depth: strength 0..1, reach (m), the tint it multiplies by where full. */
  ao: number;
  aoRadius: number;
  aoTint: [number, number, number];
  /** Sun: elevation in degrees (null keeps the scene's) and a colour multiplier. */
  sunElevation: number | null;
  sunTint: [number, number, number];
}

const BASE: Look = {
  id: "actual",
  lines: 0.75, inkMix: 0, darken: 0.72, step: 1, fade: [40, 110], ink: 0x14101c,
  sat: 1.02, contrast: 1, lift: 0,
  shadowTint: [1, 1, 1], lightTint: [1, 1, 1],
  poster: 0, halftone: 0,
  hazeLow: [1, 1, 1], hazeHigh: [1, 1, 1], hazeDensity: 0, hazeStart: 0, hazeMax: 0, hazeSky: 0,
  vignette: 0, grain: 0, tilt: 0,
  ao: 0, aoRadius: 1.5, aoTint: [1, 1, 1],
  sunElevation: null, sunTint: [1, 1, 1],
};

export const LOOKS: Record<string, Look> = {
  actual: BASE,
  // A printed comic: bold ink lines, light in flat bands, dots in the shade, strong colour.
  tebeo: {
    ...BASE, id: "tebeo",
    lines: 1, inkMix: 1, step: 2, fade: [120, 320], ink: 0x0c0a12,
    sat: 1.32, contrast: 1.12, poster: 4, halftone: 0.85,
    lightTint: [1.04, 1.0, 0.92], vignette: 0.12, grain: 0.05,
  },
  // An architect's model on a table: pale card and plaster, colour only in accents, soft contact
  // shade in every corner, a shallow depth of field.
  maqueta: {
    ...BASE, id: "maqueta",
    lines: 1, inkMix: 0, darken: 0.5, step: 3, fade: [60, 160],
    sat: 0.5, contrast: 1.06, lift: 0.03,
    shadowTint: [0.9, 0.93, 1.06], lightTint: [1.08, 1.03, 0.94],
    hazeLow: [0.95, 0.92, 0.88], hazeHigh: [0.9, 0.92, 0.95], hazeDensity: 0.003, hazeStart: 70, hazeMax: 0.35, hazeSky: 0.6,
    vignette: 0.3, tilt: 1,
  },
  // Late afternoon: a low orange sun, long violet shadows, warm dust in the distance.
  dorada: {
    ...BASE, id: "dorada",
    lines: 0.6, darken: 0.6,
    sat: 1.18, contrast: 1.1,
    shadowTint: [0.72, 0.7, 1.08], lightTint: [1.16, 0.98, 0.76],
    hazeLow: [1.0, 0.62, 0.34], hazeHigh: [0.98, 0.72, 0.6], hazeDensity: 0.006, hazeStart: 12, hazeMax: 0.8, hazeSky: 0.55,
    vignette: 0.3, grain: 0.03,
    sunElevation: 15, sunTint: [1.25, 0.86, 0.55],
  },
  // Gouache on paper: chalky, low-contrast colour, no lines, the distance melting into pale air.
  pastel: {
    ...BASE, id: "pastel",
    lines: 0, sat: 1.0, contrast: 0.86, lift: 0.07,
    shadowTint: [0.88, 0.86, 1.14], lightTint: [1.06, 1.0, 0.95],
    hazeLow: [1.0, 0.9, 0.86], hazeHigh: [0.8, 0.9, 1.0], hazeDensity: 0.007, hazeStart: 28, hazeMax: 0.75, hazeSky: 0.3,
    grain: 0.1, vignette: 0.08,
  },
  // Flat vector poster: no shading to speak of, three flat tones per colour, punchy and clean.
  plano: {
    ...BASE, id: "plano",
    lines: 0.9, inkMix: 0, darken: 0.55, step: 2, fade: [80, 220],
    sat: 1.42, contrast: 1.05, lift: 0.04, poster: 3,
    shadowTint: [0.86, 0.9, 1.1],
  },
  // A sunny postcard (with the palette and planting of src/art/palette.ts ART): clear air, a high
  // warm sun, cool blue shade, strong colour, fine lines.
  postal: {
    ...BASE, id: "postal",
    lines: 0, darken: 1,
    sat: 1.34, contrast: 1.16, lift: 0.0,
    shadowTint: [0.6, 0.74, 1.12], lightTint: [0.97, 0.93, 0.86],
    hazeLow: [0.8, 0.9, 1.0], hazeHigh: [0.66, 0.82, 1.0], hazeDensity: 0.002, hazeStart: 80, hazeMax: 0.3, hazeSky: 0,
    ao: 0.85, aoRadius: 1.6, aoTint: [0.45, 0.52, 0.74],
    sunElevation: 38, sunTint: [1.02, 0.96, 0.84],
  },
};

/** The look named in the page's `?look=`; "actual" when absent or unknown. */
export function lookFromUrl(): Look {
  try {
    const id = new URLSearchParams(window.location.search).get("look") ?? "actual";
    return LOOKS[id] ?? BASE;
  } catch {
    return BASE;
  }
}

/**
 * The palette of docs/design.md: the single source of colours for the 3D world. Real Badajoz
 * colours as matte surfaces in Mediterranean sun: whitewash and warm plasters (cream, ochre,
 * peach), amarillo albero, Valdepasillas brick, the almagra red and white of Plaza Alta, warm
 * terracotta roofs, the Alcazaba's ochre stone and saturated greens, on a dusty warm land with a
 * dark blue-grey road. Import from here; do not write hex colours elsewhere in the city art.
 */
export const PAL = {
  land: 0xeadab4,
  pavement: 0xe8dcc6,
  street: 0xffffff,
  streetCasing: 0xdad3c8,
  road: 0x484f60,
  /** Carriageway the runner cannot use (beyond a median, side streets): a lighter, greyer road. */
  roadOff: 0x7d8494,
  marking: 0xffffff,
  /**
   * Runnable non-road lanes: the pavement's own colour. A darker "path" strip read as a fake
   * pavement laid over the street (playtest of 4 December 2026); the yellow bands and the lane
   * lines say where the runner can go.
   */
  runnable: 0xe8dcc6,
  kerb: 0xd0c4af,
  /** Walls: matte plasters, whitewash to cream, ochre, sand and peach (varied per building, seeded). */
  buildings: [0xf7f0e2, 0xf3e1bd, 0xeccb8f, 0xf2d3b6, 0xe8c9a1, 0xfaf6ee, 0xeee3c6, 0xe9bfa2] as const,
  whitewash: 0xfaf6ee,
  /** One more plaster for the rendered blocks outside the old town: rose. */
  rose: 0xf0cfc4,
  /** Valdepasillas and San Fernando blocks: orange-red brick. */
  brick: 0xc4693f,
  /** Amarillo albero: the old town's painted bands, door frames and plinths. */
  albero: 0xe2a43c,
  /** Almagra: the red of Plaza Alta's painted houses. */
  almagra: 0xb0402f,
  glass: 0x9fc0d6,
  terracotta: 0xc4613b,
  flatRoof: 0xd8cfbf,
  window: 0x3c5670,
  windowLit: 0xffd27f,
  /** Persianas (roller blinds) and shutters. */
  blind: 0xd8c8a8,
  shutter: 0x3f7a4f,
  trees: [0x5f9d3a, 0x79b143, 0x4f8a33] as const,
  trunk: 0x7b5a3f,
  /** Orange trees: dark glossy leaves and their fruit. */
  orangeLeaf: 0x3f7f35,
  orangeFruit: 0xf2831f,
  /** Flower pots and planters. */
  pot: 0xb9643c,
  grass: 0x9cbd6e,
  water: 0x5f9fcb,
  /** Ochre stone: Alcazaba, Puerta de Palmas, cathedral, Puente de Palmas. */
  stone: 0xdcc08e,
  /** Granite ashlar: the piers, imposts and arch rims of Plaza Alta's arcades and the Arco del Peso. */
  granite: 0xc9c2b2,
  sun: 0xffc53d,
  amber: 0xf59e0b,
  danger: 0xe5484d,
  ink: 0x1f2328,
  nightBg: 0x141826,
  // vehicles and obstacles: few saturated colours
  white: 0xffffff,
  red: 0xe5484d,
  blue: 0x3e7bd6,
  yellow: 0xf2b632,
  darkGrey: 0x3a3f4b,
} as const;

/** Night values (same shapes; the night look comes from the light, these are for flat fills). */
export const NIGHT = {
  land: 0x161a26,
  building: 0x2b3144,
  road: 0x2a3043,
  trees: 0x22302a,
  water: 0x16263d,
} as const;

/**
 * Draft art direction for comparison, behind `?look=postal` (the game ships
 * "actual"): a sunnier, greener, more saturated city in the manner of a postcard. It changes the
 * colours things are built with (here), the lane borders, the planting along the route and the
 * light (src/art/toon/looks.ts); never the camera. Every street is paved in big stone slabs.
 */
export type ArtDraft = "actual" | "postal";
export const ART: ArtDraft = ((): ArtDraft => {
  try {
    if (typeof window === "undefined") return "actual";
    const id = new URLSearchParams(window.location.search).get("look");
    return id === "postal" ? id : "actual";
  } catch {
    return "actual";
  }
})();

const POSTAL = {
  land: 0x88b060,
  grass: 0x7fae55,
  pavement: 0xe6dccb,
  runnable: 0xe6dccb,
  kerb: 0xc9b690,
  road: 0xe2d7c4,
  roadOff: 0xd8ccb8,
  marking: 0xb89f76,
  buildings: [0xf3e6c8, 0xefd9a6, 0xe8c489, 0xeebf9e, 0xe2b88a, 0xf8f0dc, 0xeedcae, 0xe5ae8e],
  whitewash: 0xf8f0dc,
  rose: 0xecb8a8,
  brick: 0xc8704a,
  terracotta: 0xd2643c,
  flatRoof: 0xd8c8a4,
  stone: 0xdcc08a,
  granite: 0xcfc2a2,
  trees: [0x4f9a44, 0x69ad4c, 0x3f8a48],
  orangeLeaf: 0x3f8a44,
  water: 0x4a9fdc,
  shutter: 0x2f8a7a,
  window: 0x4a7fb0,
};
if (ART !== "actual") Object.assign(PAL as Record<string, unknown>, POSTAL);

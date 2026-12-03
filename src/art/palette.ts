/**
 * The Toon palette of docs/design.md: the single source of colours for the 3D world. Real Badajoz
 * colours at full strength (whitewash, amarillo albero, Valdepasillas brick, the almagra red and
 * white of Plaza Alta, terracotta roofs, the Alcazaba's sandstone), on a dusty cream land with a
 * dark blue-grey road. Import from here; do not write hex colours elsewhere in the city art.
 */
export const PAL = {
  land: 0xefe3c8,
  pavement: 0xebe2d1,
  street: 0xffffff,
  streetCasing: 0xdad3c8,
  road: 0x484f60,
  /** Carriageway the runner cannot use (beyond a median, side streets): a lighter, greyer road. */
  roadOff: 0x7d8494,
  marking: 0xffffff,
  /** Runnable non-road lanes: albero sand, clearly a path next to the paler pavement. */
  runnable: 0xe2c497,
  kerb: 0xd0c4af,
  /** Walls: whitewash and warm creams (varied per building). */
  buildings: [0xf6efe1, 0xf2e5cc, 0xead8b8, 0xfbf8f1] as const,
  whitewash: 0xfbf8f1,
  /** Valdepasillas and San Fernando blocks: orange-red brick. */
  brick: 0xc4693f,
  /** Amarillo albero: the old town's painted bands, door frames and plinths. */
  albero: 0xe2a43c,
  /** Almagra: the red of Plaza Alta's painted houses. */
  almagra: 0xa9362f,
  glass: 0x9fc0d6,
  terracotta: 0xb8583a,
  flatRoof: 0xede7dc,
  window: 0x3c5670,
  windowLit: 0xffd27f,
  /** Persianas (roller blinds) and shutters. */
  blind: 0xd8c8a8,
  shutter: 0x3f7a4f,
  trees: [0x6f9e48, 0x86b254, 0x5a8a3e] as const,
  trunk: 0x7b5a3f,
  grass: 0x9dc46a,
  water: 0x5f9fcb,
  stone: 0xd9bf8a,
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

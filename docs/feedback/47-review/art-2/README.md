# Art polish and Plaza Alta (#47, playtest of 4 December 2026, items 3 and 8)

All images are 1400 × 788 headless captures with `tools/capture.mjs` (gallery views and stepped game frames), except the contact sheets (960 × 540 frames, chase camera on the middle lane every 150 m). "before" is `main` at 9d4368f, "after" is `feature/47-art-polish`.

## Plaza Alta

**What was wrong** (compared with photos of the square on Wikimedia Commons, e.g. "Casas Coloradas, Plaza Alta, Badajoz, 2020-07-22, DD 49" and the panorama "DD 51-62 PAN"):

- The Casas Coloradas were flat almagra boxes: the real ones are painted in staggered almagra and white blocks (a grey one now and then) up to the eaves and round the corners.
- The arcade was painted on the wall: arches as flat dark shapes, no columns, no walk behind. The real square has round arches on granite columns along every house, a deep shaded walk with shops.
- No difference between the houses: on the real square the north row and the east end are red and white, the houses by the Torre de los Caballeros white with grey lozenges, the rest whitewashed arcades.
- The square was one flat expanse of generic pavement, empty; the real one is large granite slabs in bands, with lanterns along the arcades and café terraces.
- The Torre de Espantaperros was the old scenery model (smooth shaft, texture faces), the walls behind smooth slabs.

**What was built** (all rules from the data, no hand placement):

- Every face of a Plaza Alta house onto the square (a point 3 m out lies in the square's OSM footprint) is a real arcade: round arches cut through the facade wall with soffits in its thickness, a voussoir ring painted in the house's colours, six-sided granite columns with capitals and bases, a shaded walk 1.8–3.2 m deep (paved floor, ceiling, back wall on a granite plinth, a shop or a door per bay, the shops lit at night).
- Looks from the square's footprint and the Torre de los Caballeros: Casas Coloradas (north row, east end), lozenges next to the tower, whitewash with albero trim on the south row. The red and white and the lozenges are a shader pattern on the walls (no triangles).
- Granite paving in large slabs with darker bands across the square's box, iron lanterns along the arcades every ~12 m (glow and light pool at night), café terraces in front of up to four houses; the middle stays open.
- Espantaperros rebuilt in the city's faceted material: octagonal rubble shaft on a battered foot, pointed windows, corbelled crenellated parapet, brick lantern with arched openings under a tiled pyramid.

| | before | after |
| --- | --- | --- |
| chase | ![](before-plaza-alta-chase.jpg) | ![](after-plaza-alta-chase.jpg) |
| eye level | ![](before-plaza-alta-eye.jpg) | ![](after-plaza-alta-eye.jpg) |
| across the square | ![](before-plaza-alta-square.jpg) | ![](after-plaza-alta-square.jpg) |
| aerial | ![](before-plaza-alta-aerial.jpg) | ![](after-plaza-alta-aerial.jpg) |
| night, chase | ![](before-plaza-alta-night.jpg) | ![](after-plaza-alta-night.jpg) |
| night, eye level | ![](before-plaza-alta-eye-night.jpg) | ![](after-plaza-alta-eye-night.jpg) |
| towards Espantaperros | ![](before-espantaperros.jpg) | ![](after-espantaperros.jpg) |
| in the game, 4,180 m | ![](before-game-plaza-alta.jpg) | ![](after-game-plaza-alta.jpg) |

## The lap

1. **Building depth near the route:** sills and lintels on every window, real balconies (slab, rail, bars) on every balcony door, placed on the window sheet's own openings; albero surrounds, door steps, rejas and an albero plinth in the old town; cornices on the faces towards the route; the tiles' edge along hip-roof eaves; long modern balconies with a plaster parapet instead of a dark band.
2. **Historic stone:** a masonry pattern in the shader: ashlar (Puerta and Puente de Palmas, cathedral, bastions), rubble (Alcazaba walls and towers, bare stone buildings); warmer granite.
3. **Trees and props:** near trees get a crown of three faceted lumps (fewer faces than before), palms an arched leaf and a head; potted orange trees in a row on each side of pedestrian streets every 11 m.
4. **Ground and sky:** roof tiles on every hip roof; steep bare banks as mottled dry grass; Plaza Alta's granite paving. Sky, horizon and river unchanged.
5. **Colour:** rendered blocks only in the bright plasters (plus rose), newer blocks white and cream, a stronger sky lift on walls in shade.

| stretch | before | after |
| --- | --- | --- |
| Calle San Juan, 4,050 m | ![](before-calle-san-juan-4050.jpg) | ![](after-calle-san-juan-4050.jpg) |
| same, facade | ![](before-calle-san-juan-4050-side.jpg) | ![](after-calle-san-juan-4050-side.jpg) |
| same, night | ![](before-calle-san-juan-4050-night.jpg) | ![](after-calle-san-juan-4050-night.jpg) |
| Obispo San Juan de Ribera, 3,750 m | ![](before-obispo-3750.jpg) | ![](after-obispo-3750.jpg) |
| Plaza San José, 4,350 m | ![](before-plaza-san-jose-4350.jpg) | ![](after-plaza-san-jose-4350.jpg) |
| Cathedral, 3,840 m | ![](before-catedral-3840.jpg) | ![](after-catedral-3840.jpg) |
| Paseo San Francisco, 3,450 m | ![](before-paseo-san-francisco-3450.jpg) | ![](after-paseo-san-francisco-3450.jpg) |
| Avenida de Europa, 3,150 m | ![](before-avenida-europa-3150.jpg) | ![](after-avenida-europa-3150.jpg) |
| Joaquín Costa wall, 4,800 m | ![](before-joaquin-costa-wall-4800.jpg) | ![](after-joaquin-costa-wall-4800.jpg) |
| Puerta de Palmas, 5,100 m | ![](before-puerta-palmas-5100.jpg) | ![](after-puerta-palmas-5100.jpg) |
| Puente de Palmas, 5,420 m | ![](before-puente-palmas-5420.jpg) | ![](after-puente-palmas-5420.jpg) |
| Right-bank banks, 5,700 m | ![](before-right-bank-5700.jpg) | ![](after-right-bank-5700.jpg) |
| Margen derecha, 6,150 m | ![](before-margen-derecha-6150.jpg) | ![](after-margen-derecha-6150.jpg) |
| Margen derecha, 6,600 m | ![](before-margen-derecha-6600.jpg) | ![](after-margen-derecha-6600.jpg) |
| Avenida de Elvas, 7,050 m | ![](before-avenida-elvas-7050.jpg) | ![](after-avenida-elvas-7050.jpg) |
| Sinforiano, 1,350 m | ![](before-sinforiano-1350.jpg) | ![](after-sinforiano-1350.jpg) |

In the game (obstacles, pickups, quality levels): ![](after-game-casco-night.jpg) ![](after-game-sinforiano-q0.jpg) ![](after-game-sinforiano-q3.jpg) ![](after-game-puerta-palmas.jpg) ![](after-game-margen-derecha.jpg) (before: the same names with `before-`). `programsSinceReady` is 0 in every frame.

Contact sheets, whole lap: before ![](sheet-before-1.jpg) ![](sheet-before-2.jpg) ![](sheet-before-3.jpg), after ![](sheet-after-1.jpg) ![](sheet-after-2.jpg) ![](sheet-after-3.jpg).

## Cost

`gallery.html?view=citystats`, Apple M5 Pro, 1400 × 788 (quality 3: 1190 × 669):

| | worst calls | worst triangles | avg calls | avg triangles | shadow pass worst / avg |
| --- | --- | --- | --- | --- | --- |
| quality 0, before | 135 | 203k | 102 | 129k | 39k / 13k |
| quality 0, after | 135 (0 %) | 219k (+7.9 %) | 103 | 138k (+7 %) | 56k / 18k |
| quality 3, before | 97 | 168k | 72 | 110k | off |
| quality 3, after | 97 (0 %) | 175k (+4.2 %) | 73 | 112k (+2 %) | off |

No new draw call: the patterns are shader work in the existing flat and window materials, the new geometry goes into the existing merged meshes. The windows' sills, lintels and balconies are left out at quality 3. Worst in-game frame seen (casco at night, quality 0): 255k triangles against 219k before.

## Not done, uncertain

- Which row of the square is which: the sources agree on red-and-white houses and arcades but not on which side; the rule (north row and east end red and white, lozenges by the Torre de los Caballeros, south row white) follows the panorama and should be checked by the owner.
- The houses facing the streets that lead into the square (e.g. Calle Moreno Zancudo) keep ordinary ground floors; only faces onto the square's footprint get the arcade.
- Horizon, distant city silhouette and river glints are unchanged; the empty stretch at 7,350–7,800 m is unchanged.
- Window frames have no jamb depth (front faces only, to stay in budget).
- Real-time feel, shimmer of the wall patterns in motion and weak hardware: stepped headless frames on an M5 Pro only.

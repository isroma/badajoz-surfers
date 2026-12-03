# Art style proposal (issue #46)

> **Decided (3 December): Toon.** The owner chose Toon. It is now the game's only look (`docs/design.md`); the before and after of the whole lap are in [`toon-applied/`](toon-applied/README.md). The other three looks and the gallery's `?style=` switch were removed, so the "How to look" URLs and "Where the prototype lives" below describe the prototype as it was; this page stays as the record of the comparison.

Four directions for the look of the game, each prototyped on the same three places and compared with today's look. Nothing here changes the game; the prototypes live in the gallery only.

- **Plano**: the Sol y Cerveza map stood up in 3D, drawn like a flat isometric illustration.
- **Toon**: cel shading, ink outlines and bolder local colours.
- **Maqueta**: the city as a scale model under a warm late sun, with real shadows and a tilt-shift.
- **Pintado**: gouache painted on the simple shapes, with Badajoz windows and a hand-drawn pen line.

**Recommendation: Pintado** (see [the end](#recommendation)). If the owner prefers how Maqueta looks, Maqueta is the alternative, but it brings shadow maps back and needs a quality setting.

## How to look at them yourself

Run `npm run dev`, then open the gallery:

| What | URL |
| --- | --- |
| A look at a place, by day | `/gallery.html?view=city&style=<look>&place=<place>` |
| The same at night | add `&lap=2` |
| Close view of the runner and a vehicle | add `&cam=close` |
| Whole-lap cost of a look | `/gallery.html?view=citystats&style=<look>` |

`<look>` is `current`, `plano`, `toon`, `maqueta` or `pintado`. `<place>` is `bridge` (Puente Real deck, the pylon ahead), `sinforiano` (Avenida Sinforiano Madroñero, before its last roundabout: the owner's 28 November view) or `plaza-alta` (in the square, with the arcades and the red and white houses). The places come from `track.marks` and `track.roundabouts`. `&style=` also works with `&s=<m>` anywhere on the lap, and the other city-view parameters (`cam`, `h`, `look`) still apply.

`node tools/capture-styles.mjs` (with the dev server on port 5297) recaptures every image below with a local headless Chrome.

## Side by side

All images are 1400 × 788 and use the same camera. The runner and a vehicle (a taxi on the road, a scooter in the pedestrian streets) are placed on the route for the comparison.

### Puente Real, deck and pylon

| | Day | Night | Close |
| --- | --- | --- | --- |
| Today | ![](current-bridge-day.jpg) | ![](current-bridge-night.jpg) | ![](current-bridge-close.jpg) |
| Plano | ![](plano-bridge-day.jpg) | ![](plano-bridge-night.jpg) | ![](plano-bridge-close.jpg) |
| Toon | ![](toon-bridge-day.jpg) | ![](toon-bridge-night.jpg) | ![](toon-bridge-close.jpg) |
| Maqueta | ![](maqueta-bridge-day.jpg) | ![](maqueta-bridge-night.jpg) | ![](maqueta-bridge-close.jpg) |
| Pintado | ![](pintado-bridge-day.jpg) | ![](pintado-bridge-night.jpg) | ![](pintado-bridge-close.jpg) |

### Avenida Sinforiano Madroñero, roundabout

| | Day | Night | Close |
| --- | --- | --- | --- |
| Today | ![](current-sinforiano-day.jpg) | ![](current-sinforiano-night.jpg) | ![](current-sinforiano-close.jpg) |
| Plano | ![](plano-sinforiano-day.jpg) | ![](plano-sinforiano-night.jpg) | ![](plano-sinforiano-close.jpg) |
| Toon | ![](toon-sinforiano-day.jpg) | ![](toon-sinforiano-night.jpg) | ![](toon-sinforiano-close.jpg) |
| Maqueta | ![](maqueta-sinforiano-day.jpg) | ![](maqueta-sinforiano-night.jpg) | ![](maqueta-sinforiano-close.jpg) |
| Pintado | ![](pintado-sinforiano-day.jpg) | ![](pintado-sinforiano-night.jpg) | ![](pintado-sinforiano-close.jpg) |

### Plaza Alta, arcades

| | Day | Night | Close |
| --- | --- | --- | --- |
| Today | ![](current-plaza-alta-day.jpg) | ![](current-plaza-alta-night.jpg) | ![](current-plaza-alta-close.jpg) |
| Plano | ![](plano-plaza-alta-day.jpg) | ![](plano-plaza-alta-night.jpg) | ![](plano-plaza-alta-close.jpg) |
| Toon | ![](toon-plaza-alta-day.jpg) | ![](toon-plaza-alta-night.jpg) | ![](toon-plaza-alta-close.jpg) |
| Maqueta | ![](maqueta-plaza-alta-day.jpg) | ![](maqueta-plaza-alta-night.jpg) | ![](maqueta-plaza-alta-close.jpg) |
| Pintado | ![](pintado-plaza-alta-day.jpg) | ![](pintado-plaza-alta-night.jpg) | ![](pintado-plaza-alta-close.jpg) |

## Frame cost

Measured with `/gallery.html?view=citystats&style=<look>`: the chase camera every 50 m round the whole lap, with every pass of the look counted (shadow map, scene, composite). Frame time is the GPU-synced time of one frame (median of five, each ended by a one-pixel read), on the machine these were made on (Apple M5 Pro through ANGLE/Metal). **That machine is much faster than the "laptop" in the brief**, so read the times as relative cost, not as a promise of 60 fps on a weak laptop.

| Look | Worst draw calls | Worst triangles | Average calls / triangles | Shadow map | Full-screen passes | Frame avg / worst, 1400 × 788 | Frame avg / worst, 2100 × 1182 (pixel ratio 1.5) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Today | 104 | 146k | 70 / 77k | no | 0 | 0.8 / 2.0 ms | 1.0 / 3.4 ms |
| Plano | 105 | 146k | 71 / 77k | no | 1 (outlines, contact shading, paper) | 1.4 / 3.3 ms | not measured |
| Toon | 105 | 146k | 71 / 77k | no | 1 (outlines) | 1.1 / 3.2 ms | 1.5 / 2.3 ms |
| Maqueta | 150 | 238k | 111 / 128k | yes, one 2048 cascade | 1 (contact shading, tilt-shift, grade) | 1.5 / 3.0 ms | 2.3 / 3.0 ms |
| Pintado | 105 | 146k | 71 / 77k | no | 1 (pen line, paper) | 1.3 / 3.0 ms | 2.0 / 2.7 ms |

At the three places, from the gallery view (runner and vehicle included, chunks fully streamed): today 77 / 76 / 83 draw calls and 70k / 79k / 110k triangles on bridge / Sinforiano / Plaza Alta; Plano, Toon and Pintado one call more each (the composite) and the same triangles; Maqueta 99 / 106 / 126 calls and 106k / 123k / 197k triangles (the shadow map draws the casters a second time).

What each costs in practice:

- **Plano, Toon, Pintado** keep today's scene exactly: same draw calls, same triangles, no shadows. They add one full-screen pass (one draw call) whose cost scales with pixels: Toon about 10 texture reads per pixel, Plano about 22, Pintado about 10 plus some noise in the scene shader (Pintado paints every surface with world-space noise, which is arithmetic, not memory). One more shader variant per material; no shader compiles during a run if the game prewarms them as it does today.
- **Maqueta** adds a shadow map: about +45 % draw calls and +60 % triangles at the worst spot, plus the composite with blur. Still far under the 300–570 calls that the owner found laggy, but the shadow pass is the first thing to cost a weak GPU. It needs a quality tier that turns shadows off (back to blob shadows) and the blur off.

## The directions

### Plano (map come to life)

The Sol y Cerveza map stood up in 3D, drawn like a flat isometric illustration: every face takes one of three tones (roof, sunny side, shaded side) with no gradients, a thin warm-grey line round every edge and colour change (the map's casings), soft contact shading at the foot of walls, a faint paper tooth. Cream land, pale blocks with white roofs, the map's greens and blue.

- **Feels like Badajoz** through the map the owner already likes; the real footprints and heights read well as blocks. Little else is specific to Badajoz.
- **Characters and vehicles** get the same lines, so they sit in the drawing; the smooth runner still looks more detailed than the city.
- **Roundabouts and junctions**: the lines draw every kerb and island, which makes the ring geometry legible, but also every flaw in it.
- **Sidewalks**: sand runnable strips against cream land, outlined: clear.
- **Bridge**: the white pylon and fan read cleanly; the deck is lighter than today.
- **Shopfronts**: no change from today (flat band and name sign).
- **Road legibility**: the carriageway is a step lighter than today's blue-grey; white paint and outlines carry the lanes. Fine by day, weaker at night.
- **Cost**: today's scene + one pass. **Effort for the whole lap**: small, 2–3 days (recolour in `palette.ts`, the three-tone light in `cmats.ts`, the composite in the engine, quality tier to drop it).
- **Honest view**: it is closest to today's look. It is tidier but does not answer "flat and unfinished".

### Toon

Cel shading in two tones with a warm shade, a third band where the sun hits square on, ink outlines, and bolder local colours: whitewash, albero, terracotta, Valdepasillas' orange brick, the red and white of Plaza Alta, saturated greens. Crowns are lit as clumps of leaves, not facets. Windows get a dark reveal, bright glass with a reflection and green blinds.

- **Feels like Badajoz** through colour: brick blocks on Sinforiano, whitewash and albero in the old town, Plaza Alta's red and white at full strength.
- **Characters and vehicles** fit best of all four: the runner was already a smooth, toon-like figure, and the outlines tie vehicles and figures into the same drawing.
- **Roundabouts and junctions**: outlines and stronger kerb colours make islands and edges readable; flaws show.
- **Sidewalks**: albero yellow runnable strips, very readable.
- **Bridge**: crisp; the cables read as ink lines.
- **Shopfronts**: no change yet; would get coloured awnings and outlined signs.
- **Road legibility**: best of all four by day and at night (dark lines stay at night).
- **Cost**: today's scene + one light pass. **Effort**: small to medium, 3–4 days.
- **Risk**: it is the most "cartoon" of the four, the word the owner used to reject the first version.

### Maqueta (miniature)

The city as a scale model under a warm late sun: a real shadow map round the runner (trees, lamps, the pylon and cables cast onto the road and pavements), contact shading, a tilt-shift that keeps the near field sharp and softens the far city and the top of the frame, neutral filmic tone mapping and a warm grade. Surfaces read as painted plaster and card: faint mottling on walls, a dirtier foot, paving joints on the runnable strips and pavements, grain on the asphalt. Windows get light frames, dark glass and persianas (roller blinds) at different heights, beige or brown.

- **Feels like Badajoz** through the light (a hot, low Extremadura sun with long shade under the plane trees of Sinforiano) and the persianas, which every block in Badajoz has.
- **Characters and vehicles** cast real shadows, so they finally stand on the ground; the runner looks like a painted figure on the model.
- **Roundabouts and junctions**: shadows and contact shading give kerbs and islands depth; the paving joints show where the runner can go.
- **Sidewalks**: tiled runnable strips (joints) distinct from the asphalt and the plain land.
- **Bridge**: the cable shadows across the deck are the best image of the bridge in this proposal.
- **Shopfronts**: no change yet; shadows would make awnings and arcades read as depth.
- **Road legibility**: good near; the tilt-shift softens the far route, so guide arrows and far obstacles must be kept out of the blur (excluded or the blur kept beyond the guide distance).
- **Cost**: shadow map (+45 % calls, +60 % triangles) and the heaviest composite. **Effort**: medium to large, 1–1.5 weeks: shadows in the engine with a cascade that follows the camera, bias tuning for every landmark and the relief, quality tiers, prewarm of the shadow variants, and a check on a weak laptop before committing to it.
- **Honest view**: the most finished-looking of the four by day. Night is the weakest (dark, needs lamp light work). The lag risk is real on weak GPUs.

### Pintado (painted)

Gouache on the simple shapes. Every surface is painted in the shader from world-space noise: soft pigment patches, brush strokes that fade with distance, a darker warm wash at the foot of walls, painted paving on the runnable strips; crowns as dabs of paint, yellower where the light lands. Warm light and cool shadows in loose bands. On top, a paper grain and a sepia pen line that wobbles like a hand. Windows are painted the Badajoz way: green shutters, rejas (iron grilles) and small balcony rails, crooked by a degree.

- **Feels like Badajoz** most of all four in the old town: whitewash, green shutters, rejas and the red and white of Plaza Alta read as the place, not as a palette.
- **Characters and vehicles**: they get the same painted light and line; the runner's smooth model fits a painted world better than a flat one.
- **Roundabouts and junctions**: the pen line draws the islands lightly; the painted wash hides some of the flat modelling.
- **Sidewalks**: painted tiles on the runnable strips, clearly different from the asphalt and the land.
- **Bridge**: fine but the least improved place; the deck is a big plain surface.
- **Shopfronts**: no change yet; would get painted awnings, shutters and tiled plinths in the same window sheet.
- **Road legibility**: as today; the paint noise is weak on the road and paint and fades out with distance.
- **Cost**: today's scene (no shadows) + one light pass. The painting is shader arithmetic, so no texture memory and no per-building texture work (the issue's worry about "texture work for every building type; memory" does not apply to this approach). **Effort**: medium, about a week: move the painting into `cmats.ts`, one window sheet per typology (old town, residential blocks, offices, shops), tuning per surface and per zone, night lamps.
- **Honest view**: the texture is subtle at chase distance; from the chase camera it reads as "finished" rather than as "painting". It does not hide that walls are flat boxes.

## What a look cannot fix

All four use today's geometry unchanged, so the modelling problems the owner pointed out are still there in every image: walls are flat boxes with a window texture, the arcades are dark arches without depth, the Plaza Alta ground is one big ramp, the trees are icosahedra, the roundabout approaches are as they are. Maqueta and Pintado hide flat walls best (shadow, persianas, paint); Plano and Toon expose them (flat colour and outlines show every simple box). Whatever is chosen, the junction and city modelling issues (the other open issues in #40–#47) still need doing; they should be done in the chosen style.

## Recommendation

**Pintado**, with two things borrowed from Maqueta: the contact shading at the foot of walls (it fits in Pintado's existing pass) and the persianas in the residential window sheet (Valdepasillas and San Francisco are blocks with roller blinds, not old-town shutters).

Why:

1. **It feels most like Badajoz.** The windows, shutters, rejas and lime-washed walls carry the place; the other three carry it mostly through colour.
2. **It looks finished without shadows.** The owner rejected the shadowed version for lag and today's flat version for looking unfinished; Pintado costs one extra pass over today's scene, the same draw calls and triangles.
3. **It suits the characters.** The runner and waiter are smooth, softly lit figures; a painted world matches them better than flat boxes.
4. **It is not "cartoon".** It keeps real proportions and calm colours, unlike Toon.
5. **The work is mostly in shaders and window sheets**, which scale to the whole lap without touching every building.

If the owner likes Maqueta's images best, it is affordable on a modern laptop (measured above) but should only go ahead after a test on the weakest target machine, with a quality tier that turns the shadow map and blur off.

## Where the prototype lives

- `src/art/styles/`: the looks (`plano.ts`, `toon.ts`, `maqueta.ts`, `pintado.ts`), the shared machinery (`kit.ts`: recolouring by palette role, the light-function patch, `post.ts`: the one composite pass, `windows.ts`: the window sheets, `places.ts`: the three places and the staged runner and vehicle). Imported only by the gallery; the game's bundle does not contain it.
- `src/gallery-city.ts`: the `style`, `place` and `cam=close` parameters and the style-aware `citystats`.
- `tools/capture-styles.mjs`: recaptures the images.

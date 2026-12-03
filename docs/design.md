# Badajoz Surfers design guide

One style for the whole game, 3D world and interface alike. Use it before adding a model, a screen or a colour. If the game and this guide disagree, fix one of them in the same PR.

## The idea

**Toon: the real Badajoz drawn as a cel-shaded illustration.** The streets, lanes, roundabouts, building footprints, heights and landmarks are real data. The look is two-tone cel shading with thin ink outlines, in the real colours of the city at full strength: whitewash, amarillo albero, the orange brick of Valdepasillas, the almagra red and white of Plaza Alta, terracotta roofs, the Alcazaba's sandstone. It is a drawing of a real place, not a toy town: real proportions, real colours, nothing invented to look cute. Chosen by the owner on 3 December from the comparison in issue #46 (`docs/proposals/art-style/`).

Three rules decide most questions:

1. **Legible first.** At a glance the player must see where they can run, where the route goes next and what will hit them. Scenery never competes with gameplay objects.
2. **Drawn, not decorated.** Flat colours in two tones, an ink line round what stands in front, detail only where it makes a surface read as finished (windows, shop fronts, arches). No noisy textures, no gradients on surfaces.
3. **Fast.** A steady 60 fps on a laptop is part of the design (see "Budget"). Anything that risks it is cut.

## Palette

Hex values live in one module, `src/art/palette.ts`; import from there. The interface tokens in `src/ui/tokens.css` repeat the map colours.

| Role | Hex | Use |
| --- | --- | --- |
| Land | `#EFE3C8` | Ground beside streets, plots, far terrain: dusty cream |
| Pavement | `#EBE2D1` | Sidewalks, plazas, pedestrian streets the runner cannot use |
| Road | `#484F60` | The runnable carriageway: dark blue-grey, the darkest large surface |
| Road off-route | `#7D8494` | Carriageway the runner cannot use (beyond a median, side streets) |
| Road marking | `#FFFFFF` | Lane lines, arrows, crossings |
| Runnable non-road lane | `#E2C497` | Sidewalk, median and pedestrian lanes the runner can use: albero sand |
| Kerb | `#D0C4AF` | Kerbs, low walls |
| Walls | `#F6EFE1`, `#F2E5CC`, `#EAD8B8`, `#FBF8F1` | Whitewash and warm creams, varied per building |
| Whitewash | `#FBF8F1` | Old town, Plaza Alta, hospitals |
| Brick | `#C4693F` | Valdepasillas and San Fernando blocks: the whole wall, varied a little per block |
| Albero | `#E2A43C` | Old-town plinths, bands and parapets |
| Almagra | `#A9362F` | The red of Plaza Alta's painted houses; awnings |
| Terracotta | `#B8583A` | Pitched roofs |
| Flat roof | `#EDE7DC` | Flat roofs |
| Glass | `#9FC0D6` light, `#3C5670` window glass | Modern facades; the window sheet's glass |
| Persiana, shutter | `#D8C8A8`, `#3F7A4F` | Roller blinds on every block; green shutters in the old town |
| Lit window | `#FFD27F`, `#FFE7B5`, `#FFB45E` | Night windows, three warm tones |
| Trees | `#6F9E48`, `#86B254`, `#5A8A3E` | Crowns (plane, orange, olive greens); trunks `#7B5A3F` |
| Grass | `#9DC46A` | Lawns, medians, roundabout islands |
| Water | `#5F9FCB` | The Guadiana |
| Stone | `#D9BF8A` | Alcazaba, Puerta de Palmas, cathedral, Puente de Palmas |
| Sun yellow | `#FFC53D` | Bellotas, the primary button, the guide arrows. Nothing else in the world is this colour |
| Amber | `#F59E0B` | Secondary accent, power-up halos |
| Danger | `#E5484D` | Oncoming-traffic warnings, crash, barriers' stripes |
| Ink | `#1F2328` (interface), `#14101C` (outline tint) | Text, outlines |
| Night bg | `#141826` | Interface panels at night |

Vehicles and obstacles use saturated but few colours so they pop: white, red `#E5484D`, blue `#3E7BD6`, yellow `#F2B632`, dark grey `#3A3F4B`. The local vehicles keep their real names and colours (owner's decision, #42): Tubasa city buses in pistachio green `#B3D234` with a black window band and amber LED displays of real lines, Badajoz taxis all white with the city's arms on the front doors and the TAXI roof sign, Glovo couriers with the yellow `#FFC244` box and green `#00A082` wordmark, and the BiBa public bike (the "patinete" power-up) in black and red with a front basket.

## Materials

- **Lambert only.** Every lit material is a `MeshLambertMaterial` with vertex colours; there is no Phong, Standard or Physical material and no specular anywhere. The toon light model (below) is installed into the Lambert shader once, so a new material is toon by default.
- **Vertex colours, few materials.** City meshes merge per chunk and per material (flat, paint, decals, foliage, windows, signs, glow, water). Vehicles and obstacles share `SOLID`, `PAINT`, `GLASS`, `GLOW`, `CLOTH` (`src/art/materials.ts`); figures share `CHAR`.
- **The only textures** are the window sheet, the text atlas (signs, plaques, plates) and soft blobs (shadows, light pools). The window sheet multiplies the wall colour, so white is the wall itself; it is mipmapped and anisotropic so facades stay calm at a grazing angle.
- **Rim.** Figures, vehicles and pickups set `withRim` (`src/art/toon/shading.ts`): a thin band of light where the surface turns away from the camera, so they separate from walls and road.

## Lighting

One sun, a hemisphere sky fill and, at night, the engine's soft camera-side fill. **No shadow maps**; soft blob shadows under what moves.

- **Two tones per light.** A face is lit or in shade (the cosine of the light angle above or below 0.04), with a third, brighter band where the light hits square on (above 0.86). Steps are antialiased with screen-space derivatives, so smooth figures get clean cel lines and flat city faces take one tone each.
- **The shade is the sky.** The hemisphere light's colour is the shade colour: a slightly cool lilac by day, deep blue at night. The sun is strong (about 1.7) and the fill lower (2.25) than a soft-lit look would use, so lit and shaded walls are a clear step apart.
- **Time of day** travels with the lap: late morning on Puente Real, golden late afternoon over the right bank (warmer sun, lower, longer lit faces).
- **Trees** are drawn as clumps: round crowns carry the smooth normals of the ellipsoid they stand for, broken by a smooth world-space noise, so the cel line runs round clumps of leaves, not along the low-poly facets.
- **Water** is flat blue with slow, crisp glints.
- **Sky:** a gradient per zone with toon clouds, cut with a crisp edge in two tones (a lit top, a cool underside).

### Night

Night laps are designed, not darkened: a deep blue sky with stars, a moon and the city's glow on the horizon; clouds a step lighter than the sky; moonlight as the lit tone, blue shade; windows lit in three warm tones below their blinds; lamp heads glowing with warm pools on the ground; landmarks floodlit. Ink lines stay. Gameplay objects keep their day colours and stay bright (rim and fill light).

## Outlines

One full-screen pass after the scene (`src/art/toon/pipeline.ts`) draws the ink.

- **Silhouettes only, on the near side.** A pixel is lined when it is nearer than its neighbours by a clear relative jump in depth, so the line belongs to the object in front, is one pixel wide (two device pixels on dense screens) and never doubles.
- **Measured on inverse depth**, which is exactly linear across any plane on screen: a road or a wall at a grazing angle never draws a line, however far.
- **Never on paint.** Road paint, crossings, arrows and decals are coplanar with a polygon offset; a jump has to be well beyond the surface's own depth slope to count, so paint is never outlined. Kerbs, islands and barriers are geometry and are.
- **Fade with distance** from 90 m to 240 m, before thin far geometry (cables, railings, lamp posts) could shimmer.
- **Ink** darkens the colour under it towards a deep violet-black, so lines read on whitewash and on night blue alike.
- Window frames, sills and shop fronts carry their own drawn ink in the texture and colours; they are not detected.

## 3D world

- **Shapes:** real footprints extruded to real heights; simple forms, no bevel noise, no tiny props.
- **Buildings:** a wall colour by typology, the window sheet on upper floors (dark reveal, glass with one reflection, white sill, persianas at different heights, some balcony doors with a forged rail, a few green shutters), a ground-floor band, one accent per typology, a simple roof (flat with a parapet, or terracotta hips in the old town). Brick blocks are brick all over. Typology follows the data (schools, churches, theatre, hospital, shops), and named buildings show their name.
- **Shop fronts:** blocks along the wider streets get framed shop windows on the ground floor (dark glass with a reflection, a door here and there, a frame in the shop's colour) and awnings in real shop colours; narrow old-town streets get doors and barred windows.
- **Arcades:** Plaza Alta's arches show their soffit and jambs in shade, the dark walk behind and the shop fronts at the back.
- **Landmarks** get careful, recognisable models in the same style: Puente Real (deck, white pylon, cable fan), the cathedral, Plaza Alta, the Alcazaba walls and Torre de Espantaperros, Puerta de Palmas, Puente de Palmas, the Siglo XXI tower.
- **Trees:** a few crown shapes (round, tall, palm), green only, toon clumps; trees within 20 m of the route get a rounder 80-face crown.

## Vehicles, obstacles and pickups

- Same toon light and ink as the city, plus the rim. Saturated vehicle colours from the palette; Tubasa buses, Badajoz taxis, Glovo couriers and the BiBa bike in their real colours (see "Palette").
- Barriers keep their red and white stripes; obstacles stand out by colour, outline and rim, never by being bigger than real.
- The broken-down car shows its bonnet up, a red-and-white warning triangle behind it and its amber hazard lights.
- The bellota is toon gold with its own warm glow and the rim: it reads in shade and at night.

## Characters

The runner, the waiter, the pedestrians and the stork share the toon light with the rim (`CHAR`, pedestrians' material): smooth figures in two tones, real proportions (`src/art/proportions.ts`), outlined like everything else. They belong to the same drawing as the streets; no softer or more realistic shading than the city.

## The road and the route (legibility)

- The **runnable surface is always visually distinct**: road lanes are the dark road colour with white lines; runnable sidewalk, median and pedestrian lanes are the albero runnable colour. Everything not runnable is a different colour (pavement nobody runs on is a lighter, raised paving). If it looks like a lane, the runner can use it; if the runner cannot use it, it does not look like a lane.
- **Lane borders** (issue #47; `src/art/city/borders.ts`), one system everywhere, day and night: both outer edges of the three lanes carry a continuous low band (0.2 m, a sloped face on the lane edge and a 0.22 m top beyond it), sun yellow with ink chevrons pointing the way the runner goes, unlit so it reads the same at night. It is the guide colour and the bend boards' chevron, low and continuous like a painted kerb, so it reads as "the edge" and never as something to jump. Between two lanes without road paint between them (pavement, median and pedestrian lanes) white dashes in the road's 4 m / 6 m rhythm separate the lanes. Bands, dashes and the albero lane colour follow the lanes as the engine blends them, so they bend with the lanes at every boundary.
- **The runner runs against the traffic** (issue #40), as trains come at you in the genre: on every dual carriageway it is on the carriageway whose traffic comes towards it (the left-hand one), on two-way streets in the left-hand lane, and it goes round every roundabout clockwise, against the ring traffic. The other carriageway of a dual road is drawn but never runnable. Only a few single one-way streets in San Francisco and the old town are run with their traffic. Road arrows and give-way lines face the traffic, so in the runner's lanes they point at the runner.
- **Always three lanes** (issue #47): the runner's car lanes plus pavement to make up three. Three or more car lanes: three car lanes; two (an avenue's carriageway, a two-way street's two directions): the kerb-side pavement and both; one: a pavement either side (on a one-lane carriageway of a dual road the second is a strip on the median, Avenida Adolfo Díaz Ambrona). Pedestrian streets, plazas and Puente de Palmas: three pedestrian lanes. Round a roundabout: the outer pavement and two ring lanes (on a one-lane ring both share its carriageway). On Puente Real: the footpath on the deck's outer edge and the two oncoming lanes. Narrow old-town streets narrow the lanes (to 1.2 m at the least) rather than dropping one; a one-lane street too narrow for its pavements becomes a shared street of three lanes without traffic.
- **Lanes are continuous.** Lane i stays lane i all round the lap: nothing ends, begins or merges, and the runner is never moved sideways except by a smooth blend where a street's lanes sit a little elsewhere (a car lane becoming a pavement, a ring, a street shifted off a wall); the blends keep the sideways carry under 2.5 m/s and lie on the street side of every ring.
- **Guide arrows:** before every bend sharper than a gentle curve, and at every roundabout entry and exit, sun-yellow chevrons stand on the outside of the turn pointing the way (outlined), and yellow arrows are painted on the road (never outlined). Wrong exits are closed with barriers.
- **The other direction's lanes** of a two-way street (traffic going the runner's way) are set off by a solid double line.
- **Obstacles pop from the background**: saturated colour, ink silhouette and rim light against the calmer city.

## Interface

Flat, minimal, confident. The receipt ("La cuenta") on the game-over screen is the reference for charm: keep it as it is.

- **Surfaces:** flat panels, no gradients, no glows, no bevels, no drop shadows beyond one soft `0 4px 16px rgba(31,35,40,.10)`. Day panels are white `#FFFFFF` with ink text; over the 3D scene the HUD uses compact ink `#1F2328` chips at 92% opacity with cream text. The ink chips are the interface's echo of the world's ink lines.
- **Colour:** ink, white, cream `#FFF8E7`, and sun yellow for exactly one primary action per screen. Danger red only for danger. The minimap uses the world's map colours (land, water, park, stone tokens).
- **Type:** the system stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, "Segoe UI", Roboto, system-ui, sans-serif`). Weights 800 for titles and numbers, 600 for labels, 400 for body. Sentence case. No outlined or tilted lettering except the logo.
- **Shape:** radius 12 for cards, 999 for chips and buttons, 44 px minimum control height, 8-point spacing.
- **Logo:** "Badajoz Surfers" as a flat wordmark: ink or white letters with a single sun-yellow element (the acorn), subtitle "Escapa tras hacer un simpa" in a small label.
- **Icons:** one stroke weight, single colour, no emoji.
- **HUD:** score top right, zone and street top left, letters top centre, minimap bottom left. Nothing else is permanent. Toasts are one line, one at a time, and never cover the runner.
- **Motion:** 150 ms for hovers, 200–250 ms slide or fade for panels, no bouncing.
- **Copy:** Spanish from Spain, tú, short. Numbers in Spanish format.

## Budget

A steady 60 fps on a laptop. Measure with `/gallery.html?view=citystats&quality=<0-3>` (whole lap from the chase camera, both passes counted, GPU-synced frame time) and in the game with `__game.debug.stats()`.

- **Passes:** the scene once, into a 4x multisampled target with a depth texture, plus **one** full-screen pass (outlines and sRGB encoding): one extra draw call and two triangles. The canvas itself is not antialiased.
- **No shadow map**, no normal buffer, no second scene render, no environment map.
- **Draw calls and triangles** stay where the flat style had them (see the measured table in `docs/proposals/art-style/toon-applied/README.md`). Detail (windows, shop fronts, arches) goes into the existing merged meshes and textures, never into new materials per object.
- **No shader compiles during a run**: one output colour space for every frame and every compile (linear; the last pass encodes sRGB), so `programsSinceReady` stays 0 whatever the quality level does.
- **Quality levels** (the engine's governor, or `?quality=` to pin): 0 full; 1 and 2 lower pixel ratio and city detail; 3 also drops the outlines (the pass only copies). No level change compiles a shader.

## Checklist for a change

- Does it use only palette colours, through Lambert materials (toon by default)?
- Can the player still tell runnable from not runnable, and where the route goes next? Is paint free of outlines?
- Is sun yellow still reserved for bellotas, the primary action and guide arrows?
- Does it look finished at night as well as by day?
- Does it hold 60 fps at the heaviest spot, with `programsSinceReady` at 0?

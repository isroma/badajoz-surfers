# Badajoz Surfers design guide

One style for the whole game, 3D world and interface alike. Use it before adding a model, a screen or a colour. If the game and this guide disagree, fix one of them in the same PR.

## The idea

**Faceted low-poly Badajoz in Mediterranean sun.** The streets, lanes, roundabouts, building footprints, heights and landmarks are real data. The look is clean faceted geometry with visible polygon faces, matte surfaces in the real colours of the city (whitewash and warm plasters, amarillo albero, the orange brick of Valdepasillas, the almagra red and white of Plaza Alta, warm terracotta roofs, the Alcazaba's ochre stone, faceted cobbles and paving), lit by a strong warm sun with crisp soft-edged shadows under a clean blue sky. Light and shadow do the work; there are no ink lines. It is a model of a real place, not a toy town: real proportions, real colours, nothing invented to look cute. Toon (cel shading with ink, #46) was replaced after the owner's playtest of 3 December (#47, item 7; images in `docs/feedback/47-review/art/`).

Three rules decide most questions:

1. **Legible first.** At a glance the player must see where they can run, where the route goes next and what will hit them. Scenery never competes with gameplay objects.
2. **Faceted, not decorated.** Every face one flat, matte tone from the sun and the sky; detail only where it makes a surface read as finished (windows, shop fronts, arches, paving joints). No noisy textures, no painted gradients on surfaces.
3. **Fast.** A steady 60 fps on a laptop is part of the design (see "Budget"). Anything that risks it is cut.

## Palette

Hex values live in one module, `src/art/palette.ts`; import from there. The interface tokens in `src/ui/tokens.css` repeat the map colours.

| Role | Hex | Use |
| --- | --- | --- |
| Land | `#EADAB4` | Ground beside streets, plots, far terrain: dusty warm sand |
| Pavement | `#E8DCC6` | Sidewalks, plazas, pedestrian streets the runner cannot use (drawn as paving slabs) |
| Road | `#484F60` | The runnable carriageway: dark blue-grey, the darkest large surface |
| Road off-route | `#7D8494` | Carriageway the runner cannot use (beyond a median, side streets) |
| Road marking | `#FFFFFF` | Lane lines, arrows, crossings |
| Runnable non-road lane | `#E3BD86` | Sidewalk, median and pedestrian lanes the runner can use: albero cobbles |
| Kerb | `#D0C4AF` | Kerbs, low walls |
| Walls | `#F7F0E2`, `#F3E1BD`, `#ECCB8F`, `#F2D3B6`, `#E8C9A1`, `#FAF6EE`, `#EEE3C6`, `#E9BFA2` | Matte plasters: whitewash, cream, ochre, sand, peach; seeded per building, each a little lighter or darker. Rendered blocks outside the old town take only the bright ones plus rose `#F0CFC4`, newer blocks white and cream (sand and ochre go muddy in the shade) |
| Whitewash | `#FAF6EE` | Most of the old town, Plaza Alta, hospitals |
| Brick | `#C4693F` | Valdepasillas and San Fernando blocks: the whole wall, varied a little per block |
| Albero | `#E2A43C` | Old-town plinths, bands and parapets |
| Almagra | `#B0402F` | The red of Plaza Alta's painted houses (blocks with whitewash, a grey one now and then); awnings |
| Terracotta | `#C4613B` | Pitched roofs |
| Flat roof | `#D8CFBF` | Flat roofs |
| Glass | `#9FC0D6` light, `#3C5670` window glass | Modern facades; the window sheet's glass |
| Persiana, shutter | `#D8C8A8`, `#3F7A4F` | Roller blinds on every block; green shutters in the old town |
| Lit window | `#FFD27F`, `#FFE7B5`, `#FFB45E` | Night windows, three warm tones |
| Trees | `#5F9D3A`, `#79B143`, `#4F8A33` | Crowns, saturated greens; trunks `#7B5A3F`; orange trees `#3F7F35` with oranges `#F2831F`; flower pots `#B9643C` |
| Grass | `#8FBB5C` | Lawns, medians, roundabout islands |
| Water | `#5F9FCB` | The Guadiana |
| Stone | `#DCC08E` | Ochre stone: Alcazaba, Puerta de Palmas, cathedral, Puente de Palmas |
| Sun yellow | `#FFC53D` | Bellotas, the primary button, the guide arrows. Nothing else in the world is this colour |
| Amber | `#F59E0B` | Secondary accent, power-up halos |
| Danger | `#E5484D` | Oncoming-traffic warnings, crash, barriers' stripes |
| Ink | `#1F2328` | Interface text |
| Night bg | `#141826` | Interface panels at night |

Vehicles and obstacles use saturated but few colours so they pop: white, red `#E5484D`, blue `#3E7BD6`, yellow `#F2B632`, dark grey `#3A3F4B`. The local vehicles keep their real names and colours (owner's decision, #42): Tubasa city buses in pistachio green `#B3D234` with a black window band and amber LED displays of real lines, Badajoz taxis all white with the city's arms on the front doors and the TAXI roof sign, Glovo couriers with the yellow `#FFC244` box and green `#00A082` wordmark, and the BiBa public bike (the "patinete" power-up) in black and red with a front basket.

## Materials

- **Lambert only, faceted.** Every lit material is a `MeshLambertMaterial` with vertex colours and `flatShading`, so each polygon takes its own tone; there is no Phong, Standard or Physical material and no specular anywhere. The light model (below) is installed into the Lambert shader once, so a new material gets it by default. Characters stay smooth-shaded.
- **Vertex colours, few materials.** City meshes merge per chunk and per material (flat, paint, decals, foliage, windows, signs, glow, water). Vehicles and obstacles share `SOLID`, `PAINT`, `GLASS`, `GLOW`, `CLOTH` (`src/art/materials.ts`); figures share `CHAR`.
- **The only textures** are the window sheet, the text atlas (signs, plaques, plates) and soft blobs (contact shadows, light pools). The window sheet multiplies the wall colour, so white is the wall itself; it is mipmapped and anisotropic so facades stay calm at a grazing angle.
- **Wall and roof patterns** (`src/art/city/paving.ts`, #47): a face flagged through its uv (`patUv`, `patRect`; `patV` on the window sheet) gets a pattern in its own plane, multiplied by its vertex colour: **ashlar** (granite and ochre stone blocks in running bond, a tone and a small tilt each, so the sun shows their facets: Puerta and Puente de Palmas, the cathedral, the bastions, arcade plinths), **rubble** (chunky irregular stones: the Alcazaba's walls and towers, the Torre de Espantaperros, bare stone buildings), **colorada** (Plaza Alta's almagra and white blocks), **mudejar** (white with grey lozenges) and **tiles** (terracotta barrel rows with a shadow line per course on every hip roof). The pattern's axes come from the face's vertex normal (a normal from screen derivatives is too noisy at city coordinates), and it fades to its average colour where a block would be only a few pixels. Steep bare land reads as mottled dry grass. No geometry, no draw call.
- **Ground patterns** (`src/art/city/paving.ts`): the flat, paint and decal materials draw a world-space pattern on up-facing faces whose vertex colour is a ground colour of the palette. Runnable albero lanes are irregular cobbles, each stone a slightly different warm tone and tilted a little so the sun picks out its facets, with darker joints; pavements and plazas are larger, flatter slabs; asphalt gets a calm large-scale tone variation; grass and land a soft mottling. The pattern fades to the plain colour where a stone would be only a few pixels, so distant streets never shimmer. It needs no ground geometry and no extra draw call.
- **Rim.** Figures, vehicles and pickups set `withRim` (`src/art/toon/shading.ts`): a band of light where the surface turns away from the camera, so they separate from walls and road.

## Lighting

One warm sun with a shadow map, a cooler hemisphere sky fill and, at night, the engine's soft camera-side fill.

- **Faceted Lambert.** Each face is lit by the cosine of the sun on its own flat normal (with a short smooth foot at the terminator), so facets read as steps of tone. The sun is strong (about 2.7) and warm; the sky fill (2.3) is mostly neutral, lifted on walls and undersides (they see the bright sky and the sunlit street), with a little cool sky light added: plaster in the shade stays light and leans cool, never olive or brown, and whitewash in the shade still reads as whitewash. A soft shoulder in the final pass keeps sunlit whitewash from clipping to flat white.
- **Shadows.** The sun casts crisp, soft-edged shadows (three's PCF, five filtered taps) from one tight shadow map that follows the camera: a 110 m square a little ahead of it, snapped to whole texels so edges never crawl, fading out at its edge. Buildings and trees near the route cast through simple proxies only the shadow camera sees (`src/art/city/shadows.ts`); furniture, landmarks, vehicles, pickups and figures cast directly; ground never casts. The moon casts softer shadows. The blob under what moves stays as a faint contact shade.
- **Time of day** travels with the lap but the sun stays high (late morning on Puente Real to mid afternoon on the right bank, warmer and a little lower there), so narrow old-town streets keep light on their upper walls.
- **Trees** are faceted low-poly crowns (flat faces, no smoothing).
- **Water** is flat blue with slow, crisp glints.
- **Sky:** a clean gradient per zone, pale at the horizon to saturated blue overhead, the sun with a soft glow and a faint slow fan of rays, and a ring of faceted low-poly clouds (one mesh: a sunlit top, cool undersides).

### Night

Night laps are designed, not darkened: a deep blue sky with stars, a moon and the city's glow on the horizon; the low-poly clouds a step lighter than the sky; moonlight as the sun with soft moon shadows, blue shade in which walls read cool blue-grey (colours fade towards grey under the moon; gameplay objects and figures keep theirs); windows lit in three warm tones below their blinds; lamp heads glowing with warm pools on the ground; landmarks floodlit. Gameplay objects keep their day colours and stay bright (rim and fill light).

## Edges

The final pass (`src/art/toon/pipeline.ts`) adds **soft contact edges**, not ink: on the near side of a depth jump it darkens the colour underneath by about a quarter, so a kerb, a barrier or a car separates from what is behind it. The test runs on inverse depth, which is linear across any plane, so flat roads and walls at a grazing angle and coplanar paint never get an edge. Edges fade out between 40 and 110 m. Compared with no edges and with the old ink lines in `docs/feedback/47-review/art/` (`gallery.html?view=city&...&edges=none|soft|ink`).

## 3D world

- **Shapes:** real footprints extruded to real heights; simple forms, no bevel noise, no tiny props.
- **Buildings:** a wall colour by typology, the window sheet on upper floors (dark reveal, glass with one reflection, white sill, persianas at different heights, some balcony doors with a forged rail, a few green shutters), a ground-floor band over a plinth, one accent per typology, a simple roof (flat with a parapet, or tiled terracotta hips in the old town). Brick blocks are brick all over. Old-town houses are their plaster down to an albero plinth, never one albero band over the whole ground floor. Typology follows the data (schools, churches, theatre, hospital, shops), and named buildings show their name.
- **Depth near the route** (#47): facades within 26 m of the route get geometry on the window sheet's own openings (`windowCell` in `cmats.ts` says which window each bay and floor shows): a sill and a lintel that stand out of the wall on every window, in the old town an albero surround, and a real balcony (slab, top rail, bars) on every balcony door; only the faces that can be seen are drawn (a few triangles per window), never over the runnable surface below the clearance, left out at quality 3. Faces towards the route within 32 m get a cornice under the parapet; hip roofs near the route show the tiles' thick edge along the eaves. Long modern balconies have a plaster parapet with a thin iron rail.
- **Shop fronts:** blocks along the wider streets get framed shop windows on the ground floor (dark glass with a reflection, a door here and there, a frame in the shop's colour) and awnings in real shop colours; narrow old-town streets get doors in a painted surround on a granite step and barred windows (rejas) in a surround.
- **Plaza Alta** (#47, after the photos of the square): every face of its houses onto the square is a real arcade, round arches cut through the facade wall (soffits in the wall's thickness, a voussoir ring painted in the house's colours) on granite columns with capitals and bases, a shaded walk behind (paved floor, ceiling, a whitewashed back wall on a granite plinth, a shop or a door in each bay, the shops lit at night). The north row and the east end are the Casas Coloradas (almagra and white blocks on every street face), the houses by the Torre de los Caballeros white with grey lozenges, the south row whitewashed with albero trim. The square is paved in large granite slabs framed by darker bands, with iron lanterns along the arcades and a few café terraces; its middle stays open. Which house carries which look is a rule from the square's footprint and the tower (`assignPlazaLooks`), not hand-placed.
- **Landmarks** get careful, recognisable models in the same style: Puente Real (deck, white pylon, cable fan), the cathedral, Plaza Alta, the Alcazaba walls and Torre de Espantaperros, Puerta de Palmas, Puente de Palmas, the Siglo XXI tower.
- **Historic stone** is masonry, never a smooth slab: ashlar for granite and ochre stone, rubble for the Alcazaba (see "Wall and roof patterns"). The Torre de Espantaperros is octagonal rubble on a battered foot, with pointed windows, a corbelled crenellated parapet and the brick Mudéjar lantern under a tiled pyramid.
- **Trees:** a few faceted crown shapes (round, tall, palm) in saturated greens; trees within 20 m of the route get a fuller crown of three faceted lumps in three tones of green (60 faces), palms there an arched two-blade leaf and a head. Orange trees (old town, plazas, small street trees, as the data places them) carry their oranges, near and far, each on its own crown's surface and swaying with it (`fruitOnCrown`, tested). Pedestrian streets get potted orange trees in terracotta pots in a row on each side of the runnable lanes, every 11 m where there is room, under the same placement rule as every prop.
- **Street furniture** is chunky and faceted: six-sided bins and bollards with a lid or cap, benches, containers, shelters.

## Vehicles, obstacles and pickups

- Same faceted light and shadows as the city, plus the rim. Saturated vehicle colours from the palette; Tubasa buses, Badajoz taxis, Glovo couriers and the BiBa bike in their real colours (see "Palette").
- Barriers keep their red and white stripes; obstacles stand out by colour, contact edge, shadow and rim, never by being bigger than real.
- **One roof height per vehicle type** (#47): every car (taxis included) has its flat roof at 1.45 m, every van at 2.6 m, every bus (and the ramp truck's deck) at 3.1 m, the walkable heights in `OBSTACLE_DEFS`. Cars are boxy short-nosed cartoon cars (an MPV, an estate, a small SUV) whose roof runs over about three quarters of their length; fittings on a roof (the taxi sign, the bus's A/C units, roof bars) are flat. Between roofs of the same height nose to tail (gaps up to 2.5 m, `ROOF_BRIDGE` in `collision.ts`) the runner keeps running level: a line or jam of one type is one walkway, never a dip and a landing per vehicle. A change of type is one step: down is a drop, up needs a jump unless it is within `STEP_UP`.
- **A stopped vehicle shows why it stopped** (#47): no vehicle standing in a lane looks parked. Every one blinks its four hazard lights together (amber lamps wrapped round the four corners, so they read from the front, the back and the side: the runner meets most traffic head-on): a broken-down car with its bonnet up and steam, or (one in three) crashed, with its front stove in, the bumper hanging, a front wheel off on the road, skewed and sagging, smoking; a bus at its stop with its doors open; any other stopped car, van, bus or scooter. Only a vehicle waiting at a light keeps just its brake lights. The lamps are faces of `SOLID` flagged through their uv (`HAZARD_UV`) and blink on one shared uniform: no material, draw call or per-vehicle work. A broken-down vehicle's warning triangle stands upright on the road 3.5 m short of it on the runner's side (behind a vehicle facing away, ahead of one facing the runner), off the lane's middle; it is decoration (no collision) and is left out where another obstacle stands on that spot.
- The bellota is gold with its own warm glow and the rim: it reads in shade, on albero and at night.
- **The Aspiradora** (the "iman" power-up, id kept for saves; #47, was a magnet): a red cordless stick vacuum (`src/art/vacuum.ts`). While it is on, the runner holds it in both hands in front, its floor nozzle on the street ahead and a little to the right (straight ahead the chase camera would see it only through the runner), faint rings streaming into the mouth; the bellotas fly into the nozzle and are taken there (`VACUUM_PULL` in `tuning.ts` matches the art). Tucked away during a roll, the stork's carry and the end of a run.

## Characters

The runner, the waiter, the pedestrians and the stork share the city's light with the rim (`CHAR`, pedestrians' material): smooth-shaded figures, real proportions (`src/art/proportions.ts`), casting the sun's shadow like everything else.

**Pedestrians** (#47, `src/art/pedestrians.ts`): eight people of Badajoz's streets in seeded colours (24 looks): an office worker with a briefcase, a shopper with her bags, an abuela pulling her tartan trolley, a tourist with sun hat, camera and backpack, a student with backpack and headphones, a dog walker with a small dog on a lead, an old man in a flat cap with a stick, a mother pushing a pram. Rounded forms about seven heads tall, a face (eyes, nose, mouth, ears), hair, clothes that read at a glance; about 1,100-1,600 triangles and one draw call each (plus the blob), the mesh shared by every copy of a look. The vertex shader poses them: a walker's stride is phased by how far it has come along its own facing (0.68 m a step), so the feet stay planted at any speed, with the knee bending on the forward swing, the body dropping so the standing foot stays on the ground, the arms swinging against the legs and the dog trotting; standing people shift their weight, move their arms a little and look around. The shadow pass poses them too. Their collision boxes are unchanged.

The waiter moves like a person (issue #47): after a stumble he runs in from just out of frame (about 7.6 m back, behind the camera), slowing as he comes into view (in frame about 0.6 s after the stumble, about 3.5 m/s faster than the runner), stays at the runner's heels (2.6 m back and 0.9 m to the side towards the middle of the street, so the runner is never hidden) for as long as a second stumble would catch you (`STUMBLE_WINDOW`, 4.5 s), then falls back out of frame in about a second: on screen about 5 s in all. The rule is what the screen shows: if you can see him at your heels, another stumble ends the run, and the HUD chase meter is hot exactly then. **The catch** (a second stumble): he closes the last gap while the runner stumbles to a stop, his left hand lands on the runner's shoulder as the runner stops (the unpaid bill held up in his right), the runner is lifted onto tiptoe with his hands up, the camera swings round to frame the two from over the lanes and holds about 1.4 s, then the game-over screen. A crash (running into something head-on) keeps its own ending: the runner reels on the spot, the waiter runs up beside him and celebrates. His stride follows his own ground speed. Timings live in `src/game/tuning.ts`.

## The road and the route (legibility)

- The **runnable surface is always visually distinct**: road lanes are the dark road colour with white lines; runnable sidewalk, median and pedestrian lanes are albero cobbles. Everything not runnable is a different colour (pavement nobody runs on is a lighter, raised paving). If it looks like a lane, the runner can use it; if the runner cannot use it, it does not look like a lane.
- **Lane borders** (issue #47; `src/art/city/borders.ts`), one system everywhere, day and night: both outer edges of the three lanes carry a continuous low band (0.2 m, a sloped face on the lane edge and a 0.22 m top beyond it), sun yellow with ink chevrons pointing the way the runner goes, unlit so it reads the same at night. It is the guide colour and the bend boards' chevron, low and continuous like a painted kerb, so it reads as "the edge" and never as something to jump. Between two lanes without road paint between them (pavement, median and pedestrian lanes) white dashes in the road's 4 m / 6 m rhythm separate the lanes. Bands, dashes and the albero lane colour follow the lanes as the engine blends them, so they bend with the lanes at every boundary. The ground under a lane is what it really is: where a pavement lane blends across a carriageway (a street shifted off a wall meeting a ring, a median ending before a ring) that stretch stays asphalt, and the band and dashes carry the "runnable" message.
- **Crossings, composition changes and open floors** (issue #47; `crossings.ts`, `mouths.ts`, `road.ts`). Where a pavement or pedestrian lane crosses a carriageway (a ring's arm, a side street's mouth, a main road running across a footway such as Avenida Entrepuentes by Puerta de Palmas) the carriageway runs on in asphalt and a white zebra lies across it under the lanes; the bands stay continuous, no lane line runs through it, and a zebra is only ever across a road (at most 18 m along the lane), never along one. Where the lane composition changes (a car lane becoming pavement, the lanes shifting off a wall) the kerbs follow the lanes as they blend: a carriageway reaches under every car lane and never under a pavement lane, so surfaces change along clean edges with the lanes. A pedestrian floor that is open (a mapped square, or paving reaching well beyond the lanes) keeps the square's own paving; only the bands and the lines between the lanes mark the way, as a route marked across a real plaza. Barriers close only streets cars use. Where the corridor leaves the real paths (a footway stretch whose lap runs along a street, `works.ts`) it is a works zone: the street's asphalt, temporary yellow lane paint, red and white New Jersey blocks behind the bands, cones and works boards, all outside the lanes. A city gate the lap runs through stands in a paved plaza.
- **The runner runs against the traffic** (issue #40), as trains come at you in the genre: on every dual carriageway it is on the carriageway whose traffic comes towards it (the left-hand one), on two-way streets in the left-hand lane, and it goes round every roundabout clockwise, against the ring traffic. The other carriageway of a dual road is drawn but never runnable. Only a few single one-way streets in San Francisco and the old town are run with their traffic. Road arrows and give-way lines face the traffic (issue #47, `src/art/city/arrows.ts`): every arrow points the way the vehicles in its lane drive, so in the runner's lanes they point at the runner, the two lanes of a two-way street carry opposing arrows, and round a ring they follow its real circulation (anticlockwise on the map). Arrows are permanent markings, so white; a test checks every arrow on the lap and on all the rings.
- **Always three lanes** (issue #47): the runner's car lanes plus pavement to make up three. Three or more car lanes: three car lanes; two (an avenue's carriageway, a two-way street's two directions): the kerb-side pavement and both; one: a pavement either side (on a one-lane carriageway of a dual road the second is a strip on the median, Avenida Adolfo Díaz Ambrona). Pedestrian streets, plazas and Puente de Palmas: three pedestrian lanes. Round a roundabout: the outer pavement and two ring lanes (on a one-lane ring, Plaza de los Reyes Católicos and Plaza Minayo, the two ring lanes share its carriageway, 1.2–1.3 m each, instead of a second pavement lane: a second pavement would move every lane about 3 m sideways at both ends of the ring). On Puente Real: the footpath on the deck's outer edge and the two oncoming lanes. Narrow old-town streets narrow the lanes (to 1.2 m at the least) rather than dropping one; a one-lane street too narrow for its pavements becomes a shared street of three lanes without traffic.
- **Lanes are continuous.** Lane i stays lane i all round the lap: nothing ends, begins or merges, and the runner is never moved sideways except by a smooth blend where a street's lanes sit a little elsewhere (a car lane becoming a pavement, a ring, a street shifted off a wall); the blends keep the sideways carry under 2.5 m/s and lie on the street side of every ring.
- **Guide arrows:** before every bend sharper than a gentle curve, and at every roundabout entry and exit, sun-yellow chevrons stand on the outside of the turn pointing the way. Nothing is painted on a carriageway to guide the runner: a painted arrow there would contradict the traffic (issue #47). Wrong exits are closed with barriers.
- **The other direction's lanes** of a two-way street (traffic going the runner's way) are set off by a solid double line.
- **Obstacles pop from the background**: saturated colour, contact edge, a crisp shadow and rim light against the calmer, matte city.

## Interface

Flat, minimal, confident. The receipt ("La cuenta") on the game-over screen is the reference for charm: keep it as it is.

- **Surfaces:** flat panels, no gradients, no glows, no bevels, no drop shadows beyond one soft `0 4px 16px rgba(31,35,40,.10)`. Day panels are white `#FFFFFF` with ink text; over the 3D scene the HUD uses compact ink `#1F2328` chips at 92% opacity with cream text.
- **Colour:** ink, white, cream `#FFF8E7`, and sun yellow for exactly one primary action per screen. Danger red only for danger. The minimap uses the world's map colours (land, water, park, stone tokens).
- **Type:** the system stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, "Segoe UI", Roboto, system-ui, sans-serif`). Weights 800 for titles and numbers, 600 for labels, 400 for body. Sentence case. No outlined or tilted lettering except the logo.
- **Shape:** radius 12 for cards, 999 for chips and buttons, 44 px minimum control height, 8-point spacing.
- **Logo:** "Badajoz Surfers" as a flat wordmark: ink or white letters with a single sun-yellow element (the acorn), subtitle "Escapa tras hacer un simpa" in a small label.
- **Icons:** one stroke weight, single colour, no emoji.
- **HUD:** score top right, zone and street top left, letters top centre, minimap bottom left. Nothing else is permanent. Toasts are one line, one at a time, and never cover the runner. Hazards (oncoming traffic) are announced by the horn and a red line on the top edge only, never by a text notice (issue #47).
- **Motion:** 150 ms for hovers, 200–250 ms slide or fade for panels, no bouncing.
- **Copy:** Spanish from Spain, tú, short. Numbers in Spanish format.

## Budget

A steady 60 fps on a laptop. Measure with `/gallery.html?view=citystats&quality=<0-3>` (whole lap from the chase camera, every pass counted, the shadow pass's share, GPU-synced frame time) and in the game with `__game.debug.stats()`. Measured figures: `docs/feedback/47-review/art/README.md` and, after the facade depth and Plaza Alta of #47, `docs/feedback/47-review/art-2/README.md`.

- **Passes:** the sun's shadow map, the scene once into a 4x multisampled target with a depth texture, plus **one** full-screen pass (edges, grade and sRGB encoding). The canvas itself is not antialiased.
- **Shadow map:** one, for the sun, following the camera. The shadow pass draws proxies in 100 m tiles for the permanent buildings and trees (never the big merged tiles), chunk detail, landmarks and what moves; ground never casts. About 19 calls and 13k triangles on average, 33 and 38k at worst.
- **No** normal buffer, no second scene render, no environment map.
- **Draw calls and triangles** of the scene pass stay where Toon had them. Detail (windows, shop fronts, arches, paving) goes into the existing merged meshes, textures and shaders, never into new materials per object.
- **No shader compiles during a run**: one output colour space for every frame and every compile (linear; the last pass encodes sRGB), and the sun casts shadows from the first frame, so `programsSinceReady` stays 0 whatever the quality level does.
- **Quality levels** (the engine's governor, or `?quality=` to pin): 0 full (2048² shadow map over 110 m); 1 and 2 lower pixel ratio, city detail and shadow reach (2048² over 90 m, 1024² over 76 m); 3 no shadow map (full blob shadows) and no edges. No level change compiles a shader.

## Checklist for a change

- Does it use only palette colours, through Lambert materials (faceted by default)?
- Can the player still tell runnable from not runnable, and where the route goes next? Is paint free of edges?
- Is sun yellow still reserved for bellotas, the primary action and guide arrows?
- Does it look finished at night as well as by day?
- Does it hold 60 fps at the heaviest spot, with `programsSinceReady` at 0?

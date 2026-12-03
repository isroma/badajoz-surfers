# Art style after the playtest of 3 December 2026 (#47, item 7)

The owner's brief: clean faceted low-poly geometry with visible polygon faces; matte plaster, warm terracotta, ochre stone, faceted cobble and paving blocks; bright sunlit Mediterranean daylight, a clean blue sky gradient, soft sun rays, crisp ground shadows; collectibles and hazards high-contrast.

All images are 1400 × 788, captured headless with `tools/capture.mjs` (chase camera of the gallery, `view=city&s=<m>&cam=chase`, and stepped game frames `game:s=<m>`). "before" is `main` at a26fe9d (the Toon look of #53), "after" is this branch.

## Decisions

**Shading: faceted Lambert, no cel bands.** The cel bands gave every lit face the same tone, which hid the facets the brief asks for. Every face is now lit by plain Lambert on its own flat normal (`flatShading` on every city material, tree crowns included), so a crown or a hip roof shows its faces. The shade is a mostly neutral sky fill, lifted on walls and undersides, with a little cool sky light added on top: plaster in the shade stays light and leans cool instead of turning olive or brown (a blue fill multiplied into ochre plaster made it khaki in the first round). By night the fill keeps its blue and colours fade towards grey, so walls read cool blue-grey against warm windows and lamp pools; figures, vehicles and pickups keep their colours.

**Edges: soft contact lines, no ink.** Compared at Plaza Alta and Sinforiano with the three looks of the final pass (`gallery.html?view=city&...&edges=none|soft|ink`):

| none | soft (chosen) | ink (old outlines) |
| --- | --- | --- |
| ![](edges-none-plaza-alta.jpg) | ![](edges-soft-plaza-alta.jpg) | ![](edges-ink-plaza-alta.jpg) |
| ![](edges-none-sinforiano.jpg) | ![](edges-soft-sinforiano.jpg) | ![](edges-ink-sinforiano.jpg) |

Ink lines read as a drawing on top of a faceted, sunlit model; with no edge at all, kerbs and barriers lose their silhouette against same-coloured ground. "Soft" keeps the depth test of the old pass but darkens the colour underneath by about a quarter instead of drawing ink, and fades out between 40 and 110 m. Light and shadow do the rest.

**Shadows: one tight shadow map following the camera, proxies for the static city.**
- The sun casts a 2048² PCF shadow map (three's, five hardware-filtered taps, soft-edged and crisp) over a square of 110 m a little ahead of the camera, snapped to whole texels in the light's view so edges never crawl; the lookup fades out towards the square's edge.
- Buildings and trees within 45 m of the route cast through **proxies** (a prism per footprint, a 20-face crown and a trunk per tree) in 100 m tiles that only the shadow camera renders (layer 1). The big merged tiles the scene pass draws cast nothing, so the shadow pass draws only a few small meshes. Ground (terrain, street network, road surfaces, roundabouts) never casts.
- Route chunk detail (furniture, relief, lamps), landmarks, vehicles, pickups, the runner and the waiter cast directly.
- Per quality level: 0 2048² over 110 m; 1 2048² over 90 m; 2 1024² over 76 m; 3 no shadow map (not updated, intensity 0) and the full blob shadows. The sun keeps `castShadow` from the first frame, so no level change compiles a shader (`programsSinceReady` 0 in every game frame below). Blobs stay as a faint contact shade under what moves at levels 0–2.

## Cost

`gallery.html?view=citystats` (whole lap from the chase camera, every pass counted), Apple M5 Pro, 1400 × 788:

| | worst calls | worst triangles | avg calls | avg triangles | frame worst / avg |
| --- | --- | --- | --- | --- | --- |
| quality 0, before | 109 | 171k | 75 | 113k | 2.5 / 1.9 ms |
| quality 0, after | 133 (+22 %) | 206k (+20 %) | 99 (+32 %) | 130k (+15 %) | 2.9 / 1.5 ms (3.6 / 2.7 in another run) |
| of which the shadow pass | 33 | 38k | 19 | 13k | |
| quality 3, before | 93 | 164k | 66 | 108k | 2.1 / 1.4 ms |
| quality 3, after | 97 (+4 %) | 169k (+3 %) | 69 (+5 %) | 111k (+3 %) | 2.4 / 0.9 ms (2.5 / 2.0 in another run) |

Frame times on this machine vary a lot from run to run; the call and triangle counts are stable.

The growth at quality 0 is the shadow pass (the stated reason: crisp ground shadows were asked for). Without it the scene pass is within budget (worst about 100 calls and 168k triangles). Quality 3 grows by the sky's cloud mesh, the potted orange trees and the chunk meshes split by shadow role. The ground patterns and the new light model add no draw call or triangle; they are fragment work (a 3 × 3 cell search on paved ground).

## Before and after, chase camera

| place | before (day) | after (day) | before (night) | after (night) |
| --- | --- | --- | --- | --- |
| Puente Real start, 50 m | ![](before-puente-real-day.jpg) | ![](after-puente-real-day.jpg) | ![](before-puente-real-night.jpg) | ![](after-puente-real-night.jpg) |
| Sinforiano, 1,430 m | ![](before-sinforiano-day.jpg) | ![](after-sinforiano-day.jpg) | ![](before-sinforiano-night.jpg) | ![](after-sinforiano-night.jpg) |
| Avenida de Europa, 3,300 m | ![](before-av-europa-day.jpg) | ![](after-av-europa-day.jpg) | ![](before-av-europa-night.jpg) | ![](after-av-europa-night.jpg) |
| Paseo San Francisco, 3,480 m | ![](before-paseo-san-francisco-day.jpg) | ![](after-paseo-san-francisco-day.jpg) | ![](before-paseo-san-francisco-night.jpg) | ![](after-paseo-san-francisco-night.jpg) |
| Calle San Juan, 4,000 m | ![](before-calle-san-juan-day.jpg) | ![](after-calle-san-juan-day.jpg) | ![](before-calle-san-juan-night.jpg) | ![](after-calle-san-juan-night.jpg) |
| Plaza Alta, 4,235 m | ![](before-plaza-alta-day.jpg) | ![](after-plaza-alta-day.jpg) | ![](before-plaza-alta-night.jpg) | ![](after-plaza-alta-night.jpg) |
| Alcazaba wall, 4,330 m | ![](before-alcazaba-wall-day.jpg) | ![](after-alcazaba-wall-day.jpg) | ![](before-alcazaba-wall-night.jpg) | ![](after-alcazaba-wall-night.jpg) |
| Puente de Palmas, 5,400 m | ![](before-puente-palmas-day.jpg) | ![](after-puente-palmas-day.jpg) | ![](before-puente-palmas-night.jpg) | ![](after-puente-palmas-night.jpg) |
| Avenida de Elvas, 7,200 m | ![](before-avenida-elvas-day.jpg) | ![](after-avenida-elvas-day.jpg) | ![](before-avenida-elvas-night.jpg) | ![](after-avenida-elvas-night.jpg) |

## In the game (obstacles, pickups, quality levels)

| | before | after |
| --- | --- | --- |
| Bridge, 300 m, quality 0 | ![](before-game-bridge-q0.jpg) | ![](after-game-bridge-q0.jpg) |
| Sinforiano, 1,500 m, quality 0 | ![](before-game-sinforiano-q0.jpg) | ![](after-game-sinforiano-q0.jpg) |
| Sinforiano, quality 3 | ![](before-game-sinforiano-q3.jpg) | ![](after-game-sinforiano-q3.jpg) |
| Casco, 4,180 m, quality 0 | ![](before-game-casco-q0.jpg) | ![](after-game-casco-q0.jpg) |
| Avenida de Elvas, 7,000 m | ![](before-game-elvas-q0.jpg) | ![](after-game-elvas-q0.jpg) |
| Sinforiano at night | ![](before-game-sinforiano-night.jpg) | ![](after-game-sinforiano-night.jpg) |
| Calle San Juan at night | ![](before-game-casco-night.jpg) | ![](after-game-casco-night.jpg) |

Quality 1 and 2 (after): ![](after-game-sinforiano-q1.jpg) ![](after-game-sinforiano-q2.jpg)

The start of the run after merging #64 (sign on the pavement, riverside street): ![](after-game-start-s5.jpg) ![](after-start-s5-day.jpg) ![](after-start-s25-day.jpg)

Another narrow old-town street, Calle San Juan at 4,100 m: ![](after-narrow-s4100-day.jpg) ![](after-narrow-s4100-night.jpg)

## Not done, not verified

- The ground patterns are keyed by the vertex colour of up-facing faces (the palette's runnable, pavement, road and grass colours), because the street meshes belong to the lanes work. Paving is in world space, so slabs do not follow a street's direction (the irregular stones hide it). A per-vertex surface kind and a street-direction attribute on the ground meshes would let paving align with the street and tell old-town setts from modern slabs.
- No new cornices or balcony depth on the extruded blocks (the relief near the route already has balconies); roofs are as before, in the warmer terracotta.
- Real-time smoothness, shadow shimmer in motion and a weak laptop or phone: all frames are stepped headless captures on an M5 Pro.

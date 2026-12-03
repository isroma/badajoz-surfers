# Toon applied to the whole game (issue #46)

The owner chose **Toon** on 3 December. This is the look applied to the whole lap and the game, after the prototype in `../README.md`. The design rules are in `docs/design.md`.

- `before/`: the game as it was (the flat style), captured from the art-style proposal branch with `EXTRA="&style=current"`, on the route of 28 November.
- `after/`: the views with Toon, on the current route (after #51: running against the traffic, lap 7898 m). The places are the same streets, but positions along the lap moved a little and the runner now runs on the left, so before and after frame the same place, not the same pixels. The game frames are at the coordinator's check points: the bridge (`s=300`), a clockwise ring pass (`s=505`), Sinforiano, Plaza Alta (`s=4180`), a fence funnel approach (`s=4850`), and two night frames.

All images are 1400 × 788, device pixel ratio 1, headless Chrome on an Apple M5 Pro (ANGLE/Metal), captured with `node tools/capture.mjs <dev-server> docs/proposals/art-style/toon-applied/after` (see the script for the matrix: 14 places round the lap by day and night, close and aerial views of the three proposal places, and five game frames stepped with `__game.debug`).

## The lap, by day and by night

| Place | Before, day | After, day | Before, night | After, night |
| --- | --- | --- | --- | --- |
| Puente Real | ![](before/bridge-day.jpg) | ![](after/bridge-day.jpg) | ![](before/bridge-night.jpg) | ![](after/bridge-night.jpg) |
| First roundabout | ![](before/first-roundabout-day.jpg) | ![](after/first-roundabout-day.jpg) | ![](before/first-roundabout-night.jpg) | ![](after/first-roundabout-night.jpg) |
| Sinforiano Madroñero | ![](before/sinforiano-mid-day.jpg) | ![](after/sinforiano-mid-day.jpg) | ![](before/sinforiano-mid-night.jpg) | ![](after/sinforiano-mid-night.jpg) |
| Sinforiano, last roundabout | ![](before/sinforiano-day.jpg) | ![](after/sinforiano-day.jpg) | ![](before/sinforiano-night.jpg) | ![](after/sinforiano-night.jpg) |
| End of Valdepasillas | ![](before/valdepasillas-end-day.jpg) | ![](after/valdepasillas-end-day.jpg) | ![](before/valdepasillas-end-night.jpg) | ![](after/valdepasillas-end-night.jpg) |
| San Francisco | ![](before/san-francisco-day.jpg) | ![](after/san-francisco-day.jpg) | ![](before/san-francisco-night.jpg) | ![](after/san-francisco-night.jpg) |
| Plaza de Minayo | ![](before/plaza-minayo-day.jpg) | ![](after/plaza-minayo-day.jpg) | ![](before/plaza-minayo-night.jpg) | ![](after/plaza-minayo-night.jpg) |
| Plaza de España | ![](before/plaza-espana-day.jpg) | ![](after/plaza-espana-day.jpg) | ![](before/plaza-espana-night.jpg) | ![](after/plaza-espana-night.jpg) |
| Plaza Alta | ![](before/plaza-alta-day.jpg) | ![](after/plaza-alta-day.jpg) | ![](before/plaza-alta-night.jpg) | ![](after/plaza-alta-night.jpg) |
| Alcazaba | ![](before/alcazaba-day.jpg) | ![](after/alcazaba-day.jpg) | ![](before/alcazaba-night.jpg) | ![](after/alcazaba-night.jpg) |
| Puerta de Palmas | ![](before/puerta-palmas-day.jpg) | ![](after/puerta-palmas-day.jpg) | ![](before/puerta-palmas-night.jpg) | ![](after/puerta-palmas-night.jpg) |
| Puente de Palmas | ![](before/puente-palmas-day.jpg) | ![](after/puente-palmas-day.jpg) | ![](before/puente-palmas-night.jpg) | ![](after/puente-palmas-night.jpg) |
| Margen derecha | ![](before/margen-derecha-day.jpg) | ![](after/margen-derecha-day.jpg) | ![](before/margen-derecha-night.jpg) | ![](after/margen-derecha-night.jpg) |
| Elvas roundabout | ![](before/elvas-roundabout-day.jpg) | ![](after/elvas-roundabout-day.jpg) | ![](before/elvas-roundabout-night.jpg) | ![](after/elvas-roundabout-night.jpg) |

## Close and aerial

| | Before | After |
| --- | --- | --- |
| Bridge, close | ![](before/bridge-close.jpg) | ![](after/bridge-close.jpg) |
| Bridge, close, night | ![](before/bridge-close-night.jpg) | ![](after/bridge-close-night.jpg) |
| Bridge, aerial | ![](before/bridge-aerial.jpg) | ![](after/bridge-aerial.jpg) |
| Sinforiano, close | ![](before/sinforiano-close.jpg) | ![](after/sinforiano-close.jpg) |
| Sinforiano, close, night | ![](before/sinforiano-close-night.jpg) | ![](after/sinforiano-close-night.jpg) |
| Sinforiano, aerial | ![](before/sinforiano-aerial.jpg) | ![](after/sinforiano-aerial.jpg) |
| Plaza Alta, close | ![](before/plaza-alta-close.jpg) | ![](after/plaza-alta-close.jpg) |
| Plaza Alta, close, night | ![](before/plaza-alta-close-night.jpg) | ![](after/plaza-alta-close-night.jpg) |
| Plaza Alta, aerial | ![](before/plaza-alta-aerial.jpg) | ![](after/plaza-alta-aerial.jpg) |

## In the game

| | Before | After |
| --- | --- | --- |
| Sinforiano | ![](before/game-sinforiano.jpg) | ![](after/game-sinforiano.jpg) |
| Sinforiano, night | ![](before/game-sinforiano-night.jpg) | ![](after/game-sinforiano-night.jpg) |
| Old town, night | ![](before/game-casco-night.jpg) | ![](after/game-casco-night.jpg) |
| Puente Real | ![](before/game-bridge.jpg) | ![](after/game-bridge.jpg) |
| Ring pass (clockwise) | | ![](after/game-ring.jpg) |
| Plaza Alta | | ![](after/game-plaza-alta.jpg) |
| Fence funnel approach | | ![](after/game-fence.jpg) |

## Cost

Whole lap from the chase camera every 50 m (`/gallery.html?view=citystats&quality=<q>`, both passes counted), on the current route. Before is `main` after #51 (the flat style, direct render to an antialiased canvas; its gallery has no quality levels). Frame time is GPU-synced (median of five frames each ended by a one-pixel read) on a much faster machine than the target laptop, and noisy at this scale: read it as relative cost.

| | Worst calls | Worst triangles | Average calls / triangles | Full-screen passes | Shadow map | Frame avg / worst |
| --- | --- | --- | --- | --- | --- | --- |
| Before (`main`, flat) | 103 | 149k | 71 / 79k | 0 | no | not measured |
| Toon, quality 0 | 107 | 152k | 74 / 83k | 1 (outlines) | no | 0.9 / 2.5 ms |
| Toon, quality 1 | 101 | 149k | 73 / 82k | 1 (outlines) | no | 0.9 / 2.5 ms |
| Toon, quality 2 | 94 | 146k | 69 / 80k | 1 (outlines) | no | 1.6 / 2.6 ms |
| Toon, quality 3 | 90 | 145k | 65 / 78k | 1 (copy, no outlines) | no | 1.5 / 2.1 ms |

In the game at San Francisco (`?s=2800`, 300 frames stepped at 60 Hz, then `__game.debug.stats()`):

| Quality | `main` calls / triangles | Toon calls / triangles | `programsSinceReady` (both) |
| --- | --- | --- | --- |
| 0 | 112 / 141k | 116 / 150k | 0 |
| 1 | 106 / 140k | 110 / 148k | 0 |
| 2 | 102 / 139k | 107 / 165k (traffic in view differed) | 0 |
| 3 | 99 / 138k | 102 / 146k | 0 |
| 0, night | 117 / 161k | 122 / 169k | 0 |

One extra call is the outline pass; the others (up to about five) are the shop-window glass, one windows-material mesh per chunk with shops, so shops can glow at night. Shop fronts, arches and the rounder crowns of the trees along the route (80 faces instead of 20) add about 4k triangles on average.

`programsSinceReady`: on `main`, a run starting at Sinforiano, Plaza Alta, the fence funnel or the old town compiled one program after the prewarm (the vehicle paint of parked cars, first met in a chunk streamed in mid-run). The city prewarm now compiles every shared material once, so it is 0 at all seven game check points, by day and by night. Quality changes only switch a uniform, so they never compile a shader.

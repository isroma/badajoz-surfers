# Toon applied to the whole game (issue #46)

The owner chose **Toon** on 3 December. This is the look applied to the whole lap and the game, after the prototype in `../README.md`. The design rules are in `docs/design.md`.

- `before/`: the game as it was (the flat style), captured from the art-style proposal branch with `EXTRA="&style=current"`.
- `after/`: the same views with Toon.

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
| Puente Real | ![](before/game-bridge.jpg) | ![](after/game-bridge.jpg) |
| Sinforiano | ![](before/game-sinforiano.jpg) | ![](after/game-sinforiano.jpg) |
| Old town | ![](before/game-casco.jpg) | ![](after/game-casco.jpg) |
| Sinforiano, night | ![](before/game-sinforiano-night.jpg) | ![](after/game-sinforiano-night.jpg) |
| Old town, night | ![](before/game-casco-night.jpg) | ![](after/game-casco-night.jpg) |

## Cost

Whole lap from the chase camera every 50 m (`/gallery.html?view=citystats&quality=<q>`, both passes counted). Before is the flat style (direct render to an antialiased canvas). Frame time is GPU-synced (median of five frames each ended by a one-pixel read) on a much faster machine than the target laptop: read it as relative cost.

| | Worst calls | Worst triangles | Average calls / triangles | Full-screen passes | Shadow map | Frame avg / worst |
| --- | --- | --- | --- | --- | --- | --- |
| Before (flat) | 104 | 146k | 70 / 77k | 0 | no | 1.4 / 2.2 ms |
| Toon, quality 0 | 110 | 147k | 74 / 77k | 1 (outlines) | no | 1.6 / 2.3 ms |
| Toon, quality 1 | 109 | 144k | 73 / 76k | 1 (outlines) | no | 0.9 / 2.7 ms |
| Toon, quality 2 | 98 | 141k | 69 / 74k | 1 (outlines) | no | 0.9 / 2.2 ms |
| Toon, quality 3 | 93 | 139k | 65 / 72k | 1 (copy, no outlines) | no | 0.8 / 2.0 ms |

The frame times are noisy at this scale (the same build measured 0.9 ms average on an earlier run); the before column was measured without quality levels (the flat gallery ignored them).

In the game at San Francisco (`?s=2950`, 300 frames stepped at 60 Hz, then `__game.debug.stats()`):

| Quality | Before calls / triangles | After calls / triangles | `programsSinceReady` after |
| --- | --- | --- | --- |
| 0 | 114 / 155k | 118 / 156k | 0 |
| 1 | 110 / 148k | 114 / 148k | 0 |
| 2 | 106 / 147k | 110 / 148k | 0 |
| 3 | 102 / 146k | 106 / 146k | 0 |
| 0, night | 132 / 178k | 136 / 179k | 0 |

One extra call is the outline pass; the others (up to about five at the old-town start) are the shop-window glass, one windows-material mesh per chunk with shops, so shops can glow at night. Shop fronts and arches add about 1k triangles at the heaviest spots. Quality changes only switch a uniform, so they never compile a shader.

`programsSinceReady` is 1 when a run starts at the old-town start (`?s=4300`), before and after this change alike: one vehicle-paint program variant is not covered by the engine's prewarm there. It is not caused by the look; it is left for the engine's prewarm (src/game).

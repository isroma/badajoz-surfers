# Issue #47, owner playtest 4 December: road markings and ground (items 11–14)

Gallery views (`/gallery.html?view=city&s=<m>&cam=map|chase|aerial&h=<m>`) and game frames
(`/?nopause=1&invincible=1&autostart=1&seed=1&s=<m>`, stepped with `__game.debug`): `-before` on
`main` at f5198b6, `-after` on this branch. The number in each name is about where the view is.

| What | Files |
| --- | --- |
| Arrows round all 13 rings (map; ring-lane arrows used to point the runner's way, against the ring traffic) | `ring-<s>-map-*` for s 554, 837, 1199, 1509, 1827, 2518, 3129, 3652, 5060, 5772, 6295, 6814, 7368 |
| Every lane-composition change on the lap (map and chase from 14 m before; table in `../lanes/README.md`) | `comp-<s>-map-*`, `comp-<s>-chase-*` for s 2540, 2892, 3122, 3136, 3446, 3646, 3658, 3824, 4604, 5032, 5088, 5758, 5786, 6258 |
| Avenida Miguel Celdrán Matute towards Plaza Conquistadores (the owner's screenshot: yellow arrows, slabs across the asphalt, the left band over open pavement) | `celdran-2870-chase-*`, `celdran-2880-map-*`, `celdran-2860-game-*` |
| Puerta de Palmas: Plaza de los Reyes Católicos ring, the gate, Avenida Entrepuentes, the bridge head (map, aerial both ways, chase before and through the gate, night, game) | `palmas-5110-map-*`, `palmas-5110-aerial-*`, `palmas-5130-aerial-back-*`, `palmas-5100-chase-*`, `palmas-5125-chase-*`, `palmas-5100-night-*`, `palmas-5080-game-*` |
| Plaza Alta (the corridor along the arcades, barriers before a café terrace) | `plaza-alta-4250-chase-*`, `plaza-alta-4250-map-*`, `plaza-alta-aerial-*`, `plaza-alta-4230-game-*` |

Pavement-lane crossings (ring arms, side-street mouths) show in the ring and composition maps:
the zebras under the left lane at every ring arm it crosses, and e.g. `comp-2540-map-*`.

`?view=citystats` (quality 0, whole lap): before worst calls 135 / tris 221k, average calls 103 / tris 140k; after worst calls 135 / tris 220k, average calls 103 / tris 140k (build worst 6.2 ms, average 1.8 ms).

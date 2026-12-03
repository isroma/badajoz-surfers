# Issue #47: three lanes everywhere and clear lane borders

Game frames (`?nopause=1&invincible=1&autostart=1&seed=7&s=<m>`, 240 frames stepped at 60 Hz with
`__game.debug`, quality 0), all under the art of #65: `-before` on `main` at 1b0c72f, `-after` on
this branch. The number in each name is about where the runner is (the HUD shows the exact distance).

| Place | Files |
| --- | --- |
| Avenida Enrique Segura Otaño by Avenida de Huelva (the funnel the owner named: two lanes before, now a pavement either side of the one car lane) | `huelva-2900-*`, `huelva-2960-*`, `night-huelva-2960-*` |
| Puente Real (footpath + two oncoming lanes; the band on the deck edge and by the cable plane) | `puente-real-330-*`, `night-puente-real-330-*` |
| Old town: Calle San Juan (three 1.2 m pedestrian lanes), Calle San Atón (shared street, three lanes) | `oldtown-sanjuan-4000-*`, `night-sanjuan-4000-*`, `oldtown-sanaton-4490-*` |
| Roundabouts: Puente Real (3 lanes), Plaza de los Reyes Católicos (one-lane ring: two narrow ring lanes) | `ring-puente-real-560-*`, `ring-reyes-5040-*` |
| Pedestrian: Paseo de San Francisco, Puente de Palmas | `ped-paseo-3520-*`, `ped-palmas-5470-*` |
| Avenida Adolfo Díaz Ambrona, one-lane carriageway: the median strip is the third lane | `diaz-median-6040-*` |

## The ground under a lane that crosses a carriageway (review fix)

Gallery views (`/gallery.html?view=city&s=<m>&cam=map&h=<m>`, `cam=chase`, `cam=aerial`), both
on this branch: `-before` with the albero lane colour drawn wherever a pavement lane blends, `-after`
with the carriageway kept as asphalt there (junctions.ts).

| Place | Files |
| --- | --- |
| Plaza de la Constitución, entered from Enrique Segura Otaño (shifted 2.4 m off its wall) | `fix-constitucion-map-3115-*`, `fix-constitucion-chase-3110-*` |
| Avenida Adolfo Díaz Ambrona where the median ends before the 6258 m ring | `fix-diaz-ring-map-6245-*`, `fix-diaz-ring-chase-6240-*` |
| Other rings where the rule changed the ground: Plaza Minayo, Plaza de los Reyes Católicos, the 5758 m ring | `fix-minayo-map-3650-*`, `fix-reyes-map-5050-*`, `fix-ring5758-map-5765-*` |
| Puente Real deck start: road pieces now end at the deck, so s 19–50 is drawn as bridge (no hedge or median lamp there) | `fix-deck-start-aerial-40-*`, `fix-deck-start-chase-20-*` |

## The end of the lap and the seam

`tour-<s>-sheet.jpg`: gallery chase camera in each of the three lanes every 30 m from 7440 m through
the seam (7898 m = 0) to 80 m into lap 2 (rows: positions, columns: lanes 0, 1, 2).

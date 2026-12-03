# Issue #47: three lanes everywhere and clear lane borders

Game frames (`?nopause=1&invincible=1&autostart=1&seed=7&s=<m>`, 240 frames stepped at 60 Hz with
`__game.debug`, quality 0), `-before` on `main` at a26fe9d, `-after` on this branch. The number in
each name is about where the runner is (the HUD shows the exact distance).

| Place | Files |
| --- | --- |
| Avenida Enrique Segura Otaño by Avenida de Huelva (the funnel the owner named: two lanes before, now a pavement either side of the one car lane) | `huelva-2900-*`, `huelva-2960-*`, `night-huelva-2960-*` |
| Puente Real (footpath + two oncoming lanes; the band on the deck edge and by the cable plane) | `puente-real-330-*`, `night-puente-real-330-*` |
| Old town: Calle San Juan (three 1.2 m pedestrian lanes), Calle San Atón (shared street, three lanes) | `oldtown-sanjuan-4000-*`, `night-sanjuan-4000-*`, `oldtown-sanaton-4490-*` |
| Roundabouts: Puente Real (3 lanes), Plaza de los Reyes Católicos (one-lane ring: two narrow ring lanes) | `ring-puente-real-560-*`, `ring-reyes-5040-*` |
| Pedestrian: Paseo de San Francisco, Puente de Palmas | `ped-paseo-3520-*`, `ped-palmas-5470-*` |
| Avenida Adolfo Díaz Ambrona, one-lane carriageway: the median strip is the third lane | `diaz-median-6040-*` |

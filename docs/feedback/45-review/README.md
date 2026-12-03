# Issue #45 review: city modelling audit

Images 01–09 are before (left) and after (right), gallery chase camera (`/gallery.html?view=city&s=<m>`, `&lap=2` for night). 10–12 are after only (10 gallery, 11–12 the game).

## What was wrong and what changed

| Finding | Cause | Change |
| --- | --- | --- |
| Domino's (1,461 m): blank wall, no sign, no terrace (01, 02, 10) | Since the runner moved to the other carriageway (#40), that block is 33 m from the route; façade detail stopped at 30 m | Ground floors, signs and accents reach every façade facing the route within 45 m |
| Old town, day and night: big blank (dark at night) ground floors (03, 04, 08, 12) | In streets under 4 m wide the façade is within 2 m of the route's centre line, and the facing test rejected anything under 2 m | Facing is the real angle and distance to the route; every façade facing it gets doors and windows (one in three lit at night) or shop fronts on the wider streets |
| Ayuntamiento: plain white box (05, 06) | Its windows were an atlas tile the flat style dropped | The window sheet on the upper floors, tall ground-floor windows lit at night, a plinth and a cornice |
| Cathedral: long blank stone walls (05) | Slits and buttresses only on walls over 10 m | Plinth and string course on every wall, a high and a low slit in every bay |
| Teatro López de Ayala: blank wall on the Paseo (07) | Its neighbour is replaced by the templete model, but still counted as a party wall | Only drawn buildings make party walls; a party wall is one shared along its whole length |
| Hospital Provincial (3,560 m): windowless block | `historic=building` was read as a stone monument | Only monuments (gates, walls, towers) are bare stone |
| Shop fronts and terraces floating or buried beside the coarse terrain | Buildings away from the route stood on the LiDAR ground under the footprint, which the 20 m terrain mesh does not follow | One rule for a wall's foot (`ctx.baseAt`): the route's pavement beside the route, the drawn ground elsewhere; everything against the wall uses it |
| Terraces inside trees, on streets, on the wrong ground | Placed across the route from the bar, checked only against carriageways | Tables along the bar's own façade, each checked against lanes, streets, buildings, trees and the drawn surface (`terraceSpots`, tested in `props-clearance.test.ts`) |

## What remains, with position

- Arch piers under the Plaza Alta passage, 4,254 m: plain walls (real arches have plain piers).
- Alcazaba walls along Avenida Joaquín Costa (4,700–4,800 m) and the tapial walls after the Puente de Palmas (about 5,685 m): blank by design; they are the landmark walls, not buildings.
- Exposed party walls (medianeras) above lower neighbours: blank, as in the real city (93 route-facing walls within 25 m, mostly 4,000–4,250 m and 5,000–5,100 m).
- A 57 m garden wall lower than a storey at 4,708–4,730 m (right): no openings.
- The theatre's windows come from the residential window sheet: correct in place, generic in look (a style question for the art direction, not the model).

Not covered in the first pass: a tour of every runnable lane every 30 m (done in the second pass below). The audit was every 125 m in the centre lane by day, every 125 m at night through the old town, plus a scan of every route-facing wall within 25 m for the rules above.

## Second pass: the full audit

How: `TOUR=30 node tools/capture.mjs <dev-server> <dir>` opens the gallery chase camera once and captures every runnable lane every 30 m (`window.__cityGo(s, lat)` moves the camera without a reload); `LAP=2 TOUR=90` did the night lap. 733 frames by day (s = 0–7,890, every lane; one frame, s = 5,610 lane 2, was lost), 246 at night (every 90 m), all on the code before this pass. Every frame was looked at on contact sheets (3 lanes × 4 positions). A selection of sheets is in `pass-2/audit/`; before/after pairs (game area, gallery chase camera) are in `pass-2/`.

### Fixed in this pass

| Finding (position) | Cause | Change | Image |
| --- | --- | --- | --- |
| Short skirt where a wall meets lower ground beside it (theatre block on the Paseo, 3,480–3,530 m right; plazas and side streets generally) | The foot of a wall was the route's pavement for every building within 22 m, the terrain for the rest | One `surfaceAt(x, z)`: the height of what is drawn there (route carriageway or pavement, junction ground, side streets and plazas read back from the network meshes on a 1 m raster, else the terrain). Every wall corner stands on it 0.5 m out in front; floors are level above the highest foot on the side facing the route; doors, shop fronts, signs and terraces use the wall's own foot. Replaces the 22 m split (`baseAt`, `streetGround`) | 01 |
| Hornabeque del Puente de Palmas (5,640–5,810 m) drawn as loose orange slabs at angles, with merlons | Every OSM city wall was drawn as a tapial curtain with merlons, each 5 m piece as two separate faces | Faces mitred at every bend and closed at the ends, so a wall is one curtain. One rule for the kind: a wall is the 17th-century bastioned front (masonry colour, a round cordon under the parapet, no merlons) when its OSM name says it is one of those works (baluarte, hornabeque, fuerte, revellín, Puerta de Trinidad) or all of it lies within 50 m of one; every other wall keeps the medieval tapial curtain (merlons, square towers, plus the joint of every second rammed-earth lift) | 02, 03, 07, 08 |
| Puente de Palmas: two lamps side by side on one refuge (5,280 m right, 5,340 m left, 5,550 m right) | The parapet lamps skipped a refuge only on one side of the period | Distance to the nearest refuge either way | 04 |
| Business signs overlapping each other (3,210 m right, five signs on one door) and the same business twice (Álvarez Buiza, 3,655 m left) | Every POI on the nearest façade, no check against the signs already there | A sign never overlaps one already on the same façade | 05, 06 |
| Signs and awnings were not checked against trees | — | The terraces' rule (no tree trunk within 1.6 m) now also applies to every awning bay and to every sign (checked 0.8 m in front). It currently removes no sign: no trunk is that close to a façade | — |

Budget (`?view=citystats`, quality 0, same machine): worst 108 calls / 173k triangles → 108 / 170k; average 75 / 112k → 75 / 111k. The permanent layer takes about 0.3 s longer to build (the surface raster).

### Not fixed, with position

Route surface, junctions and paint (issue #44's files, not touched here):
- **Fixed (issue #44 branch `fix/44-road-surface`):** lane lines and the double centre line run through zebra crossings: 750, 960, 1,260 (stripes also doubled at an angle), 1,440, 2,550, 3,360, 4,620, 4,770, 6,360 m. Lane paint stops at every zebra on the lap (41 places), duplicate OSM crossings draw one zebra, approach arrows move behind a zebra; zebras and edge lines on the carriageways the runner cannot use no longer flicker under the grey tint. Images in `docs/feedback/44-review/road-surface/` (1-*, 2-*).
- **Not fixed:** raised pale pavement slabs with odd outlines at junctions: 3,660 m (both sides), 4,290 m, 4,470 m right, 1,830 m left. Three different causes, all in the junction partition or the pedestrian network: at 1,830 m the junction's pavement band (the closed carriageway dilated by 2.4 m) sticks out beyond the runner's sidewalk as a strip that ends square, with a 0.4 m face down to the terrain; at 3,660 m (Minayo) the junction's raised pavement meets the flush pedestrian floor with a kerb along a wavy line; at 4,290 and 4,470 m (old town, no junction) side-street pedestrian floors in a paler tone meet the route floor.
- **Checked, not a defect:** sign post or lamp post on the off-route carriageway at the first roundabout (510 m lane 2, 570 m lane 2). At 510 m it is the keep-right sign on the median's nose; at 570 m the lamp stands on the island, 0.7 m inside its kerb (the placement rule allows ≥ 0.3 m; `dressing.ts`).
- Left over from #60 (not in the audit): **fixed:** terrain over the street on the outer side of the Montero arm (terrain now goes down under streets easing out of a junction; images 4-*). **Not fixed:** the pale fleck at the Universidad splitter tip is the terrain seen through a ~1 m triangular gap between two network road pieces just outside the junction's circle (1068.0, −159.4); not the circle clip and not the terrain height.

Buildings and façades (status after the third pass, below):
- Fixed in pass 3. Name signs that stand at an angle off the wall, on a short wall stepping out of the street line: Arzobispado de Mérida-Badajoz (3,780 m left), Iglesia de la … (4,110 m right). The sign's edge choice accepts walls up to ~70° from the route.
- Fixed in pass 3. Very long institution names make huge boards over the windows (Asociación de Familiares de Personas con Alzheimer…, 2,370 m left).
- Fixed in pass 3. Old town (3,990–4,170 m, 4,350–4,530 m): long walls whose plain albero ground band grows towards the low end of a sloping street (floors are level, the street is not); reads as a sloping line along the whole block. Real houses step; would need per-house splitting of long footprints.
- Fixed in pass 3. School yard wall (Colegio Salesiano, 2,190–2,280 m left): the railing is a solid dark slab.
- Checked in pass 3, not a defect. 3,990 m lane 1: a dark sheared quad at a wall foot (a door on a very short wall), to be checked.
- Fixed in pass 3. Plain arch piers of the passage out of Plaza Alta (4,248–4,254 m): flat whitewash piers and a square opening; not done in this pass (no reference photos found in time).
- Fixed in pass 3. The 57 m garden wall at 4,708–4,730 m (right): plain, now with the bastioned wall's cordon visible above it; not articulated in this pass.
- Wall kinds along the lap (check against the real walls). Tapial: the Alcazaba enclosure (OSM w96592131, 4,223–4,450 m) and the pieces round Plaza Alta and the Alcazaba gate (w584489095/096/097/098/099/100/106/092, w573719590/593, 4,223–4,466 m), w96839451 (4,588 m), the Joaquín Costa wall (w686918484, 4,700–4,760 m; tags only `barrier=city_wall`, `building=yes`, and 260–300 m from the OSM Alcazaba enclosure, so no tag or distance to the Alcazaba identifies it; it keeps tapial as on main) and the wall by the Puerta de Palmas (w558489980, 5,110–5,150 m). Bastioned: the Hornabeque (w405745678) and its pieces (w405745679, w405746274, w405838975, w405838976, w691740570), 5,658–5,810 m. Only the Hornabeque group changed kind against main. The lower pink band under the Joaquín Costa wall is a separate low building in front of it (the garden wall), not a base of the wall.
- The hornabeque is still a free-standing wall: the real one revets an earth-filled platform.

Props and camera:
- Fixed in pass 3 (it was the glass bank). Shrub inside a blue container (3,425 m right).
- Checked in pass 3, not a defect there; the rule fixed elsewhere. A tree crown passes into a façade (6,660 m left).
- The chase camera on the outer lanes passes through tree crowns and palm fronds near the kerb (1,470, 1,590, 1,950, 2,460 m) and under 2.85 m awnings in the narrow old town (3,720 m): a camera question, not a model defect.

Night (lap 2): nothing beyond the day list; lit windows, lamp pools and the old town read correctly.

## Third pass: buildings, walls, signs and dressing

Before (left, `main` at a3df306) and after (right) pairs, gallery chase camera, in `pass-3/`.

| Finding (position) | Cause | Change | Image |
| --- | --- | --- | --- |
| Plain piers and a square opening under the Arco del Peso, the passage out of Plaza Alta (4,248–4,254 m) | A passage was drawn as clipped piers with a flat slab over the street | Granite piers up to a granite impost at the springing (the clearance), both faces pierced by a round arch with a granite rim, a vault between them. Based on photos of Plaza Alta's arcades and the arch on Wikimedia Commons ("Plaza Alta, Badajoz, España, 2020-07-22, DD 31", "Plaza Alta de Badajoz desde El Arco del Peso"): granite piers with moulded imposts and round arches with granite voussoirs in whitewashed walls | 01, 02 (night) |
| 57 m garden wall lower than a storey, plain (4,708–4,730 m right) | It is the Joaquín Costa city wall's own OSM way (w686918484, `barrier=city_wall` + `building=yes`, a 1 m-wide outline), drawn a second time as a 2.5 m building in front of the curtain | A mapped city wall whose footprint is no thicker than the drawn curtain (2·area/perimeter ≤ 2.4 m) is drawn only as the wall; bastion platforms (4–14 m) stay buildings | 03 |
| Name sign at an angle on a short wall (Iglesia de la Purísima Concepción, 4,110 m right) | The church's POI sign took the nearest wall facing the route within ~70°, a short wall stepping out of the line, and repeated the church's own name board | Signs prefer a wall square to the route (within ~25°; an angled wall only when 8 m nearer, or for a name board when it is the only fit); a POI named like its building is not signed again. The Arzobispado board (3,780 m left) is on a wall in the street line (checked: square to the route, coplanar with it); it looked angled through its 9 m width and the bend, now a 7 m board | 04 |
| Oversized name board (2,370 m left) | Board width grew 0.32 m per letter (19 m, 3.6 m tall); long names shrank and ran off | Boards at most 7 m wide; a label that does not fit on one line wraps onto two | 05 |
| Old-town ground band growing along sloping blocks (3,990–4,170 m, 4,350–4,530 m) | Every wall's band ran from its foot up to the building's one ground-floor line (above the highest foot facing the route) | Each wall's band is level 3.8 m above its own higher foot (never above the building's line), and a sloping wall within 25 m of the route steps once per 0.8 m of drop (no step narrower than 6.4 m); the windows start at each step, door/window bays and balconies follow it | 09, 10 (night) |
| School railing a solid slab (2,190–2,280 m left) | Drawn as one dark box | Top and bottom rails, posts every 2.5 m and bars every 0.22 m | 06 |
| Shrub inside a container (3,425 m right) | Not a shrub: the green glass igloo of the recycling row, a bare dark-green dome | Drawn as a glass bank: drum, bell top, lifting knob, two mouths | 08 |
| Tree crown inside a façade (6,660 m left) | At 6,660 m the orange tree stands 4.4 m in front of the façade with a 2 m crown: it occludes the corner, it does not enter it. The rule was missing elsewhere: only trunks were kept out of footprints | A crown's radius is cut to the distance from its trunk to the nearest wall less 0.3 m (min 1 m; palms keep their fronds): 196 trees, 79 visibly near the route (e.g. 3,321 m) | 07 |
| Dark sheared quad at a wall foot (3,990 m lane 1) | Checked: a barred window 2 m from the camera, cut by the frame edge | Not a defect | — |

Budget (`?view=citystats`, quality 0, same machine): worst 109 calls / 171k triangles → 109 / 171k; average 75 / 113k → 75 / 113k. The stepped ground floors alone added up to 9k triangles in the worst views; stepping only walls within 25 m, one step per 0.8 m of drop, one base quad per wall and fewer segments on the arch and the glass bank bring it back to main.

Not fixed in this pass: the wall heights of w686918484 (two vertices read 8–9.7 m from the DSM, probably trees; the rest 2–2.6 m, so the real wall may be much lower than the 8 m tapial curtain drawn); the façade over the Arco del Peso has no windows; arcade piers of the Plaza Alta houses themselves are unchanged.

Sources for the walls: Ayuntamiento de Badajoz tourism guides and Wikipedia ([Alcazaba of Badajoz](https://en.wikipedia.org/wiki/Alcazaba_of_Badajoz): almohad, mostly tapial, rectangular towers and albarranas; [Badajoz bastioned enclosure](https://en.wikipedia.org/wiki/Badajoz_bastioned_enclosure): the hornabeque of 1658, two half-bastions and a curtain). The cordon and the lift joints are the usual features of those two kinds of wall, not confirmed for these walls by a photo.

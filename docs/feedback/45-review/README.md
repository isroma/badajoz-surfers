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

Not covered: a tour of every runnable lane every 30 m. The audit was every 125 m in the centre lane by day, every 125 m at night through the old town, plus a scan of every route-facing wall within 25 m for the rules above.

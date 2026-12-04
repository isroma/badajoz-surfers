# Junctions against the map (issue #47, playtest of 4 December 2026, item 1)

Map views (`gallery.html?view=city&s=<m>&cam=map&h=70`, north up) before and after, one pair per junction changed. Reference: OpenStreetMap's own rendering and the OSM ways in `tools/city/.cache`.

## María Auxiliadora × the BA-20 ring road (s 2496–2540, `rb-1647-1286`)

OSM's Avenida Juan Sebastián Elcano (BA-20) becomes Avenida Juan Pereda Pila / Antonio Masa Campos where Avenida María Auxiliadora ends. The ring there is a through-about (`junction=circular`): the trunk goes straight across the island as two one-way carriageways (ways 23308087, 23308090), the ring carries the turns, nine signalled crossings round it. The game drew a whole round island with a fountain and palms over them. `rb1647-2515-map-*.jpg`, `rb1647-2470-aerial-*.jpg`.

Rule: the pipeline exports every car way from one ring node to another across the island (`through`); the junction partition cuts it out of the island (2.5 m rounded corners, slivers become road); the ring's inner edge line, arrows, fountain, signs and ponds keep off it; lane dashes on it.

## Side-street mouths (every T or cross junction off a ring)

The route's raised pavement and kerb ran straight across every side street, and the side street's carriageway stopped at a barrier behind it. Rule (`src/art/city/mouths.ts`): where a street with a carriageway meets the route at 30° or more, outside a roundabout's domain, not on a deck, not into a plaza's paving and not the street the route turns into, the route's raised pavement, kerbs, hedges and props stop over the street's width (measured along the route where its axis crosses the pavement, plus 1.5 m at each end); the mouth is asphalt with kerb faces across its ends. A runner's flush pavement lane stays a lane across it, and the barrier and the lane band still close the exit. Where the street (or a link between the carriageways) crosses the route's median, the median gets a gap (not where a runner's lane is on the median).

| s (m) | Street | Kind | Verdict |
| --- | --- | --- | --- |
| 520–588 | Puente Real ring | roundabout | unchanged |
| 814–860 | Plaza Caldas da Rainha | roundabout | unchanged |
| 1172–1226 | Plaza José Luis Herrera Pombo | roundabout | unchanged |
| 1482–1536 | ring 987-1686 | roundabout | unchanged |
| 1632, 1717, 1895 | Botánico Vicente Cervantes, Antonio Pesini, Luis Álvarez Lencero | T, left | fixed: mouth |
| 1764, 1958 | Fernando Garrorena Arcas, Jacinta García Hernández | pedestrian | at grade, unchanged |
| 1820–1834 | ring 1264-1878 | roundabout | unchanged |
| 2037–2044 | Paseo Condes de Barcelona | T across the median | fixed: mouth beyond the far carriageway, median gap |
| 2109 | unnamed primary link | T across the median | fixed: mouth, median gap |
| 2302 | unnamed residential | slip road at 16° | not covered: merges alongside |
| 2335, 2345 | Calle Padre Tomás (two ways) | T, left | fixed: mouths |
| 2384 | Jacobo Rodríguez Pereira | T across the median | fixed: mouth, median gap |
| 2496–2540 | BA-20 ring (Juan Pereda Pila / Antonio Masa Campos) | through-about | fixed: through carriageways |
| 2564 | Avenida Villanueva | ring arm | drawn by the ring |
| 2604, 2642, 2694, 2709 | Rafael Lucenqui, Perpetuo Socorro, Francisco Luján, Díaz Brito | T | fixed: mouths |
| 2791 | Saavedra Palmeiro / República Argentina | cross (right car, left shared street) | fixed right; left at grade |
| 2948 | Avenida de Huelva / Plaza Conquistadores | T, left | fixed: mouth |
| 3005 | Pedro Callejo | shared street | at grade |
| 3122–3136 | Plaza de la Constitución | roundabout | unchanged |
| 3196, 3285 | Manuel Alfaro Pereira, Calle la Bomba | T, cross | fixed: mouths |
| 3354 | Ronda del Pilar / Pedro de Valdivia | the route turns here across a plaza | unchanged (plaza paving) |
| 3441, 3543 | Correos, Paseo San Francisco | pedestrian | at grade |
| 3646–3658 | Plaza Minayo | roundabout | unchanged |
| 3775 | Hernán Cortés | T, left | fixed: mouth |
| 3822–4382 | old-town streets | the route is a shared street | at grade, unchanged |
| 4331 | Plaza San José | — | not drawn as a mouth (not pinned down why) |
| 4603, 4810 | Porrina de Badajoz | — | not a mouth (4810 meets at 26°; 4603 not pinned down) |
| 4616 | Luis de Morales (Suárez de Figueroa at 20°: not covered) | T | fixed: mouth |
| 4789, 4819 | Porrina de Badajoz, Joaquín Sama | T, left | fixed: mouths |
| 5032–5088 | Plaza de los Reyes Católicos | roundabout | unchanged |
| 5156–5163 | Entrepuentes | the route is the Palmas footway | at grade |
| 5758–5786 | ring 1524-360 | roundabout | unchanged |
| 5807 | Bajada de Las Moreras | T, left | fixed: mouth |
| 5863, 5999, 6234 | Bajada de Las Moreras, trunk links | slip roads at 0–27° | not covered: merge alongside |
| 6063 | Guillermo Alonso León | pedestrian | at grade |
| 6125, 6430, 6564, 6671, 6703 | Las Lavanderas, Sansegundo Flores, Uña Gómez, Av. de Málaga, Camino Madre Vieja | T, left | fixed: mouths |
| 6258–6332 | ring 1035-187 (Universidad) | roundabout | unchanged |
| 6790–6838 | ring 540-138 | roundabout | unchanged |
| 7012, 7090, 7406, 7434 | Madre Teresa de Calcuta, Antonio de Nebrija, Cienfuegos Linares, Av. Puente Real | T, left | fixed: mouths |
| 7360–7376 | Avenida de Elvas ring | roundabout | unchanged |

Not modelled: curved kerb returns (the corners are a 1.5 m allowance, square-cut), stop lines and signal heads at signalled side streets, slip-road tapers, the other twelve rings were not compared with OSM tiles again here (they were reviewed in #44).

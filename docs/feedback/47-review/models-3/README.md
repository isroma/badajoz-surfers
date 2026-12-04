# #47 (playtest of 4 December 2026, items 6-10): people, stopped vehicles, the triangle, the vacuum, the oranges

"Before" is `main` at f5198b6. Gallery views added for this review: `gallery.html?view=people` (`&face=side`, `&frames=8&who=<0-7>` walk-cycle sheets), `?view=stopped` (`&hazard=on|off`, `&night=1`), `?view=oranges`, and `&vacuum=1` on `view=actors` / `view=sheet`. Game frames: seed 7, invincible, stepped at 60 Hz.

## 6. Pedestrians

Eight people in 24 seeded looks (`src/art/pedestrians.ts`): office worker with briefcase, shopper with handbag and paper bag, abuela pulling her tartan trolley, tourist (sun hat, sunglasses, camera, backpack, shorts), student (hoodie, backpack, headphones), dog walker with a small dog on a lead, old man in a flat cap with a stick (stooped), mother pushing a pram. Rounded forms about seven heads tall with face, ears, hair styles (short, long, ponytail, bun, curls), sleeves, skirts, shorts, shoes with soles.

Walking is posed in the vertex shader: the stride phase comes from how far the walker has come along its own facing (0.68 m a step), so the feet stay planted whatever speed it walks; knees bend on the forward swing, the body drops so the standing foot stays on the ground, arms swing against the legs (not the arms holding a trolley, lead, stick or pram), the dog trots. Standing people shift their weight, move their arms and look around. The shadow pass uses the same pose (`customDepthMaterial`). Collision boxes unchanged.

| per pedestrian | before | after |
|---|---|---|
| triangles (incl. 2 of the blob) | 344-498 | 1,110-1,638 |
| draw calls | 1 mesh + blob (+1 shadow) | same |
| looks | 8 | 24 (8 people x 3 colourings); the world pools them by look, so a crowd is not one person cloned |

Whole frame, same spot: Calle San Juan (4,000 m) 161 calls / 251k tris before, 161 / 265k after; Plaza Alta (4,180 m) 131 / 211k before, 131 / 220k after.

- `before-people-front.jpg`, `before-people-side.jpg`, `before-pedestrians*.jpg`, `before-game-casco.jpg`
- `after-people-front.jpg` (standing row in front, walking row behind), `after-people-side.jpg`, `after-people-close-left.jpg`, `after-people-close-right.jpg`
- `after-walk-office.jpg`, `after-walk-abuela.jpg`, `after-walk-dog.jpg`, `after-walk-pram.jpg`: eight frames of one stride each
- `after-game-pedestrians-casco.jpg`, `after-game-pedestrians-night.jpg`, `after-game-casco.jpg`, `after-game-plaza-alta.jpg`

## 7. Stopped vehicles

No vehicle standing in a lane looks parked. Four amber hazard lamps wrapped round the corners (read from the front, the back and the side) blink together on every stopped vehicle except one waiting at a light (brake lights only): broken-down cars (bonnet up, steam), crashed cars (one broken-down car in three: front stove in, bumper hanging, front-left wheel off on the road, skewed and sagging onto that corner, smoke), buses at the stop (doors open), and every other stopped car, van, bus or scooter (a new `"hazard"` look; the engine's `obstacleVariant` gives it to any stopped vehicle that is not at a light). The ramp truck's beacons blink too. The lamps are faces of `SOLID` flagged through their uv and lit by one shared uniform: no material, no draw call, no per-vehicle work. The engine's two rear glow sprites per broken-down car are gone (two draw calls fewer each).

- `before-stopped.jpg`, `before-stopped-night.jpg`, `before-cars.jpg`
- `after-stopped-hazard-on.jpg`, `after-stopped-hazard-off.jpg` (near row: the fronts, as the runner meets oncoming traffic; far row: the backs), `after-stopped-front-close.jpg`, `after-stopped-front-close-2.jpg`, `after-stopped-rear.jpg`, `after-stopped-night-on.jpg`, `after-stopped-night-off.jpg`

## 8. The warning triangle

It was drawn by the art 0.4 m behind the bumper, inside the car's box ("right beneath the trunk"). Now the engine stands it upright on its foot on the road, 3.5 m short of the broken-down vehicle **on the side the runner comes from**, so it is met first: behind a vehicle facing away (its traffic comes up behind it, where the law puts it), in front of one facing the runner (on a two-way road the second triangle goes ahead). It is 0.55 m off the lane's middle, decoration only (no collision, so fairness is the vehicle's alone), and left out where another obstacle stands on that spot.

- `after-game-triangle-crashed-car.jpg` (a crashed car facing the runner, smoking, the triangle ahead of it), `after-game-triangle-van-oranges.jpg`

## 9. The vacuum

The "iman" power-up keeps its id (saves and upgrades carry over, no migration) and becomes the Aspiradora ("Aspira las bellotas cercanas"): a red stick-vacuum pickup, a new HUD icon, the Spanish name in the HUD, toasts and shop. While it is on, the runner holds it in both hands in front, the floor nozzle on the street ahead and a little to the right (straight ahead, the chase camera saw it only through the runner), faint rings streaming into the mouth; it is tucked away for a roll, the stork's carry and the end of a run. The magnet's pull now aims at the nozzle (`VACUUM_PULL` in `tuning.ts`, matching the art) and a bellota is taken when it reaches the mouth. Cost while held: two draw calls (the vacuum, the suction rings), about 800 triangles.

Power-ups that show on the runner while active: the BiBa bike (patinete) and the stork (ciguena), and now the vacuum. Not shown on the runner: **zapatillas** (super jump) and **jamón** (double score).

- `before-pickups.jpg`, `after-pickups.jpg`
- `after-vacuum-hold-side.jpg`, `after-vacuum-hold-front.jpg`, `after-vacuum-chase-gallery.jpg`
- `after-game-vacuum-sucking.jpg`, `after-game-vacuum-sucking-2.jpg` (bellotas on their way into the nozzle), `after-game-vacuum-night.jpg`

## 10. Oranges

The fruit was placed on an ellipsoid of the crown's full radius, but the reshaped crowns (three faceted lumps, the main one at 0.86 of the radius, faceted inwards) are smaller and offset, and the fruit swayed with a different weight and phase from the lump under it: oranges floated up to half a metre off the crown and drifted in the wind. Now each orange goes where a ray from the crown's centre last leaves the crown's own lumps (outer surface, any size, offset or trim near walls), sunk a quarter of its radius in, and sways with the lump it sits on (same weight at that height, same phase). The same rule places the potted trees' oranges, and the far (one-lump) orange trees now carry four oranges too (32 triangles each). Tested in `src/art/city/trees.test.ts` (every orange within 0.8 of its radius of its crown's surface and swaying with it, near and far, trimmed or not; potted trees).

- `after-oranges.jpg` (front row near crowns, back row far crowns, potted in front), `after-oranges-close.jpg`, `after-game-triangle-van-oranges.jpg` (orange trees on the right)

## Night

`after-stopped-night-on.jpg`, `after-game-pedestrians-night.jpg`, `after-game-vacuum-night.jpg`, `after-game-night-queue.jpg`.

# #47 (playtest of 4 December 2026, item 5): one roof height per vehicle type

Stepped frames at 60 Hz, one shot every 0.1 s, invincible (surfaces still carry the runner; only contacts are off), pickups removed. A script steers the runner into the lane and jumps only where a roof ahead is too high to step onto. "Before" is the same seed and spot without this change.

## What was bumpy

- **Physics:** a roof was already one flat box per type, but in a traffic jam (gaps of 0.8-2.5 m) the runner dropped into every gap and landed on the next roof: a dip, a landing squash, dust and a camera dip per car (5 landings across the jam below, 2 of them in car gaps). On a parked roof route the van-to-van gap did the same.
- **Models:** the feet stayed at 1.45 m while the car under them went bonnet (0.7-0.9 m) → roof → boot: on most of each car the feet floated 0.4-1.4 m over the bodywork (median 0.42 m above the visible surface on the car line, 0.54 m in the jam). Taxis were built 0.14 m lower and then scaled down to fit their roof sign under 1.45 m, so their roof sat about 0.13 m below the feet; bus roofs sat 0.15 m below the 3.1 m walkable top (only the A/C units reached it).

## What changed

| Type | Walkable roof (`OBSTACLE_DEFS.yMax`) | Model |
|---|---|---|
| Car, taxi | 1.45 m | boxy short-nosed MPV / estate / small SUV, flat roof over ~75% of the length; taxi sign kept, 0.1 m tall |
| Van (couriers' liveries) | 2.6 m | cab roof now flush with the cargo box (flat over ~85%) |
| Bus (Tubasa) | 3.1 m | body raised from 2.95 m to 3.1 m, A/C units and hatch flush panels |
| Ramp truck | 3.1 m (deck top) | unchanged |

- `src/art/obstacles.ts`: walkable vehicles are no longer scaled down so a fitting fits under the walkable height (that sank the taxis).
- `src/game/collision.ts`: between two roofs of the same height in a lane, nose to tail with a gap up to `ROOF_BRIDGE` (2.5 m), the surface carries on: no drop, no landing. Different heights are unchanged: a step down is one drop, a step up needs a jump unless within `STEP_UP` (0.35 m). Collision heights, `fairness.ts` and the roof routes are unchanged; the scripted roof-row test and the ramp test pass.

## Files

- `foot-height.svg` / `.png`: the feet (blue), the bodywork drawn under the feet (grey, a ray straight down), the camera's height above the feet minus 2 m (orange) and landings (pink), before and after, for the three runs. `trace-*.tsv`: the same data per frame.
- `before-/after-cars-*.jpg`: five parked cars nose to tail (seed 7, 600 m, middle lane). Landings 2 → 2 (on and off); feet over the bodywork: median 0.42 m → 0.01 m, share of roof frames floating more than 0.15 m 0.59 → 0.27 (what is left is the short nose and the 0.4 m gaps).
- `before-/after-mixed-*.jpg`: a traffic-jam lane: car, car, car, van, car, van, gaps 0.9-2.4 m (seed 11, 1,350 m). The car gaps no longer drop the runner (landings 5 → 3; the three left are onto the first car and after the jumps up to the vans). The script's jumps onto the vans fly over most of each van: that is jump timing, not the roofs.
- `before-/after-ramp-*.jpg`: ramp truck → bus → van → van (seed 7, 1,040 m). Landings 4 → 2: the ramp-to-bus and van-to-van gaps are level, bus to van is one clean drop of 0.5 m.

`*-side.jpg` is a camera 8 m to the side following the runner; in the jam and ramp runs it looks across another lane, so vehicles in that lane stand in front of the runner's own line in some frames. `*-chase.jpg` is the game camera.

The camera never bobbed per car before either (orange line): what moved it was the landings, now gone on level lines.

## Not verified

Real-time feel (stepped frames only). Whether running level across a 2.5 m jam gap reads as a stride or as running on air at low speed: shorter jam gaps in `patterns.ts` (the difficulty agent's file) would make the bridge span less air. The city's parked cars (`src/art/city/dressing.ts` calls the same `buildCar`) now use the new car shapes too.

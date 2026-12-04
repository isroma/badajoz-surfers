# #47 playtest of 4 December: game feel (items 1-5) and the narrow-lane camera

Frames are stepped at 60 Hz in headless Chrome (`__game.debug.manual(true)`, `frames`), 960 × 540, seed 7. "Before" is `main` at f5198b6, "after" is this branch. The scripts are in `tools/` (`node tools/<name>.mjs <dev-server-url> <tag>`). The "¡Corre!" hint bubble is hidden in the narrow-lane and transition frames so it does not cover the street.

Real-time feel and audio cannot be judged from stepped frames: the numbers below are what the simulation and the camera do, frame by frame.

## 1. Camera tilt at speed

`1-camera-tilt-{before,after}.jpg/.tsv`: a lane change on a straight (s ≈ 1,330) and the bend at s ≈ 2,500 (2.6°/m), with the speed forced to 12, 18, 22 and 23.5 m/s.

| | before | after |
|---|---|---|
| Camera roll in the bend, 12 / 18 / 22 / 23.5 m/s | 1.75 / 2.29 / 2.56 / 2.56° | 1.08 / 1.05 / 1.03 / 1.02° |
| Camera roll on the straight (lane change) | ≤ 0.05° | ≤ 0.04° |
| FOV, 12 → 23.5 m/s | 61.8 → 68.8° | 61.8 → 64.0° |
| Runner's lean in the bend | 12.6° (cap, grows with speed²) | 5.6° at every speed |
| Pitch (horizon) | −5.3 … −7.6°, same at every speed | unchanged |

The roll into bends now comes from the street's curvature by distance (1.5° at most, any roll capped at 2°), not from how fast the camera swings, so it is the same at every speed. The speed FOV kick is 3° instead of 10°. The camera's yaw rate in a bend still grows with speed (27 → 40°/s here): that is the bend going by faster, and it is capped at 40°/s as before.

## 2. Lane changes

`2-lanes-right-left-right-{before,after}.jpg/.tsv`: right, left 83 ms later, right 83 ms after that, lateral position every frame.

- Before: the left press was queued until the first change finished and then overwritten by the second right (dropped); the runner simply went right, done at 0.25 s.
- After: every press acts at once from where the runner is. Right; at 0.10 s, 0.58 m across, left: one frame of carried motion (0.60 m), back in the start lane by 0.17 s; right again: in the right lane at 0.39 s.
- A fresh change is unchanged: 0.22 s on a 3 m lane (0.18 s on 1.6 m, 0.34 s across the 5 m median). A reverse takes 0.10-0.16 s (its own duration, by the distance left), a double tap goes two lanes in one smooth move (sooner than two changes one after the other), a further press while already two lanes away is buffered (one), never dropped. Same in the air and while rolling. Collision uses the true lateral position (unchanged). Tests: `src/game/feel.test.ts`.

## 3. The waiter

- `3-crash-to-game-over-after.jpg` (avenue) and `3-crash-to-game-over-narrow-4000-after.jpg` (Calle San Juan): a head-on crash now ends in the catch. The runner reels back off the car, the waiter runs in from just out of frame, his hand lands at +1.0 s, the camera holds on the two, game over at +2.27 s (frame time, with the hit-stop and slow-motion). Before (`3-crash-to-game-over-before.jpg`): the waiter celebrated beside the runner, game over at +1.57 s.
- `3-start-chase-{before,after}.jpg/.tsv`: before, the waiter was out of frame 1 s after "¡Ya!" (gap 7.5 m at 1 s, 24 m at 4 s). After, he closes to 3 m (a little to the side, the runner stays in full view) and chases there until 5 s, then drops back out of frame (≈ 6.5 s) and is gone by 9 s. The HUD meter shows him close (0.58, never "hot": a stumble then only brings him in) and empties as he leaves the frame.

## 4. Volume

`4-volume-fresh-profile-{before,after}.jpg`: with an empty save the pause screen's slider shows 70 before, 50 after. A saved volume is kept.

## 5. Bellotas

- No bellota stands in a group of fewer than three anywhere in generation (patterns, filler trails, the opening, the stork flight): a pure filter on every batch, counting the bellotas already placed; filler trails keep to one lane and close small cuts so the "something every 70 m" rule still holds. Test over 8 seeds × 2 laps in `src/game/spawns.test.ts`.
- `5-jump-over-bellotas-{before,after}.jpg`: a jump over 7 ground bellotas and an imán in the runner's lane takes 5 of 8 before (the apex passes over), 8 of 8 after. Any jump height, power-ups and letters too; not when flying with the stork; the magnet is unchanged.

## 6. Narrow lanes: the closer camera (on by default, `LANE_ZOOM` in `src/game/camera.ts`)

Driven by the narrowest lane around and just ahead of the runner (lane-centre spacing from the track, 4 m behind to 20 m ahead), not by place: from 2.6 m down to 1.4 m lanes the camera eases onto the short boom (4.2 m back, 2.6 m up) and narrows its FOV by up to 18°, giving 60% of that back in tight bends. Springs ease it in about 1.5 s; it starts closing in about 0.7 s before the lanes narrow.

`6-narrow-lanes-{before,after}.jpg/.tsv`, a barrier row 20 m ahead in two of the three lanes:

| place (s) | lanes | lane on screen before | after | FOV after |
|---|---|---|---|---|
| Sinforiano Madroñero (1,300), reference | 2.9 m | 180 px | 186 px | 63° |
| Obispo San Juan de Ribera (3,673) | 1.85 m | 109 px | 250 px | 50° |
| Calle San Juan (3,973) | 1.2 m | 107 px | 155 px | 49° |
| Moreno Zancudo (4,153) | 1.2 m | 110 px | 160 px | 49° |
| Plaza de España (3,853) | 1.2 m | 70 px | 153 px | 50° |
| Joaquín Costa bend after Puerta de Palmas (5,030) | 1.9 m | 84 px | 178 px | 49° |

The runner's lane stays in frame 150 m ahead (6.7 s at 22 m/s) on the old-town straights, before and after; at the Puerta de Palmas bend 54 m (3.4 s at 16 m/s) after against 63 m (3.9 s) before. That is frustum only: buildings at corners hide the next street in both.

`6-transition-into-old-town-*` (San Francisco → Obispo, s 3,540-3,740) and `6-transition-out-san-aton-*` (San Atón → Joaquín Costa, s 4,520-4,700): a frame every 0.5 s and the FOV and boom every frame. FOV changes at most 13-17°/s through the transitions, no pops.

Plaza de España and Plaza Alta keep 1.2-1.3 m lanes on the current route, so by lane width the camera stays in there; it opens out where the lanes widen (Obispo's 2.1 m stretch partly, fully at 4,610 and after Puerta de Palmas).

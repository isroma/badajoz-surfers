# #47 (playtest of 4 December 2026, item 6): the waiter appears sooner, stays shorter, really catches you

Stepped frames at 60 Hz (`__game.debug.manual(true)`, `frames`), one frame every 0.1 s, seed 7, from 1,250 m (Avenida Sinforiano Madroñero, wide street). Every stumble here is a **real side collision**: the runner steers into the side of a vehicle in the next lane (a bus at 1,578 m; a car for the second stumble of the catch), with invincibility off for that lane change only (on between bumps so nothing else ends the run). Power-up pickups are removed. Each frame is labelled with the time since the stumble, the waiter's gap, CLOSE while a second stumble would catch you, and IN FRAME while any of his head, chest or feet is inside the frame. "Before" is `main` at 9d4368f, the same seed and spot.

| | before (#63) | after |
|---|---|---|
| Starts running in from | 24 m (far behind) | about 7 m: just behind the camera, out of sight |
| In frame after the stumble | 1.63 s (narrow street, 4,000 m: 2.72 s) | 0.62 s at 3.3 m/s faster than the runner (narrow: 0.65 s at 3.0 m/s) |
| At the heels | from 4 s | from about 2.6 s (narrow 1.1 s; within 0.3 m of them from about 1.6 s) |
| Out of frame | 9.95 s | 5.68 s (narrow 5.35 s) |
| On screen in all | 8.3 s | 5.1 s (narrow 4.7 s) |
| A second stumble catches you | until 8 s | until 4.5 s |
| HUD meter hot (red) | 1.57-9.97 s | 0-4.53 s: exactly while a second stumble catches you |

The run-in is planned from where the camera starts to show him (`frameEdge` in `camera.ts`, closer in narrow streets), so he comes in on time in both. The narrow-street numbers come from a stumble forced through the run's own stumble step at 4,000 m (the old town has no vehicle beside the runner to bump into); everything else is a real collision.

## Files

- `before-1-bump-to-arrival.jpg`, `after-1-bump-to-arrival.jpg`: the first 2.5 s, from the lane change into the bus.
- `before-2-chase-and-fall-back.jpg` (11 s), `after-2-chase-and-fall-back.jpg` (7 s): the whole chase, every 0.1 s.
- `before-3-catch-to-game-over.jpg`, `after-3-catch-to-game-over.jpg`: a second real bump (into a car) while he is at the heels, to the game-over screen. Before: the runner slides on for about 0.6 s in the "caught" pose, the waiter runs up level with him a step to the side and waves the bill: he never touches the runner (in another run the end camera swung round into the roadside trees). After: the runner stumbles to a stop as the waiter closes the last gap (0.45 s), the waiter's left hand lands on the runner's left shoulder with the bill held up in his right, the runner is lifted onto tiptoe with his hands up, the camera swings round from over the lanes and holds 1.4 s on the two, then "¡Te pilló el camarero!".
- `before-4-crash.jpg`, `after-4-crash.jpg`: a head-on crash into cones (a different ending, kept): before, the runner's legs kept running on the spot; after, they settle as the runner reels. The waiter runs up from just out of frame (was a 24 m sprint in a second) and celebrates beside the runner.
- `after-5-narrow-4000m-forced-stumble.jpg`: the narrow-street run-in and fall-back (forced stumble, see above).

## Endings

- **Caught** (a second stumble within 4.5 s, or any contact the run treats as a stumble while he is close): the catch above. Game-over screen at 1.85-2.2 s (0.45-0.8 s for the grab, more when he was still running in, plus a 1.4 s hold).
- **Crash** (a head-on hit on anything: vehicle, barrier, terrace, pedestrian): the runner stops dead and reels, the waiter runs up beside him and celebrates; game-over screen at 1.25 s as before.

There is no other ending in the game.

Toasts in the frames run on real time while the frames are stepped, so when they appear is not representative. Real-time feel and audio were not verified (stepped frames only).

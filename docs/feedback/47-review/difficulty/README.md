# #47 item 4: difficulty (playtests of 3 and 4 December 2026)

Owner: "too easy, specially at the beginning it was just running on a straight line with nothing coming to you, at some points it got more challenging and then again easy suddenly", and (4 December) "having to jump while on a turn feels weird".

## How it is measured

`STUDY=1 npx vitest run src/game/pacing.study.test.ts` (opt-in, ~5 s): 30 seeds, laps 1 and 2. A *lazy runner* (`src/game/pacing.ts`) stays in its lane until something in it must be dealt with, then jumps/rolls a plain obstacle or changes to the lane that stays clear longest within 2.5 s of sight. Each of those is a *required action*; a *quiet stretch* is the time between two. Per 100 m and per zone: rows, forced rows (no free lane), required actions, mean gap, longest quiet stretch; and for quiet stretches over 4 s, what the generator was doing there. Full output: `before-pacing.txt`, `after-pacing.txt`. The bot numbers come from `STUDY=1 npx vitest run src/game/human.study.test.ts` (`before-bot.txt`, `after-bot.txt`). "Before" is `main` at 9d4368f.

## Why it was empty

| Cause (main) | Effect |
|---|---|
| Patterns are built around one intended line; other lanes are left alone, and the "live" traffic lanes only take driving traffic, which often cannot exist there (the lane comes out of a pedestrian street, e.g. Joaquín Costa after Calle San Atón) | Only 14% of the >4 s quiet stretches had no obstacle on the road at all: the runner was simply in a lane nothing ever came down. Worst: 37 s on the right lane from San Atón to the Puerta de Palmas |
| Every layout change: patterns stopped 15 m before it, and the next started a reaction's running (+0.6 s, +4 m) after it; a ring is two changes | ~100 m with nothing around every roundabout (13 rings) |
| ZONE_MARGIN 25 m at both ends of every zone | 50 m holes at each zone change |
| Warm-up rules to 200 m (dodges only, rows 1.8 s apart, gaps ×1.7 to 130 m) | The bridge: one car at ~34 m, then 5-8 s with nothing |
| Bus-stop pattern started up to 70 m before its bus | ~3 s of nothing before every real bus stop |
| Long single-lane patterns (a crowd on the pavement, low zigzags) | Other lanes empty for 4-6 s |
| PATTERN_BREATH + jitter (up to 0.7 s) after every pattern | Long, random pauses even after a single obstacle |

## What changed (rules and constants)

| Rule | Before | After |
|---|---|---|
| Opening (fresh run, no tutorial) | parked car at 31-37 m, then the warm-up | car at `OPENING_AT` 44-50 m (≈3.7 s), then a barrier (with cones on the far lane) and a scaffold pair, `OPENING_STEP` 2 s apart, the starting lane always open |
| Warm-up | `WELCOME_UNTIL` 200 m, `WELCOME_GAP` 1.8 s, `EASY_UNTIL` 130 m, `narrowPoints`, quiet-oncoming, no-lure, no oncoming walls before 300 m | **removed** (the tutorial keeps `TUTORIAL_EASY_UNTIL`) |
| Lane coverage | none | `LANE_QUIET` 2 s: a lane empty that long must get something in the next pattern (an aimed `single`; on a pavement often a walker, in a live lane that traffic cannot reach a broken-down car); a pattern longer than 2 s may not leave a lane empty along it |
| Layout boundaries | nothing within 15 m before / ~35 m after | `BLEND_MARGIN` 3 m either side; standing obstacles sit on the lane's blended line; traffic and street-wide barriers stay out of the blend |
| Zone edges | `ZONE_MARGIN` 25 m | 8 m (`START_CLEAR` 25 m after a warp or lap-study start) |
| Bus stops | pattern up to 70 m ahead of the stop | ordinary patterns run up to it; bus pattern within `BUS_LEAD` 40 m |
| Pauses | `PATTERN_BREATH` 0.35 s after every pattern, jitter 0.35 s | 0.35 s only after a pattern longer than `LONG_PATTERN` 2.5 s; jitter 0.2 s |
| Bends (4 Dec) | jumps and rolls anywhere except radius < 18 m | `BEND_YAW` 0.25 rad/s (heading rate at the planned speed): no forced row (jump/roll for everyone) on a bend or ring arc, nor within a reaction's running of it; patterns there ask for steering only (`steerOnly`) |
| Difficulty | `DIFFICULTY_RAMP` 0 → 0.22 @500 m → 0.55 @2 km → 0.85 @6 km → 1 @12 km | 0.25 → 0.35 @500 m → 0.6 @2 km → 0.85 @5 km → 1 @10 km |
| Fairness window | from 45 m before a pattern | from max(45 m, 2 × `HEADROOM` s) before: it missed traps whose run-up began earlier (latent on main, exposed by the denser rows) |
| Roof-only rows | whenever a roof route was due | only after `ROOF_RUN_UP` 0.8 s of empty road |

Speed ramp, reaction windows, row gaps and the fairness rule itself are unchanged.

## Results (30 seeds)

By zone, lap 1 (quiet = share of running time inside stretches with nothing to do for over 4 s):

| Zone | acts/km before → after | mean gap s | worst quiet s | quiet share |
|---|---|---|---|---|
| Puente Real | 23.1 → 37.1 | 3.27 → 2.08 | 18.6 → 9.8 | 47% → 22% |
| Valdepasillas | 19.2 → 24.8 | 2.85 → 2.19 | 25.5 → 9.8 | 59% → 31% |
| San Francisco | 14.8 → 24.4 | 3.47 → 2.11 | 25.7 → 11.0 | 67% → 31% |
| Casco Antiguo | 23.0 → 25.0 | 2.05 → 2.07 | 12.2 → 10.0 | 40% → 27% |
| Alcazaba y Palmas | 17.0 → 23.4 | 2.66 → 1.96 | 28.8 → 12.9 | 51% → 29% |
| Margen derecha | 24.4 → 25.0 | 1.82 → 1.79 | 11.8 → 8.4 | 40% → 20% |

Lap 2: quiet share 17-63% → 8-31%, worst quiet 37 s → 10 s. Quiet stretches over 4 s per lap: 25.5 → 19.0 (lap 1), 18.4 → 12.5 (lap 2). First required action: 34 m → 47 m median (now a dodge, a jump and a roll by ~105 m instead of one dodge then 5-8 s of nothing).

Human-like bot (`src/game/bot.ts`), metres from the lap start:

| | median | Q1 | Q3 |
|---|---|---|---|
| Lap 1 before | 1,674 | 781 | 3,973 |
| Lap 1 after | 1,005 | 268 | 3,399 |
| Lap 2 before | 1,110 | 455 | 3,498 |
| Lap 2 after | 510 | -39 | 1,713 |

The Q1 target (≥ 400 m) is **not** met: 6-7 of 60 runs die in the opening and more before 300 m, on a single jump or roll. The bot misses 3% of its presses and presses at the last possible moment, so every required action is a ~3% death; asking for something every 2 s from 45 m on makes about a quarter of runs end before 300 m whatever the ramp (tested 0.1-0.3 at the start: Q1 stayed 200-280 m on 60 seeds).

## Frames

Stepped at 60 Hz with the perfect bot (`?nopause=1&autostart=1&seed=7&s=<m>`, `__game.debug.manual(true)`, `setBot(true)`, `frames(30, 60)` between shots), a returning player (no tutorial), every 0.5 s:

- `before-start.jpg`, `after-start.jpg`: the first 15 s from the bridge head.
- `before-alcazaba-4560.jpg`, `after-alcazaba-4560.jpg`: Calle San Atón into Avenida Joaquín Costa (the longest quiet stretch on main).
- `before-san-francisco-2650.jpg`, `after-san-francisco-2650.jpg`: Avenida Miguel Ángel Celdrán Matute.
- `after-roundabout-760.jpg`: into and round Plaza Caldas da Rainha: queued cars to steer around, no barrier on the arc.
- `after-bend-4080.jpg`: the Calle San Juan / Moreno Zancudo bends: walkers and a scooter, nothing to jump.

"¡Corre!": in real time (headless Chrome, real loop) the chip shows for 0.9 s, from 0 to 11 m, well before the first obstacle (44 m). It is unchanged. In the stepped strips it stays up longer because its timer runs on wall-clock time.

## Not verified

Real-time feel: all frames are stepped and the numbers come from bots. A bot is not a person: the lazy runner is pessimistic (it picks the lane that stays empty longest), the human-like bot's last-moment presses make early deaths more likely than for a person who presses early. The owner's play is the acceptance test.

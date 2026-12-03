# #47 items 2 and 3: the waiter and the centre notices

Stepped frames at 60 Hz (`__game.debug.manual(true)`, `frames`), seed 7, invincible, power-up pickups removed so the runner stays on the street. The stumble is forced by calling the run's own stumble step 6 s after the start (the waiter is far behind). Each frame is labelled with the time since the stumble, the waiter's gap and CLOSE while a second stumble would catch you. Wide street: 1,250 m (Avenida Sinforiano Madroñero). Narrow street: 4,000 m (old town, short camera boom).

| | before | after (wide) | after (narrow, 4,000 m) |
|---|---|---|---|
| Comes into frame | 0.35 s after the stumble, closing 64 m/s faster than the runner (pops in) | 1.68 s, at most 3.0 m/s faster, slowing | 2.72 s, at most 1.2 m/s faster |
| At the heels | 0.42 s, 1.7 m straight behind (hides the runner) | 4 s, 2.6 m back and 0.9 m to the side | same |
| Leaves the frame | 2.8 s | 9.9 s (falls back from 8 s, at most 3.6 m/s while on screen) | 9.9 s |
| On screen in all | 2.5 s | 8.2 s | 7.2 s |
| HUD meter "hot" | 0.27-4.2 s (he was gone at 2.8 s) | 1.6-10.0 s | 1.6-10.0 s |
| Second stumble catches you | until 8 s | until 8 s (unchanged) | |

- `before-1-arrive.jpg`, `after-1-arrive.jpg`, `after-narrow-4000m-1-arrive.jpg`: every 0.15 s around his arrival (before from 0 s, after from 0.9 s).
- `before-2-chase-and-fall-back.jpg`, `after-2-chase-and-fall-back.jpg`, `after-narrow-4000m-2-chase-and-fall-back.jpg`: every 0.45 s from 3 s to 11.55 s.
- `after-5-second-stumble-grab.jpg`: a second stumble 5 s after the first, every 0.1 s: the side offset closes and the grab connects.
- `before-3-oncoming-car.jpg`: an oncoming car honks, "¡Cuidado! Viene de frente" over the street.
- `after-3-oncoming-car.jpg`, `after-4-oncoming-car-closer.jpg`: the same car, 0.33 s and 1.25 s after the horn: no notice, the red line on the top edge. A spy on `AudioEngine.play` recorded `horn` for that event.

Toasts in the frames run on real time while the frames are stepped, so when they appear is not representative.

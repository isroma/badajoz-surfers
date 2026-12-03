# #47 items 2 and 3: the waiter and the centre notices

Stepped frames at 60 Hz (`__game.debug.manual(true)`, `frames`), seed 7, from 1,250 m on Avenida Sinforiano Madroñero, invincible, power-up pickups removed so the runner stays on the street. The stumble is forced by calling the run's own stumble step 6 s after the start (the waiter is far behind). Each frame is labelled with the time since the stumble, the waiter's gap and CLOSE while a second stumble would catch you.

| | before | after |
|---|---|---|
| Comes into frame | 0.35 s after the stumble, closing at 64 m/s faster than the runner (pops in) | 1.47 s, at under 4.8 m/s faster, slowing down |
| At the heels | from 0.42 s | from 3.7 s (eased) |
| Leaves the frame | 2.8 s | 10.1 s (falls back from 8 s, under 4.2 m/s while on screen) |
| On screen in all | 2.5 s | 8.7 s |
| HUD meter "hot" | 0.27-4.2 s (he was gone at 2.8 s) | 1.43-10.15 s (matches the frame) |
| Second stumble catches you | until 8 s | until 8 s (unchanged) |

- `before-1-arrive.jpg`, `after-1-arrive.jpg`: every 0.15 s around his arrival (before from 0 s, after from 0.9 s).
- `before-2-chase-and-fall-back.jpg`, `after-2-chase-and-fall-back.jpg`: every 0.45 s from 3 s to 11.55 s.
- `before-3-oncoming-car.jpg`: an oncoming car honks, "¡Cuidado! Viene de frente" over the street.
- `after-3-oncoming-car.jpg`, `after-4-oncoming-car-closer.jpg`: the same car, 0.33 s and 1.25 s after the horn: no notice, the red line on the top edge. A spy on `AudioEngine.play` recorded `horn` for that event.

Toasts in the frames run on real time while the frames are stepped, so when they appear is not representative.

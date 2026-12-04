# #47 round 4: power-ups that show from behind, people at the terraces

Seed 7, invincible, bot, stepped at 60 Hz; "before" is `feature/47-playtest-round-3` at 95100ed. Wide street: Avenida María Auxiliadora (2,250 m); narrow: Calle San Juan (3,950 m, the close narrow-street camera); night is lap 2.

## Power-ups on the runner

- **Aspiradora** ("iman"): a red canister with yellow bands, a dark lid, straps and a window of bellotas on the runner's **back**; a corrugated black hose (12 instanced beads) sags to the wand held out in the **right hand**, its floor nozzle on the street about 1.5 m ahead and 0.8 m to the right, suction rings in its mouth. The left arm keeps running. The bellotas are pulled to the nozzle (`VACUUM_PULL` matches the art). The wand is tucked away for a roll, on the bike (hands on the bar), while carried and at the end; the pack stays on the back. Cost while on: 3 draw calls (pack, wand, hose) + the suction rings, about 1,400 triangles.
- **Zapatillas**: little white-and-cyan glowing wings on both heels, flapping (2 draw calls, ~16 triangles).
- **Jamón**: a ham leg over the left shoulder, hoof up (1 draw call, ~250 triangles).
- `Actor.setPowerup(kind, on)` replaces `setVacuum`; gallery `&powerups=iman,zapatillas,jamon`.

Images: `before-vacuum-{wide,narrow}-{day,night}.jpg`, `after-vacuum-{wide,narrow}-{day,night}.jpg`, `before-zapatillas-wide-day.jpg`, `after-zapatillas-{wide-day,wide-night,narrow-day}.jpg`, `before-jamon-wide-day.jpg`, `after-jamon-{wide,narrow}-day.jpg`; poses: `after-powerups-run-back.jpg`, `after-powerups-run-side.jpg`, `after-powerups-roll.jpg`, `after-powerups-jump.jpg`, `after-powerups-bike.jpg`, `after-powerups-caught.jpg`, `after-jamon-back.jpg`.

## Terrace customers

Bar terraces (`relief.ts`), Plaza Alta's arcade terraces and Bar El Puente (`landmarks.ts`) now have customers: low-detail versions of the new pedestrians, seated at the tables (on their own aluminium chair where the bar's tables have none) and now and then one standing at the table; 30-70 % of the seats taken, by terrace. They stay inside each terrace's already-checked footprint (never in a lane or within 1.5 m of the runnable surface). Static, one merged mesh per city chunk (one draw call); at night about half of them fold away in the shader (and the shadow pass).

| | |
|---|---|
| per customer | ~830 triangles with chair (seated), ~760 standing |
| per chunk with terraces | +1 draw call (+1 in the shadow pass) |
| same views, before → after | Avenida Sinforiano (1,068 m) 112 calls / 193k tris → 116 / 214k; Paseo San Francisco (3,500 m) 133 / 217k → 136 / 224k; Plaza Alta (4,222 m) 116 / 165k → 120 / 172k; Av. Miguel Ángel Celdrán (2,738 m) 128 / 179k → 131 / 187k |

Images: `before-terrace-{avenue-abuelo,san-francisco,plaza-alta,galeria}.jpg`, `after-terrace-{avenue-abuelo,avenue-abuelo-close,san-francisco,plaza-alta,plaza-alta-close,plaza-alta-night,galeria}.jpg`, `after-terrace-customers.jpg` (gallery `view=people&terrace=1`).

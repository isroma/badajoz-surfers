// Camera tilt by speed: max camera roll, pitch range, FOV, runner lean through a lane change
// (straight) and through a bend. node tilt.mjs <base> <tag>
import { mkdirSync, writeFileSync } from "node:fs";
import { browser, tile } from "./cdp.mjs";

const [, , base, tag] = process.argv;
const dir = new URL(`./out/${tag}-tilt/`, import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const b = await browser();
const probe = `(() => {
  const g = __game.api; const c = g.cam.camera; c.updateMatrixWorld();
  const e = c.matrixWorld.elements;
  const roll = Math.asin(Math.max(-1, Math.min(1, e[1]))) * 180 / Math.PI;
  const pitch = Math.asin(Math.max(-1, Math.min(1, -e[9]))) * 180 / Math.PI;
  const yaw = Math.atan2(-e[8], -e[10]);
  const s = g.run.player;
  return { roll, pitch, fov: c.fov, yaw, lean: g.world.runner.root.rotation.z * 180 / Math.PI, p: s.p, speed: s.speed };
})()`;
const rows = [];
const files = [];
for (const [place, s0, lane] of [["straight", 1330, true], ["bend", 2480, false]]) {
  for (const v of [12, 18, 22, 23.5]) {
    await b.open(`${base}/?nopause=1&autostart=1&seed=7&invincible=1&s=${s0}`);
    await b.evaluate(`__game.debug.setSpeed(${v})`);
    await b.evaluate("__game.debug.frames(60, 60)");
    let roll = 0, lean = 0, pmin = 99, pmax = -99, fov = 0, yawRate = 0, prevYaw = null;
    const n = place === "bend" ? Math.round((60 * 70) / v) : 50;
    for (let f = 0; f < n; f++) {
      if (lane && f === 5) await b.evaluate(`__game.debug.press("left")`);
      if (lane && f === 30) await b.evaluate(`__game.debug.press("right")`);
      await b.evaluate("__game.debug.frames(1, 60)");
      const q = await b.evaluate(probe);
      roll = Math.max(roll, Math.abs(q.roll));
      lean = Math.max(lean, Math.abs(q.lean));
      pmin = Math.min(pmin, q.pitch);
      pmax = Math.max(pmax, q.pitch);
      fov = Math.max(fov, q.fov);
      if (prevYaw !== null) { let d = q.yaw - prevYaw; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); yawRate = Math.max(yawRate, Math.abs(d) * 60 * 180 / Math.PI); }
      prevYaw = q.yaw;
      if ((place === "straight" && f === 12) || (place === "bend" && f === Math.round(n / 2))) {
        const file = `${dir}${place}-${v}.jpg`;
        await b.shot(file, `${tag} ${place} ${v} m/s  roll ${q.roll.toFixed(1)}°  lean ${q.lean.toFixed(0)}°  fov ${q.fov.toFixed(0)}`);
        files.push(file);
      }
    }
    rows.push(`${place}\t${v}\t${roll.toFixed(2)}\t${pmin.toFixed(1)}..${pmax.toFixed(1)}\t${fov.toFixed(1)}\t${yawRate.toFixed(0)}\t${lean.toFixed(1)}`);
    process.stdout.write(rows[rows.length - 1] + "\n");
  }
}
b.close();
writeFileSync(`${dir}tilt.tsv`, `# ${tag}: max |camera roll| (deg), pitch range (deg), max FOV, max camera yaw rate (deg/s), max |runner lean| (deg)\n# straight: s=1330 lane change left then right; bend: s=2480..2550\nplace\tspeed\troll\tpitch\tfov\tyawRate\tlean\n${rows.join("\n")}\n`);
tile(files, `${dir}strip.jpg`, 4, 400);

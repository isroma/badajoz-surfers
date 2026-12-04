import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

// a minimal canvas stub: the art draws text and small textures through the 2D canvas API
const ctx2d = new Proxy({}, {
  get: (_t, k) => (k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
});
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

/**
 * The ground of every junction is ONE planar partition (issue #44): checked on the triangles that
 * are actually drawn, not on the rules that made them.
 */
describe("city art: every junction's ground is one planar partition", () => {
  it("no overlaps, no gaps, no slivers, connected carriageway, medians with noses, runnable lanes on runnable ground, a seamless handover to the route", async () => {
    const { createTrack, validateCity } = await import("../../city");
    const { buildContext, CHUNK } = await import("./context");
    const { Bag, TS } = await import("./bag");
    const { buildRoadChunk } = await import("./road");
    const { ringsOf, partitionOf, atRadius, SURF, SURF_DY, SURF_NAME } = await import("./junctions");
    const { laneOffsetAt, laneWidthAt } = await import("../../game/lanes");
    const { SURFACE_COLOUR } = await import("./cmats");
    const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
    const track = createTrack(city);
    const ctx = buildContext(city, track);
    const ts = new TS(track);
    const L = track.lapLength;
    const asph = new THREE.Color(SURFACE_COLOUR.asphalt);
    const bad: string[] = [];
    // the street network's ground (it takes over from the junction at the domain circle on the arms)
    const { buildGround } = await import("./ground");
    const { buildNetwork, widthOf } = await import("./network");
    const net = buildNetwork(ctx, buildGround(ctx));
    net.updateMatrixWorld(true);
    const netTris: { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; flat: boolean }[] = [];
    net.traverse((m) => {
      // (the network's roads and casings are decals over the terrain: only its paint is left out)
      if (!(m instanceof THREE.Mesh) || m.name === "net-paint") return;
      const geo = m.geometry as THREE.BufferGeometry;
      const pos = geo.getAttribute("position");
      const idx = geo.index;
      const n = (idx ? idx.count : pos.count) / 3;
      for (let t = 0; t < n; t++) {
        const v = [0, 1, 2].map((q) => new THREE.Vector3().fromBufferAttribute(pos, idx ? idx.getX(t * 3 + q) : t * 3 + q).applyMatrix4(m.matrixWorld)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
        const nrm = new THREE.Vector3().subVectors(v[1], v[0]).cross(new THREE.Vector3().subVectors(v[2], v[0])).normalize();
        // (ground faces; a ramp between two streets at different heights counts as ground too)
        if (Math.abs(nrm.y) < 0.3) continue;
        netTris.push({ a: v[0], b: v[1], c: v[2], flat: Math.abs(nrm.y) >= 0.95 });
      }
    });

    for (const ring of ringsOf(ctx)) {
      const rb = ring.rb;
      const part = partitionOf(ctx, ring);
      const R = part.R;
      const id = rb.id;
      // --- the drawn triangles, bucketed on a 2 m grid ---
      interface T { ax: number; az: number; bx: number; bz: number; cx: number; cz: number; lab: number }
      const grid = new Map<number, T[]>();
      const key = (i: number, j: number): number => i * 100003 + j;
      part.tris.forEach((arr, lab) => {
        for (let i = 0; i + 5 < arr.length; i += 6) {
          const t: T = { ax: arr[i]!, az: arr[i + 1]!, bx: arr[i + 2]!, bz: arr[i + 3]!, cx: arr[i + 4]!, cz: arr[i + 5]!, lab };
          // every triangle counter-clockwise seen from above (else it is culled)
          if ((t.bz - t.az) * (t.cx - t.ax) - (t.bx - t.ax) * (t.cz - t.az) <= -1e-4) bad.push(`${id}: a ${SURF_NAME[lab]} triangle faces down at ${t.ax.toFixed(1)},${t.az.toFixed(1)}`);
          for (let gx = Math.floor(Math.min(t.ax, t.bx, t.cx) / 2); gx <= Math.floor(Math.max(t.ax, t.bx, t.cx) / 2); gx++)
            for (let gz = Math.floor(Math.min(t.az, t.bz, t.cz) / 2); gz <= Math.floor(Math.max(t.az, t.bz, t.cz) / 2); gz++) {
              let a = grid.get(key(gx, gz));
              if (!a) grid.set(key(gx, gz), (a = []));
              a.push(t);
            }
        }
      });
      const cover = (x: number, z: number): number[] => {
        const out: number[] = [];
        for (const t of grid.get(key(Math.floor(x / 2), Math.floor(z / 2))) ?? []) {
          const d = (t.bz - t.cz) * (t.ax - t.cx) + (t.cx - t.bx) * (t.az - t.cz);
          if (Math.abs(d) < 1e-12) continue;
          const l1 = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / d;
          const l2 = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / d;
          if (l1 < 0 || l2 < 0 || 1 - l1 - l2 < 0) continue;
          out.push(t.lab);
        }
        return out;
      };
      // --- 1. no overlaps, no gaps (a 0.25 m lattice, offset off every exact edge) ---
      const S = 0.25;
      const n = Math.ceil((2 * R) / S);
      const lab = new Int8Array(n * n).fill(-1);
      const x0 = rb.cx - R + 0.0731, z0 = rb.cz - R + 0.0413;
      let overlap = 0, gap = 0;
      let fo = "", fg = "";
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = x0 + i * S, z = z0 + j * S;
        if (Math.hypot(x - rb.cx, z - rb.cz) > R - 0.05) continue;
        const c = cover(x, z);
        if (c.length > 1) {
          overlap++;
          fo ||= `${c.map((k) => SURF_NAME[k]).join("+")} at ${x.toFixed(1)},${z.toFixed(1)}`;
        }
        lab[j * n + i] = c[0] ?? SURF.NONE;
        // the domain must be covered where the partition says there is ground
        if (c.length === 0 && part.label(x, z) !== SURF.NONE) {
          // (the 0.25 m query raster may differ from the drawn boundary by a raster step)
          const near = [[S, 0], [-S, 0], [0, S], [0, -S]].some(([dx, dz]) => part.label(x + dx!, z + dz!) === SURF.NONE);
          if (!near) {
            gap++;
            fg += ` ${SURF_NAME[part.label(x, z)]}@${x.toFixed(2)},${z.toFixed(2)}`;
          }
        }
      }
      if (overlap > 0) bad.push(`${id}: ${overlap} overlapping points (${fo})`);
      if (gap * S * S > 0.25) bad.push(`${id}: ${(gap * S * S).toFixed(1)} m² of gaps (${fg})`);

      // --- 2. components: one connected carriageway, no raised slivers, medians stop short of the ring ---
      const inside = (i: number, j: number): boolean => lab[j * n + i]! >= 0;
      const seen = new Uint8Array(n * n);
      let roadComps = 0;
      for (let j0 = 0; j0 < n; j0++) for (let i0 = 0; i0 < n; i0++) {
        const k0 = j0 * n + i0;
        const L0 = lab[k0]!;
        if (L0 < 0 || seen[k0]) continue;
        // flood fill (4-neighbour) one component of one surface
        const stack = [k0];
        seen[k0] = 1;
        const cells: number[] = [];
        let touchesCircle = false;
        let minD = Infinity;
        while (stack.length) {
          const k = stack.pop()!;
          cells.push(k);
          const i = k % n, j = (k / n) | 0;
          const d = Math.hypot(x0 + i * S - rb.cx, z0 + j * S - rb.cz);
          minD = Math.min(minD, d);
          if (d > R - 0.6) touchesCircle = true;
          // (8-neighbour: a corner of a face drawn by the marching triangles may be thinner than the lattice)
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
            const a = i + di, b = j + dj;
            if (a < 0 || b < 0 || a >= n || b >= n || !inside(a, b)) continue;
            const kk = b * n + a;
            if (seen[kk] || lab[kk] !== L0) continue;
            seen[kk] = 1;
            stack.push(kk);
          }
        }
        const area = cells.length * S * S;
        const at = `${(x0 + (cells[0]! % n) * S).toFixed(1)},${(z0 + ((cells[0]! / n) | 0) * S).toFixed(1)}`;
        // a hole in the ground (terrain showing through) inside the junction
        if (L0 === SURF.NONE && !touchesCircle && area > 0.5) bad.push(`${id}: a hole of ${area.toFixed(1)} m² in the ground at ${at}`);
        if (L0 === SURF.ROAD && area > 1) roadComps++;
        if ((L0 === SURF.PAVE || L0 === SURF.GREEN || L0 === SURF.HARD) && !touchesCircle) {
          // thickness: the deepest cell's distance to the component's edge (city-block, in cells)
          const set = new Set(cells);
          let ring0 = cells.filter((k) => [1, -1, n, -n].some((o) => !set.has(k + o)));
          const depth = new Map<number, number>();
          for (const k of ring0) depth.set(k, 1);
          let lvl = 1;
          while (ring0.length) {
            const next: number[] = [];
            for (const k of ring0) for (const o of [1, -1, n, -n]) if (set.has(k + o) && !depth.has(k + o)) { depth.set(k + o, lvl + 1); next.push(k + o); }
            ring0 = next;
            lvl++;
          }
          const thick = (lvl - 1) * S * 2;
          if (area < 1.5 || thick < 0.75) bad.push(`${id}: a ${SURF_NAME[L0]} sliver (${area.toFixed(1)} m², ${thick.toFixed(2)} m thick) at ${at}`);
        }
        if ((L0 === SURF.GREEN || L0 === SURF.HARD) && minD < rb.rOuter + 1.2) bad.push(`${id}: a ${SURF_NAME[L0]} median / splitter reaches the ring (${(minD - rb.rOuter).toFixed(2)} m from its kerb) at ${at}`);
      }
      if (roadComps === 0) bad.push(`${id}: no carriageway`);
      // every piece of carriageway reaches the ring or the domain circle over flush ground (no
      // dead-end stub behind a kerb; a runnable crossing across a mouth is flush, cars cross it)
      const flush = (k: number): boolean => lab[k] === SURF.ROAD || lab[k] === SURF.RUN || lab[k] === SURF.PED;
      const seenF = new Uint8Array(n * n);
      for (let k0 = 0; k0 < n * n; k0++) {
        if (lab[k0] !== SURF.ROAD || seenF[k0]) continue;
        const stack = [k0];
        seenF[k0] = 1;
        let road = 0, ok = false;
        while (stack.length) {
          const k = stack.pop()!;
          if (lab[k] === SURF.ROAD) road++;
          const i = k % n, j = (k / n) | 0;
          const d = Math.hypot(x0 + i * S - rb.cx, z0 + j * S - rb.cz);
          if (d < rb.rOuter || d > R - 0.6) ok = true;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const a = i + di, b = j + dj;
            if (a < 0 || b < 0 || a >= n || b >= n) continue;
            const kk = b * n + a;
            if (seenF[kk] || !flush(kk)) continue;
            seenF[kk] = 1;
            stack.push(kk);
          }
        }
        if (!ok && road * S * S > 1) bad.push(`${id}: an isolated piece of carriageway (${(road * S * S).toFixed(1)} m²) at ${(x0 + (k0 % n) * S).toFixed(1)},${(z0 + ((k0 / n) | 0) * S).toFixed(1)}`);
      }

      // --- 3. every runnable lane on runnable ground ---
      const lenP = (((rb.passToS - rb.passFromS) % L) + L) % L;
      const f = track.frameAt(0);
      let wrong = 0;
      let fw = "";
      for (let d = 0; d <= lenP; d += 0.5) {
        const s = (rb.passFromS + d) % L;
        track.frameAt(s, f);
        const lay = track.layoutAt(s);
        const si = track.stretchIndexAt(s);
        // (lanes change kind exactly at a stretch boundary: a few centimetres either way do not count)
        const stt = track.stretches[si]!;
        if (s - stt.fromS < 0.3 || stt.toS - s < 0.3) continue;
        const lanes = lay.offsets.map((_, k) => k).map((k) => ({ k, o: laneOffsetAt(track, k, s), hw: laneWidthAt(track, k, s) / 2, road: lay.kinds[k] === "road" }));
        lanes.forEach(({ k, o, hw: hw0 }) => {
          const hw = hw0 - 0.2;
          for (let t = -hw; t <= hw + 1e-6; t += hw / 2) {
            const x = f.x + f.nx * (o + t), z = f.z + f.nz * (o + t);
            if (Math.hypot(x - rb.cx, z - rb.cz) > R - 0.5) continue;
            const c = cover(x + 0.0123, z + 0.0071)[0] ?? SURF.NONE;
            // (where two lanes overlap at a stretch boundary blend, either lane's ground will do)
            const here = lanes.filter((q) => Math.abs(o + t - q.o) < q.hw);
            // (a path lane blending across a carriageway runs on its asphalt: the ground is what it really is)
            const ok = here.some((q) => (q.road ? c === SURF.ROAD : c === SURF.RUN || c === SURF.PED || c === SURF.ROAD));
            if (!ok) {
              wrong++;
              fw ||= `${lay.kinds[k]} lane ${k} at s=${s.toFixed(1)} lat=${(o + t).toFixed(1)} on ${SURF_NAME[c]}`;
            }
          }
        });
      }
      // (a path lane crossing an arm runs on that arm's asphalt; the kerb corner at the mouth may take one sample)
      if (wrong > 1) bad.push(`${id}: ${wrong} runnable-lane samples off runnable ground (${fw})`);

      // --- 4. the handover at the domain circle: the route's ground continues at the same height ---
      const chunks = new Set<number>();
      for (let d = -80; d <= lenP + 80; d += CHUNK / 2) chunks.add(Math.floor((((rb.passFromS + d) % L) + L) % L / CHUNK));
      const routeTris: { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; asphalt: boolean }[] = [];
      for (const ci of chunks) {
        const bag = new Bag();
        buildRoadChunk(ctx, bag, ts, ci * CHUNK, Math.min(L, (ci + 1) * CHUNK));
        const g = bag.build(new THREE.Group());
        g.updateMatrixWorld(true);
        g.traverse((m) => {
          if (!(m instanceof THREE.Mesh) || (m.material as THREE.Material).polygonOffset) return;
          const geo = m.geometry as THREE.BufferGeometry;
          const pos = geo.getAttribute("position");
          const col = geo.getAttribute("color");
          for (let i = 0; i + 2 < pos.count; i += 3) {
            const v = [0, 1, 2].map((q) => new THREE.Vector3().fromBufferAttribute(pos, i + q)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
            const nrm = new THREE.Vector3().subVectors(v[1], v[0]).cross(new THREE.Vector3().subVectors(v[2], v[0])).normalize();
            if (Math.abs(nrm.y) < 0.95) continue;
            const cx = (v[0].x + v[1].x + v[2].x) / 3, cz = (v[0].z + v[1].z + v[2].z) / 3;
            const dd = Math.hypot(cx - rb.cx, cz - rb.cz);
            if (dd < R - 0.05) bad.push(`${id}: route ground inside the domain at ${cx.toFixed(1)},${cz.toFixed(1)} (d ${dd.toFixed(2)} < ${R})`);
            if (dd > R + 6) continue;
            const c = col ? new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)) : new THREE.Color(1, 1, 1);
            routeTris.push({ a: v[0], b: v[1], c: v[2], asphalt: Math.abs(c.r - asph.r) + Math.abs(c.g - asph.g) + Math.abs(c.b - asph.b) < 0.05 });
          }
        });
      }
      const routeTop = (x: number, z: number): { y: number; asphalt: boolean } | null => {
        let best: { y: number; asphalt: boolean } | null = null;
        for (const t of routeTris) {
          const d = (t.b.z - t.c.z) * (t.a.x - t.c.x) + (t.c.x - t.b.x) * (t.a.z - t.c.z);
          if (Math.abs(d) < 1e-12) continue;
          const l1 = ((t.b.z - t.c.z) * (x - t.c.x) + (t.c.x - t.b.x) * (z - t.c.z)) / d;
          const l2 = ((t.c.z - t.a.z) * (x - t.c.x) + (t.a.x - t.c.x) * (z - t.c.z)) / d;
          const l3 = 1 - l1 - l2;
          if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
          const y = l1 * t.a.y + l2 * t.b.y + l3 * t.c.y;
          if (!best || y > best.y) best = { y, asphalt: t.asphalt };
        }
        return best;
      };
      let step = 0, seam = 0;
      let fs = "", fm = "";
      for (let k = 0; k < 720; k++) {
        const a = (k / 720) * Math.PI * 2;
        const xo = rb.cx + Math.cos(a) * (R + 0.3), zo = rb.cz + Math.sin(a) * (R + 0.3);
        const xi = rb.cx + Math.cos(a) * (R - 0.3), zi = rb.cz + Math.sin(a) * (R - 0.3);
        const pr = track.project(xo, zo, rb.passFromS + lenP / 2);
        const lay = track.layoutAt(pr.s);
        // only across the route's own carriageways and runnable lanes (pavement edges may differ by a smoothing step)
        const onCw = lay.carriageways.some((c) => pr.lateral > c.from + 0.3 && pr.lateral < c.to - 0.3);
        if (Math.abs(pr.lateral) > 40 || !onCw) continue;
        const out = routeTop(xo, zo);
        const li = cover(xi, zi)[0] ?? SURF.NONE;
        if (!out) {
          seam++;
          fm ||= `no route ground outside the circle at ${xo.toFixed(1)},${zo.toFixed(1)} lat ${pr.lateral.toFixed(1)}`;
          continue;
        }
        if (li === SURF.NONE) {
          seam++;
          fm ||= `no junction ground inside the circle at ${xi.toFixed(1)},${zi.toFixed(1)} lat ${pr.lateral.toFixed(1)}`;
          continue;
        }
        const yi = part.height(xi, zi) + SURF_DY[li]!;
        if (out.asphalt && li === SURF.ROAD && Math.abs(out.y - yi) > 0.05) {
          step++;
          fs ||= `${(out.y - yi).toFixed(3)} m at ${xi.toFixed(1)},${zi.toFixed(1)}`;
        }
        if (out.asphalt !== (li === SURF.ROAD)) {
          seam++;
          fm ||= `${out.asphalt ? "road" : "not road"} outside, ${SURF_NAME[li]} inside at ${xi.toFixed(1)},${zi.toFixed(1)} lat ${pr.lateral.toFixed(1)}`;
        }
      }
      if (step) bad.push(`${id}: ${step} steps in the carriageway at the domain circle (${fs})`);

      // --- 5. the perimeter: no strip of terrain between the junction's ground and the route's or
      // the network's ground beyond the circle (where the ground goes on, it goes on at the circle) ---
      const near = [...routeTris, ...netTris.filter((t) => t.flat && Math.hypot(t.a.x - rb.cx, t.a.z - rb.cz) < R + 12)];
      const outsideAt = (x: number, z: number, y: number | null): boolean => near.some((t) => {
        const d = (t.b.z - t.c.z) * (t.a.x - t.c.x) + (t.c.x - t.b.x) * (t.a.z - t.c.z);
        if (Math.abs(d) < 1e-12) return false;
        const l1 = ((t.b.z - t.c.z) * (x - t.c.x) + (t.c.x - t.b.x) * (z - t.c.z)) / d;
        const l2 = ((t.c.z - t.a.z) * (x - t.c.x) + (t.a.x - t.c.x) * (z - t.c.z)) / d;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) return false;
        return y === null || Math.abs(l1 * t.a.y + l2 * t.b.y + l3 * t.c.y - y) < 0.5;
      });
      const N = 720;
      const per = (2 * Math.PI * R) / N;
      let band = 0;
      let fb = "";
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2;
        const P = (r: number): [number, number] => [rb.cx + Math.cos(a) * r, rb.cz + Math.sin(a) * r];
        const [xi, zi] = P(R - 0.3);
        const li = cover(xi, zi)[0] ?? SURF.NONE;
        // (a splitter island ends at the circle in a kerbed edge where the network's two streets
        // part: the land between them is not a gap in the ground)
        if (li === SURF.NONE || li === SURF.HARD || li === SURF.GREEN) continue;
        const y = part.height(xi, zi);
        if (outsideAt(...P(R + 0.3), null)) continue;
        if (outsideAt(...P(R + 1.5), y) || outsideAt(...P(R + 3), y)) {
          band++;
          fb ||= `${SURF_NAME[li]} inside, terrain at ${P(R + 0.3).map((q) => q.toFixed(1)).join(",")}, ground again beyond`;
        }
      }
      if (band * per > 1) bad.push(`${id}: ${(band * per).toFixed(1)} m of terrain showing in a strip just outside the circle (${fb})`);

      // --- 6. split arms beyond the circle: no terrain between the two carriageways while they run
      // as a pair (the Universidad wedge, issue #44): from the circle out to 20 m beyond it, every
      // point between their kerbs is covered by the network's ground, until the ways part ---
      const armTris = netTris.filter((t) => Math.hypot(t.a.x - rb.cx, t.a.z - rb.cz) < R + 30);
      const netAt = (x: number, z: number): boolean => armTris.some((t) => {
        const d = (t.b.z - t.c.z) * (t.a.x - t.c.x) + (t.c.x - t.b.x) * (t.a.z - t.c.z);
        if (Math.abs(d) < 1e-12) return false;
        const l1 = ((t.b.z - t.c.z) * (x - t.c.x) + (t.c.x - t.b.x) * (z - t.c.z)) / d;
        const l2 = ((t.c.z - t.a.z) * (x - t.c.x) + (t.a.x - t.c.x) * (z - t.c.z)) / d;
        return l1 >= -1e-4 && l2 >= -1e-4 && 1 - l1 - l2 >= -1e-4;
      });
      for (const arm of rb.arms) {
        if (!arm.splitter || arm.onRoute !== null || arm.osmWays.length < 2) continue;
        const stA = city.streets.find((s) => s.osmWay === arm.osmWays[0]);
        const stB = city.streets.find((s) => s.osmWay === arm.osmWays[1]);
        if (!stA || !stB || stA.onRoute || stB.onRoute) continue;
        const hA = widthOf(stA).road / 2, hB = widthOf(stB).road / 2;
        const A: { x: number; z: number }[] = [];
        for (let i = 0; i + 1 < stA.pts.length; i += 2) A.push({ x: stA.pts[i]!, z: stA.pts[i + 1]! });
        // (from the ring outwards: atRadius walks the line from its first point)
        if (Math.hypot(A[0]!.x - rb.cx, A[0]!.z - rb.cz) > Math.hypot(A[A.length - 1]!.x - rb.cx, A[A.length - 1]!.z - rb.cz)) A.reverse();
        let prevGap = Infinity;
        let holes = 0;
        let fh = "";
        for (let d = R + 0.5; d <= R + 20; d += 0.5) {
          const p = atRadius(A, rb.cx, rb.cz, d);
          if (!p) break;
          // the nearest point of B (not one of its ends: past them the pair is over)
          let best = { x: 0, z: 0, d: Infinity, end: false };
          for (let i = 0; i + 3 < stB.pts.length; i += 2) {
            const ax = stB.pts[i]!, az = stB.pts[i + 1]!, bx = stB.pts[i + 2]!, bz = stB.pts[i + 3]!;
            const dx = bx - ax, dz = bz - az;
            const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
            const dd = Math.hypot(p.x - ax - dx * t, p.z - az - dz * t);
            if (dd < best.d) best = { x: ax + dx * t, z: az + dz * t, d: dd, end: (i === 0 && t <= 0) || (i + 4 >= stB.pts.length && t >= 1) };
          }
          if (best.end) break;
          const gap = best.d - hA - hB;
          if (gap > 12 && gap >= prevGap) break;
          prevGap = gap;
          if (gap < 0.3) continue;
          const nx = (best.x - p.x) / best.d, nz = (best.z - p.z) / best.d;
          // (another carriageway running between them, a service road beside a main one: not a
          // median; the network leaves those pairs alone)
          const mx = p.x + nx * (hA + gap / 2), mz = p.z + nz * (hA + gap / 2);
          if (city.streets.some((o) => o !== stA && o !== stB && !o.onRoute && !widthOf(o).ped && Array.from({ length: o.pts.length / 2 - 1 }, (_, i) => i * 2).some((i) => {
            const ax = o.pts[i]!, az = o.pts[i + 1]!, dx = o.pts[i + 2]! - ax, dz = o.pts[i + 3]! - az;
            const t = Math.max(0, Math.min(1, ((mx - ax) * dx + (mz - az) * dz) / (dx * dx + dz * dz || 1)));
            return Math.hypot(mx - ax - dx * t, mz - az - dz * t) < widthOf(o).road / 2;
          }))) continue;
          for (let l = hA + 0.15; l < hA + gap - 0.1; l += 0.5) {
            const x = p.x + nx * l, z = p.z + nz * l;
            if (Math.hypot(x - rb.cx, z - rb.cz) < R + 0.3) continue;
            if (!netAt(x, z)) {
              holes++;
              fh ||= `${x.toFixed(1)},${z.toFixed(1)} (${(d - R).toFixed(1)} m beyond the circle, gap ${gap.toFixed(1)} m)`;
            }
          }
        }
        if (holes * 0.25 > 0.5) bad.push(`${id}: ${(holes * 0.25).toFixed(1)} m² of terrain between the two ways of ${arm.name} beyond the circle (${fh})`);
      }
    }
    expect(bad.slice(0, 60)).toEqual([]);
  }, 600_000);

  it("a carriageway mapped straight across a ring's island (a through-about) is road, with island either side of it", async () => {
    const { createTrack, validateCity } = await import("../../city");
    const { buildContext } = await import("./context");
    const { ringsOf, partitionOf, SURF, SURF_NAME } = await import("./junctions");
    const city = validateCity(JSON.parse(readFileSync("public/data/city.json", "utf8")));
    const ctx = buildContext(city, createTrack(city));
    const bad: string[] = [];
    let checked = 0;
    for (const ring of ringsOf(ctx)) {
      const rb = ring.rb;
      if (!rb.through.length) continue;
      const part = partitionOf(ctx, ring);
      let island = 0;
      for (const th of rb.through) {
        for (let i = 0; i + 3 < th.line.length; i += 2) {
          const ax = th.line[i]!, az = th.line[i + 1]!, bx = th.line[i + 2]!, bz = th.line[i + 3]!;
          const len = Math.hypot(bx - ax, bz - az);
          for (let d = 0; d <= len; d += 0.5) {
            const x = ax + ((bx - ax) * d) / len, z = az + ((bz - az) * d) / len;
            if (Math.hypot(x - rb.cx, z - rb.cz) > rb.rInner - 0.5) continue;
            checked++;
            // across the carriageway's width (less 0.4 m at each kerb)
            for (let o = -th.width / 2 + 0.4; o <= th.width / 2 - 0.4; o += 0.5) {
              const px = x - ((bz - az) / len) * o, pz = z + ((bx - ax) / len) * o;
              const lab = part.label(px, pz);
              if (lab !== SURF.ROAD) bad.push(`${rb.id} way ${th.osmWay}: ${SURF_NAME[lab]} at ${px.toFixed(1)},${pz.toFixed(1)}`);
            }
          }
        }
      }
      // the island is still there beside the cut (not swallowed whole)
      for (let a = 0; a < 64; a++) {
        const q = (a / 64) * Math.PI * 2;
        if (part.label(rb.cx + Math.cos(q) * (rb.rInner - 2), rb.cz + Math.sin(q) * (rb.rInner - 2)) === SURF.ISLAND) island++;
      }
      if (island < 16) bad.push(`${rb.id}: only ${island}/64 of the island left round its edge`);
    }
    expect(checked).toBeGreaterThan(0);
    expect(bad.slice(0, 20)).toEqual([]);
  }, 600_000);
});

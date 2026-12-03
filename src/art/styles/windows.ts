/**
 * Window drawings for the prototype looks: one cell of the shared 4 x 4 window texture each (the
 * texture multiplies the wall colour, so white leaves the wall as it is). Badajoz windows: white
 * reveals, roller blinds (persianas) half down, green shutters and iron grilles (rejas) in the
 * old town, balconies with forged railings.
 */
type Cell = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, i: number, lit: boolean, on: boolean) => void;

/** Deterministic 0..1 per cell and salt. */
const r01 = (i: number, salt: number): number => {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** The window opening inside a cell. */
function hole(x: number, y: number, w: number, h: number): { x0: number; y0: number; ww: number; hh: number } {
  return { x0: x + w * 0.29, y0: y + h * 0.17, ww: w * 0.42, hh: h * 0.64 };
}

/** Plano: pale blue panes with a white sill, like the map's buildings seen close. */
export const planoWindow: Cell = (ctx, x, y, w, h, _i, lit, on) => {
  const { x0, y0, ww, hh } = hole(x, y, w, h);
  if (lit) {
    if (on) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(x0, y0, ww, hh);
    }
    return;
  }
  ctx.fillStyle = "#c2cfd9";
  ctx.fillRect(x0 - 2, y0 - 2, ww + 4, hh + 4);
  ctx.fillStyle = "#a7bccd";
  ctx.fillRect(x0, y0, ww, hh);
  ctx.fillStyle = "#e9eef2";
  ctx.fillRect(x0 + ww / 2 - 1, y0, 2, hh);
};

/** Toon: bold dark reveal, bright glass with a reflection stripe, some green blinds. */
export const toonWindow: Cell = (ctx, x, y, w, h, i, lit, on) => {
  const { x0, y0, ww, hh } = hole(x, y, w, h);
  const blind = r01(i, 1) < 0.45 ? hh * (0.25 + 0.4 * r01(i, 2)) : 0;
  if (lit) {
    if (on) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(x0, y0 + blind, ww, hh - blind);
    }
    return;
  }
  ctx.fillStyle = "#2a2a3a";
  ctx.fillRect(x0 - 3, y0 - 3, ww + 6, hh + 6);
  ctx.fillStyle = "#4f86bd";
  ctx.fillRect(x0, y0, ww, hh);
  ctx.fillStyle = "#9ccbf0";
  ctx.beginPath();
  ctx.moveTo(x0 + ww * 0.15, y0 + hh);
  ctx.lineTo(x0 + ww * 0.45, y0 + hh);
  ctx.lineTo(x0 + ww * 0.95, y0 + hh * 0.2);
  ctx.lineTo(x0 + ww * 0.65, y0 + hh * 0.2);
  ctx.fill();
  if (blind > 0) {
    ctx.fillStyle = "#3f8a52";
    ctx.fillRect(x0, y0, ww, blind);
    ctx.fillStyle = "#2c6a3c";
    for (let k = y0 + 3; k < y0 + blind; k += 4) ctx.fillRect(x0, k, ww, 1.4);
  }
  ctx.fillStyle = "#2a2a3a";
  ctx.fillRect(x0 - 5, y0 + hh + 2, ww + 10, 3);
};

/** Maqueta: dark glass behind a light frame, beige or brown persianas at different heights, a sill shadow. */
export const maquetaWindow: Cell = (ctx, x, y, w, h, i, lit, on) => {
  const { x0, y0, ww, hh } = hole(x, y, w, h);
  const blind = hh * (0.15 + 0.7 * r01(i, 3));
  if (lit) {
    if (on) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(x0 + 2, y0 + blind, ww - 4, hh - blind - 2);
      ctx.fillStyle = "#9a8f80";
      for (let k = y0 + 2; k < y0 + blind; k += 3) ctx.fillRect(x0 + 2, k, ww - 4, 1);
    }
    return;
  }
  // reveal: the wall's own colour, shaded on top and left
  ctx.fillStyle = "#cfc6ba";
  ctx.fillRect(x0 - 3, y0 - 3, ww + 6, hh + 6);
  ctx.fillStyle = "#f7f5f0";
  ctx.fillRect(x0, y0, ww, hh);
  ctx.fillStyle = "#2b3540";
  ctx.fillRect(x0 + 2, y0 + 2, ww - 4, hh - 4);
  ctx.fillStyle = "#4a5a69";
  ctx.fillRect(x0 + 2, y0 + 2, (ww - 4) / 2 - 1, hh - 4);
  ctx.fillStyle = "#f7f5f0";
  ctx.fillRect(x0 + ww / 2 - 1, y0 + 2, 2, hh - 4);
  const brown = r01(i, 4) < 0.4;
  ctx.fillStyle = brown ? "#7a5b43" : "#d9ccb2";
  ctx.fillRect(x0 + 2, y0 + 2, ww - 4, blind);
  ctx.fillStyle = brown ? "#5d4433" : "#bfb196";
  for (let k = y0 + 4; k < y0 + blind; k += 3) ctx.fillRect(x0 + 2, k, ww - 4, 1);
  // sill and its shadow
  ctx.fillStyle = "#faf8f4";
  ctx.fillRect(x0 - 4, y0 + hh, ww + 8, 3);
  ctx.fillStyle = "#d6cfc5";
  ctx.fillRect(x0 - 3, y0 + hh + 3, ww + 6, 2);
};

/** Pintado: hand-painted, slightly crooked; green shutters, rejas or a balcony rail on some. */
export const pintadoWindow: Cell = (ctx, x, y, w, h, i, lit, on) => {
  const { x0, y0, ww, hh } = hole(x, y, w, h);
  const j = (k: number): number => (r01(i, k) - 0.5) * 2.2;
  const shutters = r01(i, 5) < 0.5;
  const reja = !shutters && r01(i, 6) < 0.55;
  if (lit) {
    if (on) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(x0 + j(1), y0 + j(2), ww, hh);
    }
    return;
  }
  ctx.save();
  ctx.translate(x0 + ww / 2, y0 + hh / 2);
  ctx.rotate(j(7) * 0.012);
  ctx.translate(-ww / 2, -hh / 2);
  // a soft painted halo of darker plaster round the opening
  ctx.fillStyle = "rgba(160,130,100,0.25)";
  ctx.fillRect(-4, -4, ww + 8, hh + 9);
  ctx.fillStyle = "#33465a";
  ctx.fillRect(0, 0, ww, hh);
  ctx.fillStyle = "rgba(150,190,220,0.55)";
  ctx.fillRect(3, 3, ww * 0.35, hh * 0.5);
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(ww * 0.55, hh * 0.15, 2, hh * 0.5);
  if (shutters) {
    ctx.fillStyle = "#4e7b4c";
    ctx.fillRect(-ww * 0.42, -1, ww * 0.4, hh + 2);
    ctx.fillRect(ww + ww * 0.02, -1, ww * 0.4, hh + 2);
    ctx.fillStyle = "#3d6340";
    for (let k = 2; k < hh; k += 3.5) {
      ctx.fillRect(-ww * 0.4, k, ww * 0.36, 1.2);
      ctx.fillRect(ww + ww * 0.04, k, ww * 0.36, 1.2);
    }
  }
  if (reja) {
    ctx.fillStyle = "#26211e";
    for (let k = 3; k < ww; k += 5) ctx.fillRect(k, 0, 1.4, hh);
    ctx.fillRect(0, hh * 0.35, ww, 1.4);
    ctx.fillRect(0, hh * 0.7, ww, 1.4);
  } else if (!shutters) {
    // a little balcony rail across the bottom third
    ctx.fillStyle = "#26211e";
    ctx.fillRect(-5, hh * 0.62, ww + 10, 1.6);
    for (let k = -4; k < ww + 5; k += 3.5) ctx.fillRect(k, hh * 0.62, 1, hh * 0.38);
  }
  ctx.fillStyle = "#f4ede2";
  ctx.fillRect(-5, hh, ww + 10, 3);
  ctx.restore();
};

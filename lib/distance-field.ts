const FAR = 1e9;
/** Pixels from the outline up to which the distance is worked out with care. Further away nobody looks. */
const NEAR = 12;

/**
 * How far inside is the middle of a pixel that a straight outline covers in part (Gustavson and
 * Strand, 2011). The outline is taken to be square to where the coverage grows, (gx, gy).
 */
function depthOf(coverage: number, gx: number, gy: number) {
  const length = Math.hypot(gx, gy);
  if (!length) return coverage - 0.5;
  const long = Math.max(Math.abs(gx), Math.abs(gy)) / length;
  const short = Math.min(Math.abs(gx), Math.abs(gy)) / length;
  const corner = short / long / 2;
  if (coverage < corner) return Math.sqrt(2 * long * short * coverage) - (long + short) / 2;
  if (coverage > 1 - corner) return (long + short) / 2 - Math.sqrt(2 * long * short * (1 - coverage));
  return (coverage - 0.5) * long;
}

/** How deep each pixel of the outline is, and NaN everywhere else. */
function outlineOf(alpha: Uint8Array, width: number, height: number) {
  const depth = new Float32Array(width * height).fill(NaN);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : alpha[y * width + x]);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = alpha[y * width + x];
      // Outlines that fall just between two pixels belong to the one that is inside.
      if (!a || (a === 255 && at(x - 1, y) && at(x + 1, y) && at(x, y - 1) && at(x, y + 1))) continue;
      const gx = at(x + 1, y - 1) + Math.SQRT2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - Math.SQRT2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + Math.SQRT2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - Math.SQRT2 * at(x, y - 1) - at(x + 1, y - 1);
      depth[y * width + x] = depthOf(a / 255, gx, gy);
    }
  }
  return depth;
}

/** For each pixel, the row of the nearest pixel of the outline in its own column. */
function nearestInColumn(depth: Float32Array, width: number, height: number) {
  const rows = new Int32Array(width * height);
  for (let i = 0; i < rows.length; i++) rows[i] = depth[i] === depth[i] ? Math.floor(i / width) : i < width ? -FAR : rows[i - width];
  for (let i = rows.length - width - 1; i >= 0; i--) {
    const y = Math.floor(i / width);
    const below = rows[i + width];
    if (Math.abs(below - y) < Math.abs(rows[i] - y)) rows[i] = below;
  }
  return rows;
}

/**
 * Distance to the outline of a drawing in pixels, positive inside, from the coverage of each pixel.
 * It finds the nearest pixel of the outline (Felzenszwalb and Huttenlocher) and adds how deep that
 * one is, so that slanted lines come out straight and not as steps. Near the outline, the pixels
 * around that one are asked too: it can be nearer in one of them although its middle is not.
 */
export function signedDistance(alpha: Uint8Array, width: number, height: number) {
  const depth = outlineOf(alpha, width, height);
  const rows = nearestInColumn(depth, width, height);
  const field = new Float32Array(width * height);
  // Lower envelope of the parabolas of a row: the columns that win somewhere, and from where on.
  const columns = new Int32Array(width);
  const from = new Float64Array(width + 1);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let last = -1;
    for (let x = 0; x < width; x++) {
      const up = rows[row + x] - y;
      if (up < -height) continue;
      let start = -FAR;
      while (last >= 0) {
        const other = columns[last];
        const rise = rows[row + other] - y;
        start = (up * up - rise * rise + x * x - other * other) / (x - other) / 2;
        if (start > from[last]) break;
        last--;
      }
      columns[++last] = x;
      from[last] = last ? start : -FAR;
    }
    for (let x = 0, k = 0; x < width; x++) {
      const side = alpha[row + x] > 127 ? 1 : -1;
      let distance = side * FAR;
      if (last >= 0) {
        while (k < last && from[k + 1] < x) k++;
        const column = columns[k];
        const nearest = rows[row + column];
        const around = (x - column) ** 2 + (y - nearest) ** 2 < NEAR ** 2 ? 1 : 0;
        for (let v = Math.max(0, nearest - around); v <= Math.min(height - 1, nearest + around); v++) {
          for (let u = Math.max(0, column - around); u <= Math.min(width - 1, column + around); u++) {
            const found = side * Math.sqrt((x - u) * (x - u) + (y - v) * (y - v)) + depth[v * width + u];
            // Comparing with NaN is never true, so what is not outline is passed over.
            if (side > 0 ? found < distance : found > distance) distance = found;
          }
        }
      }
      field[row + x] = distance;
    }
  }
  return field;
}

/** Irons out the wobble that the pixels of the drawing leave on slanted lines. Corners come out a little rounder. */
export function smoothField(field: Float32Array<ArrayBuffer>, width: number, passes: number) {
  let from = field;
  let to = field.slice();
  for (let pass = 0; pass < passes * 2; pass++) {
    // Across and then down. At the sides it mixes the end of a row with the next one: nothing is drawn there.
    const step = pass % 2 ? width : 1;
    for (let i = 2 * step; i < from.length - 2 * step; i++) {
      to[i] = (from[i - 2 * step] + from[i + 2 * step] + 4 * (from[i - step] + from[i + step]) + 6 * from[i]) / 16;
    }
    [from, to] = [to, from];
  }
  return from;
}

export interface Drawing {
  /** Coverage of each pixel. */
  alpha: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  /** Times it is ironed out: for outlines that will be seen much larger than they were drawn. */
  smooth?: number;
}

/** Distance to the outline of a drawing, as a share of its height and positive inside. */
export function fieldOf({ alpha, width, height, smooth = 0 }: Drawing) {
  return smoothField(signedDistance(alpha, width, height), width, smooth).map((distance) => distance / height);
}

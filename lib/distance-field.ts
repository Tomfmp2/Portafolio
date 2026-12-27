const FAR = 1e20;

/** Exact 1D squared distance transform (Felzenszwalb and Huttenlocher). */
function distance1D(grid: Float64Array, offset: number, stride: number, length: number, f: Float64Array, v: Uint16Array, z: Float64Array) {
  v[0] = 0;
  z[0] = -FAR;
  z[1] = FAR;
  f[0] = grid[offset];
  for (let q = 1, k = 0; q < length; q++) {
    f[q] = grid[offset + q * stride];
    let s: number;
    do {
      const r = v[k];
      s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = FAR;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    grid[offset + q * stride] = f[r] + (q - r) * (q - r);
  }
}

function distance2D(grid: Float64Array, width: number, height: number) {
  const size = Math.max(width, height);
  const f = new Float64Array(size);
  const v = new Uint16Array(size);
  const z = new Float64Array(size + 1);
  for (let x = 0; x < width; x++) distance1D(grid, x, width, height, f, v, z);
  for (let y = 0; y < height; y++) distance1D(grid, y * width, 1, width, f, v, z);
}

/** Weights of a soft blur one pixel wide. */
const BLUR = [1, 4, 6, 4, 1].map((weight) => weight / 16);

/** Irons out the wobble that the pixels of the drawing leave on slanted lines. Corners come out a little rounder. */
export function smoothField(field: Float32Array<ArrayBuffer>, width: number, height: number, passes: number) {
  let from = field;
  let to = new Float32Array(field.length);
  for (const [stride, length, lines, step] of Array.from({ length: passes }, () => [[1, width, height, width], [width, height, width, 1]]).flat()) {
    for (let line = 0; line < lines; line++) {
      const start = line * step;
      for (let i = 0; i < length; i++) {
        let sum = 0;
        for (let k = -2; k <= 2; k++) sum += BLUR[k + 2] * from[start + Math.min(length - 1, Math.max(0, i + k)) * stride];
        to[start + i * stride] = sum;
      }
    }
    [from, to] = [to, from];
  }
  return from;
}

/** Distance to the outline of a drawing in pixels, positive inside, from the coverage of each pixel. */
export function signedDistance(alpha: Uint8Array, width: number, height: number) {
  const outside = new Float64Array(width * height);
  const inside = new Float64Array(width * height);
  for (let i = 0; i < alpha.length; i++) {
    const a = alpha[i] / 255;
    const d = 0.5 - a;
    outside[i] = a === 0 ? FAR : d > 0 ? d * d : 0;
    inside[i] = a === 1 ? FAR : d < 0 ? d * d : 0;
  }
  distance2D(outside, width, height);
  distance2D(inside, width, height);
  const field = new Float32Array(width * height);
  for (let i = 0; i < field.length; i++) field[i] = Math.sqrt(inside[i]) - Math.sqrt(outside[i]);
  return field;
}

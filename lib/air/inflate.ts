/**
 * Inflates the silhouette of a glyph into a closed mesh, like a balloon cut
 * from two sheets: the height is the square root of the solution of a Poisson
 * equation that is zero on the outline, so thin strokes come out as tubes and
 * junctions come out fatter, with no seams and an exact normal at every point.
 *
 * It only needs the pixels of the letter. That is why any character works and
 * no model is ever downloaded.
 */

import { signedDistance } from "@/lib/distance-field";

export interface GlyphMask {
  /** Coverage of the glyph, one byte per pixel. */
  alpha: Uint8Array;
  width: number;
  height: number;
  /** Pixels per em the glyph was drawn at. */
  em: number;
  /** Distance between mesh vertices, in mask pixels. */
  step: number;
}

export interface Skin {
  /** x, y, z and closeness to the outline (0 at the rim), in em, centred on the mask. */
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

export interface InflatedGlyph extends Skin {
  /** Discs that cover the silhouette (x, y, radius in em): its collision shape. */
  discs: Float32Array;
}

/** How deep a stroke is compared with its width: 0.72 would be a perfect tube. */
const DEPTH = 0.66;
const SOR_WEIGHT = 1.88;
const SOR_SWEEPS = 90;
/** Rings between the inner mesh and the rim, as a fraction of the way in. */
const RINGS = [0.62, 0.32, 0.12, 0.025, 0];
const MAX_DISCS = 9;
/** How round the corners are, in em. Air does not reach into a sharp one. */
const ROUND = 0.026;

/**
 * The letter without its sharp corners. Once it is blurred, its edge goes on where it was along every
 * straight line and is only further in at the corners, so the outline is taken again from there.
 */
function roundCorners(alpha: Uint8Array, width: number, height: number, spread: number) {
  // Three averages in a row are as good as a bell curve, and cost the same however wide they are.
  const reach = Math.max(1, Math.round((Math.sqrt(4 * spread * spread + 1) - 1) / 2));
  const size = 2 * reach + 1;
  let from = Float32Array.from(alpha, (value) => value / 255);
  let to = new Float32Array(from.length);
  const average = (first: number, step: number, length: number) => {
    let sum = 0;
    for (let k = 0; k < Math.min(reach, length); k++) sum += from[first + k * step];
    for (let k = 0; k < length; k++) {
      if (k + reach < length) sum += from[first + (k + reach) * step];
      if (k - reach - 1 >= 0) sum -= from[first + (k - reach - 1) * step];
      to[first + k * step] = sum / size;
    }
  };
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < height; y++) average(y * width, 1, width);
    [from, to] = [to, from];
    for (let x = 0; x < width; x++) average(x, width, height);
    [from, to] = [to, from];
  }
  // As steep as an edge that takes a single pixel.
  const steep = spread * Math.sqrt(2 * Math.PI);
  return Uint8Array.from(from, (value) => 255 * Math.min(1, Math.max(0, (value - 0.5) * steep + 0.5)));
}

/** Solves ∇²u = -4 inside the glyph with u = 0 exactly on the (sub-pixel) outline. */
function solvePressure(distance: Float32Array, width: number, height: number) {
  const u = new Float32Array(width * height);
  const cells: number[] = [];
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) if (distance[y * width + x] > 0) cells.push(y * width + x);
  const around = [1, -1, width, -width];
  const weight = new Float32Array(cells.length);
  cells.forEach((cell, i) => {
    let diagonal = 4;
    for (const step of around) {
      const d = distance[cell + step];
      if (d > 0) continue;
      // The outline crosses between both cells: extrapolate past it so the zero lands on the crossing.
      const reach = Math.max(0.12, distance[cell] / (distance[cell] - d));
      diagonal += (1 - reach) / reach;
    }
    weight[i] = 1 / diagonal;
    u[cell] = distance[cell] * 8;
  });
  for (let sweep = 0; sweep < SOR_SWEEPS; sweep++) {
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const next = (u[c + 1] + u[c - 1] + u[c + width] + u[c - width] + 4) * weight[i];
      u[c] += SOR_WEIGHT * (next - u[c]);
    }
  }
  return u;
}

/** Continues the pressure below zero just outside the outline, so its slope there is not cut short. */
function extendOutside(u: Float32Array, distance: Float32Array, width: number, height: number) {
  const slope = new Float32Array(u.length);
  const known = new Uint8Array(u.length);
  for (let i = 0; i < u.length; i++) if (distance[i] > 0.35) { slope[i] = u[i] / distance[i]; known[i] = 1; }
  for (let layer = 1; layer <= 5; layer++) {
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (known[i]) continue;
      let sum = 0;
      let count = 0;
      for (let dy = -width; dy <= width; dy += width) for (let dx = -1; dx <= 1; dx++) {
        const n = i + dx + dy;
        if (known[n] && known[n] <= layer) { sum += slope[n]; count++; }
      }
      if (!count) continue;
      slope[i] = sum / count;
      known[i] = layer + 1;
      if (distance[i] <= 0.35) u[i] = slope[i] * distance[i];
    }
  }
}

function blur(field: Float32Array, width: number, height: number, passes: number) {
  const copy = new Float32Array(field.length);
  for (let pass = 0; pass < passes; pass++) {
    copy.set(field);
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      field[i] = (copy[i] * 4 + (copy[i - 1] + copy[i + 1] + copy[i - width] + copy[i + width]) * 2 + copy[i - width - 1] + copy[i - width + 1] + copy[i + width - 1] + copy[i + width + 1]) / 16;
    }
  }
}

function gradients(field: Float32Array, width: number, height: number, passes: number) {
  const gx = new Float32Array(field.length);
  const gy = new Float32Array(field.length);
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    gx[i] = (field[i + 1] - field[i - 1]) / 2;
    gy[i] = (field[i + width] - field[i - width]) / 2;
  }
  blur(gx, width, height, passes);
  blur(gy, width, height, passes);
  return { gx, gy };
}

/** Greedy cover: the largest disc that still fits, then the next one on what is left. */
function coverWithDiscs(distance: Float32Array, width: number, height: number) {
  const discs: { x: number; y: number; r: number }[] = [];
  const left = distance.slice();
  let first = 0;
  while (discs.length < MAX_DISCS) {
    let best = -1;
    let radius = 0;
    for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
      const i = y * width + x;
      if (left[i] > radius) { radius = left[i]; best = i; }
    }
    first ||= radius;
    if (best < 0 || radius < first * 0.45) break;
    const x = best % width;
    const y = (best - x) / width;
    discs.push({ x, y, r: radius });
    const reach = radius * 1.45;
    for (let j = Math.max(0, Math.floor(y - reach)); j < Math.min(height, y + reach); j++)
      for (let i = Math.max(0, Math.floor(x - reach)); i < Math.min(width, x + reach); i++)
        if ((i - x) ** 2 + (j - y) ** 2 < reach * reach) left[j * width + i] = 0;
  }
  return discs;
}

export function inflate(mask: GlyphMask): InflatedGlyph {
  const { width, height, em, step } = mask;
  const distance = signedDistance(roundCorners(mask.alpha, width, height, ROUND * em), width, height);
  const u = solvePressure(distance, width, height);
  extendOutside(u, distance, width, height);
  const slope = gradients(u, width, height, 3);
  const outward = gradients(distance, width, height, 3);

  const sample = (field: Float32Array, x: number, y: number) => {
    const cx = Math.min(width - 1.001, Math.max(0, x));
    const cy = Math.min(height - 1.001, Math.max(0, y));
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const fx = cx - x0;
    const fy = cy - y0;
    const i = y0 * width + x0;
    return (field[i] * (1 - fx) + field[i + 1] * fx) * (1 - fy) + (field[i + width] * (1 - fx) + field[i + width + 1] * fx) * fy;
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const discs = coverWithDiscs(distance, width, height);
  const widest = discs[0]?.r ?? 1;

  const addVertex = (x: number, y: number, rim = false) => {
    const height2 = rim ? 0 : Math.max(0, sample(u, x, y));
    const z = DEPTH * Math.sqrt(height2);
    // The surface is z² = k²·u, so its normal needs no division and is well defined at the rim.
    const nx = -DEPTH * DEPTH * sample(slope.gx, x, y);
    const ny = -DEPTH * DEPTH * sample(slope.gy, x, y);
    const nz = 2 * z;
    const length = Math.hypot(nx, ny, nz) || 1;
    positions.push((x - width / 2) / em, (height / 2 - y) / em, z / em, rim ? 0 : Math.min(1, Math.max(0, sample(distance, x, y) / widest)));
    normals.push(nx / length, -ny / length, nz / length);
    return positions.length / 4 - 1;
  };

  const inset = step * 0.95;
  const columns = Math.floor((width - 1) / step) + 1;
  const rows = Math.floor((height - 1) / step) + 1;
  const level = new Float32Array(columns * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) level[j * columns + i] = sample(distance, i * step, j * step) - inset;

  const nodeVertex = new Int32Array(columns * rows).fill(-1);
  const edgeVertex = new Map<number, number>();
  const node = (i: number, j: number) => {
    const n = j * columns + i;
    if (nodeVertex[n] < 0) nodeVertex[n] = addVertex(i * step, j * step);
    return nodeVertex[n];
  };
  /** Vertex where the inner outline crosses a grid edge, followed by its rings out to the rim. */
  const crossing = (a: number, b: number) => {
    const key = a < b ? a * columns * rows + b : b * columns * rows + a;
    const found = edgeVertex.get(key);
    if (found !== undefined) return found;
    const t = level[a] / (level[a] - level[b]);
    const ax = (a % columns) * step;
    const ay = Math.floor(a / columns) * step;
    let x = ax + ((b % columns) * step - ax) * t;
    let y = ay + (Math.floor(b / columns) * step - ay) * t;
    const direction = () => {
      const gx = sample(outward.gx, x, y);
      const gy = sample(outward.gy, x, y);
      const length = Math.hypot(gx, gy) || 1;
      return [gx / length, gy / length] as const;
    };
    const [dx, dy] = direction();
    const miss = inset - sample(distance, x, y);
    x += dx * miss;
    y += dy * miss;
    const index = addVertex(x, y);
    const reach = sample(distance, x - dx * inset, y - dy * inset);
    RINGS.forEach((ring) => {
      const travel = (inset + reach) * (1 - ring);
      addVertex(x - dx * travel, y - dy * travel, ring === 0);
    });
    edgeVertex.set(key, index);
    return index;
  };

  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < columns - 1; i++) {
    const corners = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]] as const;
    const ids = corners.map(([x, y]) => y * columns + x);
    const inside = ids.map((id) => level[id] > 0);
    if (!inside.some(Boolean)) continue;
    const polygon: number[] = [];
    const cuts: { vertex: number; leaving: boolean }[] = [];
    for (let k = 0; k < 4; k++) {
      const next = (k + 1) % 4;
      if (inside[k]) polygon.push(node(corners[k][0], corners[k][1]));
      if (inside[k] !== inside[next]) {
        const vertex = crossing(ids[k], ids[next]);
        polygon.push(vertex);
        cuts.push({ vertex, leaving: inside[k] });
      }
    }
    for (let k = 1; k < polygon.length - 1; k++) indices.push(polygon[0], polygon[k], polygon[k + 1]);
    cuts.forEach((cut, k) => {
      if (!cut.leaving) return;
      const from = cut.vertex;
      const to = cuts[(k + 1) % cuts.length].vertex;
      for (let ring = 0; ring < RINGS.length; ring++) {
        indices.push(from + ring, from + ring + 1, to + ring + 1, from + ring, to + ring + 1, to + ring);
      }
    });
  }

  // The back is the same sheet mirrored; both share the rim positions, so the mesh is closed.
  const count = positions.length / 4;
  const allPositions = new Float32Array(count * 8);
  const allNormals = new Float32Array(count * 6);
  allPositions.set(positions);
  allNormals.set(normals);
  for (let v = 0; v < count; v++) {
    allPositions.set([positions[v * 4], positions[v * 4 + 1], -positions[v * 4 + 2], positions[v * 4 + 3]], (count + v) * 4);
    allNormals.set([normals[v * 3], normals[v * 3 + 1], -normals[v * 3 + 2]], (count + v) * 3);
  }
  const allIndices = new Uint32Array(indices.length * 2);
  allIndices.set(indices);
  for (let t = 0; t < indices.length; t += 3) allIndices.set([indices[t] + count, indices[t + 2] + count, indices[t + 1] + count], indices.length + t);

  return {
    positions: allPositions,
    normals: allNormals,
    indices: allIndices,
    discs: new Float32Array(discs.flatMap(({ x, y, r }) => [(x - width / 2) / em, (height / 2 - y) / em, r / em])),
  };
}

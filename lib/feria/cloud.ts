import { signedDistance } from "../distance-field";

/**
 * One cloud of balls that casts a different drawing from each lamp.
 *
 * The lamps are in a row, evenly spaced. A ball then casts its three shadows at one height of the
 * wall, evenly spaced too, and how far apart depends only on how far it is from the wall. So three
 * things say where a ball is: where its middle shadow falls, across and down, and the gap between
 * shadows. The solver looks for gaps with which the three shadows of a ball fall inside the three
 * drawings at once, or out of sight.
 *
 * Mitra and Pauly (Shadow Art, 2009) carve a solid, and have to bend the drawings when they
 * contradict each other. With loose balls, and a wall that ends, there is nothing to bend.
 */

/** What each lamp has to draw: the coverage of the whole wall, all of them of the same size. */
export interface Order {
  /** One drawing for each lamp, from left to right, or a single one for the lamp in the middle. */
  drawings: Uint8Array[];
  width: number;
  height: number;
  /** Gaps between shadows that most balls have, in pixels of the drawings. */
  gaps: { from: number; to: number };
  /** Sizes of the shadows, from the largest to the smallest, in pixels. */
  sizes: readonly number[];
  /** Balls that there have to be. The ones that are not needed hide behind the others. */
  count: number;
  seed: number;
}

/** Numbers of each ball: middle shadow across and down, gap, and size of the shadow, in pixels of the drawings. */
export const TRACE = 4;

/** Part of a shadow that has to be inside of the drawing. The smallest ones may stick out a little more. */
const FIT = { most: 0.94, last: 0.8 };
/** A ball is not worth placing where this much of its middle is dark already. */
const CROWDED = 0.55;
/** Pixels between two gaps that are tried, and between two places. */
const STEP = 2;
/** Size of a shadow, in pixels, under which every place is tried. */
const FINE = 4;

function dice(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function solve({ drawings, width, height, gaps, sizes, count, seed }: Order): Float32Array<ArrayBuffer> {
  const random = dice(seed);
  const depths = drawings.map((alpha) => signedDistance(alpha, width, height));
  const dark = drawings.map(() => new Uint8Array(width * height));
  const lamps = drawings.length;
  const middle = (lamps - 1) / 2;
  const found: number[] = [];
  let fit = FIT.most;

  const outOfSight = (x: number, size: number) => x < -size - 1 || x > width + size;
  /** Part of the middle of a shadow that is dark already. */
  const crowd = (lamp: number, x: number, y: number, size: number) => {
    const reach = Math.max(1, Math.round(size * 0.6));
    const at = y * width + x;
    const field = dark[lamp];
    return (field[at] + (field[at + reach] ?? 1) + (field[at - reach] ?? 1) + (field[at + reach * width] ?? 1) + (field[at - reach * width] ?? 1)) / 5;
  };
  const darken = (lamp: number, cx: number, cy: number, size: number) => {
    for (let y = Math.max(0, Math.ceil(cy - size)); y <= Math.min(height - 1, cy + size); y++) {
      const half = Math.sqrt(size * size - (y - cy) ** 2);
      const from = Math.max(0, Math.ceil(cx - half)), to = Math.min(width - 1, Math.floor(cx + half));
      if (to >= from) dark[lamp].fill(1, y * width + from, y * width + to + 1);
    }
  };
  const place = (x: number, y: number, gap: number, size: number) => {
    found.push(x, y, gap, size);
    for (let lamp = 0; lamp < lamps; lamp++) darken(lamp, x + (middle - lamp) * gap, y, size);
  };

  /** The gap with which a ball that `lamp` sees at (x, y) does the most for the others, or NaN. */
  const gapFor = (lamp: number, x: number, y: number, size: number, from: number, to: number) => {
    let best = -1;
    let chosen = NaN;
    const tries = Math.floor((to - from) / STEP);
    const start = Math.floor(random() * tries);
    for (let i = 0; i < tries; i++) {
      const gap = from + ((start + i) % tries) * STEP;
      let worth = 0;
      for (let other = 0; other < lamps; other++) {
        if (other === lamp) continue;
        const at = x + (lamp - other) * gap;
        if (outOfSight(at, size)) continue;
        if (at < 0 || at >= width || depths[other][y * width + at] < size * fit) {
          worth = -1;
          break;
        }
        worth += 1 - crowd(other, at, y, size);
      }
      if (worth > best) {
        best = worth;
        chosen = gap;
        if (worth > lamps - 1.3) break;
      }
    }
    return chosen;
  };

  const every = Array.from({ length: width * height }, (_, at) => at);
  const some = every.filter((at) => !(at % STEP) && !(Math.floor(at / width) % STEP));
  const shuffled = (list: number[]) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };

  const far = Math.ceil(width * 1.12);
  for (const size of sizes) {
    const last = size === sizes[sizes.length - 1];
    fit = last ? FIT.last : FIT.most;
    for (let lamp = 0; lamp < lamps; lamp++) {
      // The large ones can be anywhere, and it is the small ones that draw the edges.
      for (const spot of shuffled((size < FINE ? every : some).filter((at) => !dark[lamp][at] && depths[lamp][at] >= size * fit))) {
        const x = spot % width, y = (spot - x) / width;
        if (dark[lamp][spot] || (!last && crowd(lamp, x, y, size) > CROWDED)) continue;
        let gap = lamps === 1 ? gaps.from + random() * (gaps.to - gaps.from) : gapFor(lamp, x, y, size, gaps.from, gaps.to);
        // What no one can share is drawn by a ball so close to the lamps that its other shadows miss the wall.
        if (gap !== gap) gap = gapFor(lamp, x, y, size, gaps.to, far);
        if (gap === gap) place(x - (middle - lamp) * gap, y, gap, size);
      }
    }
  }

  // The rest hide behind the others: same shadows, a little smaller.
  const needed = found.length / TRACE;
  for (let ball = needed; ball < count && needed; ball++) {
    const twin = Math.floor(random() * needed) * TRACE;
    found.push(found[twin], found[twin + 1], found[twin + 2], found[twin + 3] * (0.55 + 0.4 * random()));
  }
  return new Float32Array(found);
}

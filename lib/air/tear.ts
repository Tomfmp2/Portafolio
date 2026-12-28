import type { Skin } from "./inflate";

/** Some triangles of a letter, one after the other, and the point around which they turn, in em. */
export interface Scrap {
  from: number;
  count: number;
  middle: readonly [number, number, number];
}

export interface Point {
  x: number;
  y: number;
}

/** A whole skin again, with all its pieces in a row. */
export interface Torn {
  skin: Skin;
  scraps: Scrap[];
}

/** Pieces of the front of a balloon, and of its back, which is hardly seen. */
const PIECES = { front: 15, back: 5 };
/** How much longer than wide they are, and how far from straight their edges go, in em. */
const LONG = 1.9;
const WAVY = 0.02;
/** Points that are tried before each piece is given its place: the one with most room wins. */
const TRIES = 6;
/** Triangles under which nobody would see a piece. */
const SPECK = 12;

interface Seed extends Point {
  /** Where the hole is from here. */
  along: Point;
}

/** How far a point of the skin is from the middle of a piece, for a piece that is a strip. */
function reach(seed: Seed, x: number, y: number) {
  const dx = x - seed.x;
  const dy = y - seed.y;
  const wave = WAVY * Math.sin(x * 24 + seed.x * 90) * Math.sin(y * 21 + seed.y * 70);
  return Math.hypot((dx * seed.along.x + dy * seed.along.y) / LONG, dx * seed.along.y - dy * seed.along.x) + wave;
}

/**
 * Tears the skin of a balloon. It gives way from the hole, so the pieces are strips that point to it.
 * The triangles that a tear goes through belong to the pieces of both sides, and the last number of
 * each vertex says how far inside of its piece it is: what is outside is not drawn.
 */
export function tear({ positions, normals, indices }: Skin, hole: Point): Torn {
  const vertices = positions.length / 4;
  const sides = { front: [] as number[], back: [] as number[] };
  for (let i = 0; i < indices.length; i += 3) {
    const facing = normals[indices[i] * 3 + 2] + normals[indices[i + 1] * 3 + 2] + normals[indices[i + 2] * 3 + 2];
    sides[facing >= 0 ? "front" : "back"].push(i);
  }

  const torn = { positions: [] as number[], normals: [] as number[], indices: [] as number[] };
  const scraps: Scrap[] = [];
  for (const side of ["front", "back"] as const) {
    const triangles = sides[side];
    if (!triangles.length) continue;
    const seeds: Seed[] = [];
    for (let i = 0; i < PIECES[side]; i++) {
      let best = { x: 0, y: 0, room: -1 };
      for (let tried = 0; tried < TRIES; tried++) {
        const vertex = indices[triangles[Math.floor(Math.random() * triangles.length)]] * 4;
        const [x, y] = [positions[vertex], positions[vertex + 1]];
        const room = Math.min(...seeds.map((seed) => Math.hypot(seed.x - x, seed.y - y)));
        if (room > best.room) best = { x, y, room };
      }
      const far = Math.hypot(best.x - hole.x, best.y - hole.y) || 1;
      seeds.push({ x: best.x, y: best.y, along: { x: (best.x - hole.x) / far, y: (best.y - hole.y) / far } });
    }

    /** The piece that each vertex belongs to, and how far it is from that one and from the next. */
    const owner = new Int32Array(vertices).fill(-1);
    const least = new Float32Array(vertices).fill(Infinity);
    const second = new Float32Array(vertices).fill(Infinity);
    for (const i of triangles) for (const vertex of indices.subarray(i, i + 3)) {
      if (owner[vertex] >= 0) continue;
      seeds.forEach((seed, piece) => {
        const distance = reach(seed, positions[vertex * 4], positions[vertex * 4 + 1]);
        if (distance >= least[vertex]) second[vertex] = Math.min(second[vertex], distance);
        else [owner[vertex], least[vertex], second[vertex]] = [piece, distance, least[vertex]];
      });
    }

    // What is left of a piece at each side of a gap, such as the one between two legs, flies on its own.
    const joined = Int32Array.from({ length: vertices }, (_, vertex) => vertex);
    const partOf = (vertex: number) => {
      let part = vertex;
      while (joined[part] !== part) part = joined[part] = joined[joined[part]];
      return part;
    };
    for (const i of triangles) for (let k = 0; k < 3; k++) {
      const [from, to] = [indices[i + k], indices[i + ((k + 1) % 3)]];
      if (owner[from] === owner[to]) joined[partOf(from)] = partOf(to);
    }
    const parts = new Map<number, number[]>();
    for (const i of triangles) for (const part of new Set([partOf(indices[i]), partOf(indices[i + 1]), partOf(indices[i + 2])])) {
      const own = parts.get(part);
      if (own) own.push(i);
      else parts.set(part, [i]);
    }

    for (const [part, own] of parts) {
      if (own.length < SPECK) continue;
      const seed = seeds[owner[part]];
      const from = torn.indices.length;
      const first = torn.positions.length / 4;
      const places = new Int32Array(vertices).fill(-1);
      const middle: [number, number, number] = [0, 0, 0];
      for (const i of own) for (const vertex of indices.subarray(i, i + 3)) {
        if (places[vertex] < 0) {
          const [x, y, z] = positions.subarray(vertex * 4, vertex * 4 + 3);
          places[vertex] = torn.positions.length / 4;
          torn.positions.push(x, y, z, partOf(vertex) === part ? second[vertex] - least[vertex] : least[vertex] - reach(seed, x, y));
          torn.normals.push(...normals.subarray(vertex * 3, vertex * 3 + 3));
          middle[0] += x;
          middle[1] += y;
          middle[2] += z;
        }
        torn.indices.push(places[vertex]);
      }
      const used = torn.positions.length / 4 - first;
      scraps.push({ from, count: torn.indices.length - from, middle: [middle[0] / used, middle[1] / used, middle[2] / used] });
    }
  }
  return { skin: { positions: Float32Array.from(torn.positions), normals: Float32Array.from(torn.normals), indices: Uint32Array.from(torn.indices) }, scraps };
}

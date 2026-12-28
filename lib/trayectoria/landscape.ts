import { ROAD } from "./glsl/ground";

/** Each plant in the picture: left, top, width and height in pixels, and how many metres wide it is. */
const PIECES = {
  tree: [0, 0, 464, 496, 4.65],
  // Without the flat stone on which it was modelled.
  gnarled: [464, 0, 560, 438, 4.45],
  bushA: [120, 496, 240, 312, 2.02],
  bushB: [360, 496, 208, 284, 1.62],
  bushC: [568, 456, 236, 264, 1.68],
  bushD: [804, 456, 220, 220, 1.12],
  grassA: [120, 808, 452, 108, 1.75],
  grassB: [120, 916, 452, 108, 1.75],
  tallA: [572, 720, 452, 150, 1.75],
  tallB: [572, 870, 452, 154, 1.75],
} as const;
type Piece = keyof typeof PIECES;
/** The lamps fall squarely on a bush and hardly touch the slope behind it: with all that light it would look cut out. */
const GLARE = { bushes: 0.42, others: 1 };

/** Numbers of each plant: where it stands, how big it is and where its picture is. */
export const PLANT_FLOATS = 11;

/** Always the same numbers: the road is the same one for everyone and every time. */
function dice(seed: number) {
  let state = seed;
  return (from = 0, to = 1) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return from + ((state >>> 8) / 0xffffff) * (to - from);
  };
}

/** Height of the bank at so many metres from the middle of the lane, as the ground is modelled. */
function bankAt(x: number) {
  const away = x - ROAD.bank;
  const steep = Math.min(1, Math.max(0, away / 2.1));
  return steep * steep * 1.1 + steep * 1.5 + Math.min(1, Math.max(0, (away - 2.1) / 7)) * 1.3;
}

/** Everything that grows along the road from one metre to another, on each side of the rail; the furthest first, as it has to be painted. */
export function plantsBetween(from: number, to: number) {
  const roll = dice(4127);
  const plants: { x: number; z: number; numbers: number[] }[] = [];
  const put = (piece: Piece, x: number, foot: number, z: number, scale: number, dry = roll()) => {
    const [left, top, width, height, metres] = PIECES[piece];
    const half = (metres * scale) / 2;
    plants.push({ x, z, numbers: [x, foot, z, dry, roll() < 0.5 ? half : -half, half * 2 * (height / width), piece.startsWith("bush") ? GLARE.bushes : GLARE.others, left, top, width, height] });
  };
  const every = (step: number, plant: (z: number) => void) => {
    for (let z = from + roll(0, step); z < to; z += step * roll(0.55, 1.45)) plant(z);
  };
  const one = (...pieces: Piece[]) => pieces[Math.floor(roll(0, pieces.length - 0.001))];

  // Up the bank, the trees; on its slope, bushes; and grass everywhere, taller where it ends against the sky.
  every(4.4, (z) => { const x = roll(7.2, 14); put(one("tree", "tree", "gnarled"), x, bankAt(x) - 0.25, z, roll(1.3, 2.0)); });
  every(1.5, (z) => { const x = roll(5.0, 9.5); put(one("bushA", "bushB", "bushC"), x, bankAt(x) - 0.2, z, roll(0.65, 1.25)); });
  every(0.7, (z) => { const x = roll(4.4, 7.4); put(one("bushD", "tallA", "tallB", "tallA"), x, bankAt(x) - 0.14, z, roll(0.6, 1.1)); });
  every(0.12, (z) => { const x = roll(3.4, 5.4); put(one("grassA", "grassB", "tallA"), x, bankAt(x) - 0.1, z, roll(0.4, 0.8)); });
  every(0.11, (z) => { const x = 5.0 + roll() ** 1.4 * 6.5; put(one("grassA", "grassB", "tallA", "tallB"), x, bankAt(x) - 0.16, z, roll(0.7, 1.3)); });
  every(0.6, (z) => { const x = roll(11.4, 12.5); put(one("tallA", "tallB"), x, bankAt(x) - 0.3, z, roll(0.9, 1.5)); });
  // On the side of the valley, under the rail and at the edge.
  every(0.5, (z) => put(one("grassA", "grassB"), roll(ROAD.rail - 0.5, ROAD.rail + 0.3), -0.03, z, roll(0.42, 0.8)));
  every(0.6, (z) => put(one("tallA", "tallB", "grassA"), roll(ROAD.edge - 0.15, ROAD.edge + 0.75), -0.12, z, roll(0.6, 1.1)));
  every(9, (z) => put(one("bushA", "bushB", "bushC"), roll(ROAD.edge - 2.2, ROAD.edge - 0.6), roll(-1.7, -1.0), z, roll(0.8, 1.2)));
  every(26, (z) => put(one("tree", "gnarled"), roll(ROAD.edge - 11, ROAD.edge - 6), roll(-6.2, -4.6), z, roll(1.4, 1.8)));
  plants.sort((a, b) => b.z - a.z);
  const past = (rail: boolean) => new Float32Array(plants.filter(({ x }) => x < ROAD.rail - 0.6 === rail).flatMap(({ numbers }) => numbers));
  return { valley: past(true), hill: past(false) };
}

/** A strip that goes away from us, each stretch longer than the one before; `rows` are its divisions from the foot to the top. */
export function strip(near: number, far: number, stretches: number, rows: number) {
  const spots: number[] = [];
  const corners: number[] = [];
  for (let i = 0; i <= stretches; i++) for (let k = 0; k <= rows; k++) spots.push(near * (far / near) ** (i / stretches), k / rows);
  for (let i = stretches - 1; i >= 0; i--) {
    for (let k = rows - 1; k >= 0; k--) {
      const a = i * (rows + 1) + k;
      corners.push(a, a + 1, a + rows + 1, a + 1, a + rows + 2, a + rows + 1);
    }
  }
  return { spots: new Float32Array(spots), corners: new Uint16Array(corners) };
}

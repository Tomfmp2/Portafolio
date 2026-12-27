// Bakes the light that the crystal ball of the Feria world throws on the paper it rests on.
//
// Shoots rays from the window through the ball, bends them when they enter and when they leave,
// and counts where they land: that gives the bright focus. The shadow around it does not need
// chance: for each point of the paper it is the part of the window that the ball hides.
//
//   node tools/vidrio/luz.mjs public/feria/luz.webp
import { spawnSync } from "node:child_process";
import { LIGHT } from "../../lib/feria/light.ts";

const SIZE = 256;
const INDEX = [1.48, 1.5, 1.53]; // red, green and blue bend differently
const SPREAD = 0.05; // half the angle that the window covers, in radians
const RAYS = 6_000_000; // for each colour
const LOOKS = 14; // directions, in each axis, in which a point looks for the window
const SPAN = LIGHT.reach + 1; // rays aimed further than this never reach the picture

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const move = (p, d, t) => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
const unit = (v) => v.map((n) => n / Math.hypot(...v));

/** Null when the light cannot leave the glass at that angle. */
function refract(d, n, eta) {
  const c = -dot(d, n);
  const k = 1 - eta * eta * (1 - c * c);
  if (k < 0) return null;
  const m = eta * c - Math.sqrt(k);
  return [eta * d[0] + m * n[0], eta * d[1] + m * n[1], eta * d[2] + m * n[2]];
}

const picture = new Float64Array(SIZE * SIZE * 3);
const sun = unit(LIGHT.window);

for (const [channel, index] of INDEX.entries()) {
  const land = ([x, y]) => {
    const i = Math.floor(((x / LIGHT.reach + 1) / 2) * SIZE), j = Math.floor(((y / LIGHT.reach + 1) / 2) * SIZE);
    if (i >= 0 && j >= 0 && i < SIZE && j < SIZE) picture[(j * SIZE + i) * 3 + channel]++;
  };
  for (let ray = 0; ray < RAYS; ray++) {
    const d = unit(sun.map((v) => -v + (Math.random() * 2 - 1) * SPREAD));
    // The centre of the ball is the origin and the paper is one radius below.
    const goal = [(Math.random() * 2 - 1) * SPAN, (Math.random() * 2 - 1) * SPAN, -1];
    const b = dot(goal, d), depth = b * b - dot(goal, goal) + 1;
    if (depth <= 0) continue;
    const enter = move(goal, d, -b - Math.sqrt(depth));
    const inner = refract(d, enter, 1 / index);
    const leave = move(enter, inner, -2 * dot(enter, inner));
    const out = refract(inner, leave.map((v) => -v), index);
    if (out && out[2] < -0.03) land(move(leave, out, (leave[2] + 1) / -out[2]));
  }
}

const even = (RAYS * ((2 * LIGHT.reach) / SIZE) ** 2) / (2 * SPAN) ** 2;
/** Share of the window that is seen from a point of the paper. */
function seen(x, y) {
  let clear = 0;
  for (let i = 0; i < LOOKS; i++) for (let j = 0; j < LOOKS; j++) {
    const lean = [((i + 0.5) / LOOKS) * 2 - 1, ((j + 0.5) / LOOKS) * 2 - 1, 0].map((v) => v * SPREAD);
    const d = unit(sun.map((v, k) => v + lean[k]));
    const p = [x, y, -1];
    if (dot(p, d) ** 2 - dot(p, p) + 1 <= 0) clear++;
  }
  return clear / LOOKS ** 2;
}
const at = (n) => (((n + 0.5) / SIZE) * 2 - 1) * LIGHT.reach;
const pixels = Buffer.from(Array.from(picture, (n, i) => {
  const pixel = Math.floor(i / 3);
  const light = n / even + seen(at(pixel % SIZE), at(Math.floor(pixel / SIZE)));
  return Math.round(Math.sqrt(Math.min(1, light / LIGHT.top)) * 255);
}));
const { status, stderr } = spawnSync("magick", ["-size", `${SIZE}x${SIZE}`, "-depth", "8", "rgb:-", "-blur", "0x0.9", "-quality", "96", process.argv[2]], { input: pixels });
if (status) throw new Error(String(stderr));

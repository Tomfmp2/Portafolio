import type { Light } from "./wall";

/** Where the orb waits for the next world, in heights of what is always in sight from the top, and how far from the wall it is, in radii. */
export const ORB = { y: 0.62, away: 1.25 };
/** Radius of the orb, in the same heights, when this is the aspect of what is always in sight. */
export const orbRadius = (aspect: number) => Math.min(0.092, aspect * 0.13);

type Triple = readonly [number, number, number];

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (from: number, to: number, x: number) => {
  const k = clamp((x - from) / (to - from));
  return k * k * (3 - 2 * k);
};
const blend = (a: Triple, b: Triple, k: number) => a.map((v, i) => v + (b[i] - v) * k) as unknown as Triple;
const scale = (a: Triple, k: number) => a.map((v) => v * k) as unknown as Triple;

const unit = (a: Triple) => scale(a, 1 / Math.hypot(...a));

/** Where the sun is when the visitor takes it. */
const AT_FIRST: Triple = [-0.47, -0.6, 0.64];
const AFTERNOON: Triple = [1.9, 1.83, 1.74];
const SUNSET: Triple = [3.7, 2.36, 1.3];
const SKY_DAY: Triple = [0.4, 0.45, 0.52];
const SKY_DUSK: Triple = [0.15, 0.18, 0.28];
const SKY_NIGHT: Triple = [0.022, 0.027, 0.045];

/** Height of the sun, in degrees, when the visitor holds it over the word and at the edges of the wall. */
const HELD = { over: 66, edge: 21 };
/** Part of the way to where the visitor holds the sun that it goes in each frame. */
const REACH = 0.12;
/** Hours between which the sun goes back to its own way, and nobody can hold it any more. */
const LET_GO = { from: 0.24, to: 0.42 };

/** Direction to a sun that is where the pointer is, a little behind it. Lengths are in heights of what is always in sight. */
export function sunAt(pointer: { x: number; y: number } | null, aspect: number, before: Triple | null): Triple | null {
  if (!pointer) return before;
  const [x, y] = [pointer.x - aspect / 2, pointer.y - 0.415];
  const away = Math.hypot(x, y);
  const height = (HELD.over + (HELD.edge - HELD.over) * ease(0, Math.hypot(aspect / 2, 0.5) * 0.85, away)) * (Math.PI / 180);
  const flat = Math.cos(height) / (away || 1);
  const goal: Triple = [x * flat, y * flat, Math.sin(height)];
  return blend(before ?? AT_FIRST, goal, REACH);
}

/** The light of the street from the middle of the afternoon (0) to the night (1), with a sun that can be held by day. */
export function evening(hour: number, held: Triple | null = null): Pick<Light, "sun" | "sunColour" | "sky"> & { orb: number } {
  const k = clamp(hour / 0.72);
  const elevation = (40 - 36.5 * k ** 0.8) * (Math.PI / 180);
  const bearing = (-128 - 38 * k) * (Math.PI / 180);
  const flat = Math.cos(elevation);
  const own: Triple = [Math.cos(bearing) * flat, Math.sin(bearing) * flat, Math.sin(elevation)];
  const sun = held ? unit(blend(held, own, ease(LET_GO.from, LET_GO.to, hour))) : own;
  // A low sun would leave the wall in the dark: as eyes do, this opens up for it.
  const open = held ? (own[2] / Math.max(0.2, sun[2])) ** 0.7 : 1;
  return {
    sun,
    sunColour: scale(blend(AFTERNOON, SUNSET, ease(0.25, 0.62, hour)), (1 - ease(0.55, 0.74, hour)) * open),
    sky: blend(blend(SKY_DAY, SKY_DUSK, ease(0.3, 0.68, hour)), SKY_NIGHT, ease(0.62, 0.95, hour)),
    orb: ease(0.6, 0.92, hour),
  };
}

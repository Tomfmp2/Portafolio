import type { Light } from "./wall";

type Triple = readonly [number, number, number];

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (from: number, to: number, x: number) => {
  const k = clamp((x - from) / (to - from));
  return k * k * (3 - 2 * k);
};
const blend = (a: Triple, b: Triple, k: number) => a.map((v, i) => v + (b[i] - v) * k) as unknown as Triple;
const scale = (a: Triple, k: number) => a.map((v) => v * k) as unknown as Triple;

const AFTERNOON: Triple = [1.9, 1.83, 1.74];
const SUNSET: Triple = [3.7, 2.36, 1.3];
const SKY_DAY: Triple = [0.4, 0.45, 0.52];
const SKY_DUSK: Triple = [0.15, 0.18, 0.28];
const SKY_NIGHT: Triple = [0.022, 0.027, 0.045];

/** The light of the street from the middle of the afternoon (0) to the night (1). */
export function evening(hour: number): Pick<Light, "sun" | "sunColour" | "sky"> & { orb: number } {
  const k = clamp(hour / 0.72);
  const elevation = (40 - 36.5 * k ** 0.8) * (Math.PI / 180);
  const bearing = (-128 - 38 * k) * (Math.PI / 180);
  const flat = Math.cos(elevation);
  const sun: Triple = [Math.cos(bearing) * flat, Math.sin(bearing) * flat, Math.sin(elevation)];
  return {
    sun,
    sunColour: scale(blend(AFTERNOON, SUNSET, ease(0.25, 0.62, hour)), 1 - ease(0.55, 0.74, hour)),
    sky: blend(blend(SKY_DAY, SKY_DUSK, ease(0.3, 0.68, hour)), SKY_NIGHT, ease(0.62, 0.95, hour)),
    orb: ease(0.6, 0.92, hour),
  };
}

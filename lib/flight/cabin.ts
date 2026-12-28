/** The rules of the flight, for the server that sells the seats and the page that asks for them. */
const ROWS = 10;
const LETTERS = ["A", "B", "C", "D", "E", "F"];
const OCCUPANCY = 0.45;

export const SEATS = Array.from({ length: ROWS }, (_, row) => LETTERS.map((letter) => `${row + 1}${letter}`)).flat();

export const isSeat = (value: unknown): value is string => typeof value === "string" && SEATS.includes(value);

/** The day in Bucaramanga, as yyyy-mm-dd. */
export const flightDay = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(now);

/** Seats sold before the visitor arrives. The same day always fills the same ones, so there is nothing to store. */
export function soldOn(day: string) {
  let seed = [...day].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261);
  const chance = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return SEATS.filter(() => chance() < OCCUPANCY);
}

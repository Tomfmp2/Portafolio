/**
 * The rules of the flight. The server uses them to decide and the page to draw,
 * so there is only one description of the cabin.
 */
export const ROWS = 10;
export const LETTERS = ["A", "B", "C", "D", "E", "F"] as const;
/** How many different passengers are drawn in public/vuelo/sillas.webp. */
export const PASSENGERS = 6;
export const FLIGHT = { number: "TM 2027", from: "BGA", to: "BOG" };

const OCCUPANCY = 0.45;
/** Miles between Bucaramanga and Bogotá; the front rows earn half as much again. */
const MILES = 180;
const FRONT_ROWS = 3;

export const SEATS = Array.from({ length: ROWS }, (_, row) => LETTERS.map((letter) => `${row + 1}${letter}`)).flat();

export const isSeat = (value: unknown): value is string => typeof value === "string" && SEATS.includes(value);

export const milesFor = (seat: string) => (parseInt(seat, 10) <= FRONT_ROWS ? MILES * 1.5 : MILES);

/** The day in Bucaramanga, as yyyy-mm-dd. */
export const flightDay = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(now);

/** Seats sold on a day and who sits in each. The same day always fills the same seats, so there is nothing to store. */
export function soldOn(day: string): Record<string, number> {
  let seed = [...day].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261);
  const chance = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Object.fromEntries(SEATS.flatMap((seat) => (chance() < OCCUPANCY ? [[seat, Math.floor(chance() * PASSENGERS)]] : [])));
}

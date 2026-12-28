import { SEATS, flightDay, soldOn } from "./cabin";

export type Outcome =
  | { kind: "booked"; margin?: number }
  | { kind: "sold" }
  | { kind: "beaten"; margin: number };

/** How long the server remembers what a visitor did. */
const MEMORY_MS = 10 * 60_000;
/** Both buyers of a race knock at some point of this window. */
const RACE_MS = 40;

class Flight {
  lastSeen = Date.now();
  readonly day: string;
  private readonly sold: Set<string>;

  constructor(day: string) {
    this.day = day;
    this.sold = new Set(soldOn(day));
  }

  get free() {
    return SEATS.filter((seat) => !this.sold.has(seat));
  }

  /** Looks and writes in the same turn, with no await in between: two buyers can never both see the seat free. */
  claim(seat: string) {
    if (this.sold.has(seat)) return false;
    this.sold.add(seat);
    return true;
  }
}

/**
 * Every visitor gets a flight of their own, so nobody finds it already full. It lives in the
 * memory of this instance; with several of them, or with money, claiming a seat would be an
 * insert against a unique index in the database.
 */
const flights = new Map<string, Flight>();

export function flightOf(visitor: string) {
  const now = Date.now();
  for (const [other, { lastSeen }] of flights) if (now - lastSeen > MEMORY_MS) flights.delete(other);
  const day = flightDay();
  const known = flights.get(visitor);
  const flight = known?.day === day ? known : new Flight(day);
  flight.lastSeen = now;
  flights.set(visitor, flight);
  return flight;
}

/** Sells a seat. With a `rival`, somebody else asks for the same one at almost the same time. */
export async function book(flight: Flight, seat: string, rival: boolean): Promise<Outcome> {
  if (!rival) return flight.claim(seat) ? { kind: "booked" } : { kind: "sold" };
  if (!flight.free.includes(seat)) return { kind: "sold" };

  const knock = async () => {
    await new Promise((resolve) => setTimeout(resolve, Math.random() * RACE_MS));
    return { won: flight.claim(seat), at: performance.now() };
  };
  const [visitor, other] = await Promise.all([knock(), knock()]);
  const margin = Math.abs(visitor.at - other.at);
  return visitor.won ? { kind: "booked", margin } : { kind: "beaten", margin };
}

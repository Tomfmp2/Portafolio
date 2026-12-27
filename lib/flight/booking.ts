import { randomInt } from "node:crypto";
import { FLIGHT, milesFor } from "./cabin";
import type { Trace } from "./trace";

export type Outcome =
  | { kind: "booked"; pass: { flight: string; from: string; to: string; seat: string; locator: string; miles: number }; margin?: number }
  | { kind: "sold" }
  | { kind: "beaten"; margin: number };

type Buyer = "visitor" | "rival";

/** Without 0, O, 1 or I, which are easily mistaken on paper. */
const LOCATOR = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Both buyers of a race knock at some point of this window. */
const RACE_MS = 40;

class Inventory {
  private readonly owners: Map<string, Buyer | "sold">;

  constructor(sold: string[]) {
    this.owners = new Map(sold.map((seat) => [seat, "sold"]));
  }

  has(seat: string) {
    return this.owners.has(seat);
  }

  /** Looks and writes in the same turn, with no await in between: two buyers can never both see the seat free. */
  claim(seat: string, buyer: Buyer) {
    if (this.owners.has(seat)) return false;
    this.owners.set(seat, buyer);
    return true;
  }
}

export async function book(seat: string, { rival, sold, trace }: { rival: boolean; sold: string[]; trace: Trace }): Promise<Outcome> {
  const inventory = new Inventory(sold);
  const taken = inventory.has(seat);
  trace.mark("cabin");
  if (taken) return { kind: "sold" };

  const knock = async (buyer: Buyer) => {
    if (rival) await new Promise((resolve) => setTimeout(resolve, Math.random() * RACE_MS));
    return { won: inventory.claim(seat, buyer), at: performance.now() };
  };
  const [visitor, other] = await Promise.all([knock("visitor"), rival ? knock("rival") : undefined]);
  const margin = other && Math.abs(visitor.at - other.at);
  trace.mark("claim");
  if (!visitor.won) return { kind: "beaten", margin: margin ?? 0 };

  const locator = Array.from({ length: 6 }, () => LOCATOR[randomInt(LOCATOR.length)]).join("");
  const { number: flight, from, to } = FLIGHT;
  trace.mark("pass");
  return { kind: "booked", pass: { flight, from, to, seat, locator, miles: milesFor(seat) }, margin };
}

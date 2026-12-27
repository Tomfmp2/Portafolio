import { book, flightOf } from "@/lib/flight/booking";
import { isSeat } from "@/lib/flight/cabin";
import { Trace } from "@/lib/flight/trace";
import { clientIp } from "@/lib/server/client-ip";
import { rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

/** A booking is { "seat": "7C", "rival": true }: nothing longer than this is one. */
const MAX_BODY = 100;
const waitFor = rateLimit(8, 10_000);

async function parse(request: Request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const order: unknown = JSON.parse(text);
    return order && typeof order === "object" ? (order as { seat?: unknown; rival?: unknown }) : null;
  } catch {
    return null;
  }
}

/** Sells a seat of the visitor's flight. Errors follow RFC 9457 (application/problem+json). */
export async function POST(request: Request) {
  const trace = new Trace();
  const headers = () => ({ "Cache-Control": "no-store", "Server-Timing": trace.toHeader() });
  const problem = (status: number, title: string, extra: Record<string, unknown> = {}, more: Record<string, string> = {}) =>
    Response.json({ type: "about:blank", title, status, ...extra }, { status, headers: { ...headers(), "Content-Type": "application/problem+json", ...more } });

  const visitor = clientIp(request);
  const wait = waitFor(visitor);
  trace.mark("limit");
  if (wait) return problem(429, "Too many requests", {}, { "Retry-After": String(Math.ceil(wait / 1000)) });

  const order = await parse(request);
  trace.mark("data");
  if (!order) return problem(400, "The body is not a booking");
  if (!isSeat(order.seat)) return problem(422, "That seat does not exist");

  const outcome = await book(flightOf(visitor), order.seat, order.rival === true);
  trace.mark("claim");
  if (outcome.kind === "sold") return problem(409, "Seat already sold", { reason: "sold" });
  if (outcome.kind === "beaten") return problem(409, "Someone else was faster", { reason: "race", margin: outcome.margin });
  return Response.json({ seat: order.seat, margin: outcome.margin }, { status: 201, headers: headers() });
}

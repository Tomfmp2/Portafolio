import { book } from "@/lib/flight/booking";
import { flightDay, isSeat, soldOn } from "@/lib/flight/cabin";
import { Trace } from "@/lib/flight/trace";
import { clientIp } from "@/lib/server/client-ip";
import { rateLimit } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

/** A booking is { "seat": "7C", "rival": true }: nothing longer than this is one. */
const MAX_BODY = 100;
const waitFor = rateLimit(8, 10_000);

/** Errors follow RFC 9457 (application/problem+json). */
function problem(status: number, title: string, trace: Trace, extra: Record<string, unknown> = {}, headers: HeadersInit = {}) {
  return Response.json(
    { type: "about:blank", title, status, ...extra },
    { status, headers: { "Content-Type": "application/problem+json", "Cache-Control": "no-store", "Server-Timing": trace.toHeader(), ...headers } },
  );
}

async function parse(request: Request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const { seat, rival } = JSON.parse(text) as { seat?: unknown; rival?: unknown };
    return isSeat(seat) ? { seat, rival: rival === true } : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const trace = new Trace();
  const wait = waitFor(clientIp(request));
  trace.mark("limit");
  if (wait) return problem(429, "Too many requests", trace, {}, { "Retry-After": String(Math.ceil(wait / 1000)) });

  const order = await parse(request);
  trace.mark("data");
  if (!order) return problem(422, "That seat does not exist", trace);

  const outcome = await book(order.seat, { rival: order.rival, sold: Object.keys(soldOn(flightDay())), trace });
  if (outcome.kind === "sold") return problem(409, "Seat already sold", trace, { reason: "sold" });
  if (outcome.kind === "beaten") return problem(409, "Someone else was faster", trace, { reason: "race", margin: outcome.margin });
  return Response.json({ ...outcome.pass, margin: outcome.margin }, { status: 201, headers: { "Cache-Control": "no-store", "Server-Timing": trace.toHeader() } });
}

import { flightOf } from "@/lib/flight/booking";
import { Trace } from "@/lib/flight/trace";
import { clientIp } from "@/lib/server/client-ip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The seats that are still free on the visitor's flight. */
export function GET(request: Request) {
  const trace = new Trace();
  const { day, free } = flightOf(clientIp(request));
  trace.mark("cabin");
  return Response.json({ day, free }, { headers: { "Cache-Control": "no-store", "Server-Timing": trace.toHeader() } });
}

import { flightDay, soldOn } from "@/lib/flight/cabin";

/** The seats sold today and who sits in each. */
export function GET() {
  const day = flightDay();
  return Response.json({ day, sold: soldOn(day) }, { headers: { "Cache-Control": "public, max-age=60" } });
}

export const dynamic = "force-dynamic";

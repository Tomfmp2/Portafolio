import { readTrace, type Timing } from "./trace";

export interface Pass {
  flight: string;
  from: string;
  to: string;
  seat: string;
  locator: string;
  miles: number;
}

export interface Answer {
  status: number;
  steps: Timing[];
  /** Milliseconds inside the server and there and back, as the page measured it. */
  server: number;
  trip: number;
  reason?: "sold" | "race";
  margin?: number;
  /** Seconds that the server asks to wait. */
  retry: number;
  pass?: Pass;
}

export async function askForSeat(seat: string, rival = false): Promise<Answer> {
  const sent = performance.now();
  const response = await fetch("/api/flight/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seat, rival }),
  });
  const body = await response.json();
  const trip = performance.now() - sent;
  const steps = readTrace(response.headers.get("server-timing"));
  return {
    status: response.status,
    steps,
    server: steps.reduce((sum, { ms }) => sum + ms, 0),
    trip,
    reason: body.reason,
    margin: body.margin,
    retry: Number(response.headers.get("retry-after") ?? 0),
    pass: response.status === 201 ? body : undefined,
  };
}

export async function readCabin(signal: AbortSignal): Promise<Record<string, number>> {
  const response = await fetch("/api/flight/cabin", { signal });
  if (!response.ok) throw new Error(`cabin: ${response.status}`);
  return (await response.json()).sold;
}

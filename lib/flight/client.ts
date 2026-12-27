import { serverTime } from "./trace";

export interface Answer {
  /** HTTP status, or 0 when nobody answered. */
  status: number;
  /** Milliseconds there and back, as the page measured them, and inside the server, as it says. */
  trip: number;
  server: number;
  /** Seconds that the server asks to wait. */
  retry: number;
  free?: string[];
  reason?: "sold" | "race";
  margin?: number;
}

async function ask(path: string, init?: RequestInit): Promise<Answer> {
  const sent = performance.now();
  try {
    const response = await fetch(path, { ...init, signal: AbortSignal.timeout(10_000) });
    const { free, reason, margin } = await response.json();
    return {
      status: response.status,
      trip: performance.now() - sent,
      server: serverTime(response.headers.get("server-timing")),
      retry: Number(response.headers.get("retry-after") ?? 0),
      free,
      reason,
      margin,
    };
  } catch {
    return { status: 0, trip: performance.now() - sent, server: 0, retry: 0 };
  }
}

export const readCabin = () => ask("/api/flight/cabin");

export const buySeat = (seat: string, rival = false) =>
  ask("/api/flight/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seat, rival }) });

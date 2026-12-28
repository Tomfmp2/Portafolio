/**
 * The client's IP as the platform saw it. Vercel sets x-real-ip itself; otherwise the last
 * x-forwarded-for entry is the one our own proxy appended (the first can be forged by the client).
 */
export function clientIp(request: Request) {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

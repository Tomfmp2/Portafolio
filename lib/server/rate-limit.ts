/**
 * Best effort, per instance: at most `max` hits per key inside a sliding window.
 * The function it returns answers with the milliseconds left to wait, 0 when the hit is allowed.
 */
export function rateLimit(max: number, windowMs: number) {
  const recent = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    for (const [other, hits] of recent) if (now - hits[hits.length - 1] >= windowMs) recent.delete(other);
    const hits = (recent.get(key) ?? []).filter((at) => now - at < windowMs);
    if (hits.length >= max) return windowMs - (now - hits[0]);
    recent.set(key, [...hits, now]);
    return 0;
  };
}

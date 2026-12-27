import type { Layout, Stretch } from "./geometry";

const SAMPLE_EVERY = 6;

interface Way {
  length: number;
  points: { x: number; y: number; angle: number }[];
}

const cache = new WeakMap<Layout, Partial<Record<Stretch, Way>>>();

function way(layout: Layout, stretch: Stretch): Way {
  const known = cache.get(layout) ?? {};
  cache.set(layout, known);
  return (known[stretch] ??= trace(layout.ways[stretch]));
}

function trace(d: string): Way {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  const length = path.getTotalLength();
  const steps = Math.max(2, Math.ceil(length / SAMPLE_EVERY));
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const at = (i / steps) * length;
    const { x, y } = path.getPointAtLength(at);
    const ahead = path.getPointAtLength(Math.min(length, at + 2));
    const behind = path.getPointAtLength(Math.max(0, at - 2));
    return { x, y, angle: Math.atan2(ahead.y - behind.y, ahead.x - behind.x) };
  });
  return { length, points };
}

/**
 * Drives an element along a list of stretches at a constant speed. Positions are
 * read from a table made once, so moving it costs a lookup and a transform.
 */
export function travel(el: HTMLElement, box: HTMLElement, layout: Layout, stretches: Stretch[], speed: number, signal: AbortSignal) {
  const ways = stretches.map((stretch) => way(layout, stretch));
  const total = ways.reduce((sum, { length }) => sum + length, 0);
  return new Promise<void>((resolve, reject) => {
    const scale = box.clientWidth / layout.width;
    let start = 0;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      reject(signal.reason);
    };
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    const step = (now: number) => {
      start ||= now;
      let gone = Math.min(total, ((now - start) / 1000) * speed);
      const done = gone >= total;
      let i = 0;
      while (i < ways.length - 1 && gone > ways[i].length) gone -= ways[i++].length;
      const { points, length } = ways[i];
      const at = Math.min(points.length - 1, (gone / length) * (points.length - 1));
      const from = points[Math.floor(at)];
      const to = points[Math.ceil(at)];
      const mix = at % 1;
      const turn = Math.atan2(Math.sin(to.angle - from.angle), Math.cos(to.angle - from.angle));
      el.style.transform = `translate(${(from.x + (to.x - from.x) * mix) * scale}px, ${(from.y + (to.y - from.y) * mix) * scale}px) rotate(${from.angle + turn * mix}rad)`;
      el.style.visibility = "visible";
      if (!done) frame = requestAnimationFrame(step);
      else {
        signal.removeEventListener("abort", stop);
        resolve();
      }
    };
    frame = requestAnimationFrame(step);
  });
}

export const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });

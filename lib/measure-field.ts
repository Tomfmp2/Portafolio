import type { Drawing } from "./distance-field.worker";

/** How much of each pixel is covered by what was painted on a transparent canvas. */
export function coverageOf(pen: CanvasRenderingContext2D): Drawing {
  const { width, height } = pen.canvas;
  const { data } = pen.getImageData(0, 0, width, height);
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  return { alpha, width, height };
}

let worker: Worker | null = null;
/** Those who asked and have no answer yet. The worker answers in the same order. */
const waiting: ((field: Float32Array) => void)[] = [];

/**
 * Distance to the outline of a drawing, as a share of its height and positive inside.
 * It is measured away from the page, by one worker that everyone shares.
 */
export function measureField(drawing: Drawing) {
  if (!worker) {
    worker = new Worker(new URL("./distance-field.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Float32Array>) => waiting.shift()?.(data);
  }
  worker.postMessage(drawing, [drawing.alpha.buffer]);
  return new Promise<Float32Array>((resolve) => waiting.push(resolve));
}

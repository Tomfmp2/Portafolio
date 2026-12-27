import type { Drawing } from "./distance-field.worker";

/** How much of each pixel is covered by what was painted on a transparent canvas. */
export function coverageOf(pen: CanvasRenderingContext2D): Drawing {
  const { width, height } = pen.canvas;
  const { data } = pen.getImageData(0, 0, width, height);
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  return { alpha, width, height };
}

/**
 * Distance to the outline of a drawing, as a share of its height and positive inside.
 * It is measured away from the page, and `signal` calls it off.
 */
export function measureField(drawing: Drawing, signal: AbortSignal, onReady: (field: Float32Array) => void) {
  const worker = new Worker(new URL("./distance-field.worker.ts", import.meta.url), { type: "module" });
  const stop = () => worker.terminate();
  signal.addEventListener("abort", stop, { once: true });
  worker.onmessage = ({ data }: MessageEvent<Float32Array>) => {
    stop();
    signal.removeEventListener("abort", stop);
    onReady(data);
  };
  worker.postMessage(drawing);
}
